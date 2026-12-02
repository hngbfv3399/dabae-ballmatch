import { LARGE_SOLO_RADIUS_MULTIPLIER } from "./maps/soloLargeArena";
import "./style.css";
import "./characters/hyeonkun/smoke.css";
import "./predictions.css";
import {
  availableCharacters,
  createCharacterState,
} from "./characterManager";
import type { CharacterState } from "./characters/character.interface";
import {
  DAMAGE_SOURCE_LABELS,
  DEFAULT_BASIC_DAMAGE_KIND,
  getDamageTakenPercent,
  MATCHUP_DAMAGE_LABELS,
} from "./characters/damageMatchups";
import type { MatchupDamageKind } from "./characters/damageMatchups";
import {
  defaultArena,
  getArenaForMatch,
  type ArenaConfig,
  type TeamGameType,
} from "./maps";
import { GameLounge } from "./maingame/gameLounge";
import { getBattleBaseStatEntries, getBattlePhysicsStatEntries } from "./battleStatDisplay";
import { formatCombatNumber } from "./formatCombatNumber";
import { getBasicAttackStats, getDefense, supportsEquipment } from "./maingame/battleItems";
import { describeEquipment, EQUIPMENT_CATEGORIES, EQUIPMENT_ITEMS, ITEM_GRADES } from "./maingame/equipmentCatalog";
import { CHARACTER_EQUIPMENT_FIT } from "./maingame/equipmentFit";
import { getRemainingTeamHp } from "./maingame/matchResults";
import { getBaseCharacterStats, SKILL_TRIGGER_LABELS } from "./characters/characterStats";
import { rosterId, summonOwnerId } from "./characters/targeting";
import { getCharacterStatusEffects } from "./maingame/statusEffects";
import { initPatchNotesSubscription, convexClient } from "./convexClient";
import { api } from "../convex/_generated/api";

const predictionPanel = document.getElementById("prediction-panel") as HTMLElement;
const predictionRoot = document.getElementById("prediction-root");
let renderPredictions: ((active: boolean) => void) | undefined;

async function setPredictionsMode(active: boolean) {
  predictionPanel.classList.toggle("hidden", !active);
  document.getElementById("lobby-match-setup")?.classList.toggle("hidden", active);
  document.getElementById("lobby-mode-settings")?.classList.toggle("hidden", active);
  if (renderPredictions) {
    renderPredictions(active);
    return;
  }
  if (!active || !predictionRoot) return;
  try {
    const { mountPredictions } = await import("./predictions");
    renderPredictions ??= mountPredictions(predictionRoot);
    renderPredictions(!predictionPanel.classList.contains("hidden"));
  } catch {
    predictionRoot.textContent = "승부 예측을 불러오지 못했어요. 승부 예측을 다시 선택해 주세요.";
  }
}

// DOM Elements
const lobbyView = document.getElementById("lobby-view") as HTMLElement;
const gameView = document.getElementById("game-view") as HTMLElement;
const characterListContainer = document.getElementById(
  "character-list",
) as HTMLElement;
const startBtn = document.getElementById("start-btn") as HTMLButtonElement;
const backToLobbyBtn = document.getElementById(
  "back-to-lobby-btn",
) as HTMLButtonElement;
const focusModeBtn = document.getElementById("focus-mode-btn") as HTMLButtonElement;
const gameCanvas = document.getElementById("game-canvas") as HTMLCanvasElement;

function applyArenaToCanvas(arena: ArenaConfig = defaultArena) {
  gameCanvas.width = arena.width;
  gameCanvas.height = arena.height;
  gameCanvas.style.backgroundColor = arena.backgroundColor;
}
const countdownOverlay = document.getElementById(
  "countdown-overlay",
) as HTMLElement;
const countdownNumber = document.getElementById(
  "countdown-number",
) as HTMLElement;
const gameStatusText = document.getElementById(
  "game-status-text",
) as HTMLElement;
const aliveCountEl = document.getElementById("alive-count") as HTMLElement;
const totalCountEl = document.getElementById("total-count") as HTMLElement;
const hudSidebar = document.getElementById("hud") as HTMLElement;
const hudList = document.getElementById("hud-list") as HTMLElement;
const hudToggleBtn = document.getElementById("hud-toggle-btn") as HTMLButtonElement;
const battleBaseStatCards = new WeakMap<CharacterState, HTMLDivElement>();
const randomStartBtn = document.getElementById(
  "random-start-btn",
) as HTMLButtonElement;
const tierListNotice = document.getElementById(
  "tier-list-notice",
) as HTMLElement;
const tierRowsWrapper = document.getElementById(
  "tier-rows-wrapper",
) as HTMLElement;
const totalSimGamesEl = document.getElementById(
  "total-sim-games",
) as HTMLElement;
const teamGameTypeSelect = document.getElementById(
  "team-game-type",
) as HTMLSelectElement;
const teamGameTypeSetting = document.getElementById(
  "team-game-type-setting",
) as HTMLElement;

function setHudCollapsed(collapsed: boolean) {
  hudSidebar.classList.toggle("is-collapsed", collapsed);
  hudToggleBtn.setAttribute("aria-expanded", String(!collapsed));
  hudToggleBtn.textContent = collapsed ? "상태 보기" : "접기";
}

hudToggleBtn.addEventListener("click", () => {
  setHudCollapsed(!hudSidebar.classList.contains("is-collapsed"));
});

async function setFocusMode(enabled: boolean) {
  gameView.classList.toggle("is-focus-mode", enabled);
  focusModeBtn.textContent = enabled ? "✕ 전장 닫기" : "⛶ 전장 확대";

  if (enabled) {
    try {
      await gameView.requestFullscreen?.();
      await screen.orientation?.lock?.("landscape");
    } catch {
      // 전체 화면/화면 회전이 제한된 브라우저에서는 CSS 집중 모드만 적용한다.
    }
  } else {
    try {
      await screen.orientation?.unlock?.();
      if (document.fullscreenElement) await document.exitFullscreen();
    } catch {
      // 브라우저가 전체 화면 종료 API를 지원하지 않아도 UI는 정상 복귀한다.
    }
  }
}

focusModeBtn.addEventListener("click", () => {
  void setFocusMode(!gameView.classList.contains("is-focus-mode"));
});

document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && gameView.classList.contains("is-focus-mode")) {
    void setFocusMode(false);
  }
});

const openStatsBtn = document.getElementById(
  "open-stats-btn",
) as HTMLButtonElement;
const closeStatsBtn = document.getElementById(
  "close-stats-btn",
) as HTMLButtonElement;
const resetStatsBtn = document.getElementById(
  "reset-stats-btn",
) as HTMLButtonElement;
const statsCenterModal = document.getElementById(
  "stats-center-modal",
) as HTMLElement;
const damageRankingWrapper = document.getElementById(
  "damage-ranking-wrapper",
) as HTMLElement;
const emptyRoleNotice = document.getElementById(
  "empty-role-notice",
) as HTMLElement;
let lobbyTotalGames = 0;
let currentRoleFilter = "all";
let gameSpeedMultiplier = 1;
let selectedStatsMode = "solo";

// Winner Modal Elements
const winnerModal = document.getElementById("winner-modal") as HTMLElement;
const winnerInfo = document.getElementById("winner-info") as HTMLElement;
const modalCloseBtn = document.getElementById(
  "modal-close-btn",
) as HTMLButtonElement;

// Selected characters state
const selectedIds: Set<string> = new Set();
const selectedRedIds: Set<string> = new Set();
const selectedBlueIds: Set<string> = new Set();
let gameLounge: GameLounge | null = null;
let isPracticeMode = false;

// 게임 모드 상태 변수
type GameMode = "solo" | "team";

let currentMode: GameMode = "solo";
let teamGameType: TeamGameType = "deathmatch";

const registeredCharacters = new Map(
  availableCharacters.map((character) => [character.id, character]),
);

const equipmentDescriptions = new Map(EQUIPMENT_ITEMS.map((item) => [item.id, describeEquipment(item)]));

function updateTeamGameTypeVisibility() {
  teamGameTypeSetting.classList.toggle("hidden", currentMode !== "team");
}

// 아바타 HTML 렌더러 (이모지 대체)
function getAvatarHTML(
  name: string,
  image?: string,
  customClass: string = "",
): string {
  if (image) {
    return `<img class="avatar-img ${customClass}" src="${image}" alt="${name}" />`;
  }
  return `
    <div class="avatar-text ${customClass}">
      <span>${name}</span>
    </div>
  `;
}

// 실시간 티어 트래커 로직 (LocalStorage 연동)
interface CharacterStats {
  wins: number;
  games: number;
  damageDealt: number;
  damageTaken: number;
  rankSum?: number;
  mvpCount?: number;
}

interface GlobalCharacterStats extends CharacterStats {
  characterId: string;
}

interface GlobalCounterStats {
  victimId: string;
  killerId: string;
  mode: string;
  count: number;
}

interface DamageRankingEntry {
  characterId: string;
  games: number;
  avgDamageDealt: number;
}

const DEFAULT_TIERS: Record<string, "S" | "A" | "B" | "C" | "D" | "E" | "F"> = {
  chanhwi: "S",
  juju: "S",
  seyeon: "A",
  eunsu: "A",
  jiho: "A",
  chanik: "B",
  dongjun: "B",
  myeongseok: "C",
  doyun: "E",
  su: "F",
};

// 키구조: { [mode]: { [charId]: CharacterStats } }
let statsUnsubscribe: (() => void) | null = null;
let countersUnsubscribe: (() => void) | null = null;
let damageRankingUnsubscribe: (() => void) | null = null;

let currentGlobalStats: GlobalCharacterStats[] = [];
let currentGlobalCounters: GlobalCounterStats[] = [];
let currentGlobalDamageRanking: DamageRankingEntry[] = [];

function getCurrentStatsMode() {
  if (currentMode === "team") return `team:${teamGameType}`;
  return selectedIds.size.toString();
}

function getStoredStats(): Record<string, Record<string, CharacterStats>> {
  const record: Record<string, Record<string, CharacterStats>> = {};
  const mode = selectedStatsMode;
  record[mode] = {};

  currentGlobalStats.forEach((item) => {
    record[mode][item.characterId] = {
      wins: item.wins,
      games: item.games,
      damageDealt: item.damageDealt,
      damageTaken: item.damageTaken,
      rankSum: item.rankSum,
      mvpCount: item.mvpCount,
    };
  });
  return record;
}

function calculateDynamicTiers() {
  const statsAll = getStoredStats();
  const mode = selectedStatsMode;
  const stats = statsAll[mode] || {};

  const totalGames = Object.values(stats)
    .map((stat) => stat.games)
    .reduce((max, games) => Math.max(max, games), 0);
  lobbyTotalGames = totalGames;

  if (totalSimGamesEl) {
    totalSimGamesEl.textContent = `${totalGames}판`;
  }

  // 플레이어 요구에 맞추어 판수 제한 잠금 완전히 제거
  if (tierListNotice && tierRowsWrapper) {
    tierListNotice.classList.add("hidden");
    tierRowsWrapper.classList.remove("hidden");
  }

  const charScores = availableCharacters.map((char) => {
    const s = stats[char.id] || {
      wins: 0,
      games: 0,
      damageDealt: 0,
      damageTaken: 0,
    };

    let kills = 0;
    let deaths = 0;
    currentGlobalCounters.forEach((item) => {
      if (item.mode === mode) {
        if (item.killerId === char.id) kills += item.count;
        if (item.victimId === char.id) deaths += item.count;
      }
    });

    const winRate = s.games > 0 ? (s.wins / s.games) * 100 : 0;
    const avgDmgDealt = s.games > 0 ? s.damageDealt / s.games : 0;
    const avgDmgTaken = s.games > 0 ? s.damageTaken / s.games : 0;

    // 팀전 전용 기여도 공식
    const contribution =
      winRate * 2.5 + avgDmgDealt * 0.15 + kills * 8 - avgDmgTaken * 0.05;

    return {
      id: char.id,
      winRate,
      contribution,
      wins: s.wins,
      games: s.games,
      kills,
      deaths,
    };
  });

  // 정렬 규칙 분기
  charScores.sort((a, b) => {
    if (mode === "team") {
      return b.contribution - a.contribution;
    } else {
      if (a.winRate !== b.winRate) {
        return b.winRate - a.winRate;
      }
      const tierOrder = { S: 7, A: 6, B: 5, C: 4, D: 3, E: 2, F: 1 };
      const tierA = DEFAULT_TIERS[a.id] || "F";
      const tierB = DEFAULT_TIERS[b.id] || "F";
      if (tierOrder[tierA] !== tierOrder[tierB]) {
        return tierOrder[tierB] - tierOrder[tierA];
      }
      return a.id.localeCompare(b.id);
    }
  });

  // 13개 캐릭터 분배: 1위 S, 2~3위 A, 4~5위 B, 6~7위 C, 8~9위 D, 10~11위 E, 12~13위 F
  charScores.forEach((item, index) => {
    let tier: "S" | "A" | "B" | "C" | "D" | "E" | "F" = "F";
    if (index === 0) tier = "S";
    else if (index <= 2) tier = "A";
    else if (index <= 4) tier = "B";
    else if (index <= 6) tier = "C";
    else if (index <= 8) tier = "D";
    else if (index <= 10) tier = "E";
    else tier = "F";

    const charConfig = availableCharacters.find((c) => c.id === item.id);
    if (charConfig) {
      charConfig.tier = tier;
    }
  });
}

async function recordGameStart(participantIds: string[], mode: string) {
  if (isPracticeMode) return;
  try {
    await convexClient.mutation(api.stats.recordGameStart, {
      participantIds,
      mode,
    });
  } catch (err) {}
}

async function recordGameEnd(
  winner: CharacterState | null,
  allChars: CharacterState[],
  mode: string,
) {
  if (isPracticeMode) return;
  const realChars = allChars.filter((char) => !summonOwnerId(char));
  const winningTeam = winner?.teamId === 1 || winner?.teamId === 2 ? winner.teamId : undefined;

  try {
    await convexClient.mutation(api.stats.recordGameEnd, {
      winnerId: winner ? rosterId(winner) : "draw",
      winningTeam,
      mode,
      allChars: realChars.map((char) => ({
        characterId: rosterId(char),
        teamId: char.teamId === 1 ? 1 as const : char.teamId === 2 ? 2 as const : undefined,
        damageDealt: char.totalDamageDealt || 0,
        damageTaken: char.totalDamageTaken || 0,
        rank: char.rank || 1,
        isMvp: char.isMvp,
      })),
    });
  } catch (err) {}
}

// 카운터 킬/데스 기록용 로직
function getStoredCounters(): Record<
  string,
  Record<string, Record<string, number>>
> {
  const record: Record<string, Record<string, Record<string, number>>> = {};
  const mode = selectedStatsMode;
  record[mode] = {};

  currentGlobalCounters.forEach((item) => {
    if (!record[mode][item.victimId]) {
      record[mode][item.victimId] = {};
    }
    record[mode][item.victimId][item.killerId] = item.count;
  });
  return record;
}

async function recordCharacterDeath(
  victimId: string,
  killerId: string,
  playerCount: number,
) {
  if (isPracticeMode) return;
  if (victimId.includes("clone") || killerId.includes("clone")) return;
  try {
    await convexClient.mutation(api.stats.recordCharacterDeath, {
      victimId,
      killerId,
      mode: currentMode === "solo" ? playerCount.toString() : getCurrentStatsMode(),
    });
  } catch (err) {}
}

function renderTierList() {
  const statsAll = getStoredStats();
  const mode = selectedStatsMode;
  const stats = statsAll[mode] || {};

  const tiers = ["s", "a", "b", "c", "d", "e", "f"] as const;
  tiers.forEach((t) => {
    const container = document.getElementById(`tier-chars-${t}`);
    if (container) {
      container.innerHTML = "";
      const tierChars = availableCharacters.filter(
        (c) => (c.tier || "F").toLowerCase() === t,
      );

      // 내부 정렬 규칙
      const sortedTierChars = [...tierChars].sort((a, b) => {
        const sA = stats[a.id] || {
          wins: 0,
          games: 0,
          damageDealt: 0,
          damageTaken: 0,
        };
        const sB = stats[b.id] || {
          wins: 0,
          games: 0,
          damageDealt: 0,
          damageTaken: 0,
        };

        const wrA = sA.games > 0 ? sA.wins / sA.games : -1;
        const wrB = sB.games > 0 ? sB.wins / sB.games : -1;

        if (mode === "team") {
          // 팀전: 기여도 기반
          let kA = 0,
            kB = 0,
            dA = 0,
            dB = 0;
          currentGlobalCounters.forEach((item) => {
            if (item.mode === "team") {
              if (item.killerId === a.id) kA += item.count;
              if (item.killerId === b.id) kB += item.count;
              if (item.victimId === a.id) dA += item.count;
              if (item.victimId === b.id) dB += item.count;
            }
          });
          const avgDmgA = sA.games > 0 ? sA.damageDealt / sA.games : 0;
          const avgDmgB = sB.games > 0 ? sB.damageDealt / sB.games : 0;
          const avgDmgTakenA = sA.games > 0 ? sA.damageTaken / sA.games : 0;
          const avgDmgTakenB = sB.games > 0 ? sB.damageTaken / sB.games : 0;

          const scoreA =
            wrA * 250 + avgDmgA * 0.15 + kA * 8 - avgDmgTakenA * 0.05;
          const scoreB =
            wrB * 250 + avgDmgB * 0.15 + kB * 8 - avgDmgTakenB * 0.05;
          return scoreB - scoreA;
        } else {
          return wrB - wrA;
        }
      });

      sortedTierChars.forEach((char) => {
        const s = stats[char.id] || {
          wins: 0,
          games: 0,
          damageDealt: 0,
          damageTaken: 0,
        };
        const winRate = s.games > 0 ? (s.wins / s.games) * 100 : 0;

        let subText = "";
        if (mode === "team") {
          // KDA 및 기여도 노출
          let kills = 0;
          let deaths = 0;
          currentGlobalCounters.forEach((item) => {
            if (item.mode === "team") {
              if (item.killerId === char.id) kills += item.count;
              if (item.victimId === char.id) deaths += item.count;
            }
          });
          const assists = Math.floor(s.damageDealt / 250);
          subText = `<span style="color: var(--neon-cyan);">${kills}K / ${deaths}D / ${assists}A</span> <span style="font-size: 0.65rem; opacity: 0.5;">(${s.games}판)</span>`;
        } else {
          subText = `<span>승률 ${winRate.toFixed(0)}%</span> <span style="font-size: 0.65rem; opacity: 0.5;">(${s.games}판)</span>`;
        }

        const chip = document.createElement("div");
        chip.className = `tier-char-chip-premium tier-chip-${t}`;
        chip.style.border = `1px solid ${char.color}40`;
        chip.style.boxShadow = `0 0 6px ${char.color}15`;
        chip.innerHTML = `
          <div class="tier-char-avatar">
            ${getAvatarHTML(char.name, char.image, "tier-avatar-img")}
          </div>
          <div class="tier-char-info">
            <span class="tier-char-name" style="color: ${char.color};">${char.name}</span>
            <span class="tier-char-winrate" style="font-size: 0.72rem;">${subText}</span>
          </div>
        `;
        container.appendChild(chip);
      });
    }
  });
}

// Initialize Lobby character list
function initLobby(preserveSelections = false) {
  calculateDynamicTiers(); // 로비 갱신 시 실시간 계산
  characterListContainer.innerHTML = "";
  if (!preserveSelections) {
    selectedIds.clear();
  }
  updateStartButtonState();

  // 티어표 채우기
  renderTierList();

  // 역할군 필터 적용
  const filteredChars = availableCharacters.filter(
    (char) => currentRoleFilter === "all" || char.role === currentRoleFilter,
  );

  // 공석 안내 처리
  if (filteredChars.length === 0) {
    if (emptyRoleNotice) {
      emptyRoleNotice.classList.remove("hidden");
      emptyRoleNotice.style.display = "flex";
    }
  } else {
    if (emptyRoleNotice) {
      emptyRoleNotice.classList.add("hidden");
      emptyRoleNotice.style.display = "none";
    }
  }

  filteredChars.forEach((char) => {
    const statsAll = getStoredStats();
    const mode = selectedStatsMode;
    const stats = statsAll[mode] || {};
    const s = stats[char.id] || {
      wins: 0,
      games: 0,
      damageDealt: 0,
      damageTaken: 0,
      rankSum: 0,
      mvpCount: 0,
    };
    const winRate = s.games > 0 ? (s.wins / s.games) * 100 : 0;
    const winRateStr = `${winRate.toFixed(1)}%`;
    const games = s.games;
    const wins = s.wins;
    const dmgDealt = formatCombatNumber(s.damageDealt);
    const dmgTaken = formatCombatNumber(s.damageTaken);
    const rankSum = s.rankSum || 0;
    const mvpCount = s.mvpCount || 0;
    const avgRank = games > 0 ? (rankSum / games).toFixed(1) : "-";

    // 카운터 데이터 가공 (현재 선택된 모드 기준)
    const countersAll = getStoredCounters();
    const modeCounters = countersAll[mode] || {};

    // 1. 천적 (나를 가장 많이 죽인 적)
    const myDeathRecords = modeCounters[char.id] || {};
    let worstKillerId = "";
    let worstKillerCount = 0;
    for (const [kId, count] of Object.entries(myDeathRecords)) {
      if (count > worstKillerCount) {
        worstKillerCount = count;
        worstKillerId = kId;
      }
    }
    const worstKillerName = worstKillerId
      ? registeredCharacters.get(worstKillerId)?.name || "없음"
      : "없음";
    const worstKillerStr = worstKillerId
      ? `${worstKillerName} (${worstKillerCount}데스)`
      : "없음";

    // 2. 먹잇감 (내가 가장 많이 죽인 적)
    let bestVictimId = "";
    let bestVictimCount = 0;
    for (const [victimId, killerRecords] of Object.entries(modeCounters)) {
      const killedByMe = killerRecords[char.id] || 0;
      if (killedByMe > bestVictimCount) {
        bestVictimCount = killedByMe;
        bestVictimId = victimId;
      }
    }
    const bestVictimName = bestVictimId
      ? registeredCharacters.get(bestVictimId)?.name || "없음"
      : "없음";
    const bestVictimStr = bestVictimId
      ? `${bestVictimName} (${bestVictimCount}킬)`
      : "없음";

    const card = document.createElement("div");
    card.className = "character-row";

    // 모드별 카드 테두리 및 선택 스타일 적용
    if (currentMode === "solo") {
      if (selectedIds.has(char.id)) {
        card.classList.add("selected");
      }
    } else if (currentMode === "team") {
      if (selectedRedIds.has(char.id)) {
        card.classList.add("selected");
        card.classList.add("team-indicator-1"); // RED 테두리
      } else if (selectedBlueIds.has(char.id)) {
        card.classList.add("selected");
        card.classList.add("team-indicator-2"); // BLUE 테두리
      }
    }
    card.dataset.id = char.id;

    let modeBadgeHTML = "";
    if (currentMode === "team") {
      if (selectedRedIds.has(char.id)) {
        modeBadgeHTML = `<span class="mode-row-badge red">RED</span>`;
      } else if (selectedBlueIds.has(char.id)) {
        modeBadgeHTML = `<span class="mode-row-badge blue">BLUE</span>`;
      }
    }

    // 카드 하단 모드별 팀 지정기 UI 추가
    let teamSelectorHTML = "";
    if (currentMode === "team") {
      const isRed = selectedRedIds.has(char.id);
      const isBlue = selectedBlueIds.has(char.id);
      teamSelectorHTML = `
        <div class="row-team-selector">
          <button class="red-team-btn" style="flex: 1; padding: 5px 0; font-size: 0.72rem; border-radius: 6px; border: 1px solid ${isRed ? "#ff3b30" : "rgba(255,255,255,0.1)"}; background: ${isRed ? "#ff3b30" : "rgba(0,0,0,0.2)"}; color: ${isRed ? "#fff" : "#888"}; font-weight: bold; cursor: pointer; transition: all 0.2s; font-family: 'Orbit', sans-serif;">🔴 RED</button>
          <button class="blue-team-btn" style="flex: 1; padding: 5px 0; font-size: 0.72rem; border-radius: 6px; border: 1px solid ${isBlue ? "#007aff" : "rgba(255,255,255,0.1)"}; background: ${isBlue ? "#007aff" : "rgba(0,0,0,0.2)"}; color: ${isBlue ? "#fff" : "#888"}; font-weight: bold; cursor: pointer; transition: all 0.2s; font-family: 'Orbit', sans-serif;">🔵 BLUE</button>
        </div>
      `;
    }

    const currentTier = char.tier || "C";
    card.innerHTML = `
      ${modeBadgeHTML}
      <span class="tier-card-badge tier-badge-${currentTier.toLowerCase()}">${currentTier}</span>
      <div class="row-identity">${getAvatarHTML(char.name, char.image)}<div><div class="char-name">${char.name}</div><div class="row-skill-name"><span class="row-archetype">${char.profile.archetype}</span> ${char.skillName}</div></div></div>
      <div class="char-stats row-stats"><span>HP <b>${char.maxHp}</b></span><span>SPD <b>${char.speed.toFixed(1)}x</b></span><span>ATK <b>${char.attackPower}</b></span></div>
      <div class="row-winrate">승률 <strong class="text-neon-yellow">${winRateStr}</strong><small>${wins}승/${games}판</small></div>
      <button class="char-detail-trigger-btn" data-id="${char.id}" title="상세 설명 보기">정보</button>
      <div class="char-history">
        <span class="avg-rank-val">${avgRank}위</span><span class="mvp-count-val">${mvpCount}회</span><span class="text-neon-green">${dmgDealt}</span><span class="text-neon-red">${dmgTaken}</span><span class="text-neon-red">${worstKillerStr}</span><span class="text-neon-green">${bestVictimStr}</span>
      </div>
      ${teamSelectorHTML}
    `;

    // 상세 정보 버튼 이벤트 리스너 바인딩
    const detailBtn = card.querySelector(".char-detail-trigger-btn");
    if (detailBtn) {
      detailBtn.addEventListener("click", (e) => {
        e.stopPropagation(); // 카드 선택 차단
        openCharacterDetail(char.id);
      });
    }

    // 모드별 수동 지정 버튼 이벤트 바인딩
    if (currentMode === "team") {
      const redBtn = card.querySelector(".red-team-btn");
      const blueBtn = card.querySelector(".blue-team-btn");

      redBtn?.addEventListener("click", (e) => {
        e.stopPropagation(); // 카드 자체 클릭 차단
        if (selectedRedIds.has(char.id)) {
          selectedRedIds.delete(char.id);
          selectedIds.delete(char.id);
        } else {
          // 인원 체크: 레드팀 3명 제한
          if (selectedRedIds.size >= 3) {
            alert("🔴 레드팀은 최대 3명까지만 선택할 수 있습니다!");
            return;
          }
          selectedRedIds.add(char.id);
          selectedBlueIds.delete(char.id); // 타 팀 해제
          selectedIds.add(char.id);
        }
        initLobby(true); // UI 실시간 업데이트
      });

      blueBtn?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (selectedBlueIds.has(char.id)) {
          selectedBlueIds.delete(char.id);
          selectedIds.delete(char.id);
        } else {
          // 인원 체크: 블루팀 3명 제한
          if (selectedBlueIds.size >= 3) {
            alert("🔵 블루팀은 최대 3명까지만 선택할 수 있습니다!");
            return;
          }
          selectedBlueIds.add(char.id);
          selectedRedIds.delete(char.id); // 타 팀 해제
          selectedIds.add(char.id);
        }
        initLobby(true);
      });
    }

    card.addEventListener("click", () => {
      if (currentMode !== "solo") return; // 팀전은 전용 버튼으로 지정

      if (selectedIds.has(char.id)) {
        selectedIds.delete(char.id);
        card.classList.remove("selected");
      } else {
        selectedIds.add(char.id);
        card.classList.add("selected");
      }
      updateStartButtonState();
    });

    characterListContainer.appendChild(card);
  });
}

const selectAllButton = document.getElementById("select-all-btn") as HTMLButtonElement | null;
selectAllButton?.addEventListener("click", () => {
  if (currentMode !== "solo") return;
  const clearSelection = selectedIds.size === availableCharacters.length;
  selectedIds.clear();
  if (!clearSelection) {
    for (const character of availableCharacters) selectedIds.add(character.id);
  }
  initLobby(true);
});

function updateStartButtonState() {
  if (selectAllButton) {
    const allSelected = selectedIds.size === availableCharacters.length;
    selectAllButton.classList.toggle("hidden", currentMode !== "solo");
    selectAllButton.textContent = allSelected ? "전체 해제" : "전체 선택";
  }
  let canStart = false;

  if (currentMode === "team") {
    // 팀전 (3vs3): 레드 3명 & 블루 3명 합쳐서 6명일 때 활성화
    canStart = selectedRedIds.size === 3 && selectedBlueIds.size === 3;
  } else {
    // 개인전: 최소 2명 이상 선택 시 시작 가능
    canStart = selectedIds.size >= 2;
  }

  if (canStart) {
    startBtn.disabled = false;
    startBtn.classList.add("active");
  } else {
    startBtn.disabled = true;
    startBtn.classList.remove("active");
  }

  // 게임 시작 버튼 문구에 가이드 메시지 실시간 노출
  let startBtnText = "게임 시작하기";
  if (currentMode === "team") {
    startBtnText = `게임 시작 (팀전 RED ${selectedRedIds.size}/3 | BLUE ${selectedBlueIds.size}/3)`;
  } else {
    startBtnText = `게임 시작 (개인전 ${selectedIds.size}명 선택됨)`;
  }
  startBtn.textContent = startBtnText;

  const selectionSummary = document.getElementById("selection-summary");
  if (selectionSummary) {
    if (currentMode === "team") {
      selectionSummary.textContent = `레드 ${selectedRedIds.size}/3 · 블루 ${selectedBlueIds.size}/3 편성`;
    } else {
      selectionSummary.textContent = `개인전 참가자 ${selectedIds.size}명 · 최소 2명 필요`;
    }
  }

  // 연습모드 버튼 활성화 (최소 1개 이상 선택 필요, 연습은 모드 무관)
  const practiceStartBtn = document.getElementById(
    "practice-start-btn",
  ) as HTMLButtonElement;
  if (practiceStartBtn) {
    if (selectedIds.size >= 1) {
      practiceStartBtn.disabled = false;
      practiceStartBtn.classList.add("active");
    } else {
      practiceStartBtn.disabled = true;
      practiceStartBtn.classList.remove("active");
    }
  }
}

// Start Simulator
function startGame() {
  if (selectedIds.size < 2) return;

  isPracticeMode = false; // 표준 대전 모드로 보정

  const selectedConfigs = availableCharacters.filter((char) => selectedIds.has(char.id));
  applyArenaToCanvas(getArenaForMatch(currentMode, selectedConfigs.length, teamGameType));

  lobbyView.classList.add("hidden");
  gameView.classList.remove("hidden");
  gameView.dataset.mode = currentMode;
  setHudCollapsed(false);

  document.getElementById("team-battle-header")?.classList.toggle("hidden", currentMode !== "team");

  const total = selectedConfigs.length;
  const isLargeSoloMatch = currentMode === "solo" && total >= 4;

  const initialStates = selectedConfigs.map((config, index) => {
    const state = createCharacterState(
      config,
      index,
      total,
      gameCanvas.width,
      gameCanvas.height,
    );
    if (isLargeSoloMatch) state.radius *= LARGE_SOLO_RADIUS_MULTIPLIER;

    if (currentMode === "team") state.teamId = selectedRedIds.has(state.id) ? 1 : 2;
    state.cooldownMultiplier = 1.0;
    state.damageMultiplier = 1.0;

    return state;
  });

  if (currentMode === "team") {
    const redTeam = initialStates.filter((state) => state.teamId === 1);
    const blueTeam = initialStates.filter((state) => state.teamId === 2);
    redTeam.forEach((state, index) => {
      state.x = state.radius * 3;
      state.y = ((index + 1) / (redTeam.length + 1)) * gameCanvas.height;
    });
    blueTeam.forEach((state, index) => {
      state.x = gameCanvas.width - state.radius * 3;
      state.y = ((index + 1) / (blueTeam.length + 1)) * gameCanvas.height;
    });
  }

  totalCountEl.textContent = total.toString();
  aliveCountEl.textContent = total.toString();

  // 게임 시작 기록 (참여 판수 증가)
  const gameModeStr = getCurrentStatsMode();
  recordGameStart(
    selectedConfigs.map((c) => c.id),
    gameModeStr,
  );

  const speedMultiplier = gameSpeedMultiplier;

  if (!gameLounge) {
    gameLounge = new GameLounge(
      gameCanvas,
      updateHUD,
      showWinner,
      updateCountdown,
      recordCharacterDeath,
    );
  }

  gameLounge.init(
    initialStates,
    speedMultiplier,
    currentMode === "team" ? teamGameType : "deathmatch",
  );
}

// Start Practice Game (Practice Mode)
function startPracticeGame() {
  if (selectedIds.size < 1) return;

  isPracticeMode = true;
  applyArenaToCanvas();

  lobbyView.classList.add("hidden");
  gameView.classList.remove("hidden");
  setHudCollapsed(false);

  const selectedConfigs = availableCharacters.filter((char) =>
    selectedIds.has(char.id),
  );

  // 더미볼 설정 정의
  const dummyConfig = {
    id: "dummy",
    name: "더미볼",
    maxHp: 999999,
    speed: 0.8, // 기본 이속 부여
    attackPower: 0,
    baseAttackRange: 0,
    skillName: "움직이는 표적",
    skillDescription:
      "대미지 측정용 무한 체력 샌드백입니다. 맵을 둥둥 떠다닙니다.",
    color: "#7f8c8d",
    skillChargeRate: 0,
    role: "Supporter" as const,
    detailedDescription:
      "대미지 측정용 무한 체력 샌드백입니다. 맵을 둥둥 떠다닙니다.",
    onUpdate(char: CharacterState) {
      char.hp = char.maxHp;
      // 속도가 일정 이하로 느려지면 지속해서 표류하도록 속도 보충
      const speed = Math.hypot(char.vx, char.vy);
      if (speed < 1.2) {
        const angle = Math.random() * Math.PI * 2;
        char.vx = Math.cos(angle) * 2.2;
        char.vy = Math.sin(angle) * 2.2;
      }
    },
  };

  const allConfigs = [...selectedConfigs, dummyConfig];
  const total = allConfigs.length;
  const initialStates = allConfigs.map((config, index) =>
    createCharacterState(
      config,
      index,
      total,
      gameCanvas.width,
      gameCanvas.height,
    ),
  );

  totalCountEl.textContent = total.toString();
  aliveCountEl.textContent = total.toString();

  const speedMultiplier = gameSpeedMultiplier;

  if (!gameLounge) {
    gameLounge = new GameLounge(
      gameCanvas,
      updateHUD,
      showWinner,
      updateCountdown,
      recordCharacterDeath,
    );
  }

  gameLounge.init(initialStates, speedMultiplier);
}

function formatHp(hp: number): string {
  return Math.max(0, Math.round(hp)).toString();
}

function getBattleBaseStatCard(fighter: CharacterState) {
  const cachedCard = battleBaseStatCards.get(fighter);
  if (cachedCard) return cachedCard;

  const character = registeredCharacters.get(rosterId(fighter));
  if (!character) return;

  const card = document.createElement("div");
  card.className = "hud-base-stats";
  card.innerHTML = `
    <div class="battle-stat-heading">기본 스탯</div>
    <dl class="battle-stat-list" aria-label="${character.name} 기본 스탯">
      ${getBattleBaseStatEntries(character).map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}
    </dl>
  `;
  battleBaseStatCards.set(fighter, card);
  return card;
}

// Update HUD lists
function updateHUD(characters: CharacterState[]) {
  // 분신(eunsu_clone)은 플레이어가 아니므로 생존자 수 카운트에서 제외
  const aliveCount = characters.filter(
    (c) => !c.isDead && !summonOwnerId(c),
  ).length;
  aliveCountEl.textContent = aliveCount.toString();

  // === 모드별 헤더 UI 실시간 업데이트 ===
  if (currentMode === "team") {
    const redTeam = characters.filter(
      (c) => c.teamId === 1 && !summonOwnerId(c),
    );
    const blueTeam = characters.filter(
      (c) => c.teamId === 2 && !summonOwnerId(c),
    );

    const redAlive = redTeam.filter((c) => !c.isDead).length;
    const blueAlive = blueTeam.filter((c) => !c.isDead).length;

    const redCurrentHp = redTeam.reduce(
      (sum, c) => sum + (c.isDead ? 0 : c.hp),
      0,
    );
    const blueCurrentHp = blueTeam.reduce(
      (sum, c) => sum + (c.isDead ? 0 : c.hp),
      0,
    );

    const totalCurrentHp = redCurrentHp + blueCurrentHp;
    let redBarWidth = 50;
    let blueBarWidth = 50;
    if (totalCurrentHp > 0) {
      redBarWidth = (redCurrentHp / totalCurrentHp) * 100;
      blueBarWidth = 100 - redBarWidth;
    } else {
      redBarWidth = 0;
      blueBarWidth = 0;
    }

    const redFill = document.getElementById("team-hp-fill-1");
    const blueFill = document.getElementById("team-hp-fill-2");
    const redAliveEl = document.getElementById("team-alive-1");
    const blueAliveEl = document.getElementById("team-alive-2");

    if (redFill) redFill.style.width = `${redBarWidth}%`;
    if (blueFill) blueFill.style.width = `${blueBarWidth}%`;
    if (redAliveEl) redAliveEl.textContent = redAlive.toString();
    if (blueAliveEl) blueAliveEl.textContent = blueAlive.toString();

    const objectiveText = document.getElementById("team-objective-text");
    const objective = gameLounge?.getTeamObjectiveState();
    if (objectiveText && objective) {
      if (objective.type === "control") {
        objectiveText.textContent = `점령전 · 🔴 ${Math.floor(objective.redScore)} / ${objective.scoreToWin}  |  🔵 ${Math.floor(objective.blueScore)} / ${objective.scoreToWin}`;
      } else if (objective.type === "relic") {
        const countdown = objective.relicWinningTeam
          ? ` · ${objective.relicWinningTeam === 1 ? "🔴" : "🔵"} 승리까지 ${Math.max(0, objective.relicWinCountdown).toFixed(1)}초`
          : "";
        const phase = objective.relicDeathmatchPhase ? " · ⚔️ 데스매치 단계 (부활 없음)" : "";
        objectiveText.textContent = `보석 쟁탈전 · 🔴 ${objective.redRelics}/${objective.relicGoal}  |  🔵 ${objective.blueRelics}/${objective.relicGoal}${countdown}${phase}`;
      } else {
        objectiveText.textContent = "데스매치 · 전원 섬멸";
      }
    }
  }

  // 소환물은 참가자 상태 목록에서 제외한다.
  const sorted = [...characters]
    .filter((char) => !summonOwnerId(char))
    .sort((a, b) => {
      if (a.isDead && !b.isDead) return 1;
      if (!a.isDead && b.isDead) return -1;
      if (!a.isDead && !b.isDead) {
        return b.hp / b.maxHp - a.hp / a.maxHp;
      }
      return 0;
    });

  hudList.innerHTML = "";
  sorted.forEach((char) => {
    const hpPercent = (char.hp / char.maxHp) * 100;
    const skillPercent = char.skillGauge;
    const profile = registeredCharacters.get(rosterId(char))?.profile;
    const isSkillReady = char.skillGauge >= 100;
    const statusEffects = char.isDead ? [] : getCharacterStatusEffects(char);
    const statusBadges = statusEffects.map((effect) => `
      <span class="hud-status-chip" style="--status-color: ${effect.color}">
        <span class="hud-status-icon">${effect.icon}</span>
        <span>${effect.label}</span>
        <strong>${Math.max(0, effect.timeLeft).toFixed(1)}s</strong>
      </span>
    `).join("");
    const inventory = char.battleItems;
    const itemDetails = (inventory?.equipment ?? []).map((item) => {
      const effect = item.effect;
      const state = inventory?.effects[item.id];
      const condition = char.isDead || !effect || !state ? "" : [
        state.remaining > 0 && `활성 ${state.remaining.toFixed(1)}초`,
        effect.type === "contactCharge" && state.contacts > 0 && `충돌 ${state.contacts}/${effect.contacts}`,
        state.activations >= effect.activationLimit ? "재발동 종료"
          : state.cooldown > 0 && `재사용 ${state.cooldown.toFixed(1)}초`,
      ].filter(Boolean).join(" · ");
      return `
        <div class="hud-item-detail" data-item-grade="${item.grade}">
          <dt>${item.name} <span class="equipment-tag">${ITEM_GRADES[item.grade].label} · ${EQUIPMENT_CATEGORIES[item.category]}</span></dt>
          <dd>${equipmentDescriptions.get(item.id)}${condition ? ` <strong class="equipment-live-state">${condition}</strong>` : ""}</dd>
        </div>`;
    }).join("");
    const battleStats = !char.isDead && inventory?.equipment.length ? getBasicAttackStats(char) : undefined;

    const item = document.createElement("div");
    item.className = `hud-item ${char.isDead ? "dead" : ""}`;

    if (char.skillActive && !char.isDead) {
      item.style.borderColor = char.color;
      item.style.boxShadow = `0 0 10px ${char.color}`;
    }

    // 팀 식별 비주얼 오프셋
    let teamIndicatorClass = "";
    if (currentMode === "team") {
      teamIndicatorClass =
        char.teamId === 1 ? "team-indicator-1" : "team-indicator-2";
    }

    item.innerHTML = `
      <div class="hud-avatar">
        ${getAvatarHTML(char.name, char.image, teamIndicatorClass)}
      </div>
      <div class="hud-info">
        <div class="hud-name-row">
          <span style="color: ${char.color}" title="${profile?.movement ?? char.name}">${char.name}</span>
          <span class="hud-hp-text">${char.isDead ? "탈락" : `${formatHp(char.hp)}/${formatHp(char.maxHp)}`}</span>
        </div>
        <!-- HP Bar -->
        <div class="bar-container" style="margin-bottom: 4px;">
          <div class="bar bar-hp" style="width: ${hpPercent}%; background: ${char.isDead ? "#333" : ""};"></div>
        </div>
        <!-- Skill Bar -->
        <div class="bar-container">
          <div class="bar bar-skill" style="width: ${skillPercent}%; background: ${char.isDead ? "#333" : isSkillReady ? "#ffd700" : ""};"></div>
        </div>
      </div>
      ${statusBadges || battleStats || itemDetails ? `<div class="hud-effects">
        ${statusBadges ? `<div class="hud-status-list">${statusBadges}</div>` : ""}
        ${battleStats ? `<div class="hud-equipment-stats"><strong>장비 적용</strong> 공격력 ${formatCombatNumber(battleStats.attackPower)} · 방어력 ${formatCombatNumber(getDefense(char))} · 평타 치명타율 ${formatCombatNumber(battleStats.criticalChance * 100)}%</div>` : ""}
        ${itemDetails ? `<dl class="hud-item-details battle-equipment-grid" aria-label="시작 장비">${itemDetails}</dl>` : ""}
      </div>` : ""}
      ${isSkillReady && !char.isDead ? '<div class="skill-indicator">READY</div>' : ""}
      ${char.skillActive && !char.isDead ? '<div class="skill-indicator" style="color: #ff3366;">ACTIVE</div>' : ""}
    `;

    const baseStatCard = getBattleBaseStatCard(char);
    if (baseStatCard) item.querySelector(".hud-info")?.after(baseStatCard);
    hudList.appendChild(item);
  });
}

// Countdown handler
function updateCountdown(seconds: number) {
  if (seconds > 0) {
    countdownOverlay.classList.remove("hidden");
    countdownNumber.textContent = seconds.toString();
    gameStatusText.textContent = "전투 준비 중...";
  } else {
    countdownOverlay.classList.add("hidden");
    gameStatusText.textContent = "BATTLE!";
  }
}

function renderEquipmentResults(fighters: CharacterState[]) {
  const rows = fighters.flatMap((fighter) => (fighter.battleItems?.equipment ?? []).flatMap((item) => {
    const state = fighter.battleItems?.effects[item.id];
    if (!state) return [];
    const values = [
      state.activations > 0 && `발동 ${state.activations}회`,
      state.bonusDamage > 0 && `추가 피해 ${formatCombatNumber(state.bonusDamage)}`,
      state.mitigated > 0 && `피해 감소 ${formatCombatNumber(state.mitigated)}`,
      state.absorbed > 0 && `흡수 ${formatCombatNumber(state.absorbed)}`,
      state.healed > 0 && `회복 ${formatCombatNumber(state.healed)}`,
      state.gauge > 0 && `충전 ${formatCombatNumber(state.gauge)}%p`,
      state.activeSeconds > 0 && `활성 ${formatCombatNumber(state.activeSeconds)}초`,
    ].filter(Boolean);
    if (!values.length) return [];
    return [`<div class="hud-item-detail" data-item-grade="${item.grade}">
      <dt>${fighter.name} · ${item.name}</dt><dd>${values.join(" · ")}</dd>
    </div>`];
  }));
  return rows.length ? `<details class="battle-equipment-results">
    <summary>장비 발동 및 기여</summary><dl class="hud-item-details">${rows.join("")}</dl>
  </details>` : "";
}

// Game End & Show Winner
function showWinner(winner: CharacterState | null, allChars: CharacterState[], endedByTimeLimit: boolean) {
  gameStatusText.textContent = "게임 종료";
  const winnerTitle = winnerModal.querySelector(".winner-title") as HTMLElement | null;

  // 승리 정보 기록 (승리 판수 증가 및 티어 갱신)
  const gameModeStr = currentMode === "solo" ? allChars.filter((char) => !summonOwnerId(char)).length.toString() : getCurrentStatsMode();
  recordGameEnd(winner, allChars, gameModeStr);
  if (isPracticeMode) {
    const player = allChars.find(
      (c) => c.id !== "dummy" && !summonOwnerId(c),
    );
    if (player) {
      winnerInfo.innerHTML = `
        <div class="win-avatar">
          ${getAvatarHTML(player.name, player.image)}
        </div>
        <div class="win-name" style="color: ${player.color}">${player.name}</div>
        <div class="win-desc">연습 시뮬레이션이 종료되었습니다.</div>
        <div class="char-stats" style="margin-top: 1.5rem; width: 100%;">
          <div class="stat-row">
            <span>가한 총 대미지</span>
            <span class="stat-val" style="color: var(--neon-cyan);">${formatCombatNumber(player.totalDamageDealt ?? 0)}</span>
          </div>
        </div>
        ${renderEquipmentResults([player])}
      `;
    }
    winnerModal.classList.remove("hidden");
    return;
  }

  const realChars = allChars.filter(
    (char) => !summonOwnerId(char) && char.id !== "dummy",
  );
  const mvp = realChars.find((c) => c.isMvp) || winner || realChars[0];
  const sorted = [...realChars].sort(
    (a, b) => (a.rank || 99) - (b.rank || 99),
  );

  // 모드별 팀 승리 배너 정의
  let modeWinnerBanner = "";
  if (currentMode === "team") {
    const winningTeam = winner?.teamId;
    const ruleName = teamGameType === "control" ? "점령전" : teamGameType === "relic" ? "보석 쟁탈전" : "데스매치";
    if (winnerTitle) winnerTitle.textContent = "TEAM RESULT";

    if (winningTeam === 1) {
      modeWinnerBanner = `
        <div style="background: rgba(255,59,48,0.15); border: 2.5px solid #ff3b30; color: #ff3b30; font-size: 1.3rem; font-weight: 800; text-align: center; padding: 0.75rem; border-radius: 10px; margin-bottom: 1.2rem; font-family: 'Orbit', sans-serif; text-shadow: 0 0 8px rgba(255,59,48,0.4); box-shadow: 0 0 20px rgba(255,59,48,0.15);">
          🔴 RED TEAM WIN! · ${ruleName}
        </div>
      `;
    } else if (winningTeam === 2) {
      modeWinnerBanner = `
        <div style="background: rgba(0,122,255,0.15); border: 2.5px solid #007aff; color: #007aff; font-size: 1.3rem; font-weight: 800; text-align: center; padding: 0.75rem; border-radius: 10px; margin-bottom: 1.2rem; font-family: 'Orbit', sans-serif; text-shadow: 0 0 8px rgba(0,122,255,0.4); box-shadow: 0 0 20px rgba(0,122,255,0.15);">
          🔵 BLUE TEAM WIN! · ${ruleName}
        </div>
      `;
    } else {
      modeWinnerBanner = `
        <div style="background: rgba(255,255,255,0.06); border: 2.5px solid rgba(255,255,255,0.15); color: #fff; font-size: 1.3rem; font-weight: 800; text-align: center; padding: 0.75rem; border-radius: 10px; margin-bottom: 1.2rem; font-family: 'Orbit', sans-serif;">
          🤝 무승부 (DRAW)
        </div>
      `;
    }
  } else if (winnerTitle) {
    winnerTitle.textContent = winner ? (endedByTimeLimit ? `${winner.name} 우승` : "VICTORY!") : "무승부";
  }

  let timeLimitSummary = "";
  if (endedByTimeLimit) {
    if (currentMode === "team") {
      const { 1: redHp, 2: blueHp } = getRemainingTeamHp(allChars);
      timeLimitSummary = `90초 종료 · 남은 체력 레드 ${formatCombatNumber(redHp)} HP / 블루 ${formatCombatNumber(blueHp)} HP`;
    } else {
      timeLimitSummary = winner
        ? `90초 종료 · 우승자 남은 체력 ${formatCombatNumber(winner.hp)} HP`
        : "90초 종료 · 남은 체력 판정";
    }
  }

  // Build MVP card HTML
  const mvpScore = mvp.mvpScore
    ? Math.round(mvp.mvpScore)
    : 0;
  const mvpKills = mvp.kills;
  const mvpDmg = formatCombatNumber(mvp.totalDamageDealt ?? 0);
  const topDamage = [...realChars].sort((a, b) => (b.totalDamageDealt || 0) - (a.totalDamageDealt || 0))[0];
  const topTaken = [...realChars].sort((a, b) => (b.totalDamageTaken || 0) - (a.totalDamageTaken || 0))[0];
  const topCc = [...realChars].sort((a, b) => (b.totalCcDuration || 0) - (a.totalCcDuration || 0))[0];
  const topReflect = [...realChars].sort((a, b) => (b.reflectedDamage || 0) - (a.reflectedDamage || 0))[0];
  const topObjective = [...realChars].sort((a, b) => (b.objectiveContribution || 0) - (a.objectiveContribution || 0))[0];
  const objectiveMetric = teamGameType === 'control' ? '점령' : '보석';
  const highlights = [
    topDamage && `🔥 최다 피해 <b>${topDamage.name}</b> ${Math.round(topDamage.totalDamageDealt || 0)}`,
    topTaken && `🛡 최다 피격 <b>${topTaken.name}</b> ${Math.round(topTaken.totalDamageTaken || 0)}`,
    topCc && (topCc.totalCcDuration || 0) > 0 ? `💫 CC 기여 <b>${topCc.name}</b> ${(topCc.totalCcDuration || 0).toFixed(1)}초` : null,
    topReflect && (topReflect.reflectedDamage || 0) > 0 ? `🪞 반사 피해 <b>${topReflect.name}</b> ${Math.round(topReflect.reflectedDamage || 0)}` : null,
    currentMode === 'team' && topObjective ? `🎯 ${objectiveMetric} 기여 <b>${topObjective.name}</b> ${teamGameType === 'control' ? `${(topObjective.objectiveContribution || 0).toFixed(1)}초` : `${topObjective.objectiveContribution || 0}개`}` : null,
  ].filter(Boolean).map((item) => `<div class="battle-highlight">${item}</div>`).join('');

  let html = `
    ${modeWinnerBanner}
    ${timeLimitSummary ? `<div class="win-desc">${timeLimitSummary}</div>` : ""}
    <!-- MVP Spotlight Section -->
    <div class="mvp-spotlight-card" style="width: 100%; border: 1px solid ${mvp.color}40; box-shadow: 0 0 15px ${mvp.color}20;">
      <div class="mvp-badge" style="background: ${mvp.color}; color: #000; box-shadow: 0 0 10px ${mvp.color}80;">🎖️ MATCH MVP</div>
      <div class="mvp-avatar-container">
        ${getAvatarHTML(mvp.name, mvp.image, "mvp-avatar")}
      </div>
      <div class="mvp-name" style="color: ${mvp.color}">${mvp.name}</div>
      <div class="mvp-stats-grid">
        <div class="mvp-stat-box">
          <div class="mvp-stat-label">⚔️ 처치</div>
          <div class="mvp-stat-val">${mvpKills}</div>
        </div>
        <div class="mvp-stat-box">
          <div class="mvp-stat-label">🔥 가한 대미지</div>
          <div class="mvp-stat-val">${mvpDmg}</div>
        </div>
        <div class="mvp-stat-box">
          <div class="mvp-stat-label">⭐ MVP 점수</div>
          <div class="mvp-stat-val" style="color: var(--neon-yellow);">${mvpScore}</div>
        </div>
      </div>
    </div>

    <div class="battle-highlights">
      <div class="standings-header">📊 전투 하이라이트</div>
      <div class="battle-highlight-grid">${highlights}</div>
    </div>

    ${renderEquipmentResults(sorted)}

    <!-- Rankings Section -->
    <div class="standings-container">
      <div class="standings-header">🏆 최종 순위 결과</div>
      <div class="standings-list">
        ${sorted
          .map((char, index) => {
            const rank = char.rank || index + 1;
            const isWinner = currentMode === "team"
              ? winner !== null && char.teamId === winner.teamId
              : char.id === winner?.id;
            const rankBadgeClass =
              rank === 1
                ? "rank-gold"
                : rank === 2
                  ? "rank-silver"
                  : rank === 3
                    ? "rank-bronze"
                    : "rank-normal";
            const kills = char.kills;
            const damage = char.totalDamageDealt || 0;
            const taken = char.totalDamageTaken || 0;
            const cc = char.totalCcDuration || 0;
            const reflect = char.reflectedDamage || 0;
            const objective = char.objectiveContribution || 0;
            const hpStatus = char.isDead
              ? '<span style="color: #ff3366;">탈락</span>'
              : `<span style="color: #39ff14;">${endedByTimeLimit ? formatCombatNumber(char.hp) : formatHp(char.hp)} HP</span>`;

            return `
            <div class="standing-item ${isWinner ? "winner-item" : ""}">
              <div class="standing-rank-badge ${rankBadgeClass}">${rank}</div>
              <div class="standing-avatar">
                ${getAvatarHTML(char.name, char.image, "standing-avatar-img")}
              </div>
              <div class="standing-name-col">
                <span class="standing-name" style="color: ${char.color}">${char.name}</span>
                <span class="standing-hp-status">${hpStatus}</span>
              </div>
              <div class="standing-stat-col">
                <span class="standing-stat-label">K/D</span>
                <span class="standing-stat-val">${kills}킬 / ${formatCombatNumber(damage)}딜</span>
              </div>
              <div class="standing-detail-stats">
                <span>🛡 ${formatCombatNumber(taken)}</span>
                <span>💫 ${cc.toFixed(1)}s</span>
                ${reflect > 0 ? `<span>🪞 ${formatCombatNumber(reflect)}</span>` : ''}
                ${currentMode === 'team' ? `<span>🎯 ${teamGameType === 'control' ? `${objective.toFixed(1)}s` : `${objective}개`}</span>` : ''}
              </div>
            </div>
          `;
          })
          .join("")}
      </div>
    </div>
  `;

  winnerInfo.innerHTML = html;
  winnerModal.classList.remove("hidden");
}

// Close Winner Modal and go to Lobby
function closeWinnerModal() {
  winnerModal.classList.add("hidden");
  goBackToLobby();
}

function goBackToLobby() {
  if (gameView.classList.contains("is-focus-mode")) void setFocusMode(false);
  isPracticeMode = false;
  if (gameLounge) {
    gameLounge.stop();
  }
  gameView.classList.add("hidden");
  delete gameView.dataset.mode;
  lobbyView.classList.remove("hidden");
  initLobby();
}

function startRandomGame() {
  const shuffled = [...availableCharacters];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
  }

  selectedIds.clear();
  selectedRedIds.clear();
  selectedBlueIds.clear();

  if (currentMode === "team") {
    shuffled.slice(0, 6).forEach((character, index) => {
      selectedIds.add(character.id);
      (index < 3 ? selectedRedIds : selectedBlueIds).add(character.id);
    });
  } else {
    const count = /^[2-6]$/.test(selectedStatsMode)
      ? Number(selectedStatsMode)
      : 2;
    shuffled.slice(0, count).forEach((character) => selectedIds.add(character.id));
  }

  initLobby(true);
  updateStartButtonState();
  startGame();
}

// Listeners
startBtn.addEventListener("click", () => startGame());
backToLobbyBtn.addEventListener("click", goBackToLobby);
modalCloseBtn.addEventListener("click", closeWinnerModal);
randomStartBtn.addEventListener("click", startRandomGame);

const practiceStartBtn = document.getElementById("practice-start-btn");
if (practiceStartBtn) {
  practiceStartBtn.addEventListener("click", startPracticeGame);
}

if (openStatsBtn && statsCenterModal) {
  openStatsBtn.addEventListener("click", () => {
    statsCenterModal.classList.remove("hidden");
    renderTierList();
  });
}

if (closeStatsBtn && statsCenterModal) {
  closeStatsBtn.addEventListener("click", () => {
    statsCenterModal.classList.add("hidden");
  });
}

if (resetStatsBtn) {
  resetStatsBtn.addEventListener("click", async () => {
    const confirmed = window.confirm(
      "모든 전적, 피해량, 상성, 1대1 티어 기록을 삭제할까요? 이 작업은 되돌릴 수 없습니다.",
    );
    if (!confirmed) return;

    const originalLabel = resetStatsBtn.textContent;
    resetStatsBtn.disabled = true;
    resetStatsBtn.textContent = "전적 초기화 중…";

    try {
      const result = await convexClient.mutation(api.stats.resetMatchHistory, {
        confirmation: "RESET_MATCH_HISTORY",
      });
      alert(
        result.scheduled
          ? "전적 DB 정리를 시작했습니다. 데이터 양에 따라 잠시 후 모두 비워집니다."
          : "전적 DB를 초기화했습니다.",
      );
    } catch (error) {
      console.error("Failed to reset match history", error);
      alert("전적 초기화에 실패했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      resetStatsBtn.disabled = false;
      resetStatsBtn.textContent = originalLabel;
    }
  });
}

function subscribeToGlobalData() {
  if (statsUnsubscribe) statsUnsubscribe();
  if (countersUnsubscribe) countersUnsubscribe();
  if (damageRankingUnsubscribe) damageRankingUnsubscribe();

  const mode = selectedStatsMode;

  statsUnsubscribe = convexClient.onUpdate(
    api.stats.getStats,
    { mode },
    (statsList) => {
      currentGlobalStats = statsList.filter((item) => registeredCharacters.has(item.characterId));
      updateLobbyUI();
    },
  );

  countersUnsubscribe = convexClient.onUpdate(
    api.stats.getCounters,
    { mode },
    (countersList) => {
      currentGlobalCounters = countersList.filter(
        (item) => registeredCharacters.has(item.victimId) && registeredCharacters.has(item.killerId),
      );
      updateLobbyUI();
    },
  );

  damageRankingUnsubscribe = convexClient.onUpdate(
    api.stats.getDamageRanking,
    { mode },
    (rankingList) => {
      currentGlobalDamageRanking = rankingList.filter((item) =>
        availableCharacters.some((character) => character.id === item.characterId),
      );
      updateLobbyUI();
    },
  );


}

function updateLobbyUI() {
  calculateDynamicTiers();

  // 티어표 채우기
  renderTierList();

  // 평균 가한 피해량 랭킹 채우기 (Convex 서버에서 계산 및 정렬 완료된 데이터를 직접 렌더링)
  if (damageRankingWrapper) {
    damageRankingWrapper.innerHTML = "";

    // 최대 평균 피해량을 계산해 바 비례 너비 산출
    const maxAvgDmg = currentGlobalDamageRanking.reduce(
      (max, item) => Math.max(max, item.avgDamageDealt),
      1,
    );

    currentGlobalDamageRanking.forEach((item, index) => {
      const char = availableCharacters.find((c) => c.id === item.characterId);
      if (!char) return;

      const rank = index + 1;
      const rankClass =
        rank === 1
          ? "first"
          : rank === 2
            ? "second"
            : rank === 3
              ? "third"
              : "";
      const percent = (item.avgDamageDealt / maxAvgDmg) * 100;

      const rankItem = document.createElement("div");
      rankItem.className = "dmg-rank-item";
      rankItem.innerHTML = `
        <span class="dmg-rank-num ${rankClass}">${rank}</span>
        <span class="dmg-rank-name" style="color: ${char.color};">${char.name}</span>
        <div class="dmg-rank-bar-container">
          <div class="dmg-rank-bar" style="width: ${percent}%; background: linear-gradient(90deg, ${char.color} 0%, rgba(255,255,255,0.1) 100%);"></div>
        </div>
        <span class="dmg-rank-val">${item.avgDamageDealt.toFixed(1)} <span style="font-size: 0.65rem; opacity: 0.6;">(${item.games}판)</span></span>
      `;
      damageRankingWrapper.appendChild(rankItem);
    });
  }

  // 티어표 가시성 토글
  if (lobbyTotalGames < 10) {
    if (tierListNotice) tierListNotice.classList.remove("hidden");
    if (tierRowsWrapper) tierRowsWrapper.classList.add("hidden");
  } else {
    if (tierListNotice) tierListNotice.classList.add("hidden");
    if (tierRowsWrapper) tierRowsWrapper.classList.remove("hidden");
  }

  // 캐릭터 카드들 내용 실시간 갱신 (승률, 전적 수치 등)
  const cards = Array.from(characterListContainer.children) as HTMLElement[];
  cards.forEach((card) => {
    const charId = card.dataset.id;
    if (!charId) return;
    const char = availableCharacters.find((c) => c.id === charId);
    if (!char) return;

    // 티어 뱃지 갱신
    const currentTier = char.tier || "C";
    const badge = card.querySelector(".tier-card-badge") as HTMLElement;
    if (badge) {
      badge.className = `tier-card-badge tier-badge-${currentTier.toLowerCase()}`;
      badge.textContent = currentTier;
    }

    const statsRecord = getStoredStats();
    const mode = selectedStatsMode;
    const stats = statsRecord[mode] || {};
    const s = stats[char.id] || {
      wins: 0,
      games: 0,
      damageDealt: 0,
      damageTaken: 0,
      rankSum: 0,
      mvpCount: 0,
    };
    const winRate = s.games > 0 ? (s.wins / s.games) * 100 : 0;

    // 승률 및 전적 판수 갱신
    const winRateVal = card.querySelector(".text-neon-yellow") as HTMLElement;
    if (winRateVal) {
      winRateVal.textContent = `${winRate.toFixed(1)}% (${s.wins}승/${s.games}판)`;
    }

    const rankSum = s.rankSum || 0;
    const mvpCount = s.mvpCount || 0;
    const avgRank = s.games > 0 ? (rankSum / s.games).toFixed(1) : "-";

    const avgRankVal = card.querySelector(".avg-rank-val") as HTMLElement;
    if (avgRankVal) {
      avgRankVal.textContent = `${avgRank}위`;
    }
    const mvpCountVal = card.querySelector(".mvp-count-val") as HTMLElement;
    if (mvpCountVal) {
      mvpCountVal.textContent = `${mvpCount}회`;
    }

    // 대미지 및 카운터 정보 갱신
    const countersAll = getStoredCounters();
    const modeCounters = countersAll[mode] || {};

    const myDeathRecords = modeCounters[char.id] || {};
    let worstKillerId = "";
    let worstKillerCount = 0;
    for (const [kId, count] of Object.entries(myDeathRecords)) {
      if (count > worstKillerCount) {
        worstKillerCount = count;
        worstKillerId = kId;
      }
    }
    const worstKillerName = worstKillerId
      ? registeredCharacters.get(worstKillerId)?.name || "없음"
      : "없음";
    const worstKillerStr = worstKillerId
      ? `${worstKillerName} (${worstKillerCount}데스)`
      : "없음";

    let bestVictimId = "";
    let bestVictimCount = 0;
    for (const [victimId, killerRecords] of Object.entries(modeCounters)) {
      const killedByMe = killerRecords[char.id] || 0;
      if (killedByMe > bestVictimCount) {
        bestVictimCount = killedByMe;
        bestVictimId = victimId;
      }
    }
    const bestVictimName = bestVictimId
      ? registeredCharacters.get(bestVictimId)?.name || "없음"
      : "없음";
    const bestVictimStr = bestVictimId
      ? `${bestVictimName} (${bestVictimCount}킬)`
      : "없음";

    const greenEls = card.querySelectorAll(".char-history .text-neon-green");
    const redEls = card.querySelectorAll(".char-history .text-neon-red");

    // 1. Damage Dealt (1st green)
    if (greenEls[0]) greenEls[0].textContent = formatCombatNumber(s.damageDealt);
    // 2. Best Victim (2nd green)
    if (greenEls[1]) greenEls[1].textContent = bestVictimStr;

    // 3. Damage Taken (1st red)
    if (redEls[0]) redEls[0].textContent = formatCombatNumber(s.damageTaken);
    // 4. Worst Killer (2nd red)
    if (redEls[1]) redEls[1].textContent = worstKillerStr;
  });
}

// ==========================================
// 캐릭터 상세 모달 및 역할군 필터 이벤트 핸들링
// ==========================================
const detailCloseBtn = document.getElementById("detail-close-btn");
const charDetailModal = document.getElementById("char-detail-modal");

if (detailCloseBtn && charDetailModal) {
  detailCloseBtn.addEventListener("click", () => {
    charDetailModal.classList.add("hidden");
  });

  // 모달 영역 외 바깥 클릭 시 닫기
  charDetailModal.addEventListener("click", (e) => {
    if (e.target === charDetailModal) {
      charDetailModal.classList.add("hidden");
    }
  });
}

// 역할군 필터 탭 바인딩
const roleTabs = document.querySelectorAll(".role-tab");
roleTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    roleTabs.forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    currentRoleFilter = tab.getAttribute("data-role") || "all";
    initLobby(true); // 선택 상태 보존
  });
});

function openCharacterDetail(charId: string) {
  const char = availableCharacters.find((c) => c.id === charId);
  if (!char) return;

  if (!charDetailModal) return;

  // 이름 주입
  const nameEl = document.getElementById("detail-char-name");
  if (nameEl) nameEl.textContent = char.name;

  // 역할군 배지 주입
  const roleEl = document.getElementById("detail-char-role-badge");
  if (roleEl) {
    const roleMap: Record<string, { label: string; color: string }> = {
      Nuker: { label: "🔥 누커", color: "#ff3366" },
      Sniper: { label: "🎯 저격수", color: "#ff2d55" },
      Speedster: { label: "⚡ 기동형", color: "#ffd700" },
      Guardian: { label: "🛡️ 수호형", color: "#33cc66" },
      Juggernaut: { label: "🦖 돌격형", color: "#ff8c00" },
      Disabler: { label: "🌀 제어형", color: "#00bfff" },
      Summoner: { label: "🌪️ 소환형", color: "#ff007f" },
      Specialist: { label: "🎰 변수형", color: "#9933ff" },
      Supporter: { label: "🧪 지원형", color: "#888888" },
    };
    const roleInfo = roleMap[char.role] || {
      label: char.role,
      color: "#888888",
    };
    roleEl.textContent = roleInfo.label;
    roleEl.style.backgroundColor = `${roleInfo.color}25`;
    roleEl.style.border = `1px solid ${roleInfo.color}80`;
    roleEl.style.color = roleInfo.color;
  }

  // 아바타 렌더링
  const avatarContainer = document.getElementById(
    "detail-char-avatar-container",
  );
  if (avatarContainer) {
    avatarContainer.innerHTML = getAvatarHTML(
      char.name,
      char.image,
      "detail-avatar-img",
    );
    const avatarEl = avatarContainer.firstElementChild as HTMLElement;
    if (avatarEl) {
      avatarEl.style.width = "70px";
      avatarEl.style.height = "70px";
      avatarEl.style.border = `2px solid ${char.color}`;
      avatarEl.style.boxShadow = `0 0 12px ${char.color}50`;
      if (avatarEl.classList.contains("avatar-text")) {
        avatarEl.style.background = `radial-gradient(circle, ${char.color}35 0%, rgba(0,0,0,0.6) 100%)`;
      }
    }
  }

  // 상세 설명 주입
  const descEl = document.getElementById("detail-char-desc");
  if (descEl) descEl.textContent = char.detailedDescription;

  const profileEl = document.getElementById("detail-character-profile");
  if (profileEl) {
    const { archetype, secondary, movement, trigger, strength, weakness } = char.profile;
    const entries = document.createDocumentFragment();
    for (const [label, value] of [
      ["전투 유형", [archetype, secondary].filter(Boolean).join(" · ")],
      ["이동 방식", movement],
      ["스킬 발동", SKILL_TRIGGER_LABELS[trigger]],
      ["강점", strength],
      ["약점", weakness],
      ["패시브 · 고유 자원", char.passiveDescription ?? "—"],
    ]) {
      const term = document.createElement("dt");
      term.textContent = label;
      const description = document.createElement("dd");
      description.textContent = value;
      entries.append(term, description);
    }
    profileEl.replaceChildren(entries);
  }

  const physicsEl = document.getElementById("detail-physics-stats");
  if (physicsEl) {
    const entries = document.createDocumentFragment();
    for (const [label, value] of getBattlePhysicsStatEntries(char)) {
      const name = document.createElement("dt");
      name.textContent = label;
      const stat = document.createElement("dd");
      stat.textContent = value;
      entries.append(name, stat);
    }
    physicsEl.replaceChildren(entries);
  }

  const damageSourcesEl = document.getElementById("detail-damage-sources");
  if (damageSourcesEl) {
    const damageSources = [...(char.damageSources ?? [])];
    if (!char.replaceBasicAttack) {
      damageSources.unshift({
        label: "기본 공격",
        kind: char.attackPower > 0 ? DEFAULT_BASIC_DAMAGE_KIND : "none",
      });
    }
    const entries = document.createDocumentFragment();
    for (const source of damageSources) {
      const attack = document.createElement("dt");
      attack.textContent = source.label;
      const damageType = document.createElement("dd");
      damageType.textContent = DAMAGE_SOURCE_LABELS[source.kind];
      entries.append(attack, damageType);
    }
    damageSourcesEl.replaceChildren(entries);
  }

  const fit = CHARACTER_EQUIPMENT_FIT[char.id];
  const equipmentNote = document.getElementById("detail-equipment-note");
  const equipmentList = document.getElementById("detail-equipment-list");
  if (equipmentNote && equipmentList) {
    const excluded = EQUIPMENT_ITEMS.filter((item) => !supportsEquipment(char, item)).map(({ name }) => name);
    equipmentNote.textContent = [fit?.note, excluded.length && `추첨 제외 · ${excluded.join(", ")}`].filter(Boolean).join(" ");
    equipmentList.innerHTML = (fit?.featured ?? []).map((id) => {
      const item = EQUIPMENT_ITEMS.find((equipment) => equipment.id === id);
      if (!item) return "";
      return `<div class="hud-item-detail" data-item-grade="${item.grade}">
        <dt>${item.name}</dt><dd>${equipmentDescriptions.get(id)}</dd>
      </div>`;
    }).join("");
  }

  const damageKinds = Object.keys(MATCHUP_DAMAGE_LABELS) as MatchupDamageKind[];
  const resistances: string[] = [];
  const weaknesses: string[] = [];
  for (const kind of damageKinds) {
    const percent = getDamageTakenPercent(char.damageTakenPercent, kind);
    const label = `${MATCHUP_DAMAGE_LABELS[kind]} ${percent}%`;
    if (percent < 100) resistances.push(label);
    if (percent > 100) weaknesses.push(label);
  }
  const resistanceEl = document.getElementById("detail-matchup-resistances");
  if (resistanceEl) resistanceEl.textContent = `저항 · ${resistances.join(" · ")}`;
  const weaknessEl = document.getElementById("detail-matchup-weaknesses");
  if (weaknessEl) weaknessEl.textContent = `약점 · ${weaknesses.join(" · ")}`;

  // 스탯 게이지 채우기
  const baseStats = getBaseCharacterStats(char);
  const hpPercent = Math.min(100, (baseStats.maxHp / 200) * 100);
  const hpBar = document.getElementById("detail-stat-bar-hp");
  if (hpBar) hpBar.style.width = `${hpPercent}%`;
  const hpVal = document.getElementById("detail-stat-val-hp");
  if (hpVal) hpVal.textContent = baseStats.maxHp.toString();

  const atkPercent = Math.min(100, (baseStats.attackPower / 30) * 100);
  const atkBar = document.getElementById("detail-stat-bar-atk");
  if (atkBar) atkBar.style.width = `${atkPercent}%`;
  const atkVal = document.getElementById("detail-stat-val-atk");
  if (atkVal) atkVal.textContent = baseStats.attackPower.toString();

  const speedPercent = Math.min(100, (baseStats.speed / 2.0) * 100);
  const speedBar = document.getElementById("detail-stat-bar-speed");
  if (speedBar) speedBar.style.width = `${speedPercent}%`;
  const speedVal = document.getElementById("detail-stat-val-speed");
  if (speedVal) speedVal.textContent = `${formatCombatNumber(baseStats.speed)}x`;
  const defenseVal = document.getElementById("detail-stat-val-defense");
  if (defenseVal) defenseVal.textContent = formatCombatNumber(baseStats.defense);
  const criticalChanceVal = document.getElementById("detail-stat-val-critical-chance");
  if (criticalChanceVal) criticalChanceVal.textContent = `${formatCombatNumber(baseStats.criticalChance * 100)}%`;
  const criticalMultiplierVal = document.getElementById("detail-stat-val-critical-multiplier");
  if (criticalMultiplierVal) criticalMultiplierVal.textContent = `${formatCombatNumber(baseStats.criticalMultiplier)}배`;
  const radiusVal = document.getElementById("detail-stat-val-radius");
  if (radiusVal) radiusVal.textContent = `${baseStats.radius}px`;
  const rangeVal = document.getElementById("detail-stat-val-range");
  if (rangeVal) rangeVal.textContent = `${baseStats.baseAttackRange}px`;
  const chargeVal = document.getElementById("detail-stat-val-charge");
  if (chargeVal) chargeVal.textContent = `${formatCombatNumber(baseStats.skillChargeRate)}%p/초`;

  // 스킬 정보
  const skillNameEl = document.getElementById("detail-skill-name");
  if (skillNameEl) {
    skillNameEl.textContent = char.skillName;
    skillNameEl.style.color = char.color;
  }
  const skillDescEl = document.getElementById("detail-skill-desc");
  if (skillDescEl) skillDescEl.textContent = char.skillDescription;

  charDetailModal.classList.remove("hidden");
}

// Initialize Game Mode Tab Selection
function initModeSelection() {
  const modeTabs = document.querySelectorAll<HTMLButtonElement>(".mode-tab");
  const modeDesc = document.getElementById("mode-desc");

  const modeDescriptions: Record<string, string> = {
    solo: "⚔️ 개인전: 최후의 1인이 승리하는 배틀로얄 방식입니다. (최소 2명 선택 필요)",
    team: "🔴🔵 팀전: 레드팀과 블루팀으로 나뉘어 전면전을 펼칩니다. 아군 킬(Friendly Fire)은 면역입니다.",
    prediction: "경기 전에 승자를 고르고 포인트를 걸면, 1대1 경기를 관전한 뒤 결과에 따라 정산됩니다.",
  };

  modeTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const selectedMode = tab.dataset.mode;
      if (selectedMode !== "solo" && selectedMode !== "team" && selectedMode !== "prediction") return;
      modeTabs.forEach((candidate) => {
        candidate.classList.toggle("active", candidate === tab);
        candidate.setAttribute("aria-pressed", String(candidate === tab));
      });

      if (modeDesc) modeDesc.textContent = modeDescriptions[selectedMode];
      void setPredictionsMode(selectedMode === "prediction");
      if (selectedMode === "prediction" || selectedMode === currentMode) return;
      currentMode = selectedMode;
      updateTeamGameTypeVisibility();
      updateStatsModeControls(selectedMode);

      // 모드 변경 시 선택 정보 초기화
      selectedIds.clear();
      selectedRedIds.clear();
      selectedBlueIds.clear();

      // 로비 재렌더링하여 모드별 특화 UI 동기화
      initLobby(false);
    });
  });
}

function initCombatSettings() {
  const effectsButton = document.getElementById("reduce-effects");
  if (effectsButton) {
    effectsButton.setAttribute("aria-pressed", String(GameLounge.prefersReducedEffects()));
    effectsButton.addEventListener("click", () => {
      const reduced = effectsButton.getAttribute("aria-pressed") !== "true";
      GameLounge.saveReducedEffects(reduced);
      effectsButton.setAttribute("aria-pressed", String(reduced));
      gameLounge?.setReducedEffects(reduced);
    });
  }

  const speedButtons = document.querySelectorAll<HTMLButtonElement>("[data-game-speed]");
  speedButtons.forEach((button) => {
    button.addEventListener("click", () => {
      gameSpeedMultiplier = Number(button.dataset.gameSpeed);
      speedButtons.forEach((candidate) => {
        const isSelected = candidate === button;
        candidate.classList.toggle("active", isSelected);
        candidate.setAttribute("aria-pressed", String(isSelected));
      });
    });
  });

  const statsButtons = document.querySelectorAll<HTMLButtonElement>("[data-stats-mode]");
  statsButtons.forEach((button) => {
    button.addEventListener("click", () => {
      selectedStatsMode = button.dataset.statsMode ?? "solo";
      if (currentMode === "team" && selectedStatsMode.startsWith("team:")) {
        teamGameType = selectedStatsMode.replace("team:", "") as TeamGameType;
        teamGameTypeSelect.value = teamGameType;
        updateStartButtonState();
      }
      statsButtons.forEach((candidate) => {
        const isSelected = candidate === button;
        candidate.classList.toggle("active", isSelected);
        candidate.setAttribute("aria-pressed", String(isSelected));
      });
      updateRandomMatchButtonLabel();
      subscribeToGlobalData();
    });
  });
}

function updateStatsModeControls(mode: GameMode) {
  const statsContextLabel = document.getElementById("stats-context-label");
  const statsButtons = document.getElementById("stats-mode-buttons");
  const context: Record<GameMode, { label: string; statsMode: string; buttonContext: string }> = {
    solo: { label: "개인전 전적", statsMode: ["solo", "2", "3", "4", "5", "6"].includes(selectedStatsMode) ? selectedStatsMode : "solo", buttonContext: "solo" },
    team: { label: "팀전 전적", statsMode: "team", buttonContext: "team" },
  };
  const next = context[mode];
  selectedStatsMode = next.statsMode;
  if (statsContextLabel) statsContextLabel.textContent = next.label;
  if (statsButtons) statsButtons.setAttribute("aria-label", `${next.label} 기준`);
  document.querySelectorAll<HTMLButtonElement>("[data-stats-mode]").forEach((button) => {
    button.classList.toggle("hidden", button.dataset.statsContext !== next.buttonContext);
    const isSelected = button.dataset.statsMode === selectedStatsMode;
    button.classList.toggle("active", isSelected);
    button.setAttribute("aria-pressed", String(isSelected));
  });
  subscribeToGlobalData();
  updateRandomMatchButtonLabel();
}

function updateRandomMatchButtonLabel() {
  if (currentMode === "solo") {
    const count = /^[2-6]$/.test(selectedStatsMode) ? selectedStatsMode : "2";
    randomStartBtn.textContent = `🎲 ${count}인 랜덤전 시작`;
    return;
  }
  const teamRuleLabels: Record<TeamGameType, string> = {
    deathmatch: "데스매치",
    control: "점령전",
    relic: "보석 쟁탈전",
  };
  const labels: Record<Exclude<GameMode, "solo">, string> = {
    team: `🎲 ${teamRuleLabels[teamGameType]} 랜덤 팀전 시작`,
  };
  randomStartBtn.textContent = labels[currentMode];
}

teamGameTypeSelect.addEventListener("change", () => {
  teamGameType = teamGameTypeSelect.value as TeamGameType;
  updateStartButtonState();
  updateRandomMatchButtonLabel();
});

// Start APP
initModeSelection();
initCombatSettings();
updateStatsModeControls(currentMode);
updateTeamGameTypeVisibility();
initLobby();
subscribeToGlobalData();
initPatchNotesSubscription();
