import { seunConfig } from '../src/characters/seun/normal';
import type { CharacterState } from '../src/characters/character.interface';
import { isEnemy, rosterId } from '../src/characters/targeting';
import type { BattleObservation } from '../src/maingame/gameLounge';

const slash = seunConfig.damageSources.find(({ kind }) => kind === 'projectile')?.label;
const cleave = seunConfig.damageSources.find(({ kind }) => kind === 'melee')?.label;
const isSeun = (fighter: CharacterState) => rosterId(fighter) === seunConfig.id;

export function collectSeunMetrics() {
  const states = new WeakMap<CharacterState, { openedAt?: number; targets: Set<string>; exhausted: boolean }>();
  const counters = {
    slashHits: 0, cleaves: 0, casts: 0, opened: 0, cancelled: 0, elapsed: 0,
    completed: 0, budgetClosures: 0, damageClosures: 0, deathClosures: 0, battleEndClosures: 0,
    pulses: 0, enemyPulseSlots: 0, allocatedPulseSlots: 0, domainHits: 0, targetsHit: 0, rawDamage: 0,
    domainDamage: 0, slashDamage: 0, cleaveDamage: 0, burnoutDamage: 0,
  };

  function observe(event: BattleObservation) {
    if (event.type === 'damage') {
      if (isSeun(event.source)) {
        if (event.event.text === slash) {
          counters.slashDamage += event.applied;
          if (event.applied > 0) counters.slashHits++;
        } else if (event.event.text === cleave) {
          counters.cleaveDamage += event.applied;
          counters.cleaves++;
        } else if (event.event.text === seunConfig.skillName) {
          counters.domainDamage += event.applied;
          if (event.applied > 0) {
            counters.domainHits++;
            const targets = states.get(event.source)?.targets;
            if (targets && !targets.has(event.target.id)) {
              targets.add(event.target.id);
              counters.targetsHit++;
            }
          }
        }
      }
      if (isSeun(event.target) && event.target.skillActive && isEnemy(event.source, event.target) &&
          states.get(event.target)?.exhausted) counters.burnoutDamage += event.applied;
      return;
    }
    if (event.type !== 'skill' && event.type !== 'skill-detail') return;
    const { fighter } = event;
    if (!isSeun(fighter)) return;
    if (event.type === 'skill') {
      counters.casts++;
      states.set(fighter, { targets: new Set(), exhausted: false });
      return;
    }
    if (event.type !== 'skill-detail') return;
    const state = states.get(fighter);
    if (!state) return;
    const { detail } = event;
    if (detail.stage === 'opened') {
      counters.opened++;
      state.openedAt = event.time;
    } else if (detail.stage === 'closed') {
      if (state.openedAt !== undefined) counters.elapsed += Math.max(0, event.time - state.openedAt);
      state.exhausted = detail.reason !== 'death' && detail.reason !== 'battle-end';
      if (detail.reason === 'completed') counters.completed++;
      else if (detail.reason === 'budget') counters.budgetClosures++;
      else if (detail.reason === 'damage') counters.damageClosures++;
      else if (detail.reason === 'death') counters.deathClosures++;
      else counters.battleEndClosures++;
    } else if (detail.stage === 'interrupted') {
      counters.cancelled++;
      state.exhausted = detail.reason === 'control';
    } else {
      if (detail.stage === 'pulse') {
        counters.pulses++;
        counters.enemyPulseSlots += detail.enemies;
        counters.allocatedPulseSlots += detail.allocated;
      }
      counters.rawDamage += detail.rawDamage;
    }
  }

  function summarize(games: number) {
    const ratio = (numerator: number, denominator: number) => denominator ? numerator / denominator : 0;
    const damage = counters.slashDamage + counters.cleaveDamage + counters.domainDamage;
    return {
      ...counters,
      slashHitsPerGame: ratio(counters.slashHits, games),
      cleavesPerGame: ratio(counters.cleaves, games),
      domainsPerGame: ratio(counters.opened, games),
      castFailureRate: ratio(counters.cancelled, counters.casts),
      meanDomainSeconds: ratio(counters.elapsed, counters.opened),
      completedRate: ratio(counters.completed, counters.opened),
      damageCollapseRate: ratio(counters.damageClosures, counters.opened),
      hitsPerDomainTarget: ratio(counters.domainHits, counters.targetsHit),
      damagePerDomain: ratio(counters.domainDamage, counters.opened),
      rawDamagePerDomain: ratio(counters.rawDamage, counters.opened),
      burnoutDamagePerGame: ratio(counters.burnoutDamage, games),
      domainHitRate: ratio(counters.domainHits, counters.enemyPulseSlots),
      slashDamageShare: ratio(counters.slashDamage, damage),
      cleaveDamageShare: ratio(counters.cleaveDamage, damage),
      domainDamageShare: ratio(counters.domainDamage, damage),
    };
  }

  return { observe, summarize };
}
