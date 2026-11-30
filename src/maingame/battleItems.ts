import type { CharacterState } from '../characters/character.interface';
import { MATCHUP_DAMAGE_LABELS, type DamageKind, type MatchupDamageKind } from '../characters/damageMatchups';

export const CONSUMABLE_DROP_INTERVAL = 20;
export const CONSUMABLE_DROP_RADIUS = 15;
export const DEFAULT_CRITICAL_MULTIPLIER = 1.5;

export const ITEM_GRADES = {
  common: { label: '일반', weight: 50 },
  uncommon: { label: '고급', weight: 30 },
  rare: { label: '희귀', weight: 15 },
  heroic: { label: '영웅' },
} as const;

export type ItemGrade = keyof typeof ITEM_GRADES;
const OTHER_EQUIPMENT_GRADES = ['common', 'uncommon', 'rare'] as const;

type EquipmentStat = 'speed' | 'damage' | 'guard' | 'wallCharge' | 'attackRate' | 'passiveCharge' | 'combatCharge'
  | 'lowHealthSpeed' | 'lowHealthDamage' | 'lowHealthGuard' | 'closeDamage' | 'distantDamage' | 'knockoutCharge'
  | 'skillDamage' | 'skillGuard' | 'attackPower' | 'defense' | 'criticalChance' | 'lowHealthDefense';

interface EquipmentItem {
  name: string;
  grade: ItemGrade;
  description: string;
  stats?: Partial<Record<EquipmentStat, number>>;
  outgoing?: Partial<Record<MatchupDamageKind, number>>;
  incoming?: Partial<Record<MatchupDamageKind, number>>;
}

export const EQUIPMENT_ITEMS: readonly EquipmentItem[] = [
  { name: '가벼운 신발', grade: 'common', description: '이동속도 +8%', stats: { speed: 0.08 } },
  { name: '강철 팔찌', grade: 'common', description: '일반 피해 +6%', stats: { damage: 0.06 } },
  { name: '수호 망토', grade: 'common', description: '받는 일반 피해 −6%', stats: { guard: 0.06 } },
  { name: '반사 발전기', grade: 'uncommon', description: '스킬 대기 중 벽에 부딪힐 때 게이지 +1.5%p', stats: { wallCharge: 1.5 } },
  { name: '연사 장갑', grade: 'uncommon', description: '기본 공격 재사용 시간 −10%', stats: { attackRate: 0.10 } },
  { name: '충전 코일', grade: 'uncommon', description: '스킬 게이지 자동 충전 속도 +8%', stats: { passiveCharge: 0.08 } },
  { name: '반응 전지', grade: 'uncommon', description: '평타와 충돌의 스킬 게이지 보너스 +15%', stats: { combatCharge: 0.15 } },
  { name: '완충 패드', grade: 'common', description: '받는 근접·충돌 피해 −10%', incoming: { melee: 0.10, impact: 0.10 } },
  { name: '방탄판', grade: 'common', description: '받는 투사체·저격 피해 −10%', incoming: { projectile: 0.10, precision: 0.10 } },
  { name: '차폐 외투', grade: 'common', description: '받는 광역·교란·지속 피해 −10%', incoming: { area: 0.10, disruption: 0.10, attrition: 0.10 } },
  { name: '결투 배지', grade: 'common', description: '근접 피해 +10%', outgoing: { melee: 0.10 } },
  { name: '정밀 조준기', grade: 'uncommon', description: '투사체·저격 피해 +10%', outgoing: { projectile: 0.10, precision: 0.10 } },
  { name: '충격 무게추', grade: 'common', description: '충돌 피해 +10%', outgoing: { impact: 0.10 } },
  { name: '파동 증폭기', grade: 'uncommon', description: '광역·교란·지속 피해 +10%', outgoing: { area: 0.10, disruption: 0.10, attrition: 0.10 } },
  { name: '도주 부츠', grade: 'uncommon', description: '체력 50% 이하에서 이동속도 +12%', stats: { lowHealthSpeed: 0.12 } },
  { name: '투혼 문장', grade: 'uncommon', description: '체력 50% 이하에서 일반 피해 +9%', stats: { lowHealthDamage: 0.09 } },
  { name: '최후의 방패', grade: 'uncommon', description: '체력 50% 이하에서 받는 일반 피해 −10%', stats: { lowHealthGuard: 0.10 } },
  { name: '접전 고리', grade: 'uncommon', description: '중심 거리 90px 이내의 적에게 주는 일반 피해 +9%', stats: { closeDamage: 0.09 } },
  { name: '견제 휘장', grade: 'uncommon', description: '중심 거리 160px 이상인 적에게 주는 일반 피해 +9%', stats: { distantDamage: 0.09 } },
  { name: '전리 배지', grade: 'rare', description: '적 본체를 처치하면 스킬 게이지 +15%p', stats: { knockoutCharge: 15 } },
  { name: '비전 증폭기', grade: 'rare', description: '주는 일반 스킬 피해 +10%', stats: { skillDamage: 0.10 } },
  { name: '술식 외투', grade: 'rare', description: '받는 일반 스킬 피해 −10%', stats: { skillGuard: 0.10 } },
  { name: '연철 너클', grade: 'common', description: '공격력 +2', stats: { attackPower: 2 } },
  { name: '정렬 손잡이', grade: 'common', description: '공격력 +1, 평타 재사용 시간 −4%', stats: { attackPower: 1, attackRate: 0.04 } },
  { name: '격돌 손목띠', grade: 'common', description: '공격력 +1, 충돌 피해 +4%', stats: { attackPower: 1 }, outgoing: { impact: 0.04 } },
  { name: '경량 흉갑', grade: 'common', description: '방어력 +2', stats: { defense: 2 } },
  { name: '저격 방패', grade: 'common', description: '방어력 +1, 받는 저격 피해 −5%', stats: { defense: 1 }, incoming: { precision: 0.05 } },
  { name: '충격 완충대', grade: 'common', description: '방어력 +1, 받는 충돌 피해 −5%', stats: { defense: 1 }, incoming: { impact: 0.05 } },
  { name: '수비 검갑', grade: 'common', description: '공격력 +1, 방어력 +1', stats: { attackPower: 1, defense: 1 } },
  { name: '기동 보호대', grade: 'common', description: '방어력 +1, 이동속도 +4%', stats: { defense: 1, speed: 0.04 } },
  { name: '전술 장갑', grade: 'common', description: '공격력 +1, 스킬 게이지 자동 충전 속도 +4%', stats: { attackPower: 1, passiveCharge: 0.04 } },
  { name: '훈련용 박차', grade: 'common', description: '이동속도 +5%, 90px 이내 적에게 주는 일반 피해 +3%', stats: { speed: 0.05, closeDamage: 0.03 } },
  { name: '예리한 장식', grade: 'uncommon', description: '공격력 +1, 평타 치명타율 +4%p', stats: { attackPower: 1, criticalChance: 0.04 } },
  { name: '추격 검집', grade: 'uncommon', description: '공격력 +1, 체력 50% 이하에서 이동속도 +8%', stats: { attackPower: 1, lowHealthSpeed: 0.08 } },
  { name: '잔향 차단복', grade: 'uncommon', description: '방어력 +1, 받는 지속 피해 −10%', stats: { defense: 1 }, incoming: { attrition: 0.10 } },
  { name: '긴급 방탄복', grade: 'uncommon', description: '방어력 +1, 체력 50% 이하에서 받는 일반 피해 −8%', stats: { defense: 1, lowHealthGuard: 0.08 } },
  { name: '마력 흉갑', grade: 'uncommon', description: '방어력 +1, 주는 일반 스킬 피해 +7%', stats: { defense: 1, skillDamage: 0.07 } },
  { name: '술식 방패', grade: 'uncommon', description: '방어력 +1, 받는 일반 스킬 피해 −7%', stats: { defense: 1, skillGuard: 0.07 } },
  { name: '반사 축전기', grade: 'uncommon', description: '스킬 대기 중 벽에 부딪힐 때 게이지 +1%p, 평타 재사용 시간 −6%', stats: { wallCharge: 1, attackRate: 0.06 } },
  { name: '전하 나침반', grade: 'uncommon', description: '스킬 대기 중 벽에 부딪힐 때 게이지 +0.8%p, 평타·충돌 게이지 보너스 +10%', stats: { wallCharge: 0.8, combatCharge: 0.10 } },
  { name: '결전 칼자루', grade: 'rare', description: '공격력 +2, 평타 치명타율 +6%p', stats: { attackPower: 2, criticalChance: 0.06 } },
  { name: '파편 차단막', grade: 'rare', description: '방어력 +2, 받는 광역 피해 −8%', stats: { defense: 2 }, incoming: { area: 0.08 } },
  { name: '전선 조끼', grade: 'rare', description: '공격력 +1, 방어력 +1, 받는 근접 피해 −8%', stats: { attackPower: 1, defense: 1 }, incoming: { melee: 0.08 } },
  { name: '추적 나침반', grade: 'rare', description: '이동속도 +4%, 160px 이상 떨어진 적에게 주는 일반 피해 +9%', stats: { speed: 0.04, distantDamage: 0.09 } },
  { name: '승전 코일', grade: 'rare', description: '적 본체 처치 시 게이지 +10%p, 스킬 게이지 자동 충전 속도 +6%', stats: { knockoutCharge: 10, passiveCharge: 0.06 } },
  { name: '생존 휘장', grade: 'heroic', description: '체력 50% 이하에서 방어력 +2, 이동속도 +12%', stats: { lowHealthDefense: 2, lowHealthSpeed: 0.12 } },
  { name: '역전의 불씨', grade: 'heroic', description: '체력 50% 이하에서 이동속도 +8%, 주는 일반 피해 +12%', stats: { lowHealthSpeed: 0.08, lowHealthDamage: 0.12 } },
  { name: '연습용 건틀릿', grade: 'common', description: '방어력 +1, 평타 재사용 시간 −4%', stats: { defense: 1, attackRate: 0.04 } },
  { name: '균형 깔창', grade: 'common', description: '이동속도 +4%, 받는 일반 피해 −3%', stats: { speed: 0.04, guard: 0.03 } },
  { name: '쇄도 버클', grade: 'uncommon', description: '이동속도 +5%, 충돌 피해 +7%', stats: { speed: 0.05 }, outgoing: { impact: 0.07 } },
  { name: '응축 전지', grade: 'uncommon', description: '스킬 게이지 자동 충전 속도 +5%, 주는 일반 스킬 피해 +5%', stats: { passiveCharge: 0.05, skillDamage: 0.05 } },
  { name: '비산물 방호복', grade: 'uncommon', description: '방어력 +1, 받는 투사체 피해 −7%', stats: { defense: 1 }, incoming: { projectile: 0.07 } },
  { name: '검투사 장갑', grade: 'rare', description: '공격력 +1, 평타 재사용 시간 −8%, 평타 치명타율 +3%p', stats: { attackPower: 1, attackRate: 0.08, criticalChance: 0.03 } },
  { name: '접전 투구', grade: 'rare', description: '방어력 +1, 90px 이내 적에게 주는 일반 피해 +7%, 받는 근접 피해 −6%', stats: { defense: 1, closeDamage: 0.07 }, incoming: { melee: 0.06 } },
  { name: '폭풍 심장', grade: 'heroic', description: '스킬 게이지 자동 충전 속도 +10%, 주는 일반 스킬 피해 +8%', stats: { passiveCharge: 0.10, skillDamage: 0.08 } },
  { name: '철벽 인장', grade: 'heroic', description: '방어력 +1, 받는 일반 스킬 피해 −9%, 체력 50% 이하에서 방어력 추가 +1', stats: { defense: 1, skillGuard: 0.09, lowHealthDefense: 1 } },
  { name: '돌격 군화', grade: 'heroic', description: '이동속도 +8%, 90px 이내 적에게 주는 일반 피해 +8%', stats: { speed: 0.08, closeDamage: 0.08 } },
];

const HEROIC_EQUIPMENT = EQUIPMENT_ITEMS.filter((item) => item.grade === 'heroic');
const OTHER_EQUIPMENT = EQUIPMENT_ITEMS.filter((item) => item.grade !== 'heroic');

export const CONSUMABLE_ITEMS = {
  medkit: { name: '응급 키트', grade: 'rare', description: '체력 35% 이하일 때 체력 12 회복', threshold: 0.35, amount: 12 },
  battery: { name: '충전 배터리', grade: 'rare', description: '스킬 대기 중 게이지 75% 이하일 때 게이지 +20%p', threshold: 75, amount: 20 },
  ward: { name: '보호 부적', grade: 'uncommon', description: '다음 일반 피격 피해를 최대 8 흡수', amount: 8 },
  sprint: { name: '질주 앰풀', grade: 'uncommon', description: '벽 반사 후 4초 동안 이동속도 +15%', duration: 4, amount: 0.15 },
  oil: { name: '맹공 오일', grade: 'common', description: '다음에 적중하는 일반 피해 +4', amount: 4 },
  coolant: { name: '냉각 패치', grade: 'common', description: '다음 기본 공격의 재사용 시간 0.35초 감소', amount: 0.35 },
  pulse: { name: '방전 캡슐', grade: 'uncommon', description: '스킬 대기 중 다음 일반 피해 적중 시 게이지 최대 +12%p', amount: 12 },
  rune: { name: '과충전 룬', grade: 'rare', description: '다음에 적중하는 일반 스킬 피해 +5', amount: 5 },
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

function drawEquipmentByGrade(availableItems: readonly EquipmentItem[], random: () => number) {
  const availableGrades = OTHER_EQUIPMENT_GRADES.filter((grade) => availableItems.some((item) => item.grade === grade));
  let ticket = random() * availableGrades.reduce((sum, grade) => sum + ITEM_GRADES[grade].weight, 0);
  const grade = availableGrades.find((grade) => {
    ticket -= ITEM_GRADES[grade].weight;
    return ticket < 0;
  });
  const candidates = availableItems.filter((item) => item.grade === grade);
  return candidates[Math.floor(random() * candidates.length)];
}

export function equipStartingItems(fighter: CharacterState, random = Math.random) {
  const heroicItem = HEROIC_EQUIPMENT[Math.floor(random() * HEROIC_EQUIPMENT.length)];
  const firstItem = drawEquipmentByGrade(OTHER_EQUIPMENT, random);
  const secondItem = drawEquipmentByGrade(OTHER_EQUIPMENT.filter((item) => item !== firstItem), random);
  getBattleInventory(fighter).equipment = [heroicItem, firstItem, secondItem];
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

export function getAttackPower(fighter: CharacterState) {
  return fighter.attackPower > 0 ? fighter.attackPower + equipmentBonus(fighter, 'attackPower') : fighter.attackPower;
}

export function getDefense(fighter: CharacterState) {
  const lowHealthBonus = fighter.hp <= fighter.maxHp * LOW_HEALTH_THRESHOLD ? equipmentBonus(fighter, 'lowHealthDefense') : 0;
  return (fighter.defense ?? 0) + equipmentBonus(fighter, 'defense') + lowHealthBonus;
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

export function rollBasicAttack({ attackPower, criticalChance, criticalMultiplier }: BasicAttackStats) {
  const critical = attackPower > 0 && criticalChance > 0 && Math.random() < criticalChance;
  return { critical, damage: critical ? Math.round(attackPower * criticalMultiplier) : attackPower };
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
