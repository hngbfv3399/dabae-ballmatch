import { MATCHUP_DAMAGE_LABELS, type MatchupDamageKind } from '../characters/damageMatchups';
import { formatCombatNumber } from '../formatCombatNumber';

export const ITEM_GRADES = {
  common: { label: '일반' },
  uncommon: { label: '고급' },
  rare: { label: '희귀' },
  heroic: { label: '영웅' },
} as const;

export const EQUIPMENT_CATEGORIES = {
  offense: '공격',
  guard: '방어',
  mobility: '기동',
  skill: '스킬',
  sustain: '유지',
  counter: '대응',
} as const;

export type ItemGrade = keyof typeof ITEM_GRADES;
export type EquipmentCategory = keyof typeof EQUIPMENT_CATEGORIES;

type StaticStat = 'attackPower' | 'defense' | 'criticalChance' | 'speed' | 'attackRate' | 'passiveCharge' | 'knockbackGuard';
type DamageStat = 'outgoing' | 'incoming';

export type EquipmentModifier =
  | { stat: StaticStat; amount: number; atHpRatio?: number }
  | { stat: DamageStat; amount: number; kinds?: readonly MatchupDamageKind[]; skillOnly?: boolean; atHpRatio?: number; withinPx?: number };

type ProcLimits = { cooldown: number; activationLimit: number };

export type EquipmentEffect = ProcLimits & (
  | { type: 'wallSpeed'; amount: number; duration: number }
  | { type: 'wallCharge'; amount: number }
  | { type: 'hurtCharge'; amount: number; minDamage: number }
  | { type: 'thresholdHeal'; amount: number; atHpRatio: number; quietSeconds?: number }
  | { type: 'thresholdGuard'; amount: number; atHpRatio: number; duration: number }
  | { type: 'burstGuard'; amount: number; minDamage: number }
  | { type: 'contactCharge'; amount: number; contacts: number; duration: number }
);

export interface EquipmentItem {
  id: string;
  name: string;
  category: EquipmentCategory;
  grade: ItemGrade;
  family?: 'wall' | 'gauge' | 'recovery' | 'mitigation';
  weight: number;
  powerBudget: number;
  requires?: 'basicAttack' | 'projectileOrPrecision' | 'gauge';
  modifiers?: readonly EquipmentModifier[];
  effect?: EquipmentEffect;
}

export const EQUIPMENT_ITEMS: readonly EquipmentItem[] = [
  { id: 'iron-knuckle', name: '연철 너클', category: 'offense', grade: 'common', weight: 2, powerBudget: 2, requires: 'basicAttack',
    modifiers: [{ stat: 'attackPower', amount: 1 }] },
  { id: 'duel-hilt', name: '결전 칼자루', category: 'offense', grade: 'rare', weight: 1, powerBudget: 3, requires: 'basicAttack',
    modifiers: [{ stat: 'criticalChance', amount: 0.06 }, { stat: 'attackRate', amount: 0.04 }] },
  { id: 'precision-sight', name: '정밀 조준기', category: 'offense', grade: 'uncommon', weight: 2, powerBudget: 2, requires: 'projectileOrPrecision',
    modifiers: [{ stat: 'outgoing', amount: 0.06, kinds: ['projectile', 'precision'] }] },
  { id: 'comeback-ember', name: '역전의 불씨', category: 'offense', grade: 'heroic', weight: 1, powerBudget: 4,
    modifiers: [{ stat: 'outgoing', amount: 0.10, atHpRatio: 0.4 }, { stat: 'speed', amount: 0.05, atHpRatio: 0.4 }] },

  { id: 'impact-pad', name: '완충 패드', category: 'guard', grade: 'common', weight: 2, powerBudget: 2,
    modifiers: [{ stat: 'incoming', amount: 0.08, kinds: ['melee', 'impact'] }] },
  { id: 'ballistic-plate', name: '방탄판', category: 'guard', grade: 'common', weight: 2, powerBudget: 2,
    modifiers: [{ stat: 'incoming', amount: 0.08, kinds: ['projectile', 'precision'] }] },
  { id: 'shrouding-coat', name: '차폐 외투', category: 'guard', grade: 'common', weight: 2, powerBudget: 2,
    modifiers: [{ stat: 'incoming', amount: 0.08, kinds: ['area', 'disruption', 'attrition'] }] },
  { id: 'barrier-crest', name: '역장 인장', category: 'guard', grade: 'heroic', family: 'mitigation', weight: 1, powerBudget: 5,
    effect: { type: 'burstGuard', amount: 6, minDamage: 12, cooldown: 10, activationLimit: 2 } },

  { id: 'light-shoes', name: '가벼운 신발', category: 'mobility', grade: 'common', weight: 2, powerBudget: 2,
    modifiers: [{ stat: 'speed', amount: 0.07 }] },
  { id: 'retreat-boots', name: '도주 부츠', category: 'mobility', grade: 'uncommon', weight: 2, powerBudget: 2,
    modifiers: [{ stat: 'speed', amount: 0.10, atHpRatio: 0.45 }] },
  { id: 'anchor-boots', name: '닻 밑창', category: 'mobility', grade: 'rare', weight: 1, powerBudget: 3,
    modifiers: [{ stat: 'knockbackGuard', amount: 0.20 }, { stat: 'speed', amount: -0.03 }] },
  { id: 'ricochet-engine', name: '반동 추진기', category: 'mobility', grade: 'heroic', family: 'wall', weight: 1, powerBudget: 4,
    effect: { type: 'wallSpeed', amount: 0.12, duration: 1.8, cooldown: 5, activationLimit: 12 } },

  { id: 'charge-coil', name: '충전 코일', category: 'skill', grade: 'uncommon', family: 'gauge', weight: 2, powerBudget: 2, requires: 'gauge',
    modifiers: [{ stat: 'passiveCharge', amount: 0.07 }] },
  { id: 'wall-generator', name: '반사 발전기', category: 'skill', grade: 'rare', family: 'wall', weight: 1, powerBudget: 3, requires: 'gauge',
    effect: { type: 'wallCharge', amount: 3, cooldown: 3, activationLimit: 10 } },
  { id: 'arc-amplifier', name: '비전 증폭기', category: 'skill', grade: 'rare', weight: 1, powerBudget: 3,
    modifiers: [{ stat: 'outgoing', amount: 0.07, skillOnly: true }, { stat: 'passiveCharge', amount: 0.03 }] },
  { id: 'reactor-heart', name: '피격 변환로', category: 'skill', grade: 'heroic', family: 'gauge', weight: 1, powerBudget: 4, requires: 'gauge',
    effect: { type: 'hurtCharge', amount: 6, minDamage: 5, cooldown: 7, activationLimit: 5 } },

  { id: 'field-dressing', name: '현장 붕대', category: 'sustain', family: 'recovery', grade: 'uncommon', weight: 2, powerBudget: 2,
    effect: { type: 'thresholdHeal', amount: 6, atHpRatio: 0.4, cooldown: 0, activationLimit: 1 } },
  { id: 'breathing-loop', name: '호흡 순환기', category: 'sustain', family: 'recovery', grade: 'rare', weight: 1, powerBudget: 3,
    effect: { type: 'thresholdHeal', amount: 4, atHpRatio: 0.65, quietSeconds: 6, cooldown: 12, activationLimit: 2 } },
  { id: 'emergency-lining', name: '긴급 안감', category: 'sustain', family: 'mitigation', grade: 'uncommon', weight: 2, powerBudget: 2,
    effect: { type: 'thresholdGuard', amount: 0.10, atHpRatio: 0.5, duration: 2, cooldown: 10, activationLimit: 2 } },
  { id: 'emergency-core', name: '응급 코어', category: 'sustain', family: 'recovery', grade: 'heroic', weight: 1, powerBudget: 5,
    effect: { type: 'thresholdHeal', amount: 9, atHpRatio: 0.35, cooldown: 0, activationLimit: 1 } },

  { id: 'close-ring', name: '접전 고리', category: 'counter', grade: 'uncommon', weight: 2, powerBudget: 2,
    modifiers: [{ stat: 'outgoing', amount: 0.08, withinPx: 90 }] },
  { id: 'spell-coat', name: '술식 외투', category: 'counter', grade: 'rare', family: 'mitigation', weight: 1, powerBudget: 3,
    modifiers: [{ stat: 'incoming', amount: 0.08, skillOnly: true }] },
  { id: 'twin-bracer', name: '교전 손목띠', category: 'counter', grade: 'uncommon', weight: 2, powerBudget: 2,
    modifiers: [{ stat: 'incoming', amount: 0.07, withinPx: 90 }] },
  { id: 'pressure-seal', name: '압력 봉인', category: 'counter', grade: 'heroic', weight: 1, powerBudget: 4,
    effect: { type: 'contactCharge', amount: 3, contacts: 2, duration: 4, cooldown: 6, activationLimit: 6 } },
];

const STAT_LABELS = {
  attackPower: '공격력', defense: '방어력', criticalChance: '평타 치명타율',
  speed: '이동속도', attackRate: '평타 간격 감소', passiveCharge: '자동 스킬 충전 속도',
  knockbackGuard: '공통 피격 넉백 감소',
};

const percent = (value: number) => `${formatCombatNumber(value * 100)}%`;

export function describeEquipment(item: EquipmentItem): string {
  const text = (item.modifiers ?? []).map((modifier) => {
    const { stat, amount, atHpRatio } = modifier;
    const damage = stat === 'outgoing' || stat === 'incoming';
    const conditions = [
      atHpRatio === undefined ? '' : `체력 ${percent(atHpRatio)} 이하`,
      damage && modifier.withinPx !== undefined ? `거리 ${modifier.withinPx}px 이내` : '',
    ].filter(Boolean).join(', ');
    const prefix = conditions ? conditions + '에서 ' : '';
    if (damage) {
      const damageType = modifier.kinds?.map((kind) => MATCHUP_DAMAGE_LABELS[kind]).join('·') ?? '일반';
      const skill = modifier.skillOnly ? ' 스킬' : '';
      const direction = stat === 'incoming' ? '받는' : '주는';
      return `${prefix}${direction} ${damageType}${skill} 피해 ${stat === 'incoming' ? '−' : '+'}${percent(amount)}`;
    }
    const value = stat === 'attackPower' || stat === 'defense' ? formatCombatNumber(Math.abs(amount))
      : stat === 'criticalChance' ? `${percent(amount)}p` : percent(Math.abs(amount));
    const sign = amount < 0 ? '−' : stat === 'attackRate' || stat === 'knockbackGuard' ? '' : '+';
    return `${prefix}${STAT_LABELS[stat]} ${sign}${value}`;
  });
  const effect = item.effect;
  if (!effect) return text.join(' · ');
  const suffix = ` (전투당 ${effect.activationLimit}회${effect.cooldown ? `, 간격 ${effect.cooldown}초` : ''})`;
  let rule: string;
  switch (effect.type) {
    case 'wallSpeed': rule = `벽에 튕기면 ${effect.duration}초 동안 이동속도 +${percent(effect.amount)}`; break;
    case 'wallCharge': rule = `스킬 대기 중 벽에 튕기면 게이지 최대 +${effect.amount}%p`; break;
    case 'hurtCharge': rule = `스킬 대기 중 적에게 일반 HP 피해 ${effect.minDamage} 이상을 받고 생존하면 게이지 최대 +${effect.amount}%p`; break;
    case 'thresholdHeal': rule = `체력 ${percent(effect.atHpRatio)} 이하${effect.quietSeconds ? `에서 ${effect.quietSeconds}초간 HP 피해를 받지 않으면` : '일 때'} HP ${effect.amount} 회복`; break;
    case 'thresholdGuard': rule = `체력 ${percent(effect.atHpRatio)} 이하에 진입하면 ${effect.duration}초 동안 받는 일반 피해 −${percent(effect.amount)}`; break;
    case 'burstGuard': rule = `보호 처리 후 남은 일반 피격 피해가 ${effect.minDamage} 이상이면 ${effect.amount} 흡수`; break;
    case 'contactCharge': rule = `적과 ${effect.contacts}번 튕긴 후 ${effect.duration}초 이내 첫 유효 일반 타격에 피해 +${effect.amount}`; break;
  }
  return [...text, rule + suffix].join(' · ');
}

// Previously recorded duels carry a name, grade, and their original description.
export type RecordedEquipment = EquipmentItem | { name: string; grade: ItemGrade; description: string };

export function describeRecordedEquipment(item: RecordedEquipment) {
  return 'id' in item ? describeEquipment(item) : item.description;
}
