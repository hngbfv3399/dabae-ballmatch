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

export interface DamageEvent {
  kind: DamageKind;
  text?: string;
}

export function getDamageTakenPercent(profile: DamageTakenPercent | undefined, kind: DamageKind): number {
  if (kind === 'fixedHp' || kind === 'reflection' || kind === 'self' || kind === 'gossip') return 100;
  return profile?.[kind] ?? 100;
}
