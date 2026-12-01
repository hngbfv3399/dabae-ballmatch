import { distanceToSegment, predictBounce } from '../kinetics';
import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState } from '../character.interface';
import { isEnemy, nearestEnemy } from '../targeting';

// ═══════════════════════════════════════════
// #region TYPES
// ═══════════════════════════════════════════
interface BlockPoint { x: number; y: number; timeLeft: number; damage: number; radius: number; enhanced: boolean; }
interface JunseokState extends CharacterState {
  operationData?: number;
  blockPoints?: BlockPoint[];
  slowedTargets?: Map<string, number>;
  blockadeLine?: { start: { x: number; y: number }; end: { x: number; y: number } };
}
// #endregion TYPES

// ═══════════════════════════════════════════
// #region CONSTANTS
// ═══════════════════════════════════════════
const DAMAGE_SOURCES = {
  blockade: { label: '차단·포위 폭발', kind: 'area' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  LINE_WIDTH: 22,
  LINE_SPEED_MULTIPLIER: 0.84,
  PHYSICS: { mass: 0.96, rebound: 0.98, recovery: 1.08, maxSpeedRatio: 3.18 },
  BODY_RADIUS: 33,
  DAMAGE_TAKEN_PERCENT: { melee: 110, projectile: 95, precision: 100, impact: 110, area: 90, disruption: 90, attrition: 105 },
  MAX_HP: 131,
  SPEED: 1.35,
  ATTACK_POWER: 12,
  ATTACK_RANGE: 52,
  COOLDOWN: 6.4,
  MAX_OPERATION_DATA: 3,
  BASE_BLOCK_COUNT: 2,
  ENHANCED_BLOCK_COUNT: 3,
  BLOCK_DELAY: 0.5,
  BLOCK_INTERVAL: 0.42,
  BASE_DAMAGE: 14,
  ENHANCED_DAMAGE: 24,
  BASE_RADIUS: 60,
  ENHANCED_RADIUS: 86,
  BASE_KNOCKBACK: 5.5,
  ENHANCED_KNOCKBACK: 9,
  SLOW_DURATION: 0.5,
  SLOW_MULTIPLIER: 0.65,
};
// #endregion CONSTANTS

// ═══════════════════════════════════════════

// ═══════════════════════════════════════════
// #region CONFIG
// ═══════════════════════════════════════════
export const junseokConfig: PlayableCharacterConfig = {
  profile: {
    archetype: '영역', secondary: '폭발', trigger: 'gauge',
    movement: '예상 경로에 차단점을 잇는 경계선',
    strength: '폭발 전에 경계선을 지나면 속도가 느려짐',
    weakness: '다른 방향으로 반사하거나 예고 밖에서 공격',
  },
  physics: SKILL_CONSTANTS.PHYSICS,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  id: 'junseok', name: '준석', maxHp: SKILL_CONSTANTS.MAX_HP, speed: SKILL_CONSTANTS.SPEED,
  attackPower: SKILL_CONSTANTS.ATTACK_POWER, baseAttackRange: SKILL_CONSTANTS.ATTACK_RANGE,
  skillName: '작전명: 이동 차단선',
  skillDescription: `예상 경로에 지연 폭발을 배치하고 첫 지점과 마지막 지점을 연결합니다. 폭발이 끝날 때까지 차단선 ${SKILL_CONSTANTS.LINE_WIDTH}px 안의 적은 이동속도가 16% 감소합니다. 유효 평타로 작전 자료를 모아 마지막 폭발을 강화합니다.`,
  color: '#7dd3fc', skillChargeRate: 100 / SKILL_CONSTANTS.COOLDOWN, tier: 'A', role: 'Disabler',
  detailedDescription: '준석의 폭발 예고는 이동을 바꾸는 차단선이기도 합니다. 적이 예고 구간을 빠져나가 다른 방향을 택하면 피해를 피할 수 있습니다.',
// #endregion CONFIG

  // ═══════════════════════════════════════════
  // #region SKILL_TRIGGER
  // ═══════════════════════════════════════════
  onSkillTrigger(char, ctx) {
    const state = char as JunseokState;
    const target = nearestEnemy(char, ctx.characters);
    state.blockPoints ??= [];
    if (!target) { char.skillActive = false; return; }
    const enhanced = (state.operationData ?? 0) >= SKILL_CONSTANTS.MAX_OPERATION_DATA;
    state.blockPoints = [];
    const count = enhanced ? SKILL_CONSTANTS.ENHANCED_BLOCK_COUNT : SKILL_CONSTANTS.BASE_BLOCK_COUNT;
    for (let index = 0; index < count; index += 1) {
      const futureSeconds = SKILL_CONSTANTS.BLOCK_DELAY + index * SKILL_CONSTANTS.BLOCK_INTERVAL;
      const finalBlast = enhanced && index === count - 1;
      state.blockPoints.push({
        ...predictBounce(target, futureSeconds, ctx),
        timeLeft: futureSeconds,
        damage: finalBlast ? SKILL_CONSTANTS.ENHANCED_DAMAGE : SKILL_CONSTANTS.BASE_DAMAGE,
        radius: finalBlast ? SKILL_CONSTANTS.ENHANCED_RADIUS : SKILL_CONSTANTS.BASE_RADIUS,
        enhanced: finalBlast,
      });
    }
    state.blockadeLine = { start: state.blockPoints[0], end: state.blockPoints[count - 1] };
    if (enhanced) state.operationData = 0;
    char.skillDurationLeft = SKILL_CONSTANTS.BLOCK_DELAY + (count - 1) * SKILL_CONSTANTS.BLOCK_INTERVAL;
    ctx.addFloatingText(char.x, char.y - 58, enhanced ? '🎯 작전명: 포위!' : '📍 작전명: 차단!', char.color, 1.2);
  },
  // #endregion SKILL_TRIGGER

  // ═══════════════════════════════════════════
  // #region UPDATE
  // ═══════════════════════════════════════════
  onUpdate(char, dt, ctx) {
    const state = char as JunseokState;
    state.blockPoints ??= [];
    for (const [targetId, remaining] of state.slowedTargets ?? []) {
      if (remaining <= dt) state.slowedTargets?.delete(targetId);
      else state.slowedTargets?.set(targetId, remaining - dt);
    }
    state.blockPoints.forEach((point) => {
      point.timeLeft -= dt;
      if (point.timeLeft > 0) return;
      ctx.characters.forEach((target) => {
        if (!isEnemy(char, target) || target.airborneHeight || Math.hypot(target.x - point.x, target.y - point.y) > point.radius + target.radius) return;
        if (!ctx.dealDamage(char, target, point.damage, { kind: DAMAGE_SOURCES.blockade.kind, fromSkill: true, text: point.enhanced ? '포위 폭발' : '차단 폭발' })) return;
        const angle = Math.atan2(target.y - point.y, target.x - point.x);
        const force = point.enhanced ? SKILL_CONSTANTS.ENHANCED_KNOCKBACK : SKILL_CONSTANTS.BASE_KNOCKBACK;
        target.vx += Math.cos(angle) * force;
        target.vy += Math.sin(angle) * force;
        state.slowedTargets ??= new Map();
        state.slowedTargets.set(target.id, SKILL_CONSTANTS.SLOW_DURATION);
      });
      ctx.createExplosion(point.x, point.y, point.enhanced ? '#facc15' : char.color, point.enhanced ? 26 : 14);
    });
    state.blockPoints = state.blockPoints.filter((point) => point.timeLeft > 0);
    if (char.skillActive && state.blockPoints.length === 0) {
      char.skillActive = false;
      state.blockadeLine = undefined;
    }
  },
  getMovementMultiplier(source: JunseokState, target) {
    if (source.slowedTargets?.has(target.id)) return SKILL_CONSTANTS.SLOW_MULTIPLIER;
    const line = source.blockadeLine;
    return line && isEnemy(source, target) && !target.airborneHeight &&
      distanceToSegment(target, line.start, line.end) <= SKILL_CONSTANTS.LINE_WIDTH
      ? SKILL_CONSTANTS.LINE_SPEED_MULTIPLIER : 1;
  },
  // #endregion UPDATE

  // ═══════════════════════════════════════════
  // #region BASIC_ATTACK
  // ═══════════════════════════════════════════
  onBasicAttack(char, target, ctx, didDamage) {
    if (!didDamage) return;
    const state = char as JunseokState;
    state.operationData = Math.min(SKILL_CONSTANTS.MAX_OPERATION_DATA, (state.operationData ?? 0) + 1);
    ctx.addFloatingText(char.x, char.y - 42, `📋 자료 ${state.operationData}/${SKILL_CONSTANTS.MAX_OPERATION_DATA}`, char.color, 0.8);
    if (state.operationData === SKILL_CONSTANTS.MAX_OPERATION_DATA) ctx.addFloatingText(target.x, target.y - 50, '🎯 포위 준비 완료', '#facc15', 1);
  },
  // #endregion BASIC_ATTACK

  // ═══════════════════════════════════════════
  // #region COLLISION
  // ═══════════════════════════════════════════
  onCollisionWithTarget() {},
  // #endregion COLLISION

  // ═══════════════════════════════════════════
  // #region DAMAGE
  // ═══════════════════════════════════════════
  onTakeDamage(_target, _attacker, damage) { return { finalDamage: damage, blocked: false }; },
  // #endregion DAMAGE

  // ═══════════════════════════════════════════
  // #region DEATH
  // ═══════════════════════════════════════════
  onDeath(char: JunseokState) {
    char.blockPoints = [];
    char.blockadeLine = undefined;
    char.slowedTargets?.clear();
  },
  // #endregion DEATH

  // ═══════════════════════════════════════════
  // #region RENDER
  // ═══════════════════════════════════════════
  onRenderExtra(char, canvasCtx, currentRadius) {
    const state = char as JunseokState;
    canvasCtx.save();
    canvasCtx.strokeStyle = (state.operationData ?? 0) >= SKILL_CONSTANTS.MAX_OPERATION_DATA ? '#facc15' : char.color;
    canvasCtx.lineWidth = 3;
    canvasCtx.beginPath(); canvasCtx.arc(char.x, char.y, currentRadius + 8, 0, Math.PI * 2); canvasCtx.stroke();
    if (state.blockadeLine) {
      const { start, end } = state.blockadeLine;
      canvasCtx.strokeStyle = 'rgba(125, 211, 252, .65)';
      canvasCtx.lineWidth = 3;
      canvasCtx.setLineDash([4, 5]);
      canvasCtx.beginPath();
      canvasCtx.moveTo(start.x, start.y);
      canvasCtx.lineTo(end.x, end.y);
      canvasCtx.stroke();
      canvasCtx.setLineDash([]);
    }
    state.blockPoints?.forEach((point) => {
      canvasCtx.strokeStyle = point.enhanced ? '#facc15' : '#7dd3fc';
      canvasCtx.lineWidth = point.enhanced ? 4 : 2;
      canvasCtx.setLineDash([7, 5]); canvasCtx.beginPath(); canvasCtx.arc(point.x, point.y, point.radius, 0, Math.PI * 2); canvasCtx.stroke(); canvasCtx.setLineDash([]);
    });
    canvasCtx.restore();
  },
  // #endregion RENDER
};
