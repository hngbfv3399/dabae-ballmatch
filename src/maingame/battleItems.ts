import type { CharacterState } from '../characters/character.interface';
import { MATCHUP_DAMAGE_LABELS, type DamageKind, type MatchupDamageKind } from '../characters/damageMatchups';

export const EQUIPMENT_INTERVAL = 15;
export const CONSUMABLE_DROP_INTERVAL = 20;
export const EQUIPMENT_SLOTS = 2;
export const CONSUMABLE_DROP_RADIUS = 15;

type EquipmentStat = 'speed' | 'damage' | 'guard' | 'wallCharge' | 'attackRate' | 'passiveCharge' | 'combatCharge'
  | 'lowHealthSpeed' | 'lowHealthDamage' | 'lowHealthGuard' | 'closeDamage' | 'distantDamage' | 'knockoutCharge'
  | 'skillDamage' | 'skillGuard';

interface EquipmentItem {
  name: string;
  description: string;
  stats?: Partial<Record<EquipmentStat, number>>;
  outgoing?: Partial<Record<MatchupDamageKind, number>>;
  incoming?: Partial<Record<MatchupDamageKind, number>>;
}

export const EQUIPMENT_ITEMS: readonly EquipmentItem[] = [
  { name: '가벼운 신발', description: '이동속도 +8%', stats: { speed: 0.08 } },
  { name: '강철 팔찌', description: '일반 피해 +6%', stats: { damage: 0.06 } },
  { name: '수호 망토', description: '받는 일반 피해 −6%', stats: { guard: 0.06 } },
  { name: '반사 발전기', description: '스킬 대기 중 벽에 부딪힐 때 게이지 +1.5%p', stats: { wallCharge: 1.5 } },
  { name: '연사 장갑', description: '기본 공격 재사용 시간 −10%', stats: { attackRate: 0.10 } },
  { name: '충전 코일', description: '스킬 게이지 자동 충전 속도 +8%', stats: { passiveCharge: 0.08 } },
  { name: '반응 전지', description: '평타와 충돌의 스킬 게이지 보너스 +15%', stats: { combatCharge: 0.15 } },
  { name: '완충 패드', description: '받는 근접·충돌 피해 −10%', incoming: { melee: 0.10, impact: 0.10 } },
  { name: '방탄판', description: '받는 투사체·저격 피해 −10%', incoming: { projectile: 0.10, precision: 0.10 } },
  { name: '차폐 외투', description: '받는 광역·교란·지속 피해 −10%', incoming: { area: 0.10, disruption: 0.10, attrition: 0.10 } },
  { name: '결투 배지', description: '근접 피해 +10%', outgoing: { melee: 0.10 } },
  { name: '정밀 조준기', description: '투사체·저격 피해 +10%', outgoing: { projectile: 0.10, precision: 0.10 } },
  { name: '충격 무게추', description: '충돌 피해 +10%', outgoing: { impact: 0.10 } },
  { name: '파동 증폭기', description: '광역·교란·지속 피해 +10%', outgoing: { area: 0.10, disruption: 0.10, attrition: 0.10 } },
  { name: '도주 부츠', description: '체력 50% 이하에서 이동속도 +12%', stats: { lowHealthSpeed: 0.12 } },
  { name: '투혼 문장', description: '체력 50% 이하에서 일반 피해 +9%', stats: { lowHealthDamage: 0.09 } },
  { name: '최후의 방패', description: '체력 50% 이하에서 받는 일반 피해 −10%', stats: { lowHealthGuard: 0.10 } },
  { name: '접전 고리', description: '중심 거리 90px 이내의 적에게 주는 일반 피해 +9%', stats: { closeDamage: 0.09 } },
  { name: '견제 휘장', description: '중심 거리 160px 이상인 적에게 주는 일반 피해 +9%', stats: { distantDamage: 0.09 } },
  { name: '전리 배지', description: '적 본체를 처치하면 스킬 게이지 +15%p', stats: { knockoutCharge: 15 } },
  { name: '비전 증폭기', description: '주는 일반 스킬 피해 +10%', stats: { skillDamage: 0.10 } },
  { name: '술식 외투', description: '받는 일반 스킬 피해 −10%', stats: { skillGuard: 0.10 } },
];

export const CONSUMABLE_ITEMS = {
  medkit: { name: '응급 키트', description: '체력 35% 이하일 때 체력 12 회복', threshold: 0.35, amount: 12 },
  battery: { name: '충전 배터리', description: '스킬 대기 중 게이지 75% 이하일 때 게이지 +20%p', threshold: 75, amount: 20 },
  ward: { name: '보호 부적', description: '다음 일반 피격 피해를 최대 8 흡수', amount: 8 },
  sprint: { name: '질주 앰풀', description: '벽 반사 후 4초 동안 이동속도 +15%', duration: 4, amount: 0.15 },
  oil: { name: '맹공 오일', description: '다음에 적중하는 일반 피해 +4', amount: 4 },
  coolant: { name: '냉각 패치', description: '다음 기본 공격의 재사용 시간 0.35초 감소', amount: 0.35 },
  pulse: { name: '방전 캡슐', description: '스킬 대기 중 다음 일반 피해 적중 시 게이지 최대 +12%p', amount: 12 },
  rune: { name: '과충전 룬', description: '다음에 적중하는 일반 스킬 피해 +5', amount: 5 },
} as const;

export type ConsumableId = keyof typeof CONSUMABLE_ITEMS;

export interface BattleInventory {
  equipment: EquipmentItem[];
  consumables: Partial<Record<ConsumableId, number>>;
  sprintTimeLeft: number;
}

const CONSUMABLE_IDS = Object.keys(CONSUMABLE_ITEMS) as ConsumableId[];
const LOW_HEALTH_THRESHOLD = 0.5;
const CLOSE_DISTANCE = 90;
const DISTANT_DISTANCE = 160;
const DROP_MARGIN_RATIO = 0.15;

export interface ConsumableDrop {
  consumable: ConsumableId;
  x: number;
  y: number;
}

function getBattleInventory(fighter: CharacterState): BattleInventory {
  return fighter.battleItems ??= { equipment: [], consumables: {}, sprintTimeLeft: 0 };
}

export function grantEquipment(fighter: CharacterState, random = Math.random) {
  const inventory = getBattleInventory(fighter);
  const availableItems = EQUIPMENT_ITEMS.filter((item) => !inventory.equipment.includes(item));
  const item = availableItems[Math.floor(random() * availableItems.length)];
  const replaced = inventory.equipment.length >= EQUIPMENT_SLOTS ? inventory.equipment.shift() : undefined;
  inventory.equipment.push(item);
  return { name: item.name, replaced: replaced?.name };
}

export function createConsumableDrop(width: number, height: number, random = Math.random): ConsumableDrop {
  const consumable = CONSUMABLE_IDS[Math.floor(random() * CONSUMABLE_IDS.length)];
  const randomPosition = (extent: number) => extent * (DROP_MARGIN_RATIO + random() * (1 - 2 * DROP_MARGIN_RATIO));
  return { consumable, x: randomPosition(width), y: randomPosition(height) };
}

export function takeConsumableDrop(fighter: CharacterState, drop: ConsumableDrop) {
  const { consumables } = getBattleInventory(fighter);
  const { consumable } = drop;
  consumables[consumable] = (consumables[consumable] ?? 0) + 1;
  return CONSUMABLE_ITEMS[consumable].name;
}

export function equipmentBonus(fighter: CharacterState, stat: EquipmentStat) {
  return fighter.battleItems?.equipment.reduce((sum, item) => sum + (item.stats?.[stat] ?? 0), 0) ?? 0;
}

export function itemMovementMultiplier(fighter: CharacterState) {
  const inventory = fighter.battleItems;
  if (!inventory) return 1;
  return 1 + equipmentBonus(fighter, 'speed')
    + (fighter.hp <= fighter.maxHp * LOW_HEALTH_THRESHOLD ? equipmentBonus(fighter, 'lowHealthSpeed') : 0)
    + (inventory.sprintTimeLeft > 0 ? CONSUMABLE_ITEMS.sprint.amount : 0);
}

export function isItemDamage(kind: DamageKind): kind is MatchupDamageKind {
  return Object.hasOwn(MATCHUP_DAMAGE_LABELS, kind);
}

export function itemDamageMultiplier(attacker: CharacterState, defender: CharacterState, kind: MatchupDamageKind, fromSkill = false) {
  if (!attacker.battleItems && !defender.battleItems) return 1;

  const distance = Math.hypot(attacker.x - defender.x, attacker.y - defender.y);
  const outgoing = equipmentBonus(attacker, 'damage')
    + (fromSkill ? equipmentBonus(attacker, 'skillDamage') : 0)
    + (attacker.hp <= attacker.maxHp * LOW_HEALTH_THRESHOLD ? equipmentBonus(attacker, 'lowHealthDamage') : 0)
    + (distance <= CLOSE_DISTANCE ? equipmentBonus(attacker, 'closeDamage') : 0)
    + (distance >= DISTANT_DISTANCE ? equipmentBonus(attacker, 'distantDamage') : 0)
    + (attacker.battleItems?.equipment.reduce((sum, item) => sum + (item.outgoing?.[kind] ?? 0), 0) ?? 0);
  const incoming = equipmentBonus(defender, 'guard')
    + (fromSkill ? equipmentBonus(defender, 'skillGuard') : 0)
    + (defender.hp <= defender.maxHp * LOW_HEALTH_THRESHOLD ? equipmentBonus(defender, 'lowHealthGuard') : 0)
    + (defender.battleItems?.equipment.reduce((sum, item) => sum + (item.incoming?.[kind] ?? 0), 0) ?? 0);
  return (1 + outgoing) * (1 - incoming);
}

type ItemUse = (fighter: CharacterState, name: string) => void;

export function hasConsumable(fighter: CharacterState, id: ConsumableId) {
  return (fighter.battleItems?.consumables[id] ?? 0) > 0;
}

export function consumeBattleItem(fighter: CharacterState, id: ConsumableId, onUse: ItemUse) {
  const inventory = fighter.battleItems;
  const count = inventory?.consumables[id] ?? 0;
  if (!inventory || count === 0) return false;
  if (count === 1) delete inventory.consumables[id];
  else inventory.consumables[id] = count - 1;
  onUse(fighter, CONSUMABLE_ITEMS[id].name);
  return true;
}

export function advanceBattleItems(fighter: CharacterState, dt: number, onUse: ItemUse) {
  const inventory = fighter.battleItems;
  if (!inventory) return;
  inventory.sprintTimeLeft = Math.max(0, inventory.sprintTimeLeft - dt);
  if (fighter.hp <= fighter.maxHp * CONSUMABLE_ITEMS.medkit.threshold && consumeBattleItem(fighter, 'medkit', onUse)) {
    fighter.hp = Math.min(fighter.maxHp, fighter.hp + CONSUMABLE_ITEMS.medkit.amount);
  }
  if (!fighter.skillActive && fighter.skillGauge <= CONSUMABLE_ITEMS.battery.threshold && consumeBattleItem(fighter, 'battery', onUse)) {
    fighter.skillGauge += CONSUMABLE_ITEMS.battery.amount;
  }
}
