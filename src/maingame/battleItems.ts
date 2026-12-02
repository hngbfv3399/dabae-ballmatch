import type { CharacterConfig, CharacterState } from '../characters/character.interface';
import { MATCHUP_DAMAGE_LABELS, type DamageKind, type MatchupDamageKind } from '../characters/damageMatchups';
import { EQUIPMENT_ITEMS, type EquipmentEffect, type EquipmentItem, type EquipmentModifier } from './equipmentCatalog';

export const DEFAULT_CRITICAL_MULTIPLIER = 1.5;
export const EQUIPMENT_SLOT_COUNT = 6;
export const HEROIC_SLOT_COUNT = 2;
export const LOADOUT_MIN_BUDGET = 18;
export const LOADOUT_MAX_BUDGET = 22;
export const EQUIPMENT_RULES_VERSION = 4;

const STARTING_EQUIPMENT_RULES = {
  slots: EQUIPMENT_SLOT_COUNT, heroes: HEROIC_SLOT_COUNT,
  minBudget: LOADOUT_MIN_BUDGET, maxBudget: LOADOUT_MAX_BUDGET, shuffle: true,
};

// Retained for paired simulations against the archived three-slot benchmark.
export const LEGACY_THREE_SLOT_RULES: typeof STARTING_EQUIPMENT_RULES = {
  slots: 3, heroes: 1, minBudget: 9, maxBudget: 11, shuffle: false,
};

const LIMITS = {
  movementMin: 0.88, movementMax: 1.18, cooldownReduction: 0.15, passiveCharge: 0.15,
  outgoing: 0.20, incoming: 0.25, bonusDefense: 2, knockbackGuard: 0.25,
} as const;

interface EquipmentState {
  activations: number;
  remaining: number;
  cooldown: number;
  contacts: number;
  bonusDamage: number;
  mitigated: number;
  absorbed: number;
  healed: number;
  activeSeconds: number;
  gauge: number;
}

export interface BattleInventory {
  equipment: readonly EquipmentItem[];
  effects: Record<string, EquipmentState>;
  quietSeconds: number;
}

export type EquipmentFeedback = (fighter: CharacterState, item: EquipmentItem) => void;

function newEquipmentState(): EquipmentState {
  return {
    activations: 0, remaining: 0, cooldown: 0, contacts: 0,
    bonusDamage: 0, mitigated: 0, absorbed: 0, healed: 0, activeSeconds: 0, gauge: 0,
  };
}

export function setEquipment(fighter: CharacterState, equipment: readonly EquipmentItem[]) {
  if (equipment.length > EQUIPMENT_SLOT_COUNT || new Set(equipment.map(({ id }) => id)).size !== equipment.length) {
    throw new Error(`Equipment requires up to ${EQUIPMENT_SLOT_COUNT} distinct items`);
  }
  if (equipment.length === 0) {
    delete fighter.battleItems;
    return;
  }
  fighter.battleItems = {
    equipment: [...equipment],
    effects: Object.fromEntries(equipment.map(({ id }) => [id, newEquipmentState()])),
    quietSeconds: 0,
  };
}

export function hasProjectileOrPrecisionDamage(character: CharacterConfig) {
  return character.damageSources?.some(({ kind }) => kind === 'projectile' || kind === 'precision') ?? false;
}

export function supportsEquipment(character: CharacterConfig & { hasProjectileOrPrecisionDamage?: boolean }, item: EquipmentItem): boolean {
  switch (item.requires) {
    case 'basicAttack': return character.attackPower > 0;
    case 'projectileOrPrecision': return character.hasProjectileOrPrecisionDamage ?? hasProjectileOrPrecisionDamage(character);
    case 'gauge': return character.skillChargeRate > 0;
    default: return true;
  }
}

export function loadoutPowerBudget(items: readonly EquipmentItem[]) {
  return items.reduce((total, item) => total + item.powerBudget, 0);
}

function matchesLoadoutRules(items: readonly EquipmentItem[], rules: typeof STARTING_EQUIPMENT_RULES) {
  if (items.length !== rules.slots || items.filter(({ grade }) => grade === 'heroic').length !== rules.heroes) return false;
  const families = items.flatMap(({ family }) => family ? [family] : []);
  const budget = loadoutPowerBudget(items);
  return new Set(items.map(({ category }) => category)).size === rules.slots
    && new Set(families).size === families.length
    && budget >= rules.minBudget && budget <= rules.maxBudget;
}

export function isLegalLoadout(items: readonly EquipmentItem[]) {
  return matchesLoadoutRules(items, STARTING_EQUIPMENT_RULES);
}

export function isLegalLegacyLoadout(items: readonly EquipmentItem[]) {
  return matchesLoadoutRules(items, LEGACY_THREE_SLOT_RULES);
}

type Weighted<T> = { value: T; weight: number };
type WeightedPool<T> = { choices: Weighted<T>[]; totalWeight: number };
type LoadoutPool = WeightedPool<WeightedPool<readonly EquipmentItem[]>>;
const loadoutPools = new Map<string, LoadoutPool>();

function makeWeightedPool<T>(choices: Weighted<T>[]): WeightedPool<T> {
  return { choices, totalWeight: choices.reduce((sum, choice) => sum + choice.weight, 0) };
}

function weightedChoice<T>(pool: WeightedPool<T>, random: () => number): T {
  let ticket = random() * pool.totalWeight;
  for (const choice of pool.choices) {
    ticket -= choice.weight;
    if (ticket < 0) return choice.value;
  }
  return pool.choices[pool.choices.length - 1].value;
}

function equipmentCombinations(items: readonly EquipmentItem[], count: number): EquipmentItem[][] {
  if (count === 0) return [[]];
  const combinations: EquipmentItem[][] = [];
  for (let index = 0; index <= items.length - count; index++) {
    for (const remaining of equipmentCombinations(items.slice(index + 1), count - 1)) {
      combinations.push([items[index], ...remaining]);
    }
  }
  return combinations;
}

function equipmentWeight(items: readonly EquipmentItem[]) {
  return items.reduce((weight, item) => weight * item.weight, 1);
}

function getLoadoutPool(character: CharacterConfig, constrained: boolean, rules = STARTING_EQUIPMENT_RULES) {
  const eligible = EQUIPMENT_ITEMS.filter((item) => supportsEquipment(character, item));
  const key = `${rules.slots}:${constrained}:${eligible.map(({ id }) => id).join(',')}`;
  const cached = loadoutPools.get(key);
  if (cached) return cached;

  const ordinarySets = equipmentCombinations(
    eligible.filter(({ grade }) => grade !== 'heroic'),
    rules.slots - rules.heroes,
  );
  const heroicSets = equipmentCombinations(eligible.filter(({ grade }) => grade === 'heroic'), rules.heroes);
  const groups: Weighted<WeightedPool<readonly EquipmentItem[]>>[] = [];
  for (const heroes of heroicSets) {
    const choices: Weighted<readonly EquipmentItem[]>[] = [];
    for (const ordinary of ordinarySets) {
      const loadout = [...heroes, ...ordinary];
      if (!constrained || matchesLoadoutRules(loadout, rules)) choices.push({ value: loadout, weight: equipmentWeight(ordinary) });
    }
    if (choices.length) groups.push({ value: makeWeightedPool(choices), weight: equipmentWeight(heroes) });
  }
  if (!groups.length) throw new Error('No compatible equipment loadouts');

  const pool = makeWeightedPool(groups);
  loadoutPools.set(key, pool);
  return pool;
}

export function drawStartingEquipment(character: CharacterConfig, random = Math.random, constrained = true, rules = STARTING_EQUIPMENT_RULES) {
  const pool = getLoadoutPool(character, constrained, rules);
  const items = [...weightedChoice(weightedChoice(pool, random), random)];
  if (!rules.shuffle) return items;
  for (let index = items.length - 1; index > 0; index--) {
    const partner = Math.floor(random() * (index + 1));
    [items[index], items[partner]] = [items[partner], items[index]];
  }
  return items;
}

export function getEquipmentAllocationOdds(character: CharacterConfig, constrained = true) {
  const pool = getLoadoutPool(character, constrained);
  const odds = new Map<string, number>();
  for (const { value: loadouts, weight } of pool.choices) {
    const heroOdds = weight / pool.totalWeight;
    for (const { value: items, weight: loadoutWeight } of loadouts.choices) {
      const probability = heroOdds * loadoutWeight / loadouts.totalWeight;
      for (const { id } of items) odds.set(id, (odds.get(id) ?? 0) + probability);
    }
  }
  return odds;
}

export function equipStartingItems(fighter: CharacterState, random = Math.random) {
  setEquipment(fighter, drawStartingEquipment(fighter, random));
}

type StaticStat = Exclude<EquipmentModifier['stat'], 'incoming' | 'outgoing'>;

function matchesHealthCondition(fighter: CharacterState, modifier: EquipmentModifier) {
  return modifier.atHpRatio === undefined || fighter.hp <= fighter.maxHp * modifier.atHpRatio;
}

function equipmentBonus(fighter: CharacterState, stat: StaticStat) {
  let amount = 0;
  for (const item of fighter.battleItems?.equipment ?? []) {
    for (const modifier of item.modifiers ?? []) {
      if (modifier.stat === stat && matchesHealthCondition(fighter, modifier)) amount += modifier.amount;
    }
  }
  return amount;
}

export function getAttackPower(fighter: CharacterState) {
  return fighter.attackPower > 0 ? fighter.attackPower + equipmentBonus(fighter, 'attackPower') : fighter.attackPower;
}

export function getDefense(fighter: CharacterState) {
  return (fighter.defense ?? 0) + Math.min(LIMITS.bonusDefense, equipmentBonus(fighter, 'defense'));
}

export function getItemAttackInterval(fighter: CharacterState) {
  return 1.2 * (1 - Math.min(LIMITS.cooldownReduction, equipmentBonus(fighter, 'attackRate')));
}

export function itemChargeMultiplier(fighter: CharacterState) {
  return 1 + Math.min(LIMITS.passiveCharge, equipmentBonus(fighter, 'passiveCharge'));
}

export function itemKnockbackMultiplier(fighter: CharacterState) {
  return 1 - Math.min(LIMITS.knockbackGuard, equipmentBonus(fighter, 'knockbackGuard'));
}

export interface BasicAttackStats {
  attackPower: number;
  criticalChance: number;
  criticalMultiplier: number;
}

export function getBasicAttackStats(fighter: CharacterState): BasicAttackStats {
  const attackPower = getAttackPower(fighter);
  return {
    attackPower,
    criticalChance: attackPower > 0 ? Math.min(1, (fighter.criticalChance ?? 0) + equipmentBonus(fighter, 'criticalChance')) : 0,
    criticalMultiplier: fighter.criticalMultiplier ?? DEFAULT_CRITICAL_MULTIPLIER,
  };
}

export function rollBasicAttack({ attackPower, criticalChance, criticalMultiplier }: BasicAttackStats, random = Math.random) {
  const critical = attackPower > 0 && criticalChance > 0 && random() < criticalChance;
  return { critical, damage: critical ? Math.round(attackPower * criticalMultiplier) : attackPower };
}

export function itemMovementMultiplier(fighter: CharacterState) {
  const inventory = fighter.battleItems;
  if (!inventory) return 1;
  let speed = 1 + equipmentBonus(fighter, 'speed');
  for (const item of inventory.equipment) {
    if (item.effect?.type === 'wallSpeed' && inventory.effects[item.id].remaining > 0) speed += item.effect.amount;
  }
  return Math.min(LIMITS.movementMax, Math.max(LIMITS.movementMin, speed));
}

export function isItemDamage(kind: DamageKind): kind is MatchupDamageKind {
  return Object.hasOwn(MATCHUP_DAMAGE_LABELS, kind);
}

type EquippedEffect = EquipmentItem & { effect: EquipmentEffect };

function forEachEffect(fighter: CharacterState, apply: (item: EquippedEffect, state: EquipmentState) => void) {
  const inventory = fighter.battleItems;
  if (!inventory || fighter.isDead) return;
  for (const item of inventory.equipment) {
    if (item.effect) apply(item as EquippedEffect, inventory.effects[item.id]);
  }
}

function ready(state: EquipmentState, effect: EquipmentEffect) {
  return state.cooldown <= 0 && state.activations < effect.activationLimit;
}

function activate(fighter: CharacterState, item: EquippedEffect, state: EquipmentState, feedback: EquipmentFeedback) {
  state.activations++;
  state.cooldown = item.effect.cooldown;
  feedback(fighter, item);
}

function chargeGauge(fighter: CharacterState, item: EquippedEffect, state: EquipmentState, effect: { amount: number }, feedback: EquipmentFeedback) {
  if (fighter.skillActive || fighter.skillGauge >= 100 || fighter.skillChargeRate <= 0) return;
  const bonus = Math.min(100 - fighter.skillGauge, effect.amount);
  fighter.skillGauge += bonus;
  state.gauge += bonus;
  activate(fighter, item, state, feedback);
}

export function advanceBattleItems(fighter: CharacterState, dt: number, feedback: EquipmentFeedback) {
  const inventory = fighter.battleItems;
  if (!inventory || fighter.isDead) return;
  inventory.quietSeconds += dt;
  forEachEffect(fighter, (item, state) => {
    const effect = item.effect;
    state.activeSeconds += Math.min(dt, state.remaining);
    state.remaining = Math.max(0, state.remaining - dt);
    state.cooldown = Math.max(0, state.cooldown - dt);
    if (effect.type !== 'thresholdHeal' || !ready(state, effect)) return;
    if (fighter.hp <= 0 || fighter.hp > fighter.maxHp * effect.atHpRatio || inventory.quietSeconds + 1e-9 < (effect.quietSeconds ?? 0)) return;
    const healed = Math.min(effect.amount, fighter.maxHp - fighter.hp);
    if (healed <= 0) return;
    fighter.hp += healed;
    state.healed += healed;
    activate(fighter, item, state, feedback);
  });
}

export function onEquipmentWall(fighter: CharacterState, feedback: EquipmentFeedback) {
  forEachEffect(fighter, (item, state) => {
    if (!ready(state, item.effect)) return;
    if (item.effect.type === 'wallSpeed') {
      state.remaining = item.effect.duration;
      activate(fighter, item, state, feedback);
    }
    if (item.effect.type === 'wallCharge') chargeGauge(fighter, item, state, item.effect, feedback);
  });
}

export function onEquipmentContact(fighter: CharacterState, feedback: EquipmentFeedback) {
  forEachEffect(fighter, (item, state) => {
    const effect = item.effect;
    if (effect.type !== 'contactCharge' || !ready(state, effect) || state.remaining > 0) return;
    if (++state.contacts < effect.contacts) return;
    state.contacts = 0;
    state.remaining = effect.duration;
    activate(fighter, item, state, feedback);
  });
}

export function onEquipmentHurt(fighter: CharacterState, damage: number, ordinaryEnemyHit: boolean, feedback: EquipmentFeedback, previousHp = fighter.hp + damage) {
  if (!fighter.battleItems || damage <= 0 || fighter.hp <= 0) return;
  fighter.battleItems.quietSeconds = 0;
  if (!ordinaryEnemyHit) return;
  forEachEffect(fighter, (item, state) => {
    const effect = item.effect;
    if (effect.type === 'thresholdGuard' && ready(state, effect) &&
        previousHp > fighter.maxHp * effect.atHpRatio && fighter.hp <= fighter.maxHp * effect.atHpRatio) {
      state.remaining = effect.duration;
      activate(fighter, item, state, feedback);
    }
    if (effect.type === 'hurtCharge' && damage >= effect.minDamage && ready(state, effect)) {
      chargeGauge(fighter, item, state, effect, feedback);
    }
  });
}

export function clearEquipmentOnDeath(fighter: CharacterState) {
  if (!fighter.battleItems) return;
  fighter.battleItems.quietSeconds = 0;
  for (const state of Object.values(fighter.battleItems.effects)) {
    state.remaining = 0;
    state.contacts = 0;
  }
}

export function applyEquipmentShield(fighter: CharacterState, damage: number, feedback: EquipmentFeedback) {
  let remaining = damage;
  forEachEffect(fighter, (item, state) => {
    const effect = item.effect;
    if (effect.type !== 'burstGuard' || remaining < effect.minDamage || !ready(state, effect)) return;
    const absorbed = Math.min(remaining, effect.amount);
    remaining -= absorbed;
    state.absorbed += absorbed;
    activate(fighter, item, state, feedback);
  });
  return remaining;
}

type Contribution = { state: EquipmentState; amount: number };

export function prepareItemDamage(attacker: CharacterState, target: CharacterState, kind: MatchupDamageKind, fromSkill: boolean, damage: number) {
  if (!attacker.battleItems && !target.battleItems) return undefined;
  const distance = Math.hypot(attacker.x - target.x, attacker.y - target.y);
  const outgoing: Contribution[] = [];
  const incoming: Contribution[] = [];
  const defense: Contribution[] = [];
  let primed: Contribution | undefined;

  for (const [fighter, stat, contributions] of [[attacker, 'outgoing', outgoing], [target, 'incoming', incoming]] as const) {
    const inventory = fighter.battleItems;
    if (!inventory || fighter.isDead) continue;
    for (const item of inventory.equipment) {
      const state = inventory.effects[item.id];
      if (stat === 'incoming' && state.remaining > 0 && item.effect?.type === 'thresholdGuard') {
        contributions.push({ state, amount: item.effect.amount });
      }
      if (stat === 'outgoing' && state.remaining > 0 && item.effect?.type === 'contactCharge') {
        primed = { state, amount: item.effect.amount };
      }
      for (const modifier of item.modifiers ?? []) {
        if (!matchesHealthCondition(fighter, modifier)) continue;
        if (stat === 'incoming' && modifier.stat === 'defense') defense.push({ state, amount: modifier.amount });
        if (modifier.stat !== stat || (modifier.kinds && !modifier.kinds.includes(kind))
          || (modifier.skillOnly && !fromSkill) || (modifier.withinPx !== undefined && distance > modifier.withinPx)) continue;
        contributions.push({ state, amount: modifier.amount });
      }
    }
  }

  const outgoingRatio = Math.min(LIMITS.outgoing, sum(outgoing));
  const incomingRatio = Math.min(LIMITS.incoming, sum(incoming));
  const boosted = (damage + (primed?.amount ?? 0)) * (1 + outgoingRatio);
  return {
    damage: boosted * (1 - incomingRatio), outgoing, incoming, defense, primed,
    bonus: (boosted - damage - (primed?.amount ?? 0)) * (1 - incomingRatio),
    prevented: boosted * incomingRatio,
    primedBonus: (primed?.amount ?? 0) * (1 - incomingRatio),
  };
}

function sum(contributions: readonly Contribution[]) {
  return contributions.reduce((total, contribution) => total + contribution.amount, 0);
}

function distribute(contributions: readonly Contribution[], amount: number, metric: 'bonusDamage' | 'mitigated') {
  const total = sum(contributions);
  if (total <= 0 || amount <= 0) return;
  for (const share of contributions) share.state[metric] += amount * share.amount / total;
}

export function recordItemDamage(items: ReturnType<typeof prepareItemDamage>, flatDefense: number, matchup: number, applied: number) {
  if (!items) return;
  if (applied > 0) {
    const appliedRatio = Math.min(1, applied / (items.damage * matchup));
    distribute(items.outgoing, items.bonus * matchup * appliedRatio, 'bonusDamage');
    if (items.primed) {
      items.primed.state.bonusDamage += items.primedBonus * matchup * appliedRatio;
      items.primed.state.remaining = 0;
    }
  }
  distribute(items.incoming, items.prevented * matchup, 'mitigated');
  distribute(items.defense, flatDefense, 'mitigated');
}
