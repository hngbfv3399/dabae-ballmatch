export const MATCHUP_DAMAGE_LABELS = {
  melee: '근접',
  projectile: '투사체',
  precision: '저격',
  impact: '충돌',
  area: '광역',
  disruption: '교란',
  attrition: '지속',
} as const;

export type MatchupDamageKind = keyof typeof MATCHUP_DAMAGE_LABELS;
export type DamageKind = MatchupDamageKind | 'fixedHp' | 'reflection' | 'self' | 'gossip';
export type DamageTakenPercent = Partial<Record<MatchupDamageKind, number>>;

export const DEFAULT_BASIC_DAMAGE_KIND = 'melee';

export interface DamageSource {
  label: string;
  kind: DamageKind | 'none';
}

export const DAMAGE_SOURCE_LABELS = {
  ...MATCHUP_DAMAGE_LABELS,
  fixedHp: '체력 비례',
  reflection: '피해 반사',
  self: '자해',
  gossip: '순수도 비례',
  none: '피해 없음',
} satisfies Record<DamageSource['kind'], string>;

export interface DamageEvent {
  kind: DamageKind;
  text?: string;
  fromSkill?: boolean;
  critical?: boolean;
  knockback?: boolean;
}

export function getDamageTakenPercent(profile: DamageTakenPercent | undefined, kind: DamageKind): number {
  if (kind === 'fixedHp' || kind === 'reflection' || kind === 'self' || kind === 'gossip') return 100;
  return profile?.[kind] ?? 100;
}
