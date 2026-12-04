import type {
  CharacterConfig,
  CharacterState,
  CharacterBehaviorContext,
  SkillObservation,
} from "../characters/character.interface";
import { createSeededRandom, deriveBattleSeed } from "./battleRandom";
import { DEFAULT_BASIC_DAMAGE_KIND, getDamageTakenPercent } from "../characters/damageMatchups";
import type { DamageEvent } from "../characters/damageMatchups";
import { getBaseCharacterPhysics } from "../characters/characterStats";
import { aim, degrees, distance, findEnemy, insideArena, isInterrupted, safePosition, scaleSkillDistance } from "../characters/combatActions";
import { isEnemy, rosterId, summonOwnerId } from "../characters/targeting";
import { formatCombatNumber } from "../formatCombatNumber";
import { DUEL_FRAME_RATE, encodeDuelFrame } from "./duelPlayback";
import type { DuelFrame, FloatingText, Particle } from "./duelPlayback";
import { checkWallCollision, isPositionLocked, keepBodyInsideArena, limitMinSpeed, recoverFlightSpeed, resolveCollision, separateStartingPositions } from "./physics";
import { finalizeMatchResults, getRemainingTeamHp } from "./matchResults";
import { DAMAGE_IMPACT_SECONDS, drawDamageImpact, type DamageImpact } from "./damageImpact";
import {
  advanceBattleItems, applyEquipmentShield, clearEquipmentOnDeath, equipStartingItems, getBasicAttackStats,
  getDefense, getItemAttackInterval, isItemDamage, itemChargeMultiplier, itemKnockbackMultiplier, itemMovementMultiplier,
  onEquipmentContact, onEquipmentHurt, onEquipmentWall, prepareItemDamage, recordItemDamage, rollBasicAttack, setEquipment,
  type EquipmentFeedback,
} from "./battleItems";
import type { EquipmentItem } from "./equipmentCatalog";
import type { TeamGameType } from "../maps";

export const BATTLE_STEP = 1 / 60;
const CLOCK_EPSILON = 1e-9;
const MAX_BROWSER_FRAME = 0.1;
const EFFECTS_PREFERENCE = "ball-battle:reduced-effects";
const ROUND_DURATION_SECONDS = 90;
const ROUND_WARNING_SECONDS = 10;
const RELIC_RADIUS = 10;
const DUEL_APPROACH = {
  wideArenaWidth: 1200, wideArenaHeight: 800, maxMeleeRange: 100,
  afterInactivity: 1.5, interval: 2.4, minDistance: 118,
  standardReach: 320, wideReach: 620, turn: degrees(52), bounceTurn: degrees(92),
};

export type BattleObservation =
  | { type: "attack" | "skill" | "wall" | "knockback"; fighter: CharacterState }
  | { type: "contact"; first: CharacterState; second: CharacterState }
  | { type: "damage"; source: CharacterState; target: CharacterState; attempted: number; applied: number; fromSkill: boolean; event: DamageEvent }
  | { type: "skill-detail"; fighter: CharacterState; time: number; detail: SkillObservation };

interface RelicGem {
  x: number;
  y: number;
}

function isLivingPlayer(fighter: CharacterState) {
  return !fighter.isDead && !summonOwnerId(fighter) && fighter.id !== "dummy";
}

function createArenaTimers(canvas: HTMLCanvasElement) {
  const container = canvas.parentElement;
  if (!container) return null;
  const document = canvas.ownerDocument;
  const panel = document.createElement("div");
  panel.className = "arena-timers";
  panel.hidden = true;
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", "전장 타이머");

  function createTimer(label: string) {
    const card = document.createElement("div");
    card.className = "arena-timer";
    const caption = document.createElement("span");
    caption.textContent = label;
    caption.setAttribute("aria-hidden", "true");
    const value = document.createElement("strong");
    value.setAttribute("role", "timer");
    value.setAttribute("aria-label", label);
    card.append(caption, value);
    panel.append(card);
    return { card, value };
  }

  const round = createTimer("경기 종료");
  return { container, panel, round };
}

export class GameLounge {
  private canvas: Pick<HTMLCanvasElement, "width" | "height">;
  private ctx!: CanvasRenderingContext2D;
  private readonly headless: boolean;
  private readonly arenaEffects: HTMLElement | null;
  private readonly arenaTimers: ReturnType<typeof createArenaTimers>;
  private characters: CharacterState[] = [];
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];
  private damageImpacts: DamageImpact[] = [];
  private recordingDuel = false;
  private reducedEffects = false;
  private playbackEffects = new Map<string, HTMLElement>();

  private isRunning: boolean = false;
  private isPrepared: boolean = false;
  private prepTimer: number = 3.0; // 3초 카운트다운
  private animationFrameId: number | null = null;
  private lastTime: number = 0;
  private simulationSpeed: number = 1.0;
  private accumulatedTime = 0;
  private combatTime = 0;
  private groundDuel = false;
  private wideDuel = false;
  private lastBodyContact = 0;
  private lastApproach = new Map<string, number>();
  private combatRandom = Math.random;
  private visualRandom = Math.random;
  private roundTimer = ROUND_DURATION_SECONDS;

  // 게임 오버 애니메이션 지연을 위한 변수들
  private isGameOver: boolean = false;
  private gameOverTimer: number = 0;
  private winnerCharacter: CharacterState | null = null;
  private eliminationCount: number = 0;
  private eliminationOrder: string[] = [];
  private teamGameType: TeamGameType = "deathmatch";
  private controlScores = { red: 0, blue: 0 };
  private controlPoint = { x: 0, y: 0 };
  private relicGems: RelicGem[] = [];
  private relicSpawnTimer = 0;
  private relicGeneratedCount = 0;
  private relicDeathmatchPhase = false;
  private relicWinningTeam: 1 | 2 | null = null;
  private relicWinCountdown = 0;
  private readonly objectiveScoreToWin = 100;
  private readonly objectiveRespawnTime = 3;
  private readonly controlRadius = 150;
  private readonly relicGoal = 10;
  private readonly relicWinDelay = 5;
  private readonly relicSpawnInterval = 1.8;
  private readonly relicTotalSpawnLimit = 12;
  private readonly relicPickupRadius = 30;
  private readonly relicCarrierSlowPerGem = 0.025;
  private readonly relicCarrierSlowCap = 0.18;
  private readonly knockbackInertiaDuration = 0.45;
  private readonly knockbackInertiaSpeedMultiplier = 1.75;

  // 초기 발사 각도 (3초 준비시간 동안 표시)
  private initialAngles: Map<string, number> = new Map();

  // 이미지 사전 로드 캐시
  private preloadedImages: Map<string, HTMLImageElement> = new Map();

  // 이벤트 콜백
  private onUpdateHUD: (chars: CharacterState[], time: number) => void;
  private onGameEnd: (
    winner: CharacterState | null,
    allChars: CharacterState[],
    endedByTimeLimit: boolean,
  ) => void;
  private onCountdown: (seconds: number) => void;
  private onCharacterDeath?: (
    victimId: string,
    killerId: string,
    playerCount: number,
  ) => void;
  private onLogMessage?: (msg: string, type: string) => void;
  private readonly observe?: (event: BattleObservation) => void;
  private behaviorContext?: CharacterBehaviorContext;

  constructor(
    canvas: Pick<HTMLCanvasElement, "width" | "height"> | HTMLCanvasElement,
    onUpdateHUD: (chars: CharacterState[], time: number) => void,
    onGameEnd: (
      winner: CharacterState | null,
      allChars: CharacterState[],
      endedByTimeLimit: boolean,
    ) => void,
    onCountdown: (seconds: number) => void,
    onCharacterDeath?: (
      victimId: string,
      killerId: string,
      playerCount: number,
    ) => void,
    onLogMessage?: (msg: string, type: string) => void,
    observe?: (event: BattleObservation) => void,
  ) {
    this.canvas = canvas;
    this.headless = !("getContext" in canvas);
    if ("getContext" in canvas) {
      this.reducedEffects = GameLounge.prefersReducedEffects();
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not get Canvas 2D context");
      this.ctx = context;
      this.arenaEffects = canvas.parentElement?.querySelector(".arena-effects") ?? null;
      this.arenaTimers = createArenaTimers(canvas);
    } else {
      this.arenaEffects = null;
      this.arenaTimers = null;
    }

    this.onUpdateHUD = onUpdateHUD;
    this.onGameEnd = onGameEnd;
    this.onCountdown = onCountdown;
    this.onCharacterDeath = onCharacterDeath;
    this.onLogMessage = onLogMessage;
    this.observe = observe;
  }

  static prefersReducedEffects() {
    try {
      const preference = localStorage.getItem(EFFECTS_PREFERENCE);
      if (preference !== null) return preference === "true";
    } catch { /* Storage can be disabled in private browser contexts. */ }
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  static saveReducedEffects(reduced: boolean) {
    try { localStorage.setItem(EFFECTS_PREFERENCE, String(reduced)); }
    catch { /* The current session can still use the chosen display option. */ }
  }

  setReducedEffects(reduced: boolean) {
    this.reducedEffects = reduced;
    if (reduced) this.particles.length = 0;
  }

  private log(...fields: unknown[]) {
    if (!this.headless) console.log(...fields);
  }

  private onEquipmentActivated: EquipmentFeedback = (fighter, item) => {
    if ((this.headless || this.reducedEffects) && !this.recordingDuel) return;
    this.floatingTexts.push({
      x: fighter.x, y: fighter.y - fighter.radius - 50,
      text: `${item.name} 발동`, color: "#a6f5d4", life: 1.6,
    });
    this.onLogMessage?.(`[장비] ${fighter.name} · ${item.name} 발동`, "skill");
  };

  /**
   * 캐릭터 행동 제어 컨텍스트 헬퍼
   */
  private getBehaviorContext(): CharacterBehaviorContext {
    if (this.behaviorContext) {
      this.behaviorContext.characters = this.characters;
      this.behaviorContext.time = this.combatTime;
      this.behaviorContext.random = this.combatRandom;
      this.behaviorContext.arenaWidth = this.canvas.width;
      this.behaviorContext.arenaHeight = this.canvas.height;
      this.behaviorContext.isGameOver = this.isGameOver;
      this.behaviorContext.captureVisuals = !this.headless || this.recordingDuel;
      return this.behaviorContext;
    }
    return this.behaviorContext = {
      characters: this.characters,
      time: this.combatTime,
      random: this.combatRandom,
      triggerSkill: (fighter, contactTarget) => this.triggerSkill(fighter, contactTarget),
      recordSkillActivation: (fighter) => this.observe?.({ type: "skill", fighter }),
      observeSkill: this.observe ? (fighter, detail) => this.observe?.({ type: "skill-detail", fighter, time: this.combatTime, detail }) : undefined,
      captureVisuals: !this.headless || this.recordingDuel,
      createParticle: (
        x: number,
        y: number,
        color: string,
        size?: number,
        life?: number,
      ) => {
        this.createParticle(x, y, color, size, life);
      },
      createExplosion: (
        x: number,
        y: number,
        color: string,
        count?: number,
      ) => {
        this.createExplosion(x, y, color, count);
      },
      dealDamage: (
        attacker: CharacterState,
        target: CharacterState,
        amount: number,
        event: DamageEvent,
      ) => {
        return this.dealHpDamage(attacker, target, amount, event) > 0;
      },
      dealHpDamage: (attacker, target, amount, event) => this.dealHpDamage(attacker, target, amount, event),
      defeatSelf: (fighter) => {
        if (!this.isGameOver && !fighter.isDead) this.finishDefeat(fighter, fighter, this.getBehaviorContext());
      },
      applyStun: (source, target, duration, isReflected = false, lifetime = 'timed') => {
        if (this.isGameOver || source.isDead || !isEnemy(source, target) || !Number.isFinite(duration) || duration <= 0) return false;
        if (!isReflected && target.onReceiveCrowdControl?.(target, source, 'stun', duration, this.getBehaviorContext())) return false;
        if (target.isCcImmune || (lifetime === 'held' && target.stunHeldBy)) return false;
        if (lifetime === 'held') {
          target.stunHeldBy = source;
        } else {
          duration = target.modifyCrowdControlDuration?.(target, duration) ?? duration;
          const previous = target.isStunned ? target.stunTimeLeft : 0;
          target.stunTimeLeft = Math.max(target.stunTimeLeft ?? 0, duration);
          source.totalCcDuration = (source.totalCcDuration ?? 0) + Math.max(0, duration - previous);
        }
        target.isStunned = true;
        target.vx = 0;
        target.vy = 0;
        target.onCrowdControlApplied?.(target, "stun", this.getBehaviorContext());
        return true;
      },
      applyConfusion: (
        source: CharacterState,
        target: CharacterState,
        duration: number,
        rerollInterval: number,
        isReflected = false,
      ) => {
        if (this.isGameOver || source.isDead || !isEnemy(source, target) || !Number.isFinite(duration) || duration <= 0) return false;
        if (!isReflected && target.onReceiveCrowdControl?.(target, source, 'confusion', duration, this.getBehaviorContext())) return false;
        if (target.isCcImmune) return false;
        duration = target.modifyCrowdControlDuration?.(target, duration) ?? duration;
        const previous = target.isConfused ? target.confusedTimeLeft ?? 0 : 0;
        target.isConfused = true;
        target.confusedTimeLeft = Math.max(previous, duration);
        target.confusionRerollTimer = 0;
        target.confusionRerollInterval = rerollInterval;
        source.totalCcDuration = (source.totalCcDuration ?? 0) + Math.max(0, duration - previous);
        target.onCrowdControlApplied?.(target, "confusion", this.getBehaviorContext());
        return true;
      },
      applyCharm: (source, target, duration, isReflected = false) => {
        if (this.isGameOver || source.isDead || !isEnemy(source, target) || !Number.isFinite(duration) || duration <= 0) return false;
        if (!isReflected && target.onReceiveCrowdControl?.(target, source, 'charm', duration, this.getBehaviorContext())) return false;
        if (target.isCcImmune) return false;
        duration = target.modifyCrowdControlDuration?.(target, duration) ?? duration;
        const previous = target.isCharmed ? target.charmTimeLeft ?? 0 : 0;
        target.isCharmed = true;
        target.charmedById = source.id;
        target.charmTimeLeft = Math.max(target.charmTimeLeft ?? 0, duration);
        source.totalCcDuration = (source.totalCcDuration ?? 0) + Math.max(0, duration - previous);
        target.onCrowdControlApplied?.(target, "charm", this.getBehaviorContext());
        return true;
      },
      applyRestraint: (source, target) => {
        if (this.isGameOver || source.isDead || !isEnemy(source, target) || target.airborneHeight ||
          target.isCcImmune || target.restrainedBy) return false;
        target.restrainedBy = source;
        target.onCrowdControlApplied?.(target, "restraint", this.getBehaviorContext());
        return true;
      },
      addFloatingText: (
        x: number,
        y: number,
        text: string,
        color: string,
        life?: number,
      ) => {
        if (this.headless && !this.recordingDuel) return;
        this.floatingTexts.push({
          x,
          y,
          text,
          color,
          life: life !== undefined ? life : 1.0,
        });
      },
      arenaWidth: this.canvas.width,
      arenaHeight: this.canvas.height,
      isGameOver: this.isGameOver,
      arenaEffects: this.arenaEffects,
      logMessage: (msg: string, type: string) => {
        this.onLogMessage?.(msg, type);
      },
    };
  }

  private updateKnockbackInertia(char: CharacterState, dt: number) {
    const speed = Math.hypot(char.vx, char.vy);
    const threshold = 3.5 * char.speed * this.knockbackInertiaSpeedMultiplier;
    const isAboveThreshold = speed >= threshold;
    if (isAboveThreshold && !char.wasAboveKnockbackThreshold) {
      char.knockbackInertiaLeft = this.knockbackInertiaDuration;
      this.observe?.({ type: "knockback", fighter: char });
    }
    char.wasAboveKnockbackThreshold = isAboveThreshold;
    if ((char.knockbackInertiaLeft ?? 0) > 0) {
      char.knockbackInertiaLeft = Math.max(0, (char.knockbackInertiaLeft ?? 0) - dt);
    }
  }

  public getTeamObjectiveState() {
    return {
      type: this.teamGameType,
      redScore: this.controlScores.red,
      blueScore: this.controlScores.blue,
      controlPoint: this.controlPoint,
      scoreToWin: this.objectiveScoreToWin,
      redRelics: this.getTeamRelicCount(1),
      blueRelics: this.getTeamRelicCount(2),
      relicGoal: this.relicGoal,
      relicWinningTeam: this.relicWinningTeam,
      relicWinCountdown: this.relicWinCountdown,
      relicDeathmatchPhase: this.relicDeathmatchPhase,
    };
  }

  private isObjectiveTeamMode(): boolean {
    return this.teamGameType === "control" || this.teamGameType === "relic";
  }

  private randomizeControlPoint() {
    // 시작 지점과 벽에서 충분히 떨어진 전투 구역 안에서만 거점을 고른다.
    const minX = this.canvas.width * 0.32;
    const maxX = this.canvas.width * 0.68;
    const minY = Math.max(this.controlRadius, this.canvas.height * 0.2);
    const maxY = Math.min(this.canvas.height - this.controlRadius, this.canvas.height * 0.8);
    this.controlPoint = {
      x: minX + this.combatRandom() * (maxX - minX),
      y: minY + this.combatRandom() * (maxY - minY),
    };
  }

  private getTeamRelicCount(teamId: 1 | 2) {
    return this.characters
      .filter((char) => !char.isDead && char.teamId === teamId)
      .reduce((total, char) => total + (char.relicGems ?? 0), 0);
  }

  private dropRelics(char: CharacterState) {
    const count = char.relicGems ?? 0;
    if (count <= 0) return;
    const arena = this.getBehaviorContext();
    for (let index = 0; index < count; index += 1) {
      const angle = (Math.PI * 2 * index) / count + this.combatRandom() * 0.45;
      const distance = char.radius + 18 + this.combatRandom() * 26;
      this.relicGems.push(insideArena({ x: char.x + Math.cos(angle) * distance, y: char.y + Math.sin(angle) * distance }, RELIC_RADIUS, arena));
    }
    char.relicGems = 0;
    char.relicSpeedMultiplier = 1;
    this.floatingTexts.push({ x: char.x, y: char.y - 55, text: `💎 보석 ${count}개 드롭`, color: "#c084fc", life: 1.3 });
  }

  private endBattle() {
    if (this.isGameOver) return;
    this.isGameOver = true;
    const context = this.getBehaviorContext();
    for (const fighter of this.characters) fighter.onBattleEnd?.(fighter, context);
  }

  private finishTeamObjective(winningTeam: 1 | 2) {
    // 목표 판정과 경기 제한시간이 같은 틱에 끝나면 마지막 틱의 HP로 승패를 결정한다.
    if (this.roundTimer === 0) return;
    this.endBattle();
    this.gameOverTimer = 2;
    this.winnerCharacter =
      this.characters.find(
        (char) => char.teamId === winningTeam && !summonOwnerId(char),
      ) || null;
  }

  private respawnObjectivePlayers(dt: number) {
    if (this.teamGameType === "relic" && this.relicDeathmatchPhase) return;
    if (!this.isObjectiveTeamMode()) return;
    this.characters.forEach((char) => {
      const state = char as CharacterState & { respawnTimeLeft?: number };
      if (!char.isDead || state.respawnTimeLeft === undefined) return;
      state.respawnTimeLeft -= dt;
      if (state.respawnTimeLeft > 0) return;
      const spawnX = char.teamId === 1 ? char.radius * 3 : this.canvas.width - char.radius * 3;
      const arena = this.getBehaviorContext();
      const position = {
        x: spawnX,
        y: char.radius * 2 + this.combatRandom() * (this.canvas.height - char.radius * 4),
      };
      if (!safePosition(char, position, arena)) {
        const spacing = char.radius * 2;
        const slots = Math.floor(this.canvas.height / spacing);
        const candidates = Array.from({ length: slots }, (_, index) => (index + 0.5) * this.canvas.height / slots);
        const openY = candidates.find((y) => safePosition(char, { x: spawnX, y }, arena));
        if (openY === undefined) return;
        position.y = openY;
      }
      char.isDead = false;
      char.opacity = 1;
      char.hp = char.maxHp;
      char.onRevive?.(char);
      char.skillGauge = 0;
      char.x = position.x;
      char.y = position.y;
      const travelAngle = char.teamId === 1 ? 0 : Math.PI;
      const travelSpeed = 3.5 * char.speed;
      char.vx = Math.cos(travelAngle) * travelSpeed;
      char.vy = Math.sin(travelAngle) * travelSpeed;
      state.respawnTimeLeft = undefined;
      this.floatingTexts.push({
        x: char.x,
        y: char.y - 45,
        text: "♻️ 부활!",
        color: "#ffffff",
        life: 1,
      });
    });
  }

  private updateTeamObjective(dt: number) {
    if ((this.teamGameType !== "control" && this.teamGameType !== "relic") || this.isGameOver) return;
    const players = this.characters.filter(
      (char) => !char.isDead && !summonOwnerId(char),
    );
    if (this.teamGameType === "control") {
      const { x: centerX, y: centerY } = this.controlPoint;
      const redCount = players.filter(
        (char) =>
          char.teamId === 1 &&
          Math.hypot(char.x - centerX, char.y - centerY) <= this.controlRadius,
      ).length;
      const blueCount = players.filter(
        (char) =>
          char.teamId === 2 &&
          Math.hypot(char.x - centerX, char.y - centerY) <= this.controlRadius,
      ).length;
      if (redCount > 0 && blueCount === 0)
        this.controlScores.red = Math.min(
          this.objectiveScoreToWin,
          this.controlScores.red + dt * 10,
        );
      if (redCount > 0 && blueCount === 0)
        players.filter((char) => char.teamId === 1 && Math.hypot(char.x - centerX, char.y - centerY) <= this.controlRadius)
          .forEach((char) => { char.objectiveContribution = (char.objectiveContribution ?? 0) + dt; });
      if (blueCount > 0 && redCount === 0)
        this.controlScores.blue = Math.min(
          this.objectiveScoreToWin,
          this.controlScores.blue + dt * 10,
        );
      if (blueCount > 0 && redCount === 0)
        players.filter((char) => char.teamId === 2 && Math.hypot(char.x - centerX, char.y - centerY) <= this.controlRadius)
          .forEach((char) => { char.objectiveContribution = (char.objectiveContribution ?? 0) + dt; });
      if (this.controlScores.red >= this.objectiveScoreToWin)
        this.finishTeamObjective(1);
      if (this.controlScores.blue >= this.objectiveScoreToWin)
        this.finishTeamObjective(2);
      return;
    }

    // 보석 균열 포탈은 전장 세 곳에서 보석을 주기적으로 생성한다.
    this.relicSpawnTimer -= dt;
    if (this.relicSpawnTimer <= 0 && this.relicGeneratedCount < this.relicTotalSpawnLimit) {
      const portals = [
        { x: this.canvas.width * 0.25, y: this.canvas.height * 0.3 },
        { x: this.canvas.width * 0.5, y: this.canvas.height * 0.68 },
        { x: this.canvas.width * 0.75, y: this.canvas.height * 0.3 },
      ];
      const portal = portals[Math.floor(this.combatRandom() * portals.length)];
      this.relicGems.push({ x: portal.x, y: portal.y });
      this.relicGeneratedCount += 1;
      this.relicSpawnTimer = this.relicSpawnInterval;
      this.floatingTexts.push({ x: portal.x, y: portal.y - 28, text: "💎 보석 생성", color: "#d8b4fe", life: 1 });
      if (this.relicGeneratedCount >= this.relicTotalSpawnLimit) {
        this.relicDeathmatchPhase = true;
        this.onLogMessage?.("⚔️ [보석 쟁탈전] 보석 공급 종료! 이제 부활 없는 데스매치입니다.", "skill");
        this.floatingTexts.push({ x: this.canvas.width / 2, y: this.canvas.height / 2 - 60, text: "⚔️ 보석 공급 종료 · 데스매치!", color: "#ffcc00", life: 2 });
      }
    }

    for (let index = this.relicGems.length - 1; index >= 0; index -= 1) {
      const gem = this.relicGems[index];
      let collector: CharacterState | undefined;
      let closestDistanceToRim = Infinity;
      for (const char of players) {
        const distanceToRim = distance(char, gem) - char.radius;
        if (distanceToRim <= this.relicPickupRadius && distanceToRim < closestDistanceToRim) {
          collector = char;
          closestDistanceToRim = distanceToRim;
        }
      }
      if (!collector) continue;
      collector.relicGems = (collector.relicGems ?? 0) + 1;
      collector.relicSpeedMultiplier = 1 - Math.min(
        this.relicCarrierSlowCap,
        collector.relicGems * this.relicCarrierSlowPerGem,
      );
      collector.objectiveContribution = (collector.objectiveContribution ?? 0) + 1;
      this.relicGems.splice(index, 1);
      this.floatingTexts.push({ x: collector.x, y: collector.y - 42, text: `💎 ${collector.relicGems}`, color: "#d8b4fe", life: 0.9 });
    }

    if (this.relicWinningTeam === null) {
      const winningTeam = this.getTeamRelicCount(1) >= this.relicGoal ? 1 : this.getTeamRelicCount(2) >= this.relicGoal ? 2 : null;
      if (winningTeam) {
        this.relicWinningTeam = winningTeam;
        this.relicWinCountdown = this.relicWinDelay;
        this.onLogMessage?.(`💎 [보석 쟁탈전] ${winningTeam === 1 ? "레드" : "블루"}팀이 보석 10개 확보! 5초를 지켜내면 승리합니다.`, "skill");
      }
    } else {
      if (this.getTeamRelicCount(this.relicWinningTeam) < this.relicGoal) {
        this.onLogMessage?.("💎 [보석 쟁탈전] 보석이 떨어져 승리 카운트가 취소되었습니다!", "default");
        this.relicWinningTeam = null;
        this.relicWinCountdown = 0;
      } else {
        this.relicWinCountdown -= dt;
        if (this.relicWinCountdown <= 0) this.finishTeamObjective(this.relicWinningTeam);
      }
    }
  }

  /**
   * 게임을 초기화하고 준비 단계를 시작합니다.
   */
  public init(
    selectedCharacters: CharacterState[],
    simulationSpeed: number = 1.0,
    teamGameType: TeamGameType = "deathmatch",
    options: { seed?: number; combatScale?: number; startingEquipment?: boolean; equipmentFor?: (fighter: CharacterState) => readonly EquipmentItem[] } = {},
  ) {
    this.arenaEffects?.replaceChildren();
    const seed = options.seed ?? Math.floor(Math.random() * 0x100000000);
    this.combatRandom = createSeededRandom(seed);
    this.visualRandom = createSeededRandom(seed ^ 0x9e3779b9);
    this.accumulatedTime = 0;
    this.combatTime = 0;
    this.lastBodyContact = 0;
    this.lastApproach.clear();
    this.groundDuel = selectedCharacters.length === 2 &&
      selectedCharacters.every((fighter) => fighter.teamId === undefined && isLivingPlayer(fighter));
    this.wideDuel = this.canvas.width >= DUEL_APPROACH.wideArenaWidth && this.canvas.height >= DUEL_APPROACH.wideArenaHeight;
    // Copy mutable input data without dropping lifecycle hooks.
    this.characters = selectedCharacters.map((character) => ({
      ...character,
      ...JSON.parse(JSON.stringify(character)),
    }));
    const combatScale = options.combatScale ?? 1;
    for (const fighter of this.characters) {
      fighter.radius *= combatScale / (fighter.combatScale ?? 1);
      fighter.combatScale = combatScale === 1 ? undefined : combatScale;
    }
    separateStartingPositions(this.characters, this.canvas);
    this.simulationSpeed = simulationSpeed;
    this.particles = [];
    this.floatingTexts = [];
    this.damageImpacts = [];
    this.prepTimer = 3.0;
    this.isPrepared = false;
    this.isRunning = true;
    this.lastTime = this.headless ? 0 : performance.now();
    this.isGameOver = false;
    this.gameOverTimer = 0;
    this.winnerCharacter = null;
    this.roundTimer = ROUND_DURATION_SECONDS;
    this.eliminationOrder = [];
    this.eliminationCount = 0;
    this.teamGameType = teamGameType;
    this.controlScores = { red: 0, blue: 0 };
    this.randomizeControlPoint();
    this.relicGems = [];
    this.relicSpawnTimer = 0;
    this.relicGeneratedCount = 0;
    this.relicDeathmatchPhase = false;
    this.relicWinningTeam = null;
    this.relicWinCountdown = 0;

    this.characters.forEach((char) => {
      delete char.battleItems;
      if (options.startingEquipment !== false && isLivingPlayer(char)) {
        if (options.equipmentFor) setEquipment(char, options.equipmentFor(char));
        else equipStartingItems(char, createSeededRandom(deriveBattleSeed(seed, char.id)));
      }
      char.kills = 0;
      char.rank = 0;
      char.isMvp = false;
      char.mvpScore = 0;
      char.deathAnimationTime = 0;

      this.preloadImage(char.image);
    });

    // 캐릭터마다 랜덤 초기 방향 결정 (3초 대기 후 이 각도로 날아감)
    this.initialAngles.clear();
    this.characters.forEach((char) => {
      this.initialAngles.set(char.id, this.combatRandom() * Math.PI * 2);
    });

    this.onCountdown(3);
    this.onUpdateHUD(this.characters, this.combatTime);

    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
    }
    if (!this.headless) this.animationFrameId = requestAnimationFrame(this.loop.bind(this));
  }

  private preloadImage(src?: string) {
    if (this.headless || !src || this.preloadedImages.has(src)) return;
    const image = new Image();
    image.src = src;
    this.preloadedImages.set(src, image);
  }

  public recordDuel(characters: [CharacterState, CharacterState], seed?: number) {
    if (!this.headless) throw new Error("Recording a duel uses a headless arena");
    this.recordingDuel = true;
    try {
      this.init(characters, 1, "deathmatch", { seed });
      const simulationRate = 2 * DUEL_FRAME_RATE;
      const maxSteps = (this.roundTimer + this.prepTimer + 10) * simulationRate;
      const frames: string[] = [];
      const initialAngles = [...this.initialAngles];
      for (let step = 0; step <= maxSteps; step++) {
        if (step % 2 === 0 || !this.isRunning) {
          frames.push(encodeDuelFrame({
            characters: this.characters,
            particles: this.particles,
            floatingTexts: this.floatingTexts,
            damageImpacts: this.damageImpacts,
            initialAngles,
            prepSeconds: Math.max(0, this.prepTimer),
            roundTimer: this.roundTimer,
            isGameOver: this.isGameOver,
          }));
        }
        if (!this.isRunning) {
          return { frames, winnerId: this.winnerCharacter?.id ?? null, characters: this.characters };
        }
        this.advance(this.simulationSpeed * BATTLE_STEP, false);
      }
      throw new Error("Duel did not finish before the simulation limit");
    } finally {
      this.recordingDuel = false;
      this.stop();
    }
  }

  public stepHeadless(dt: number) {
    if (!this.headless || !Number.isFinite(dt) || dt <= 0) throw new Error("Headless steps require a positive finite duration");
    this.advance(dt, true);
    if (this.isRunning && this.isPrepared) this.onUpdateHUD(this.characters, this.combatTime);
    return { ended: this.isGameOver, remaining: this.roundTimer, winnerId: this.winnerCharacter?.id ?? null };
  }

  public renderDuelFrame(frame: DuelFrame, configs: Map<string, CharacterConfig>) {
    this.characters = frame.characters;
    this.particles = frame.particles;
    this.damageImpacts = frame.damageImpacts ?? [];
    this.floatingTexts = frame.damageImpacts === undefined ? frame.floatingTexts.filter((text) =>
      !((text.color === "#ffcc00" || text.color === "#ff3366") && /(?:^| )-?\d+(?:\.\d+)?$/.test(text.text)))
      : frame.floatingTexts;
    this.initialAngles = new Map(frame.initialAngles);
    this.isPrepared = frame.prepSeconds <= 0;
    this.roundTimer = frame.roundTimer;
    this.combatTime = ROUND_DURATION_SECONDS - frame.roundTimer;
    this.isGameOver = frame.isGameOver;
    for (const char of this.characters) {
      const config = summonOwnerId(char) ? undefined : configs.get(rosterId(char));
      char.onPreRender = config?.onPreRender;
      char.onRenderBackground = config?.onRenderBackground;
      char.onRenderExtra = config?.onRenderExtra;
      char.onRenderOverlay = config?.onRenderOverlay;
      char.getStatusEffects = config?.getStatusEffects;
      char.getStatusEffectsOnTarget = config?.getStatusEffectsOnTarget;
      this.preloadImage(char.image);
      if (this.arenaEffects && config?.onPlaybackEffects) {
        const effect = config.onPlaybackEffects(char, this.playbackEffects.get(char.id), this.arenaEffects, this.canvas);
        if (effect) this.playbackEffects.set(char.id, effect);
        else this.playbackEffects.delete(char.id);
      }
    }
    this.render();
    this.onUpdateHUD(this.characters, this.combatTime);
  }

  /**
   * 시뮬레이션을 정지합니다.
   */
  public stop() {
    if (this.isRunning) this.endBattle();
    this.isRunning = false;
    this.arenaEffects?.replaceChildren();
    this.arenaTimers?.panel.remove();
    this.playbackEffects.clear();
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  /**
   * 메인 게임 루프
   */
  private loop(timestamp: number) {
    if (!this.isRunning) return;

    const elapsed = Math.max(0, Math.min(MAX_BROWSER_FRAME, (timestamp - this.lastTime) / 1000));
    this.lastTime = timestamp;
    this.advance(elapsed * this.simulationSpeed, false);
    if (this.isRunning && this.isPrepared) this.onUpdateHUD(this.characters, this.combatTime);
    this.render();

    if (this.isRunning) this.animationFrameId = requestAnimationFrame(this.loop.bind(this));
  }

  private advance(elapsed: number, stopAtResult: boolean) {
    this.accumulatedTime += elapsed;
    while (this.accumulatedTime + CLOCK_EPSILON >= BATTLE_STEP && this.isRunning && !(stopAtResult && this.isGameOver)) {
      this.accumulatedTime = Math.max(0, this.accumulatedTime - BATTLE_STEP);
      this.update(BATTLE_STEP);
    }
  }

  /**
   * 게임 상태 업데이트
   */
  private update(dt: number) {
    if (!this.isPrepared) {
      // 1. 준비 단계 (3초 카운트다운)
      this.prepTimer = Math.max(0, this.prepTimer - dt);
      const displaySeconds = Math.ceil(this.prepTimer);
      this.onCountdown(displaySeconds);

      if (this.prepTimer <= CLOCK_EPSILON) {
        this.isPrepared = true;
        this.onCountdown(0);
        // 준비 완료 시 속도 벡터 설정하고 발사!
        this.characters.forEach((char) => {
          const angle = this.initialAngles.get(char.id) || 0;
          const initialSpeed = 3.5 * char.speed; // 기본 속도
          char.vx = Math.cos(angle) * initialSpeed;
          char.vy = Math.sin(angle) * initialSpeed;
        });
      }
      return;
    }

    const isPractice = this.characters.some((c) => c.id === "dummy");
    if (!this.isGameOver) {
      if (!isPractice) {
        dt = Math.min(dt, this.roundTimer);
        this.roundTimer -= dt;
        if (this.roundTimer <= 1e-9) this.roundTimer = 0;
      }
      this.combatTime += dt;
      this.respawnObjectivePlayers(dt);
    }

    // 사망 캐릭터 데스 애니메이션 타임 업데이트
    this.characters.forEach((char) => {
      if (char.isDead && char.deathAnimationTime > 0) {
        char.deathAnimationTime -= dt;
        if (char.deathAnimationTime < 0) {
          char.deathAnimationTime = 0;
        }
        // 사망 궤적 이펙트 파티클
        if (this.visualRandom() < 0.15) {
          this.createParticle(
            char.x + (this.visualRandom() - 0.5) * char.radius,
            char.y + (this.visualRandom() - 0.5) * char.radius,
            char.color,
            2,
            10,
          );
        }
      }
    });

    // 2. 캐릭터 상태 및 위치 업데이트
    for (let index = this.characters.length - 1; index >= 0; index--) {
      const fighter = this.characters[index];
      if (fighter.isDead && summonOwnerId(fighter) && fighter.deathAnimationTime <= 0) this.characters.splice(index, 1);
    }
    const aliveCharacters = this.characters.filter((c) => !c.isDead);
    for (const fighter of aliveCharacters) {
      fighter.previousX = fighter.x;
      fighter.previousY = fighter.y;
      fighter.stepTravel = 0;
    }
    // 분신(eunsu_clone)은 플레이어가 아니므로 승리 조건 판정에서 제외
    const aliveRealPlayers = aliveCharacters.filter(
      (c) => !summonOwnerId(c),
    );

    const isTeamGame = this.characters.some(
      (p) => p.teamId !== undefined && !summonOwnerId(p),
    );

    // 승리 조건 검사 (데스 애니메이션을 위해 2초 지연 적용)
    if (!this.isGameOver) {
      if (isTeamGame && (!this.isObjectiveTeamMode() || this.relicDeathmatchPhase)) {
        const redTeamAlive = aliveRealPlayers.some((p) => p.teamId === 1);
        const blueTeamAlive = aliveRealPlayers.some((p) => p.teamId === 2);

        if (!redTeamAlive || !blueTeamAlive) {
          this.endBattle();
          this.gameOverTimer = 2.0;

          if (redTeamAlive && !blueTeamAlive) {
            this.winnerCharacter =
              aliveRealPlayers.find((p) => p.teamId === 1) || null;
            this.onLogMessage?.(
              `🔴 [팀전 종료] 레드팀(RED)이 블루팀을 전멸시키고 승리하였습니다!`,
              "skill",
            );
          } else if (blueTeamAlive && !redTeamAlive) {
            this.winnerCharacter =
              aliveRealPlayers.find((p) => p.teamId === 2) || null;
            this.onLogMessage?.(
              `🔵 [팀전 종료] 블루팀(BLUE)이 레드팀을 전멸시키고 승리하였습니다!`,
              "skill",
            );
          } else {
            this.winnerCharacter = null;
            this.onLogMessage?.(
              `⚔️ [팀전 종료] 양 팀 동시 전멸로 무승부 처리되었습니다!`,
              "default",
            );
          }
        }
      } else if (!isTeamGame) {
        if (aliveRealPlayers.length <= 1) {
          this.endBattle();
          this.gameOverTimer = 2.0; // 2초간 슬로우 모션 및 데스 애니메이션 연출
          this.winnerCharacter = aliveRealPlayers[0] || null;

          if (!this.winnerCharacter) {
            this.onLogMessage?.(
              `⚔️ [전투 종료] 양측 동시 사망으로 인해 무승부(러브샷) 처리되었습니다!`,
              "default",
            );
          }
        }
      }
    } else {
      this.gameOverTimer -= dt;
      this.simulationSpeed = 0.3; // 슬로우 모션
      if (this.gameOverTimer <= 0) {
        this.finishMatch();
        return;
      }
    }

    this.updateTeamObjective(dt);

    const context = this.getBehaviorContext();
    const reverse = Math.round(this.combatTime / BATTLE_STEP) % 2 === 0;
    if (reverse) aliveCharacters.reverse();
    aliveCharacters.forEach((char) => {
      if (char.isDead) return;
      if (!this.isGameOver) advanceBattleItems(char, dt, this.onEquipmentActivated);
      // 2-A. 캐릭터 고유 업데이트 로직 실행 (지호의 코딩 틱, 도윤의 덩크 틱 등)
      if (!this.isGameOver) char.onUpdate?.(char, dt, context);
      if (char.isDead) return;
      this.updateKnockbackInertia(char, dt);
      if (this.groundDuel && !this.isGameOver) this.approachAfterQuietFlight(char, context);

      if (char.isConfused) {
        char.confusedTimeLeft = (char.confusedTimeLeft ?? 0) - dt;
        char.confusionRerollTimer = (char.confusionRerollTimer ?? 0) - dt;
        if (char.confusedTimeLeft <= 0) {
          char.isConfused = false;
          char.confusedTimeLeft = 0;
        } else if (char.confusionRerollTimer <= 0) {
          const angle = this.combatRandom() * Math.PI * 2;
          const speed = 3.5 * char.speed;
          char.vx = Math.cos(angle) * speed;
          char.vy = Math.sin(angle) * speed;
          char.confusionRerollTimer = char.confusionRerollInterval ?? 0;
        }
      }

      if (char.isCharmed && (char.charmTimeLeft ?? 0) > 0) {
        char.charmTimeLeft = Math.max(0, (char.charmTimeLeft ?? 0) - dt);
        if (char.charmTimeLeft <= 0) {
          char.isCharmed = false;
          char.charmedById = undefined;
        }
      }

      // 2-C. 기절 지속 시간 차감 및 속도 복원 (신규 캐릭터 포함 공통 엔진화)
      if (char.isStunned && (char.stunHeldBy || char.stunTimeLeft > 0)) {
        char.stunTimeLeft = Math.max(0, char.stunTimeLeft - dt);
        // 기절은 공격만 막는 상태가 아니라 완전한 이동 정지다.
        // 캐릭터 고유 업데이트가 속도를 다시 넣어도 공통 엔진에서 매 프레임 제거한다.
        char.vx = 0;
        char.vy = 0;
        if (!char.stunHeldBy && char.stunTimeLeft === 0) {
          char.isStunned = false;
          char.stunTimeLeft = 0;

          // 기절 해제 즉시 속도 복구 및 비행 시작
          const randomAngle = this.combatRandom() * Math.PI * 2;
          const baseSpeed = 3.5 * char.speed;
          char.vx = Math.cos(randomAngle) * baseSpeed;
          char.vy = Math.sin(randomAngle) * baseSpeed;

          this.floatingTexts.push({
            x: char.x,
            y: char.y - 45,
            text: "🧼 기절 해제!",
            color: "#00ffcc",
            life: 1.2,
          });
          this.log(
            `🧼 [기절 해제] ${char.name}의 기절이 만료되어 비행을 재개합니다.`,
          );
        }
      }

      // 구속·타이핑 중에는 이동과 공격을 건너뛴다.
      if (char.stunHeldBy || (char.restrainedBy && !char.restrainedBy.isDead)) {
        char.vx = 0;
        char.vy = 0;
        return;
      }
      if (char.isTyping) {
        return; // 코딩 정지 중에는 이동/공격 불가
      }

      recoverFlightSpeed(char, dt);

      // 게임 종료 연출 중에는 공격 및 게이지 획득 중단
      if (this.isGameOver) return;
      // Cooldowns
      if (char.baseAttackCooldown > 0) {
        char.baseAttackCooldown -= dt;
      }

      // 스킬 게이지 충전 및 100% 도달 시 즉시 발동 검사
      const ccBlocksSkill = (char.isStunned || char.isConfused) && !char.canUseSkillWhileCc;
      if (!char.skillActive && !ccBlocksSkill) {
        if (char.skillGauge < 100) {
          const rateMultiplier =
            char.cooldownMultiplier !== undefined
              ? 1.0 / char.cooldownMultiplier
              : 1.0;
          char.skillGauge += char.skillChargeRate * rateMultiplier * dt * itemChargeMultiplier(char);
        }
        if (char.skillGauge >= 100) {
          char.skillGauge = 100;
          if (char.canStartSkill?.(char, context) !== false) this.triggerSkill(char);
        }
      }
      if (char.isDead || this.isGameOver) return;

      // 기본 공격 사거리 내 적 감지 및 자동 공격 (기절 중에는 공격 불가)
      if (char.baseAttackCooldown <= 0 && !char.isStunned && !char.isConfused && !char.airborneHeight && char.canBasicAttack?.(char) !== false) {
        let closestEnemy: CharacterState | null = null;
        let minDist = Infinity;

        aliveCharacters.forEach((enemy) => {
          if (!isEnemy(char, enemy) || (enemy.airborneHeight && !char.replaceBasicAttack) || enemy.isTargetable?.(enemy) === false) return;
          if (char.isCharmed && char.charmedById === enemy.id) return;

          const dist = Math.hypot(enemy.x - char.x, enemy.y - char.y);
          if (dist < minDist || (dist === minDist && closestEnemy && enemy.id < closestEnemy.id)) {
            minDist = dist;
            closestEnemy = enemy;
          }
        });

        if (
          closestEnemy &&
          minDist <=
            scaleSkillDistance(char, char.getBasicAttackRange?.(char) ?? char.baseAttackRange) + (closestEnemy as CharacterState).radius
        ) {
          this.performBasicAttack(char, closestEnemy);
        }
      }
    });

    const movementSources = aliveCharacters.filter((char) => !char.isDead && char.getMovementMultiplier);
    const movement = new Map<CharacterState, number>();
    for (const char of aliveCharacters) {
      if (char.isDead) continue;
      movement.set(char, movementSources.reduce(
        (multiplier, source) => multiplier * (source.getMovementMultiplier?.(source, char) ?? 1),
        (char.relicSpeedMultiplier ?? 1) * itemMovementMultiplier(char),
      ));
    }
    const movementScale = (char: CharacterState) => isPositionLocked(char) ? 0 : (movement.get(char) ?? 0);
    let subdivisions = 1;
    for (const fighter of movement.keys()) {
      const travel = Math.hypot(fighter.vx, fighter.vy) * dt * 60 * movementScale(fighter);
      subdivisions = Math.max(subdivisions, Math.ceil(travel / Math.max(1, fighter.radius * 0.5)));
    }
    subdivisions = Math.min(32, subdivisions);
    const stepScale = dt * 60 / subdivisions;
    const bounced = new Set<CharacterState>();
    for (let step = 0; step < subdivisions; step++) {
      for (const char of movement.keys()) {
        const multiplier = movementScale(char);
        if (char.isDead || multiplier <= 0) continue;
        const dx = char.vx * stepScale * multiplier;
        const dy = char.vy * stepScale * multiplier;
        char.x += dx;
        char.y += dy;
        char.stepTravel = (char.stepTravel ?? 0) + Math.hypot(dx, dy);
        if (checkWallCollision(char, this.canvas.width, this.canvas.height, 1, false, this.combatRandom) &&
            !this.isGameOver && !bounced.has(char)) {
          bounced.add(char);
          this.observe?.({ type: "wall", fighter: char });
          char.onWallCollision?.(char, context);
          if (this.groundDuel && this.wideDuel) this.approachAfterQuietFlight(char, context, true);
          onEquipmentWall(char, this.onEquipmentActivated);
        }
      }
      // 3. 캐릭터 간 물리 충돌 계산
      for (let i = 0; i < aliveCharacters.length; i++) {
        for (let j = i + 1; j < aliveCharacters.length; j++) {
          const c1 = aliveCharacters[i];
          const c2 = aliveCharacters[j];

          if (c1.airborneHeight || c2.airborneHeight) continue;
          const collided = resolveCollision(c1, c2, 1, false, this.combatRandom, this.canvas, movementScale(c1), movementScale(c2));
          if (collided) {
            this.observe?.({ type: "contact", first: c1, second: c2 });
            const midX = (c1.x + c2.x) / 2;
            const midY = (c1.y + c2.y) / 2;
            this.createExplosion(midX, midY, "#ffffff", 5);

            // 충돌 시 양측 스킬 게이지 충전 보너스 (+5)
            if (
              !this.isGameOver && isEnemy(c1, c2) && !c1.skillActive && c1.skillChargeFromCombat !== false &&
              (!c1.isStunned || c1.canUseSkillWhileCc) &&
              !c1.isTyping && !c1.restrainedBy && !c1.stunHeldBy
            ) {
              const mult =
                c1.cooldownMultiplier !== undefined
                  ? 1.0 / c1.cooldownMultiplier
                  : 1.0;
              c1.skillGauge = Math.min(100, c1.skillGauge + 5 * mult);
            }
            if (
              !this.isGameOver && isEnemy(c2, c1) && !c2.skillActive && c2.skillChargeFromCombat !== false &&
              (!c2.isStunned || c2.canUseSkillWhileCc) &&
              !c2.isTyping && !c2.restrainedBy && !c2.stunHeldBy
            ) {
              const mult =
                c2.cooldownMultiplier !== undefined
                  ? 1.0 / c2.cooldownMultiplier
                  : 1.0;
              c2.skillGauge = Math.min(100, c2.skillGauge + 5 * mult);
            }

            if (!this.isGameOver && isEnemy(c1, c2) && isEnemy(c2, c1)) {
              if (!summonOwnerId(c1) && !summonOwnerId(c2)) this.lastBodyContact = this.combatTime;
              onEquipmentContact(c1, this.onEquipmentActivated);
              onEquipmentContact(c2, this.onEquipmentActivated);
              c1.onBodyImpact?.(c1, c2, collided, context);
              if (!c1.isDead && !c2.isDead && c2.onBodyImpact) {
                c2.onBodyImpact(c2, c1, { ...collided, normalX: -collided.normalX, normalY: -collided.normalY }, context);
              }
            }
            // 캐릭터 고유 충돌 효과 위임
            if (!this.isGameOver && isEnemy(c1, c2) && !c1.isDead) c1.onCollisionWithTarget?.(c1, c2, context);
            if (!this.isGameOver && isEnemy(c2, c1) && !c2.isDead) c2.onCollisionWithTarget?.(c2, c1, context);
          }
        }
      }

    }

    aliveCharacters.forEach((char) => {
      if (!char.isDead && !this.isGameOver) char.onAfterPhysics?.(char, context);
      if (!char.isDead) keepBodyInsideArena(char, this.canvas);
    });

    // 4. 파티클 업데이트
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt * 60;
      p.y += p.vy * dt * 60;
      p.life -= dt * 60;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
      }
    }

    for (let index = this.damageImpacts.length - 1; index >= 0; index--) {
      this.damageImpacts[index].life -= dt;
      if (this.damageImpacts[index].life <= 0) this.damageImpacts.splice(index, 1);
    }

    // 전투 알림 텍스트 업데이트
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.y -= 1.2 * dt * 60;
      ft.life -= dt * 1.5;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
      }
    }

    if (!this.isGameOver && this.roundTimer === 0) {
      this.finishByRemainingHp(isTeamGame);
      return;
    }
  }

  private approachAfterQuietFlight(fighter: CharacterState, context: CharacterBehaviorContext, onWall = false) {
    const rule = DUEL_APPROACH;
    if (fighter.baseAttackRange <= 0 || fighter.baseAttackRange > rule.maxMeleeRange ||
        fighter.skillActive || fighter.airborneHeight || fighter.knockbackInertiaLeft || isInterrupted(fighter) || summonOwnerId(fighter) ||
        this.combatTime - this.lastBodyContact < rule.afterInactivity ||
        this.combatTime < (this.lastApproach.get(fighter.id) ?? 0)) return;
    const target = findEnemy(fighter, context, this.wideDuel ? rule.wideReach : rule.standardReach);
    if (!target || summonOwnerId(target) || distance(fighter, target) < rule.minDistance) return;
    aim(fighter, target, onWall ? rule.bounceTurn : rule.turn);
    this.lastApproach.set(fighter.id, this.combatTime + rule.interval);
  }

  private finishByRemainingHp(isTeamGame: boolean) {
    const survivors = this.characters.filter(isLivingPlayer).sort((a, b) => b.hp - a.hp);
    let message: string;
    if (isTeamGame) {
      const { 1: redHp, 2: blueHp } = getRemainingTeamHp(this.characters);
      const winningTeam = redHp > blueHp ? 1 : 2;
      this.winnerCharacter = redHp === blueHp ? null : survivors.find((char) => char.teamId === winningTeam) ?? null;
      const result = this.winnerCharacter ? (winningTeam === 1 ? "레드팀 승리" : "블루팀 승리") : "무승부";
      message = `레드팀 ${formatCombatNumber(redHp)} HP · 블루팀 ${formatCombatNumber(blueHp)} HP · ${result}`;
    } else {
      const [leader, runnerUp] = survivors;
      this.winnerCharacter = leader && leader.hp !== runnerUp?.hp ? leader : null;
      message = this.winnerCharacter
        ? `${this.winnerCharacter.name} 승리 · 남은 체력 ${formatCombatNumber(this.winnerCharacter.hp)} HP`
        : "무승부";
    }
    this.endBattle();
    this.onLogMessage?.(`⏱️ [시간초과] ${message}`, this.winnerCharacter ? "skill" : "default");
    this.finishMatch(true);
  }

  private finishMatch(endedByTimeLimit = false) {
    this.stop();

    const realChars = this.characters.filter(
      (c) => !summonOwnerId(c) && c.id !== "dummy",
    );

    // 결과 계산은 렌더링·루프와 분리된 순수 모듈에서 수행한다.
    const { mvp: mvpChar } = finalizeMatchResults(realChars, this.eliminationOrder);

    // 전투력 분석 리포트 출력 (순위, MVP, 가한 대미지, 킬수 등)
    this.log(`\n🏆🏆🏆 [전투 종료 결산 리포트] 🏆🏆🏆`);
    if (mvpChar) {
      this.log(
        `🎖️ MATCH MVP: ${mvpChar.name} (MVP 점수: ${Math.round(mvpChar.mvpScore)})`,
      );
    }
    if (this.winnerCharacter) {
      this.log(`👑 최종 우승자: ${this.winnerCharacter.name}`);
    } else {
      this.log("🤝 무승부");
    }
    this.log(`-----------------------------------------`);
    this.log(`📊 캐릭터별 최종 순위 및 통계 (전투력 분석):`);
    const stats = realChars
      .map((c) => ({
        순위: `${c.rank}위`,
        이름: c.name,
        상태: c.isDead ? "💀 탈락" : "👑 생존",
        처치수: `${c.kills}킬`,
        "가한 대미지": formatCombatNumber(c.totalDamageDealt ?? 0),
        "피격 대미지": formatCombatNumber(c.totalDamageTaken ?? 0),
        "최대 체력": c.maxHp,
        "MVP 점수": Math.round(c.mvpScore),
        "MVP 여부": c.isMvp ? "🎖️ MVP" : "",
      }))
      .sort((a, b) => parseInt(a.순위) - parseInt(b.순위));
    if (!this.headless) console.table(stats);
    this.log(`=========================================\n`);

    this.onUpdateHUD(this.characters, this.combatTime);
    this.onGameEnd(this.winnerCharacter, this.characters, endedByTimeLimit);
  }

  /**
   * 기본 공격 수행
   */
  private performBasicAttack(attacker: CharacterState, target: CharacterState) {
    this.observe?.({ type: "attack", fighter: attacker });
    attacker.baseAttackCooldown = getItemAttackInterval(attacker);
    const context = this.getBehaviorContext();
    if (attacker.replaceBasicAttack) {
      attacker.replaceBasicAttack(attacker, target, context);
    } else {
      const { damage, critical } = rollBasicAttack(getBasicAttackStats(attacker), this.combatRandom);
      const event: DamageEvent | undefined = critical ? { kind: DEFAULT_BASIC_DAMAGE_KIND, text: "✦ 기본 공격 치명타", critical: true } : undefined;
      const didDamage = this.dealHpDamage(attacker, target, damage, event) > 0;
      attacker.onBasicAttack?.(attacker, target, context, didDamage);
      if (didDamage) this.renderBasicAttackImpact(attacker, target);
    }

    if (!attacker.skillActive && attacker.skillChargeFromCombat !== false) {
      attacker.skillGauge = Math.min(100, attacker.skillGauge + 10);
    }
  }

  private renderBasicAttackImpact(attacker: CharacterState, target: CharacterState) {
    if ((this.headless || this.reducedEffects) && !this.recordingDuel) return;
    const midX = (attacker.x + target.x) / 2;
    const midY = (attacker.y + target.y) / 2;
    this.createExplosion(midX, midY, attacker.color, 6);

    const angle = Math.atan2(target.y - attacker.y, target.x - attacker.x);
    for (let i = 0; i < 8; i++) {
      const speed = 1.5 + this.visualRandom() * 2;
      const scatterAngle = angle + (this.visualRandom() - 0.5) * 0.8;
      this.particles.push({
        x: midX,
        y: midY,
        vx: Math.cos(scatterAngle) * speed,
        vy: Math.sin(scatterAngle) * speed,
        color: attacker.color,
        size: 3 + this.visualRandom() * 3,
        life: 15 + this.visualRandom() * 15,
        maxLife: 30,
      });
    }

  }

  /**
   * 데미지 일괄 계산 및 적용
   */
  private dealHpDamage(
    attacker: CharacterState,
    target: CharacterState,
    amount: number,
    event: DamageEvent = { kind: DEFAULT_BASIC_DAMAGE_KIND },
  ) {
    if (this.isGameOver || target.isDead || !Number.isFinite(amount) || amount <= 0) return 0;
    const { kind, text: customText, fromSkill = false, knockback: appliesKnockback = true } = event;

    if (attacker !== target && !isEnemy(attacker, target)) return 0;

    let finalDamage = amount;

    // 설정된 피해 배율 적용
    if (attacker && attacker.damageMultiplier !== undefined) {
      finalDamage *= attacker.damageMultiplier;
    }

    const context = this.getBehaviorContext();

    // 1. Invoke outgoing damage modifier hook (e.g. Jiho's 2.2x damage buff)
    if (attacker.onDealDamage) {
      finalDamage = attacker.onDealDamage(
        attacker,
        target,
        finalDamage,
        context,
        event,
      );
    }

    const itemDamage = attacker !== target && finalDamage > 0 && isItemDamage(kind);
    const equipment = itemDamage ? prepareItemDamage(attacker, target, kind, fromSkill, finalDamage) : undefined;
    if (equipment) finalDamage = equipment.damage;

    const attemptedDamage = finalDamage;
    // Apply the defender's matchup once, before shields and damage reactions.
    const matchupPercent = attacker === target ? 100 : getDamageTakenPercent(target.damageTakenPercent, kind);
    if (matchupPercent !== 100) finalDamage = Math.round(finalDamage * matchupPercent) / 100;
    let equipmentDefense = 0;
    if (itemDamage && finalDamage > 1) {
      const defense = getDefense(target);
      if (defense > 0) {
        const defended = Math.max(1, finalDamage - defense);
        equipmentDefense = Math.max(1, finalDamage - (target.defense ?? 0)) - defended;
        finalDamage = defended;
      }
    }

    // 2. Invoke the incoming damage protection and passive hook.
    if (target.onTakeDamage) {
      const result = target.onTakeDamage(
        target,
        attacker,
        finalDamage,
        context,
        event,
      );
      finalDamage = result.finalDamage;
      if (result.blocked) {
        this.observe?.({ type: "damage", source: attacker, target, attempted: attemptedDamage, applied: 0, fromSkill, event });
        return 0;
      }
    }

    if (itemDamage && finalDamage > 0) finalDamage = applyEquipmentShield(target, finalDamage, this.onEquipmentActivated);

    // 가한 피해량/받은 피해량 누적 (즉사 대미지 등으로 인한 전적 인플레이션 방지를 위해 대상의 남은 체력 한도로 제한)
    const statDamage = Math.min(finalDamage, Math.max(0, target.hp));
    recordItemDamage(equipment, equipmentDefense, matchupPercent / 100, statDamage);
    this.observe?.({ type: "damage", source: attacker, target, attempted: attemptedDamage, applied: statDamage, fromSkill, event });

    const ownerId = summonOwnerId(attacker);
    const dmgAttacker = ownerId ? this.characters.find((char) => char.id === ownerId) ?? attacker : attacker;
    if (dmgAttacker && dmgAttacker.totalDamageDealt !== undefined) {
      dmgAttacker.totalDamageDealt += statDamage;
    }
    if (kind === "reflection") {
      attacker.reflectedDamage = (attacker.reflectedDamage ?? 0) + statDamage;
    }
    if (target && target.totalDamageTaken !== undefined) {
      target.totalDamageTaken += statDamage;
    }

    const previousHp = target.hp;
    target.hp -= finalDamage;
    if (target.hp > 1e-8) onEquipmentHurt(target, statDamage, itemDamage, this.onEquipmentActivated, previousHp);
    if (!this.headless || this.recordingDuel || this.onLogMessage) {
      const shownDamage = formatCombatNumber(finalDamage);
      const shownHp = formatCombatNumber(Math.max(0, target.hp));
      const matchupText = matchupPercent === 100 ? "" : ` · 상성 ${matchupPercent}%`;

      // 상세 전투 로그 콘솔 출력
      if (customText) {
        this.log(
          `🔥 [스킬 피해] ${attacker.name} ➡️ ${target.name} | 피해량: ${shownDamage} (${customText}) | 대상 HP: ${shownHp}/${target.maxHp}`,
        );
      } else {
        this.log(
          `⚔️ [기본 공격] ${attacker.name} ➡️ ${target.name} | 피해량: ${shownDamage} | 대상 HP: ${shownHp}/${target.maxHp}`,
        );
      }
      this.onLogMessage?.(
        `⚔️ [${customText || "기본공격"}] ${attacker.name} ➡️ ${target.name} | ${shownDamage} 피해${matchupText} (HP: ${shownHp}/${target.maxHp})`,
        "damage",
      );
    }

    if (statDamage > 0 && (!this.headless || this.recordingDuel)) {
      this.damageImpacts.push({
        x: target.x,
        y: target.y - (target.airborneHeight ?? 0),
        radius: target.radius,
        angle: Math.atan2(target.y - attacker.y, target.x - attacker.x),
        strength: Math.min(1, statDamage / target.maxHp * 4),
        life: DAMAGE_IMPACT_SECONDS,
        kind: kind === "attrition" ? "attrition" : event.critical ? "critical" : fromSkill ? "skill" : "hit",
      });
    }

    if (appliesKnockback && statDamage > 0 && !isPositionLocked(target)) {
      const angle = Math.atan2(target.y - attacker.y, target.x - attacker.x);
      const force = 1.5 * (itemDamage ? itemKnockbackMultiplier(target) : 1) / getBaseCharacterPhysics(target).mass;
      target.vx += Math.cos(angle) * force;
      target.vy += Math.sin(angle) * force;
      limitMinSpeed(target);
    }

    if (target.hp <= 1e-8) this.finishDefeat(target, attacker, context, dmgAttacker);
    else if (statDamage > 0) target.onHealthDamage?.(target, context, attacker, statDamage, event);
    return statDamage;
  }

  private finishDefeat(target: CharacterState, attacker: CharacterState, context: CharacterBehaviorContext, creditedAttacker = attacker) {
    target.hp = 0;
    target.isDead = true;
    clearEquipmentOnDeath(target);
    target.restrainedBy = target.stunHeldBy = undefined;
    target.isStunned = target.isConfused = target.isCharmed = target.isTyping = target.skillActive = false;
    target.stunTimeLeft = target.confusedTimeLeft = target.charmTimeLeft = 0;
    target.charmedById = undefined;
    target.airborneHeight = undefined;
    if (this.teamGameType === "relic") this.dropRelics(target);
    target.opacity = 0.8;
    if (
      this.isObjectiveTeamMode() &&
      target.teamId !== undefined &&
      !summonOwnerId(target)
    ) {
      (
        target as CharacterState & { respawnTimeLeft?: number }
      ).respawnTimeLeft = this.objectiveRespawnTime;
    }
    target.deathAnimationTime = 1.5; // 1.5초 데스 애니메이션 타이머

    this.eliminationCount++;
    const totalRealCount = this.characters.filter(
      (c) => !summonOwnerId(c) && c.id !== "dummy",
    ).length;

    // 실물 캐릭터인 경우 탈락 순서 및 처치 기록 누적
    if (!summonOwnerId(target) && target.id !== "dummy") {
      if (!this.eliminationOrder.includes(target.id)) {
        this.eliminationOrder.push(target.id);
      }

      if (attacker && attacker.id !== target.id) {
        creditedAttacker.kills += 1;
      }
    }

    const currentRank = totalRealCount - this.eliminationOrder.length + 1;

    this.log(
      `💀 [탈락] #${currentRank}위 탈락: ${target.name} | 처치자: ${attacker.name} (탈락 누적: ${this.eliminationCount}/${this.characters.length})`,
    );
    this.onLogMessage?.(
      `💀 [탈락] #${currentRank}위: ${target.name} (처치자: ${attacker.name})`,
      "death",
    );

    if (attacker && attacker.id !== target.id) {
      if (!summonOwnerId(target)) this.onCharacterDeath?.(rosterId(target), rosterId(creditedAttacker), totalRealCount);
    }

    // Trigger the character-specific death hook.
    target.onDeath?.(target, attacker, context);
    for (const fighter of this.characters) if (fighter.restrainedBy === target) fighter.restrainedBy = undefined;

    this.createExplosion(target.x, target.y, "#ffffff", 40);
    this.createExplosion(target.x, target.y, target.color, 30);
    this.floatingTexts.push({
      x: target.x,
      y: target.y - 10,
      text: "ELIMINATED",
      color: "#ff0000",
      life: 1.5,
    });
  }

  /**
   * 고유 스킬 발동
   */
  private triggerSkill(char: CharacterState, contactTarget?: CharacterState) {
    if (this.isGameOver || char.isDead || char.skillActive) return;
    this.observe?.({ type: "skill", fighter: char });
    char.skillGauge = 0;
    char.skillActive = true;
    this.log(
      `✨ [스킬 발동] ${char.name} -> 스킬 [${char.skillName}] 활성화!`,
    );

    this.floatingTexts.push({
      x: char.x,
      y: char.y - 45,
      text: `✨ ${char.skillName}!`,
      color: "#ffd700",
      life: 1.5,
    });

    this.createExplosion(char.x, char.y, char.color, 15);
    this.onLogMessage?.(
      `✨ [스킬 발동] ${char.name} ➡️ [${char.skillName}] 시전!`,
      "skill",
    );

    // 행동 전용 훅 위임 호출
    const context = this.getBehaviorContext();
    char.onSkillTrigger?.(char, context, contactTarget);
  }

  /* ==================== 이펙트 도우미 메서드 ==================== */
  private createParticle(
    x: number,
    y: number,
    color: string,
    size: number = 4,
    life: number = 20,
  ) {
    if ((this.headless || this.reducedEffects) && !this.recordingDuel) return;
    this.particles.push({
      x,
      y,
      vx: (this.visualRandom() - 0.5) * 2,
      vy: (this.visualRandom() - 0.5) * 2,
      color,
      size,
      life,
      maxLife: life,
    });
  }

  private createExplosion(
    x: number,
    y: number,
    color: string,
    count: number = 10,
  ) {
    if ((this.headless || this.reducedEffects) && !this.recordingDuel) return;
    for (let i = 0; i < count; i++) {
      const angle = this.visualRandom() * Math.PI * 2;
      const speed = 1.0 + this.visualRandom() * 4;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color,
        size: 2 + this.visualRandom() * 4,
        life: 15 + this.visualRandom() * 20,
        maxLife: 35,
      });
    }
  }

  private renderArenaTimers() {
    if (!this.arenaTimers) return;
    const { container, panel, round } = this.arenaTimers;
    const visible = this.isPrepared && !this.isGameOver && !this.characters.some((char) => char.id === "dummy");
    panel.hidden = !visible;
    if (!visible) return;

    const roundText = `${Math.ceil(this.roundTimer)}s`;
    if (round.value.textContent !== roundText) round.value.textContent = roundText;
    round.card.classList.toggle("arena-timer-warning", this.roundTimer <= ROUND_WARNING_SECONDS);

    if (!panel.isConnected) container.append(panel);
  }

  private render() {
    this.renderArenaTimers();
    const visuals = { time: this.combatTime, reducedMotion: this.reducedEffects };
    this.ctx.save();

    // Screen shake, screen darkening, subtitles are now handled via onRenderOverlay hooks on characters.

    this.ctx.fillStyle = "#06060c";
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.characters.forEach((char) => {
      char.onRenderBackground?.(char, this.ctx, this.canvas.width, this.canvas.height, visuals);
    });

    this.ctx.strokeStyle = "rgba(255, 255, 255, 0.02)";
    this.ctx.lineWidth = 1;
    const gridSize = 40;
    for (let x = 0; x < this.canvas.width; x += gridSize) {
      this.ctx.beginPath();
      this.ctx.moveTo(x, 0);
      this.ctx.lineTo(x, this.canvas.height);
      this.ctx.stroke();
    }
    for (let y = 0; y < this.canvas.height; y += gridSize) {
      this.ctx.beginPath();
      this.ctx.moveTo(0, y);
      this.ctx.lineTo(this.canvas.width, y);
      this.ctx.stroke();
    }

    this.ctx.strokeStyle = "rgba(127, 0, 255, 0.2)";
    this.ctx.lineWidth = 6;
    this.ctx.strokeRect(0, 0, this.canvas.width, this.canvas.height);

    if (this.teamGameType === "control") {
      const { x: centerX, y: centerY } = this.controlPoint;
      this.ctx.save();
      this.ctx.fillStyle = "rgba(255, 215, 0, 0.12)";
      this.ctx.strokeStyle = "#ffd700";
      this.ctx.lineWidth = 4;
      this.ctx.setLineDash([10, 8]);
      this.ctx.lineDashOffset = -performance.now() / 35;
      this.ctx.beginPath();
      this.ctx.arc(centerX, centerY, this.controlRadius, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.stroke();
      this.ctx.setLineDash([]);
      const clockAngle =
        -Math.PI / 2 + (performance.now() / 1000) * (Math.PI / 3);
      this.ctx.strokeStyle = "rgba(255, 215, 0, 0.72)";
      this.ctx.lineWidth = 3;
      this.ctx.beginPath();
      this.ctx.moveTo(centerX, centerY);
      this.ctx.lineTo(
        centerX + Math.cos(clockAngle) * (this.controlRadius - 24),
        centerY + Math.sin(clockAngle) * (this.controlRadius - 24),
      );
      this.ctx.stroke();
      this.ctx.beginPath();
      this.ctx.arc(centerX, centerY, 9, 0, Math.PI * 2);
      this.ctx.fillStyle = "#ffd700";
      this.ctx.fill();
      this.ctx.fillStyle = "#ffd700";
      this.ctx.font = "bold 18px Orbit";
      this.ctx.textAlign = "center";
      this.ctx.fillText("CAPTURE", centerX, centerY + 40);
      this.ctx.restore();
    }
    if (this.teamGameType === "relic") {
      this.ctx.save();
      const portals = [
        { x: this.canvas.width * 0.25, y: this.canvas.height * 0.3 },
        { x: this.canvas.width * 0.5, y: this.canvas.height * 0.68 },
        { x: this.canvas.width * 0.75, y: this.canvas.height * 0.3 },
      ];
      portals.forEach((portal) => {
        this.ctx.strokeStyle = "rgba(192,132,252,0.65)";
        this.ctx.lineWidth = 4;
        this.ctx.beginPath();
        this.ctx.arc(portal.x, portal.y, 28 + Math.sin(performance.now() / 260) * 4, 0, Math.PI * 2);
        this.ctx.stroke();
        this.ctx.fillStyle = "rgba(139,92,246,0.14)";
        this.ctx.fill();
      });
      this.relicGems.forEach((gem) => {
        this.ctx.fillStyle = "#d8b4fe";
        this.ctx.shadowBlur = 14;
        this.ctx.shadowColor = "#a855f7";
        this.ctx.beginPath();
        this.ctx.arc(gem.x, gem.y, RELIC_RADIUS, 0, Math.PI * 2);
        this.ctx.fill();
      });
      this.ctx.shadowBlur = 0;
      this.ctx.restore();
    }

    // 2. 캐릭터 렌더링
    const drawOrder = [...this.characters].sort((a, b) => Number(Boolean(a.airborneHeight)) - Number(Boolean(b.airborneHeight)));
    drawOrder.forEach((char) => {
      // 2-A. 사망 캐릭터 렌더링 (회전, 수축, 서서히 사라짐 연출)
      if (char.isDead) {
        const animTime = char.deathAnimationTime;
        if (animTime > 0) {
          this.ctx.save();
          const progress = animTime / 1.5; // 1.0 -> 0.0
          this.ctx.globalAlpha = progress * 0.8;

          this.ctx.translate(char.x, char.y);
          if (!this.reducedEffects) this.ctx.rotate((1.0 - progress) * Math.PI * 4); // 4바퀴 회전

          const radius = char.radius * progress;

          this.ctx.beginPath();
          this.ctx.arc(0, 0, radius, 0, Math.PI * 2);
          this.ctx.fillStyle = "#121225";
          this.ctx.fill();

          const imgObj = char.image
            ? this.preloadedImages.get(char.image)
            : null;
          if (imgObj?.naturalWidth) {
            this.ctx.save();
            this.ctx.beginPath();
            this.ctx.arc(0, 0, radius, 0, Math.PI * 2);
            this.ctx.clip();
            this.ctx.drawImage(
              imgObj,
              -radius,
              -radius,
              radius * 2,
              radius * 2,
            );
            this.ctx.restore();
          } else {
            this.ctx.fillStyle = "#ffffff";
            this.ctx.font = `bold ${Math.max(6, radius * 0.45)}px "Orbit", sans-serif`;
            this.ctx.textAlign = "center";
            this.ctx.textBaseline = "middle";
            this.ctx.fillText(char.name, 0, 0);
          }

          this.ctx.strokeStyle = "#ff3366";
          this.ctx.lineWidth = 3;
          this.ctx.beginPath();
          this.ctx.arc(0, 0, radius, 0, Math.PI * 2);
          this.ctx.stroke();

          this.ctx.restore();
        } else {
          // 정적 그레이 처리
          this.ctx.save();
          this.ctx.globalAlpha = 0.2;
          this.ctx.fillStyle = "#333333";
          this.ctx.beginPath();
          this.ctx.arc(char.x, char.y, char.radius, 0, Math.PI * 2);
          this.ctx.fill();

          this.ctx.fillStyle = "#888888";
          this.ctx.font = `bold ${char.radius * 0.45}px "Orbit", sans-serif`;
          this.ctx.textAlign = "center";
          this.ctx.textBaseline = "middle";
          this.ctx.fillText(char.name, char.x, char.y);

          this.ctx.strokeStyle = "#ff3366";
          this.ctx.lineWidth = 2.5;
          this.ctx.beginPath();
          this.ctx.moveTo(char.x - char.radius * 0.7, char.y);
          this.ctx.lineTo(char.x + char.radius * 0.7, char.y);
          this.ctx.stroke();

          this.ctx.restore();
        }
        return;
      }

      this.ctx.save();
      if (char.airborneHeight) this.ctx.translate(0, -char.airborneHeight);

      // Invoke character-specific pre-render adjustments (e.g. Su alpha, Jiho aura glow)
      char.onPreRender?.(char, this.ctx);

      // 스케일 반영된 반경
      const currentRadius = char.radius * char.scaleMultiplier;

      // 원형 클리핑 영역 및 배경
      this.ctx.save();
      this.ctx.beginPath();
      this.ctx.arc(char.x, char.y, currentRadius, 0, Math.PI * 2);
      this.ctx.closePath();

      this.ctx.fillStyle = "#121225";
      this.ctx.fill();

      // 원형 내부 이미지 또는 텍스트 렌더링
      const imgObj = char.image ? this.preloadedImages.get(char.image) : null;
      if (imgObj?.naturalWidth) {
        this.ctx.clip(); // 둥근 구체 내부로 마스킹 클리핑
        this.ctx.drawImage(
          imgObj,
          char.x - currentRadius,
          char.y - currentRadius,
          currentRadius * 2,
          currentRadius * 2,
        );
      } else {
        // 이미지가 없으므로 centered name text fallback 드로잉
        this.ctx.fillStyle = "#ffffff";
        this.ctx.font = `bold ${Math.max(10, currentRadius * 0.45)}px "Orbit", sans-serif`;
        this.ctx.textAlign = "center";
        this.ctx.textBaseline = "middle";
        this.ctx.fillText(char.name, char.x, char.y);
      }
      this.ctx.restore(); // 클리핑 해제

      // 캐릭터 테두리 빛 효과 선 (팀전일 경우 전용 테두리 링 및 글로우 적용)
      this.ctx.save();

      let strokeColor = char.color;
      let strokeWidth = 3;
      let shadowB = char.skillActive ? 25 : 10;
      let shadowC = char.skillActive ? char.color : "rgba(0,0,0,0.5)";

      if (char.teamId !== undefined) {
        strokeColor = char.teamId === 1 ? "#ff3b30" : "#007aff"; // 1: 레드팀, 2: 블루팀
        strokeWidth = 4.5;
        shadowB = 15;
        shadowC = strokeColor;
      }

      this.ctx.strokeStyle = strokeColor;
      this.ctx.lineWidth = strokeWidth;
      this.ctx.shadowBlur = shadowB;
      this.ctx.shadowColor = shadowC;

      this.ctx.beginPath();
      this.ctx.arc(char.x, char.y, currentRadius, 0, Math.PI * 2);
      this.ctx.stroke();
      this.ctx.restore();

      // 캐릭터 고유 렌더링 확장 훅 위임 (코딩진행바, 기절별 등)
      char.onRenderExtra?.(char, this.ctx, currentRadius, visuals);

      // 2-B. 팀전 소속 머리 위 텍스트 라벨 렌더링
      if (!char.isDead) {
        this.ctx.save();
        this.ctx.shadowBlur = 6;
        this.ctx.textAlign = "center";
        this.ctx.textBaseline = "bottom";

        let labelText = "";
        let labelColor = "#ffffff";

        if (char.teamId === 1) {
          labelText = "🔴 RED";
          labelColor = "#ff3b30";
        } else if (char.teamId === 2) {
          labelText = "🔵 BLUE";
          labelColor = "#007aff";
        }

        if (labelText) {
          this.ctx.fillStyle = labelColor;
          this.ctx.shadowColor = labelColor;
          this.ctx.font = `bold ${Math.max(10, currentRadius * 0.32)}px "Orbit", sans-serif`;
          this.ctx.fillText(labelText, char.x, char.y - currentRadius - 8);
        }
        this.ctx.restore();
      }

      if ((char.relicGems ?? 0) > 0) {
        this.ctx.save();
        const slowPercent = Math.round((1 - (char.relicSpeedMultiplier ?? 1)) * 100);
        this.ctx.strokeStyle = '#d8b4fe';
        this.ctx.lineWidth = 4;
        this.ctx.setLineDash([5, 4]);
        this.ctx.beginPath();
        this.ctx.arc(char.x, char.y, currentRadius + 12, 0, Math.PI * 2);
        this.ctx.stroke();
        this.ctx.setLineDash([]);
        this.ctx.fillStyle = '#f3e8ff';
        this.ctx.font = 'bold 11px Orbit';
        this.ctx.textAlign = 'center';
        this.ctx.fillText(`💎 ${char.relicGems}  -${slowPercent}%`, char.x, char.y + currentRadius + 31);
        this.ctx.restore();
      }

      // 3. 준비 모드 중 조준 화살표 그리기
      if (!this.isPrepared) {
        const angle = this.initialAngles.get(char.id) || 0;
        const arrowLength = 55;
        const arrowX = char.x + Math.cos(angle) * arrowLength;
        const arrowY = char.y + Math.sin(angle) * arrowLength;

        this.ctx.strokeStyle = char.color;
        this.ctx.lineWidth = 2.5;
        this.ctx.setLineDash([5, 3]);
        this.ctx.beginPath();
        this.ctx.moveTo(char.x, char.y);
        this.ctx.lineTo(arrowX, arrowY);
        this.ctx.stroke();
        this.ctx.setLineDash([]);

        const headlen = 10;
        this.ctx.fillStyle = char.color;
        this.ctx.beginPath();
        this.ctx.moveTo(arrowX, arrowY);
        this.ctx.lineTo(
          arrowX - headlen * Math.cos(angle - Math.PI / 6),
          arrowY - headlen * Math.sin(angle - Math.PI / 6),
        );
        this.ctx.lineTo(
          arrowX - headlen * Math.cos(angle + Math.PI / 6),
          arrowY - headlen * Math.sin(angle + Math.PI / 6),
        );
        this.ctx.closePath();
        this.ctx.fill();
      }

      // 4. 캐릭터 바깥쪽 원형 링 게이지 (HP & Skill) 렌더링
      const hpPercentage = char.hp / char.maxHp;
      this.ctx.lineWidth = 3.5;
      this.ctx.strokeStyle = "rgba(255, 51, 102, 0.2)";
      this.ctx.beginPath();
      this.ctx.arc(
        char.x,
        char.y,
        currentRadius + 6,
        Math.PI * 0.5,
        Math.PI * 1.5,
        false,
      );
      this.ctx.stroke();

      this.ctx.strokeStyle = varColorToHp(hpPercentage);
      this.ctx.beginPath();
      const hpStartAngle = Math.PI * 1.5;
      const hpEndAngle = Math.PI * 1.5 - Math.PI * hpPercentage;
      this.ctx.arc(
        char.x,
        char.y,
        currentRadius + 6,
        hpStartAngle,
        hpEndAngle,
        true,
      );
      this.ctx.stroke();

      const skillPercentage = char.skillGauge / 100;
      this.ctx.strokeStyle = "rgba(0, 242, 254, 0.15)";
      this.ctx.beginPath();
      this.ctx.arc(
        char.x,
        char.y,
        currentRadius + 6,
        Math.PI * 1.5,
        Math.PI * 0.5,
        false,
      );
      this.ctx.stroke();

      this.ctx.strokeStyle = char.skillGauge >= 100 ? "#ffd700" : "#00f2fe";
      this.ctx.beginPath();
      const skillStartAngle = Math.PI * 1.5;
      const skillEndAngle = Math.PI * 1.5 + Math.PI * skillPercentage;
      this.ctx.arc(
        char.x,
        char.y,
        currentRadius + 6,
        skillStartAngle,
        skillEndAngle,
        false,
      );
      this.ctx.stroke();

      this.ctx.restore();
    });

    for (const impact of this.damageImpacts) drawDamageImpact(this.ctx, impact, this.reducedEffects);

    // 5. 파티클 렌더링
    if (!this.reducedEffects) this.particles.forEach((p) => {
      this.ctx.save();
      const alpha = p.life / p.maxLife;
      this.ctx.globalAlpha = alpha;
      this.ctx.fillStyle = p.color;
      this.ctx.beginPath();
      this.ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.restore();
    });

    // 6. 캐릭터 전용 전체화면 오버레이 훅 실행 (예: 찬휘 신라천정 암전/자막/화면흔들림)
    this.characters.forEach((char) => {
      char.onRenderOverlay?.(
        char,
        this.ctx,
        this.canvas.width,
        this.canvas.height,
        visuals,
      );
    });


    // 스킬과 전투 알림 텍스트 렌더링
    this.ctx.save();
    this.ctx.font = 'bold 15px "Orbit", sans-serif';
    this.ctx.textAlign = "center";
    this.floatingTexts.forEach((ft) => {
      this.ctx.globalAlpha = ft.life;
      this.ctx.fillStyle = ft.color;
      this.ctx.strokeStyle = "#000000";
      this.ctx.lineWidth = 3.5;
      this.ctx.strokeText(ft.text, ft.x, ft.y);
      this.ctx.fillText(ft.text, ft.x, ft.y);
    });
    this.ctx.restore();

    this.ctx.restore(); // 전체 흔들림 복구
  }


}

function varColorToHp(percent: number): string {
  if (percent > 0.5) return "#39ff14";
  if (percent > 0.2) return "#ffaa00";
  return "#ff3366";
}
