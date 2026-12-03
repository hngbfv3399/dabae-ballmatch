import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';

import { predictBounce } from '../kinetics';
import { status, scaleSkillDistance, absorb, degrees, distance, findSkillEnemy, advanceShot, clock, direction, isOrdinary, line, meter, percent, renderShot, shoot, skillHit, type Shot } from '../combatActions';
import { arcs, aura, diamond, path, polar, visualPhase } from '../combatVisuals';

// #region TYPES
type Shard = { amount: number; expires: number; angle: number };
type Jiwoo = CharacterState & { shards?: Shard[]; guardBudget?: number; phase?: 'guard' | 'recover'; echo?: Shot };
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 156, attackPower: 13, defense: 0, criticalChance: 0, baseAttackRange: 44, radius: 35, speed: 1.30 },
  chargeSeconds: 8.0,
  physics: { mass: 1.08, rebound: 0.98, recovery: 0.95, maxSpeedRatio: 3.00 },
  damageTakenPercent: { melee: 98, projectile: 98, precision: 96, impact: 99, area: 100, disruption: 100, attrition: 105 },
  cap: 30, memory: 5, guard: 2.5, absorb: 0.3, budget: 19, baseDamage: 8,
  counterScale: 0.6, turn: degrees(52), speed: 620, range: 335, radius: 5, recovery: 0.8,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function stored(char: Jiwoo) { return (char.shards ?? []).reduce((sum, shard) => sum + shard.amount, 0); }
function remember(char: Jiwoo, source: CharacterState, amount: number, ctx: CharacterBehaviorContext) {
  char.shards ??= [];
  char.shards.push({ amount: Math.min(C.cap, amount), expires: clock(ctx) + C.memory, angle: direction(char, source) });
  let overflow = stored(char) - C.cap;
  while (overflow > 0 && char.shards.length) {
    const oldest = char.shards[0];
    if (overflow < oldest.amount) { oldest.amount -= overflow; return; }
    overflow -= oldest.amount;
    char.shards.shift();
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
  detailedDescription: '최근 피해 방향을 기록하고 거울 방어가 끝난 뒤 반향을 발사한다.',
  passiveDescription: `최근 ${C.memory}초의 일반 HP 피해와 방향을 최대 ${C.cap}까지 기록한다.`,
  skillDescription: `${C.guard}초 거울 방어가 일반 피해 ${percent(C.absorb)}%를 최대 ${C.budget}까지 흡수한다. 끝나면 최근 방향으로 ${C.range}px 반향을 발사해 피해 ${C.baseDamage} + 저장량 × ${C.counterScale}, 탄속은 ${C.speed}px/s이며 한 대상에게 적중하면 소멸한다. 발사 후 ${C.recovery}초 재정비한다.`,
  profile: {
    archetype: '반격', secondary: '방어', trigger: 'gauge',
    movement: '최근 피해 방향을 기록하고 거울 방어가 끝난 뒤 반향을 발사한다.', strength: '유한한 예산 안의 강한 단발 피해', weakness: '방어 예산을 소모시키거나 방향을 바꾸는 연속 공격',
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
    if (char.echo) {
      const { target, ended } = advanceShot(char, char.echo, dt, ctx);
      if (target) skillHit(ctx, char, target, char.echo.damage, 'reflection');
      if (ended) char.echo = undefined;
    }
    if (!char.phase) return;
    char.skillDurationLeft -= dt;
    if (char.skillDurationLeft > 0) return;
    if (char.phase === 'guard') {
      const angle = char.shards?.at(-1)?.angle;
      if (angle !== undefined) {
        const target = findSkillEnemy(char, ctx, C.range);
        const estimate = target ? predictBounce(target, distance(char, target) / scaleSkillDistance(char, C.speed), ctx) : undefined;
        const candidate = estimate ? direction(char, estimate) : angle;
        const delta = Math.atan2(Math.sin(candidate - angle), Math.cos(candidate - angle));
        const heading = Math.abs(delta) <= C.turn ? candidate : angle;
        char.echo = shoot(char, heading, C.speed, C.range, C.radius, C.baseDamage + stored(char) * C.counterScale);
      }
      char.shards = [];
      char.phase = 'recover';
      char.skillDurationLeft = C.recovery;
    } else {
      char.phase = undefined;
      char.skillActive = false;
    }
  },
  // #endregion

  // #region DAMAGE
  onHealthDamage(char: Jiwoo, ctx, attacker, damage, event) {
    if (attacker !== char && isOrdinary(event.kind)) remember(char, attacker, damage, ctx);
  },
  onTakeDamage(char: Jiwoo, attacker, damage, ctx, event) {
    if (char.phase !== 'guard' || attacker === char || !isOrdinary(event.kind)) return { finalDamage: damage, blocked: false };
    const result = absorb(damage, char.guardBudget ?? 0, C.absorb);
    char.guardBudget = (char.guardBudget ?? 0) - result.absorbed;
    if (result.absorbed > 0) remember(char, attacker, result.absorbed, ctx);
    return result;
  },
  // #endregion

  // #region DEATH
  onDeath(char: Jiwoo) { char.phase = char.shards = char.echo = undefined; },
  // #endregion

  // #region RENDER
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
      const heading = char.shards?.at(-1)?.angle;
      if (heading !== undefined) line(canvas, char, polar(char, heading, scaleSkillDistance(char, C.range)), char.color, 2, true);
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
