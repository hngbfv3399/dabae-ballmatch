import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';

import { absorb, clock, distance, isOrdinary, meter, percent, point, renderShot, ring, scaleSkillDistance, skillHit, status,
  type Point, type Shot } from '../combatActions';
import { arc, arcs, aura, diamond, path, polar, unitProgress, visualPhase } from '../combatVisuals';
import { isEnemy } from '../targeting';

// #region TYPES
type Shard = { amount: number; expires: number };
type Reversal = Point & { radius: number; until: number };
type Jiwoo = CharacterState & {
  shards?: Shard[]; guardBudget?: number; phase?: 'guard' | 'recover'; reversal?: Reversal; echo?: Shot;
};
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 156, attackPower: 13, defense: 0, criticalChance: 0, baseAttackRange: 44, radius: 35, speed: 1.30 },
  chargeSeconds: 8.0,
  physics: { mass: 1.08, rebound: 0.98, recovery: 0.95, maxSpeedRatio: 3.00 },
  damageTakenPercent: { melee: 98, projectile: 98, precision: 96, impact: 99, area: 100, disruption: 100, attrition: 105 },
  cap: 30, memory: 5, guard: 2.5, absorb: 0.3, budget: 19, baseDamage: 8,
  counterScale: 0.6, range: 225, recovery: 0.8, epsilon: 1e-9,
  visual: { burstTime: 0.32, rays: 12 },
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function stored(char: Jiwoo) { return (char.shards ?? []).reduce((sum, shard) => sum + shard.amount, 0); }
function remember(char: Jiwoo, amount: number, ctx: CharacterBehaviorContext) {
  char.shards ??= [];
  char.shards.push({ amount: Math.min(C.cap, amount), expires: clock(ctx) + C.memory });
  let overflow = stored(char) - C.cap;
  while (overflow > 0 && char.shards.length) {
    const oldest = char.shards[0];
    if (overflow < oldest.amount) { oldest.amount -= overflow; return; }
    overflow -= oldest.amount;
    char.shards.shift();
  }
}

function fireReversal(char: Jiwoo, charge: number, ctx: CharacterBehaviorContext) {
  const radius = scaleSkillDistance(char, C.range);
  const origin = point(char);
  if (ctx.captureVisuals) char.reversal = { ...origin, radius, until: clock(ctx) + C.visual.burstTime };
  const enemies = ctx.characters.filter((target) => isEnemy(char, target) && !target.isImmune && distance(origin, target) <= radius);
  if (!enemies.length) return;
  const share = (C.baseDamage + charge * C.counterScale) / enemies.length;
  for (const target of enemies) {
    if (char.isDead || ctx.isGameOver) break;
    skillHit(ctx, char, target, share, 'reflection');
  }
}
// #endregion

export const jiwooConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'jiwoo',
  name: '지우',
  color: '#b38cff',
  role: 'Guardian',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '미러 리버설', kind: 'reflection' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '미러 리버설',
  detailedDescription: '최근 받은 피해를 모았다가 거울 방어가 끝나면 사방으로 반격탄을 발사한다.',
  passiveDescription: `최근 ${C.memory}초의 일반 HP 피해와 거울이 흡수한 피해를 최대 ${C.cap}까지 기록한다.`,
  skillDescription: `${C.guard}초 거울 방어가 일반 피해 ${percent(C.absorb)}%를 최대 ${C.budget}까지 흡수한다. 방어가 끝날 때 저장량이 있으면 지우 중심 반경 ${C.range}px 안의 적 전원에게 반격탄이 즉시 적중한다. 기본 반사 피해 ${C.baseDamage} + 저장량 × ${C.counterScale}을 적 수만큼 균등하게 나눈다. 피해 면역은 적용된다. 발사 후 ${C.recovery}초 재정비한다.`,
  profile: {
    archetype: '반격', secondary: '방어', trigger: 'gauge',
    movement: '이동하며 피해를 모으고 거울 방어가 끝나면 현재 위치에서 반격한다.',
    strength: '거울 방어가 끝날 때 가까이 있는 적에게 즉시 반격', weakness: '거울 방어가 끝나기 전에 범위를 벗어나는 적',
  },
  // #endregion

  // #region SKILL_TRIGGER
  onSkillTrigger(char: Jiwoo) {
    char.phase = 'guard';
    char.guardBudget = C.budget;
    char.skillDurationLeft = C.guard;
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Jiwoo, dt, ctx) {
    char.shards = char.shards?.filter((shard) => shard.expires > clock(ctx));
    if (char.reversal && char.reversal.until <= clock(ctx)) char.reversal = undefined;
    if (!char.phase) return;
    char.skillDurationLeft -= dt;
    if (char.skillDurationLeft > C.epsilon) return;
    if (char.phase === 'guard') {
      const charge = stored(char);
      char.shards = [];
      char.phase = 'recover';
      char.skillDurationLeft = C.recovery;
      if (charge > 0) fireReversal(char, charge, ctx);
    } else {
      char.phase = undefined;
      char.skillActive = false;
    }
  },
  // #endregion

  // #region DAMAGE
  onHealthDamage(char: Jiwoo, ctx, attacker, damage, event) {
    if (attacker !== char && isOrdinary(event.kind)) remember(char, damage, ctx);
  },
  onTakeDamage(char: Jiwoo, attacker, damage, ctx, event) {
    if (char.phase !== 'guard' || attacker === char || !isOrdinary(event.kind)) return { finalDamage: damage, blocked: false };
    const result = absorb(damage, char.guardBudget ?? 0, C.absorb);
    char.guardBudget = (char.guardBudget ?? 0) - result.absorbed;
    if (result.absorbed > 0) remember(char, result.absorbed, ctx);
    return result;
  },
  // #endregion

  // #region DEATH
  onDeath(char: Jiwoo) { char.phase = char.shards = char.reversal = char.echo = undefined; },
  // #endregion

  // #region RENDER
  onRenderBackground(char: Jiwoo, canvas, _width, _height, frame) {
    if (char.phase === 'guard') ring(canvas, char, scaleSkillDistance(char, C.range), '#bda5ff', true);
    const burst = char.reversal;
    if (!burst) return;
    const remaining = unitProgress((burst.until - frame.time) / C.visual.burstTime);
    if (remaining <= 0) return;
    arc(canvas, burst, burst.radius, 0, 2 * Math.PI, '#d4baff', 2, remaining);
    if (!frame.reducedMotion) {
      const reach = burst.radius * (1 - remaining);
      for (let i = 0; i < C.visual.rays; i++) {
        const angle = i * 2 * Math.PI / C.visual.rays;
        const head = polar(burst, angle, reach);
        path(canvas, [polar(burst, angle, reach * 0.8), head], '#c5aaff', 3, remaining);
        diamond(canvas, head, 5, '#f0e6ff', angle, 2);
      }
    }
  },
  onRenderExtra(char: Jiwoo, canvas, radius, frame) {
    const charge = stored(char);
    meter(canvas, char, charge, C.cap, '파편');
    if (charge > 0 || char.phase === 'guard') {
      const count = char.phase === 'guard' ? 6 : Math.ceil(charge / C.cap * 5);
      for (let i = 0; i < count; i++) {
        const angle = visualPhase(frame, 0.8) + i * Math.PI / 3;
        const shard = polar(char, angle, radius + 9);
        diamond(canvas, shard, char.phase === 'guard' ? 9 : 4, '#dccdff', angle, 2.1);
      }
    }
    if (char.phase === 'guard') {
      aura(canvas, char, radius * 1.45, '#bda5ff', 0.4);
      arcs(canvas, char, radius + 9, '#dcd0ff', 6, visualPhase(frame, 0.8), 0.7, 1.4);
    }
    if (char.echo) {
      const heading = Math.atan2(char.echo.vy, char.echo.vx);
      path(canvas, [polar(char.echo, heading + Math.PI, 50), char.echo], '#c5aaff', 8, 0.35);
      diamond(canvas, char.echo, char.echo.radius + 4, '#f0e6ff', heading, 3);
      renderShot(canvas, char.echo, '#d4baff');
    }
  },
  getStatusEffects(char: Jiwoo) {
    if (char.phase === 'guard') return [status(char, '거울 방어', char.skillDurationLeft, C.guard, 'buff')];
    return char.phase === 'recover' ? [status(char, '재정비', char.skillDurationLeft, C.recovery)] : [];
  },
  // #endregion
};
