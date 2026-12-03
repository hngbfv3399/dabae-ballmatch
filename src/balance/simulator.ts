import { createCharacterState } from "../characterManager";
import type { CharacterConfig, CharacterState } from "../characters/character.interface";
import { summonOwnerId } from "../characters/targeting";
import { drawStartingEquipment, EQUIPMENT_RULES_VERSION, isLegalLegacyLoadout, isLegalLoadout, LEGACY_THREE_SLOT_RULES, loadoutPowerBudget, supportsEquipment } from "../maingame/battleItems";
import type { EquipmentItem } from "../maingame/equipmentCatalog";
import { GameLounge, type BattleObservation } from "../maingame/gameLounge";
import { defaultArena } from "../maps";
import { soloLargeArena } from "../maps/soloLargeArena";
import { teamControlArena, teamDeathmatchArena, teamRelicArena } from "../maps/teamArenas";

import { createSeededRandom, deriveBattleSeed } from "../maingame/battleRandom";
export { createSeededRandom } from "../maingame/battleRandom";

export type Scenario = "duel" | "mirror" | "teams" | "team-3v3" | "control" | "relic" | "ffa";
type Arena = Pick<typeof defaultArena, "width" | "height" | "combatScale">;

export interface BalanceOptions {
  seed?: number;
  roundsPerPair?: number;
  startingEquipment?: boolean;
  equipmentRule?: "constrained" | "unconstrained" | "legacy-three";
  equipmentAssignments?: ReadonlyMap<string, readonly EquipmentItem[]>;
  onlyPairsWith?: string;
  arena?: Arena;
  scenario?: Scenario;
  stepHz?: number;
  playerCount?: number;
  observe?: (event: BattleObservation) => void;
}

function counters() {
  return {
    games: 0, wins: 0, draws: 0, seconds: 0, survival: 0, damage: 0, skillDamage: 0, hits: 0,
    incoming: 0, attempted: 0, contacts: 0, attacks: 0, skills: 0, walls: 0,
    knockback: 0, healing: 0, distance: 0, cc: 0, winningHp: 0, winTime: 0,
  };
}

type Totals = ReturnType<typeof counters>;

function equipmentCounters() {
  return {
    games: 0, wins: 0, draws: 0, seconds: 0, contacts: 0, activations: 0, bonusDamage: 0,
    mitigated: 0, absorbed: 0, healed: 0, activeSeconds: 0, gauge: 0,
  };
}

function reportEquipment<T extends ReturnType<typeof equipmentCounters>>(totals: T) {
  const winRate = totals.wins / totals.games;
  return { ...totals, winRate, winVariance: winRate * (1 - winRate), meanSeconds: totals.seconds / totals.games, meanContacts: totals.contacts / totals.games };
}

function observeBattle(event: BattleObservation, counts: Map<string, Totals>) {
  if (event.type === "contact") {
    for (const character of [event.first, event.second]) {
      const count = counts.get(character.id);
      if (count) count.contacts++;
    }
    return;
  }
  if (event.type === "damage") {
    if (event.source === event.target || event.attempted <= 0) return;
    const source = counts.get(summonOwnerId(event.source) ?? event.source.id);
    const target = counts.get(event.target.id);
    if (source && event.applied > 0) {
      source.damage += event.applied;
      source.hits++;
      if (event.fromSkill) source.skillDamage += event.applied;
    }
    if (target) {
      target.attempted += event.attempted;
      target.incoming += event.applied;
    }
    return;
  }
  const fighter = counts.get(event.fighter.id);
  if (!fighter) return;
  switch (event.type) {
    case "attack": fighter.attacks++; break;
    case "skill": fighter.skills++; break;
    case "wall": fighter.walls++; break;
    case "knockback": fighter.knockback++; break;
  }
}

function describe(config: CharacterConfig, count: Totals) {
  const divide = (a: number, b: number) => b > 0 ? a / b : null;
  const winRate = count.wins / count.games;
  const z = 1.96;
  const n = count.games;
  const center = (winRate + z * z / (2 * n)) / (1 + z * z / n);
  const half = z * Math.sqrt(winRate * (1 - winRate) / n + z * z / (4 * n * n)) / (1 + z * z / n);
  return {
    id: config.id, name: config.name, games: n, wins: count.wins, draws: count.draws, winRate,
    winRateCI95: [Math.max(0, center - half), Math.min(1, center + half)],
    winVariance: winRate * (1 - winRate),
    meanSeconds: count.seconds / n, meanSurvival: count.survival / n,
    dps: divide(count.damage, count.seconds), damagePerBodyContact: divide(count.damage, count.contacts),
    bodyContactsPerSecond: divide(count.contacts, count.survival), effectiveHits: count.hits / n,
    basicAttacks: count.attacks / n, skillActivations: count.skills / n, skillDamageShare: divide(count.skillDamage, count.damage),
    meanObservedHealing: count.healing / n, ehpEstimate: divide(config.maxHp * count.attempted, count.incoming),
    meanAppliedCcSeconds: count.cc / n, meanTravelSpeed: divide(count.distance, count.survival),
    meanKnockbackInertiaEvents: count.knockback / n, meanWallBounces: count.walls / n,
    meanWinningHp: divide(count.winningHp, count.wins), meanWinSeconds: divide(count.winTime, count.wins),
  };
}

export function runBalanceSimulation(configs: readonly CharacterConfig[], options: BalanceOptions = {}) {
  const seed = options.seed ?? 20261201;
  const roundsPerPair = options.roundsPerPair ?? 100;
  const scenario = options.scenario ?? "duel";
  const startingEquipment = options.startingEquipment ?? true;
  const equipmentRule = options.equipmentRule ?? "constrained";
  const legacyEquipment = equipmentRule === "legacy-three";
  const objectiveMode = scenario === "control" || scenario === "relic" ? scenario : "deathmatch";
  const teamSize = scenario === "teams" ? 2 : scenario === "team-3v3" || objectiveMode !== "deathmatch" ? 3 : 0;
  const battleSize = teamSize ? 2 * teamSize : scenario === "ffa" ? options.playerCount ?? configs.length : 2;
  if (!Number.isInteger(battleSize) || battleSize < 2) throw new Error("Invalid player count");
  const arenaSize = options.arena ?? (objectiveMode === "control" ? teamControlArena : objectiveMode === "relic" ? teamRelicArena :
    teamSize ? teamDeathmatchArena : battleSize >= 4 ? soloLargeArena : defaultArena);
  if (configs.length < battleSize || new Set(configs.map(({ id }) => id)).size !== configs.length) {
    throw new Error("Expected distinct roster characters");
  }
  if (!Number.isInteger(roundsPerPair) || roundsPerPair < 1 || !Number.isInteger(seed)) throw new Error("Expected integer seed and positive rounds");
  if (options.onlyPairsWith && (scenario !== "duel" || !configs.some(({ id }) => id === options.onlyPairsWith))) {
    throw new Error("A focal fighter must belong to a duel roster");
  }
  if (options.equipmentAssignments) {
    for (const [id, items] of options.equipmentAssignments) {
      const config = configs.find((character) => character.id === id);
      if (!config || items.some((item) => !supportsEquipment(config, item))) throw new Error(`Incompatible assigned equipment for ${id}`);
      if (items.length > 1 && !isLegalLoadout(items)) throw new Error(`Invalid fixed loadout for ${id}`);
    }
  }
  const stepHz = options.stepHz ?? 60;
  if (!Number.isInteger(stepHz) || stepHz < 15 || stepHz > 240) throw new Error("Step frequency must be an integer from 15 to 240 Hz");
  const dt = 1 / stepHz;
  const maxSteps = 100 * stepHz;
  const totals = new Map(configs.map((config) => [config.id, counters()]));
  const equipmentTotals = new Map<string, ReturnType<typeof equipmentCounters> & { id: string; name: string }>();
  const loadoutTotals = new Map<string, { ids: string[]; budget: number; legal: boolean; games: number; wins: number; draws: number }>();
  const pairs: { left: string; right: string; leftWins: number; rightWins: number; draws: number }[] = [];
  let games = 0;
  let timeouts = 0;
  let tick = 0;
  let players: CharacterState[] = [];
  let counts = new Map<string, Totals>();
  const match = new GameLounge(arenaSize, (fighters) => { players = fighters; }, () => {}, () => {}, undefined, undefined, (event) => {
    observeBattle(event, counts);
    options.observe?.(event);
  });

  function runMatch(entries: { config: CharacterConfig; side: number }[], matchSeed: number) {
    tick = 0;
    const input = entries.map(({ config, side }, index) => {
      const instanceId = scenario === "mirror" ? `${config.id}@${side}` : config.id;
      const state = createCharacterState(config, index, entries.length, arenaSize.width, arenaSize.height, instanceId);
      if (teamSize) {
        state.teamId = side + 1;
        state.x = side === 0 ? state.radius * 3 : arenaSize.width - state.radius * 3;
        state.y = arenaSize.height * ((index % teamSize + 1) / (teamSize + 1));
      }
      return state;
    });
    counts = new Map(input.map(({ id }) => [id, counters()]));
    match.init(input, 1, objectiveMode, {
      seed: matchSeed,
      combatScale: arenaSize.combatScale,
      startingEquipment,
      equipmentFor: (fighter) => options.equipmentAssignments
        ? options.equipmentAssignments.get(fighter.characterId ?? fighter.id) ?? []
        : drawStartingEquipment(fighter, createSeededRandom(deriveBattleSeed(matchSeed, fighter.id, 0)), equipmentRule !== "unconstrained", legacyEquipment ? LEGACY_THREE_SLOT_RULES : undefined),
    });
    const tracks = players.map((fighter, index) => ({
      fighter, entry: entries[index], hp: fighter.hp, x: fighter.x, y: fighter.y, alive: !fighter.isDead,
      count: counts.get(fighter.id)!,
    }));
    let state = match.stepHeadless(dt);
    let combatDt = 0;
    while (!state.ended && tick++ < maxSteps) {
      const remaining = state.remaining;
      state = match.stepHeadless(dt);
      combatDt = remaining - state.remaining;
      if (!combatDt) continue;
      for (const track of tracks) {
        const { fighter, count } = track;
        if (track.alive) count.survival += combatDt;
        if (!fighter.isDead) {
          count.distance += Math.hypot(fighter.x - track.x, fighter.y - track.y);
          count.healing += Math.max(0, fighter.hp - track.hp);
        }
        track.alive = !fighter.isDead;
        track.hp = fighter.hp;
        track.x = fighter.x;
        track.y = fighter.y;
        if (!Number.isFinite(fighter.hp + fighter.x + fighter.y + fighter.vx + fighter.vy)) throw new Error(`Invalid fighter state: ${fighter.id}`);
      }
    }
    match.stop();
    if (!state.ended) throw new Error(`Match did not resolve: ${entries.map(({ config }) => config.id).join("/")}`);
    games++;
    if (state.remaining === 0) timeouts++;
    const winnerSide = tracks.find(({ fighter }) => fighter.id === state.winnerId)?.entry.side ?? null;
    for (const { fighter, entry, count } of tracks) {
      const total = totals.get(entry.config.id)!;
      count.games = 1;
      count.wins = Number(entry.side === winnerSide);
      count.draws = Number(winnerSide === null);
      count.seconds = 90 - state.remaining;
      count.cc = fighter.totalCcDuration ?? 0;
      count.winningHp = count.wins ? fighter.hp : 0;
      count.winTime = count.wins ? count.seconds : 0;
      for (const key of Object.keys(total) as (keyof Totals)[]) total[key] += count[key];
      const inventory = fighter.battleItems;
      if (!inventory?.equipment.length) continue;
      for (const item of inventory.equipment) {
        const aggregate = equipmentTotals.get(item.id) ?? { id: item.id, name: item.name, ...equipmentCounters() };
        aggregate.games++;
        aggregate.wins += count.wins;
        aggregate.draws += count.draws;
        aggregate.seconds += count.seconds;
        aggregate.contacts += count.contacts;
        const state = inventory.effects[item.id];
        for (const key of ["activations", "bonusDamage", "mitigated", "absorbed", "healed", "activeSeconds", "gauge"] as const) {
          aggregate[key] += state[key];
        }
        equipmentTotals.set(item.id, aggregate);
      }
      const ids = inventory.equipment.map(({ id }) => id).sort();
      const key = ids.join(":");
      const loadout = loadoutTotals.get(key) ?? {
        ids, budget: loadoutPowerBudget(inventory.equipment), legal: legacyEquipment ? isLegalLegacyLoadout(inventory.equipment) : isLegalLoadout(inventory.equipment), games: 0, wins: 0, draws: 0,
      };
      loadout.games++;
      loadout.wins += count.wins;
      loadout.draws += count.draws;
      loadoutTotals.set(key, loadout);

    }
    return winnerSide;
  }

  if (teamSize || scenario === "ffa") {
    for (let round = 0; round < roundsPerPair; round++) {
      const random = createSeededRandom(deriveBattleSeed(seed, scenario + ":roster", round));
      const roster = [...configs];
      for (let i = roster.length - 1; i > 0; i--) {
        const index = Math.floor(random() * (i + 1));
        [roster[i], roster[index]] = [roster[index], roster[i]];
      }
      for (let leg = 0; leg < 2; leg++) {
        const entries = roster.slice(0, battleSize).map((config, i) => ({ config,
          side: teamSize ? (Number(i >= teamSize) + leg) % 2 : i }));
        if (teamSize) entries.sort((a, b) => a.side - b.side);
        else if (leg) entries.reverse();
        runMatch(entries, deriveBattleSeed(seed, scenario, round));
      }
    }
  } else {
    for (const [index, left] of configs.entries()) {
      const opponents = scenario === "mirror" ? [left] : configs.slice(index + 1);
      for (const right of opponents) {
        if (options.onlyPairsWith && left.id !== options.onlyPairsWith && right.id !== options.onlyPairsWith) continue;
        const pair = { left: left.id, right: right.id, leftWins: 0, rightWins: 0, draws: 0 };
        for (let round = 0; round < roundsPerPair; round++) {
          const entries = [{ config: left, side: 0 }, { config: right, side: 1 }];
          if (round % 2 === 1) entries.reverse();
          const winner = runMatch(entries, deriveBattleSeed(seed, `${left.id}:${right.id}`, Math.floor(round / 2)));
          if (winner === 0) pair.leftWins++;
          else if (winner === 1) pair.rightWins++;
          else pair.draws++;
        }
        pairs.push(pair);
      }
    }
  }
  return {
    seed, scenario, battleSize, roundsPerPair, stepHz, startingEquipment, equipmentRule: !startingEquipment ? "none" : options.equipmentAssignments ? "fixed" : equipmentRule, equipmentRulesVersion: legacyEquipment ? 2 : EQUIPMENT_RULES_VERSION, arena: { width: arenaSize.width, height: arenaSize.height },
    games, timeouts, pairs,
    equipment: [...equipmentTotals.values()].map(reportEquipment),
    loadouts: [...loadoutTotals.values()].map((loadout) => {
      const winRate = loadout.wins / loadout.games;
      return { ...loadout, winRate, winVariance: winRate * (1 - winRate) };
    }),
    results: configs.filter(({ id }) => totals.get(id)!.games).map((config) => describe(config, totals.get(config.id)!)),
  };
}

export const BALANCE_ARENAS = { standard: defaultArena, large: soloLargeArena, team: teamDeathmatchArena };
