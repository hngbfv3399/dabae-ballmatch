import type { DamageEvent, DamageSource, DamageTakenPercent, MatchupDamageKind } from './damageMatchups';
import type { BattleInventory } from '../maingame/battleItems';

export type CrowdControlType = 'stun' | 'confusion' | 'charm';

export interface CharacterStatusEffect {
  sourceId?: string;
  category?: 'buff' | 'debuff' | 'effect';
  icon: string;
  label: string;
  timeLeft: number;
  duration: number;
  color: string;
}

export interface CharacterPhysics {
  mass: number;
  rebound: number;
  recovery: number;
  maxSpeedRatio: number;
}

export interface BodyImpact {
  closingSpeed: number;
  impulse: number;
  normalX: number;
  normalY: number;
}

export interface CharacterDesignProfile {
  archetype: '폭발' | '방어' | '제어' | '반격' | '원거리' | '성장' | '소환' | '고속' | '지속' | '특수' | '돌진' | '상태 전환' | '회피' | '영역' | '중량' | '반발';
  secondary?: CharacterDesignProfile['archetype'];
  movement: string;
  trigger: 'gauge' | 'gauge-contact' | 'gauge-in-range' | 'gauge-and-periodic';
  strength: string;
  weakness: string;
}

export type SkillObservation =
  | { stage: 'opened' }
  | { stage: 'closed'; reason: 'completed' | 'budget' | 'damage' | 'death' | 'battle-end' }
  | { stage: 'interrupted'; reason: 'control' | 'death' | 'battle-end' }
  | { stage: 'pulse' | 'strike'; enemies: number; allocated: number; rawDamage: number };

export interface CharacterBehaviorContext {
  characters: CharacterState[];
  random?: () => number;
  time?: number;
  triggerSkill: (fighter: CharacterState, contactTarget?: CharacterState) => void;
  recordSkillActivation?: (fighter: CharacterState) => void;
  observeSkill?: (fighter: CharacterState, detail: SkillObservation) => void;
  captureVisuals?: boolean;
  createParticle: (x: number, y: number, color: string, size?: number, life?: number) => void;
  createExplosion: (x: number, y: number, color: string, count?: number) => void;
  dealDamage: (attacker: CharacterState, target: CharacterState, amount: number, event: DamageEvent) => boolean;
  dealHpDamage: (attacker: CharacterState, target: CharacterState, amount: number, event: DamageEvent) => number;
  defeatSelf: (fighter: CharacterState) => void;
  applyStun: (source: CharacterState, target: CharacterState, duration: number, isReflected?: boolean, lifetime?: 'timed' | 'held') => boolean;
  applyConfusion: (source: CharacterState, target: CharacterState, duration: number, rerollInterval: number, isReflected?: boolean) => boolean;
  applyCharm: (source: CharacterState, target: CharacterState, duration: number, isReflected?: boolean) => boolean;
  applyRestraint: (source: CharacterState, target: CharacterState) => boolean | void;
  addFloatingText: (x: number, y: number, text: string, color: string, life?: number) => void;
  arenaWidth: number;
  arenaHeight: number;
  isGameOver: boolean;
  arenaEffects: HTMLElement | null;
  logMessage?: (msg: string, type: string) => void;
}

export interface BattleVisualFrame {
  time: number;
  reducedMotion: boolean;
}

export interface CharacterConfig {
  profile?: CharacterDesignProfile;
  physics?: CharacterPhysics;
  id: string;
  name: string;
  alias?: string;
  image?: string;          // 캐릭터 초상화 이미지 경로 (선택 사항)
  radius?: number;         // 캐릭터별 기본 충돌 반지름
  maxHp: number;
  speed: number;          // 기본 속도 배율
  attackPower: number;    // 기본 공격력
  defense?: number;       // 일반 피해의 고정 감소량, 기본값 0
  criticalChance?: number; // 기본 공격 치명타 확률 (0~1), 기본값 0
  criticalMultiplier?: number; // 치명타 피해 배율, 기본값 1.5
  damageSources?: readonly DamageSource[];
  damageTakenPercent?: DamageTakenPercent;
  baseAttackRange: number;// 기본 공격 사거리 (px)
  skillName: string;
  passiveDescription?: string;
  skillDescription: string;
  color: string;          // 렌더링 시 캐릭터 대표 색상
  skillChargeRate: number;// 초당 오르는 스킬 게이지 (기본 증가량)
  skillChargeFromCombat?: boolean; // false면 기본 공격·충돌의 보너스 충전 제외
  canUseSkillWhileCc?: boolean; // 기절·혼란 중에도 스킬 게이지 충전 및 발동 허용
  tier?: 'S' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F'; // 캐릭터 밸런스 등급
  role: 'Nuker' | 'Sniper' | 'Speedster' | 'Guardian' | 'Juggernaut' | 'Disabler' | 'Summoner' | 'Specialist' | 'Supporter'; // 캐릭터 역할군
  detailedDescription: string; // 상세 플레이 스타일 설명

  // === Lifecycle Hooks (character-specific logic) ===
  onSkillTrigger?: (char: CharacterState, ctx: CharacterBehaviorContext, contactTarget?: CharacterState) => void;
  canStartSkill?: (char: CharacterState, ctx: CharacterBehaviorContext) => boolean;
  onUpdate?: (char: CharacterState, dt: number, ctx: CharacterBehaviorContext) => void;
  onAfterPhysics?: (char: CharacterState, ctx: CharacterBehaviorContext) => void;
  onCollisionWithTarget?: (char: CharacterState, opponent: CharacterState, ctx: CharacterBehaviorContext) => void;
  onBodyImpact?: (char: CharacterState, opponent: CharacterState, impact: BodyImpact, ctx: CharacterBehaviorContext) => void;
  onWallCollision?: (char: CharacterState, ctx: CharacterBehaviorContext) => void;
  canBasicAttack?: (char: CharacterState) => boolean;
  getBasicAttackRange?: (char: CharacterState) => number;
  replaceBasicAttack?: (char: CharacterState, opponent: CharacterState, ctx: CharacterBehaviorContext) => void;
  onBasicAttack?: (char: CharacterState, opponent: CharacterState, ctx: CharacterBehaviorContext, didDamage: boolean) => void;
  getMovementMultiplier?: (source: CharacterState, target: CharacterState) => number;
  isPhysicsAnchored?: (char: CharacterState) => boolean;
  onRenderExtra?: (char: CharacterState, canvasCtx: CanvasRenderingContext2D, currentRadius: number, frame: BattleVisualFrame) => void;
  onRenderBackground?: (char: CharacterState, canvasCtx: CanvasRenderingContext2D, canvasWidth: number, canvasHeight: number, frame: BattleVisualFrame) => void;

  // === Damage Hooks (called from dealDamage) ===
  // Return modified damage. If blocked=true, damage is fully negated.
  onTakeDamage?: (target: CharacterState, attacker: CharacterState, damage: number, ctx: CharacterBehaviorContext, event: DamageEvent) => { finalDamage: number; blocked: boolean };
  // Called when an applied hit leaves the target alive after all damage protection.
  onHealthDamage?: (target: CharacterState, ctx: CharacterBehaviorContext, attacker: CharacterState, damage: number, event: DamageEvent) => void;
  // Return modified outgoing damage amount.
  onDealDamage?: (attacker: CharacterState, target: CharacterState, damage: number, ctx: CharacterBehaviorContext, event: DamageEvent) => number;
  // Return true to cancel the original CC application.
  onReceiveCrowdControl?: (target: CharacterState, source: CharacterState, type: CrowdControlType, duration: number, ctx: CharacterBehaviorContext) => boolean;
  onCrowdControlApplied?: (target: CharacterState, type: CrowdControlType | "restraint", ctx: CharacterBehaviorContext) => void;
  modifyCrowdControlDuration?: (target: CharacterState, duration: number) => number;

  // === Death Hook (cleanup when this character dies) ===
  onRevive?: (char: CharacterState) => void;
  onDeath?: (char: CharacterState, killer: CharacterState, ctx: CharacterBehaviorContext) => void;
  onBattleEnd?: (char: CharacterState, ctx: CharacterBehaviorContext) => void;

  // === Render Hooks ===
  // Called before the character circle is drawn (e.g., globalAlpha, glow).
  onPreRender?: (char: CharacterState, canvasCtx: CanvasRenderingContext2D) => void;
  // Called after all characters are drawn, for fullscreen overlays (e.g., screen darkening, subtitles).
  onRenderOverlay?: (char: CharacterState, canvasCtx: CanvasRenderingContext2D, canvasWidth: number, canvasHeight: number, frame: BattleVisualFrame) => void;
  onPlaybackEffects?: (char: CharacterState, element: HTMLElement | undefined, layer: HTMLElement,
    arena: { width: number; height: number }) => HTMLElement | null;
  getStatusEffects?: (char: CharacterState, time?: number) => CharacterStatusEffect[];
  getStatusEffectsOnTarget?: (source: CharacterState, target: CharacterState, time: number) => CharacterStatusEffect[];

  // === Targeting Hook ===
  // Return false to exclude this character from being targeted by enemies.
  isTargetable?: (char: CharacterState) => boolean;
}

export interface PlayableCharacterConfig extends CharacterConfig {
  physics: CharacterPhysics;
  profile: CharacterDesignProfile;
  damageSources: readonly DamageSource[];
  damageTakenPercent: Record<MatchupDamageKind, number>;
}

export interface CharacterState extends CharacterConfig {
  combatScale?: number;   // 전장 기준 볼과 스킬의 거리 배율
  stepTravel?: number;
  previousX?: number;
  previousY?: number;
  characterId?: string; // Stable roster identity when a match uses a distinct instance ID.
  ownerId?: string; // Match instance that owns this summon.
  hasProjectileOrPrecisionDamage?: boolean; // Derived once from the configured damage sources for equipment selection.
  battleItems?: BattleInventory;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;         // 캐릭터 충돌 구체 반지름
  hp: number;
  skillGauge: number;     // 0 ~ 100
  isDead: boolean;
  baseAttackCooldown: number; // 초 단위/dt
  skillCooldown: number;      
  skillActive: boolean;       // 스킬 활성화 상태
  skillDurationLeft: number;  // 스킬 지속시간 남은 시간
  opacity: number;            // 렌더링 투명도
  damageTakenQueue: { amount: number; time: number }[]; 
  isTyping: boolean;          // 지호 코딩 중 정지 상태
  typingTimeLeft: number;     // 코딩 남은 시간 (초)
  isStunned: boolean;         // 기절 상태
  stunTimeLeft: number;       // 기절 남은 시간 (초)
  scaleMultiplier: number;    // 도윤 덩크 슬램 도약 시 렌더링 크기 스케일 배율
  airborneHeight?: number;    // 양수일 때 지상 공과의 충돌을 건너뛰고 위에 그린다.
  restrainedBy?: CharacterState;
  stunHeldBy?: CharacterState;
  doyunShield?: number; // 도윤 덩크슛 실드 양
  doyunShieldTimeLeft?: number; // 도윤 실드 지속 시간
  isSuInvisible?: boolean; // 수 정밀 저격 은신 및 무적 여부
  totalDamageDealt?: number; // 한 게임 내 가한 총 피해량
  totalDamageTaken?: number; // 한 게임 내 받은 총 피해량
  totalCcDuration?: number; // 한 게임 내 적에게 적용한 CC 시간
  reflectedDamage?: number; // 한 게임 내 반사한 피해량
  objectiveContribution?: number; // 점령 시간 또는 보석 수집 기여도
  statusIndicators?: CharacterStatusEffect[]; // 캐릭터 고유 상태 UI 데이터
  isCharmed?: boolean; // 세연 매혹 상태 여부
  charmedById?: string;
  charmTimeLeft?: number; // 매혹 남은 시간 (초)
  isImmune?: boolean; // 주주 피해 무적 보호막 여부
  immuneTimeLeft?: number; // 무적 보호막 남은 시간 (초)
  isConfused?: boolean; // 혼란 상태: 이동 방향이 무작위로 전환되고 공격/스킬 사용 불가
  confusedTimeLeft?: number;
  confusionRerollTimer?: number;
  confusionRerollInterval?: number;
  isCcImmune?: boolean;
  knockbackInertiaLeft?: number;
  wasAboveKnockbackThreshold?: boolean;
  relicGems?: number; // 보석 쟁탈전에서 현재 보유 중인 보석 수
  relicSpeedMultiplier?: number; // 보석 보유에 따른 이동 속도 배율
  
  // === 게임 모드 관련 확장 프로퍼티 ===
  teamId?: number;            // 1: 레드팀, 2: 블루팀
  cooldownMultiplier?: number;// 스킬 충전 쿨타임 배율 (기본 1.0)
  damageMultiplier?: number;  // 대미지 가산 배율 (기본 1.0)

  // === 경기 공통 결과 상태 ===
  // 엔진과 결과 UI가 공유하는 값이다. 캐릭터 구현에서 any로 주입하지 않는다.
  kills: number;
  rank: number;
  isMvp: boolean;
  mvpScore: number;
  deathAnimationTime: number;
  lastGaugeLogTime?: number;
}
