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
}
// #endregion TYPES

// ═══════════════════════════════════════════
// #region CONSTANTS
// ═══════════════════════════════════════════
const DAMAGE_SOURCES = {
  blockade: { label: '차단·포위 폭발', kind: 'area' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  DAMAGE_TAKEN_PERCENT: { melee: 110, projectile: 95, precision: 100, impact: 110, area: 90, disruption: 90, attrition: 105 },
  MAX_HP: 125,
  SPEED: 1.35,
  ATTACK_POWER: 12,
  ATTACK_RANGE: 52,
  COOLDOWN: 6,
  MAX_OPERATION_DATA: 3,
  BASE_BLOCK_COUNT: 2,
  ENHANCED_BLOCK_COUNT: 3,
  BLOCK_DELAY: 0.5,
  BLOCK_INTERVAL: 0.42,
  BASE_DAMAGE: 18,
  ENHANCED_DAMAGE: 30,
  BASE_RADIUS: 58,
  ENHANCED_RADIUS: 86,
  BASE_KNOCKBACK: 5.5,
  ENHANCED_KNOCKBACK: 9,
  SLOW_DURATION: 0.5,
  SLOW_MULTIPLIER: 0.65,
};
// #endregion CONSTANTS

// ═══════════════════════════════════════════
// #region HELPERS
// ═══════════════════════════════════════════
function reflectAtArenaWalls(position: number, radius: number, extent: number) {
  const span = extent - radius * 2;
  if (span <= 0) return extent / 2;
  const period = span * 2;
  const offset = ((position - radius) % period + period) % period;
  return radius + Math.min(offset, period - offset);
}
// #endregion HELPERS

// ═══════════════════════════════════════════
// #region CONFIG
// ═══════════════════════════════════════════
export const junseokConfig: PlayableCharacterConfig = {
  profile: {
    archetype: '제어', secondary: '폭발', trigger: 'gauge',
    movement: '벽 반사 · 상대 경로에 지연 폭발 배치',
    strength: '이동 경로 예측과 작전 자료 강화',
    weakness: '경로가 급변하면 폭발 명중률 하락',
  },
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  id: 'junseok', name: '준석', maxHp: SKILL_CONSTANTS.MAX_HP, speed: SKILL_CONSTANTS.SPEED,
  attackPower: SKILL_CONSTANTS.ATTACK_POWER, baseAttackRange: SKILL_CONSTANTS.ATTACK_RANGE,
  skillName: '작전명: 차단',
  skillDescription: `가장 가까운 적의 이동과 벽 반사를 예측해 차단 폭발을 설치합니다. 첫 폭발은 ${SKILL_CONSTANTS.BLOCK_DELAY}초 뒤에 일어납니다. 기본은 ${SKILL_CONSTANTS.BASE_BLOCK_COUNT}회 폭발(각 ${SKILL_CONSTANTS.BASE_DAMAGE} 피해)이며, 작전 자료 ${SKILL_CONSTANTS.MAX_OPERATION_DATA}스택이면 마지막 포위 폭발이 ${SKILL_CONSTANTS.ENHANCED_DAMAGE} 피해로 강화됩니다.`,
  color: '#7dd3fc', skillChargeRate: 100 / SKILL_CONSTANTS.COOLDOWN, tier: 'A', role: 'Specialist',
  detailedDescription: '해병대 작전병 출신 준석은 평타로 작전 자료를 축적한 뒤, 적의 진행 방향을 예측해 차단 폭발을 배치하는 준비형 전술가입니다.',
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
    const count = enhanced ? SKILL_CONSTANTS.ENHANCED_BLOCK_COUNT : SKILL_CONSTANTS.BASE_BLOCK_COUNT;
    for (let index = 0; index < count; index += 1) {
      const futureSeconds = SKILL_CONSTANTS.BLOCK_DELAY + index * SKILL_CONSTANTS.BLOCK_INTERVAL;
      const finalBlast = enhanced && index === count - 1;
      state.blockPoints.push({
        x: reflectAtArenaWalls(target.x + target.vx * futureSeconds * 60, target.radius, ctx.arenaWidth),
        y: reflectAtArenaWalls(target.y + target.vy * futureSeconds * 60, target.radius, ctx.arenaHeight),
        timeLeft: futureSeconds,
        damage: finalBlast ? SKILL_CONSTANTS.ENHANCED_DAMAGE : SKILL_CONSTANTS.BASE_DAMAGE,
        radius: finalBlast ? SKILL_CONSTANTS.ENHANCED_RADIUS : SKILL_CONSTANTS.BASE_RADIUS,
        enhanced: finalBlast,
      });
    }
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
        if (!isEnemy(char, target) || Math.hypot(target.x - point.x, target.y - point.y) > point.radius + target.radius) return;
        ctx.dealDamage(char, target, point.damage, { kind: DAMAGE_SOURCES.blockade.kind, fromSkill: true, text: point.enhanced ? '🎯 포위 폭발' : '📍 차단 폭발' });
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
    if (char.skillActive && state.blockPoints.length === 0) char.skillActive = false;
  },
  getMovementMultiplier(source: JunseokState, target) {
    return source.slowedTargets?.has(target.id) ? SKILL_CONSTANTS.SLOW_MULTIPLIER : 1;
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
    state.blockPoints?.forEach((point) => {
      canvasCtx.strokeStyle = point.enhanced ? '#facc15' : '#7dd3fc';
      canvasCtx.lineWidth = point.enhanced ? 4 : 2;
      canvasCtx.setLineDash([7, 5]); canvasCtx.beginPath(); canvasCtx.arc(point.x, point.y, point.radius, 0, Math.PI * 2); canvasCtx.stroke(); canvasCtx.setLineDash([]);
    });
    canvasCtx.restore();
  },
  // #endregion RENDER
};
