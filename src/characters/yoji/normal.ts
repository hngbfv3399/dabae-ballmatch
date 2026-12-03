import type { CharacterState, PlayableCharacterConfig } from '../character.interface';

import { aim, clock, degrees, findSkillEnemy, isInterrupted, markTarget, skillHit, status, updateMarks, type TimedMark } from '../combatActions';
import { arcs, aura, diamond, path, visualPhase } from '../combatVisuals';

// #region TYPES
type Yoji = CharacterState & { whispers?: Record<string, TimedMark>; slows?: Record<string, { expiry: number; marks: number }>;
  steerAt?: number; phase?: 'ready' | 'recover'; now?: number; success?: boolean };
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 140, attackPower: 12, defense: 0, criticalChance: 0, baseAttackRange: 49, radius: 34, speed: 1.41 },
  chargeSeconds: 7.0,
  physics: { mass: 0.95, rebound: 1.00, recovery: 1.15, maxSpeedRatio: 3.40 },
  damageTakenPercent: { melee: 100, projectile: 103, precision: 104, impact: 96, area: 100, disruption: 98, attrition: 100 },
  cap: 3, markInterval: 0.7, life: 7, ready: 3, damage: [10, 18, 28],
  slow: 0.07, slowDuration: 1.5, confusion: 0.5, reroll: 0.25, refund: 30, recovery: 1,
  seekRange: 295, turn: degrees(65), seekDelay: 1.35, seekTurn: degrees(34),
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS

// #endregion

export const yojiConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'yoji',
  name: '요지',
  color: '#ad77ea',
  role: 'Disabler',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '마인드 브레이크', kind: 'disruption' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '마인드 브레이크',
  detailedDescription: '같은 적과 반복 접촉해 쌓인 표식을 짧은 교란으로 방출한다.',
  passiveDescription: `적 몸통 충격으로 ${C.life}초간 귓속말 표식이 최대 ${C.cap}개 누적된다. 같은 적은 ${C.markInterval}초 간격.`,
  skillDescription: `게이지가 차면 ${C.ready}초간 첫 유효 충돌을 기다린다. 표식 수에 따라 피해 ${C.damage.join("/")} 및 표식당 ${Math.round(C.slow * 100)}% 감속을 ${C.slowDuration}초 적용한다. ${C.cap}단계는 ${C.confusion}초 혼란. 실패 때 게이지 ${C.refund}% 반환.`,
  profile: {
    archetype: '제어', secondary: '돌진', trigger: 'gauge-contact',
    movement: '같은 적과 반복 접촉해 쌓인 표식을 짧은 교란으로 방출한다.', strength: '접촉이 반복되는 근거리 상대', weakness: '거리를 유지하는 기동 및 장거리 공격',
  },
  // #endregion

  // #region SKILL_TRIGGER
  onSkillTrigger(char: Yoji, ctx) {
    char.phase = 'ready';
    char.skillDurationLeft = C.ready;
    char.success = false;
    char.steerAt = clock(ctx);
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Yoji, dt, ctx) {
    char.now = clock(ctx);
    if (char.whispers) updateMarks(char.whispers, ctx);
    if (!char.phase) return;
    if (char.phase === 'ready' && char.now >= (char.steerAt ?? 0) && !isInterrupted(char)) {
      const target = findSkillEnemy(char, ctx, C.seekRange);
      if (target) { aim(char, target, C.seekTurn); char.steerAt = char.now + C.seekDelay; }
    }
    char.skillDurationLeft -= dt;
    if (char.skillDurationLeft > 0) return;
    if (char.phase === 'ready') {
      char.skillGauge = C.refund;
      char.phase = 'recover';
      char.skillDurationLeft = C.recovery;
    } else { char.phase = undefined; char.skillActive = false; }
  },
  getMovementMultiplier(source: Yoji, target) {
    const slow = source.slows?.[target.id];
    return slow && slow.expiry > (source.now ?? 0) ? 1 - slow.marks * C.slow : 1;
  },
  // #endregion

  // #region COLLISION
  onWallCollision(char: Yoji, ctx) {
    if (char.phase !== 'ready' || isInterrupted(char)) return;
    const target = findSkillEnemy(char, ctx, C.seekRange);
    if (target) aim(char, target, C.turn);
  },
  onBodyImpact(char: Yoji, target, _impact, ctx) {
    const marks = char.whispers ??= {};
    const count = markTarget(marks, target, ctx, C.cap, C.life, C.markInterval);
    if (char.phase !== 'ready' || isInterrupted(char)) return;
    delete marks[target.id];
    if (skillHit(ctx, char, target, C.damage[count - 1], 'disruption') > 0 && !target.isDead) {
      (char.slows ??= {})[target.id] = { expiry: clock(ctx) + C.slowDuration, marks: count };
      if (count === C.cap) ctx.applyConfusion(char, target, C.confusion, C.reroll);
    }
    char.success = true;
    char.phase = 'recover';
    char.skillDurationLeft = C.recovery;
    ctx.createExplosion(target.x, target.y, char.color, 10);
  },
  // #endregion

  // #region DEATH
  onDeath(char: Yoji) { char.whispers = char.slows = char.phase = undefined; },
  // #endregion

  // #region RENDER
  onRenderExtra(char: Yoji, canvas, radius, frame) {
    if (char.phase === 'ready' || char.success && char.phase === 'recover') {
      const success = char.phase === 'recover';
      const color = success ? '#ecd0ff' : '#b987ff';
      aura(canvas, char, radius * 1.55, color, 0.4);
      const eye = { x: char.x, y: char.y - radius - 12 };
      diamond(canvas, eye, 11, color, 0, 2.7);
      path(canvas, [{ x: eye.x, y: eye.y - 7 }, { x: eye.x, y: eye.y + 7 }], '#f3dcff', 2.5);
      arcs(canvas, char, radius + 9, color, 3, visualPhase(frame, -1.35), 0.55, 2.1);
    }
    for (const mark of Object.values(char.whispers ?? {})) {
      for (let i = 0; i < mark.count; i++) diamond(canvas,
        { x: mark.point.x + (i - (mark.count - 1) / 2) * 9, y: mark.point.y }, 4, '#dfbbff', Math.PI / 4, 1.75);
      if (mark.count === C.cap) aura(canvas, mark.point, 22, '#d79eff', 0.44);
    }
  },
  getStatusEffects(char: Yoji) {
    return char.phase ? [status(char, char.phase === 'ready' ? '침투 준비' : char.success ? '침투 성공' : '재정비', char.skillDurationLeft)] : [];
  },
  getStatusEffectsOnTarget(source: Yoji, target, time) {
    const slow = source.slows?.[target.id];
    const mark = source.whispers?.[target.id];
    return [
      ...(slow && slow.expiry > time ? [status(source, '침투 감속', slow.expiry - time, C.slowDuration, 'debuff')] : []),
      ...(mark && mark.expires > time
        ? [status(source, `침투 표식 ${mark.count}/${C.cap}`, mark.expires - time, C.life, 'debuff')] : []),
    ];
  },
  // #endregion
};
