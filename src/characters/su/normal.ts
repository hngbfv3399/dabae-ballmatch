import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';
import { predictBounce } from '../kinetics';
import { isEnemy } from '../targeting';

import { status, scaleSkillDistance, advanceShot, aim, clock, CRUISE_SPEED, degrees, direction, distance, findSkillEnemy, isInterrupted, line, renderShot, setHeading, shoot, skillHit, type Point, type Shot } from '../combatActions';
import { arcs, aura, path, polar, reticle, visualPhase } from '../combatVisuals';

// #region TYPES
type Su = CharacterState & {
  targetId?: string; aimPoint?: Point; lockedAngle?: number; shotDamage?: number; shot?: Shot;
  evadeAt?: number; recoveryUntil?: number; phase?: 'aim' | 'escape';
};
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 125, attackPower: 0, defense: 0, criticalChance: 0, baseAttackRange: 0, radius: 30, speed: 1.43 },
  chargeSeconds: 7.7,
  physics: { mass: 0.75, rebound: 1.00, recovery: 1.20, maxSpeedRatio: 3.30 },
  damageTakenPercent: { melee: 104, projectile: 100, precision: 100, impact: 108, area: 100, disruption: 100, attrition: 96 },
  range: 425, preferredMin: 240, preferredMax: 420, closeRange: 110, evadeInterval: 1.5,
  evadeTurn: degrees(45), windup: 0.65, lockBefore: 0.2, aimSpeed: 0.6,
  bulletSpeed: 850, bulletRadius: 3, short: 160, medium: 320, damage: [17, 19, 20],
  interruptSpeed: 4, refund: 35, retryDelay: 1, escape: 0.35,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function cancel(char: Su, ctx: CharacterBehaviorContext) {
  char.phase = undefined;
  char.skillActive = false;
  char.skillGauge = C.refund;
  char.recoveryUntil = clock(ctx) + C.retryDelay;
}
// #endregion

export const suConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'su',
  name: '수',
  color: '#ff2d55',
  role: 'Sniper',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '데드아이', kind: 'precision' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '데드아이',
  detailedDescription: '장거리에서 사격선을 먼저 고정하고 탄환을 발사한다.',
  passiveDescription: `평타 없이 저격한다. 선호 거리는 ${C.preferredMin}~${C.preferredMax}px이며 적이 ${C.closeRange}px 안으로 오면 ${C.evadeInterval}초 간격으로 회피 조향한다.`,
  skillDescription: `${C.range}px 안에서 ${C.windup}초 예고한다. 발사 ${C.lockBefore}초 전에 방향을 고정하고 ${C.bulletSpeed}px/s로 한 대상에 탄환을 발사한다. ${C.short}px 미만 피해 ${C.damage[0]}, ${C.medium}px 이하는 ${C.damage[1]}, 그보다 멀면 ${C.damage[2]}. 조준 중 속도가 ${Math.round((1 - C.aimSpeed) * 100)}% 감소한다. 강한 충돌·기절에 취소되면 게이지 ${C.refund}%를 돌려받고 ${C.retryDelay}초 재조준 대기한다. 발사 뒤 ${C.escape}초 이탈한다.`,
  profile: {
    archetype: '원거리', secondary: '회피', trigger: 'gauge-in-range',
    movement: '장거리에서 사격선을 먼저 고정하고 탄환을 발사한다.', strength: '접근이 느린 상대와 긴 직선 사격각', weakness: '조준을 끊는 충돌과 측면 기동',
  },
  skillChargeFromCombat: false,
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Su, ctx) {
    return clock(ctx) >= (char.recoveryUntil ?? 0) && !!findSkillEnemy(char, ctx, C.range);
  },
  onSkillTrigger(char: Su, ctx) {
    const target = findSkillEnemy(char, ctx, C.range);
    char.targetId = target?.id;
    char.phase = 'aim';
    char.skillDurationLeft = C.windup;
    char.lockedAngle = undefined;
  },
  // #endregion

  // #region UPDATE
  canBasicAttack() { return false; },
  onUpdate(char: Su, dt, ctx) {
    if (char.shot) {
      const { target, ended } = advanceShot(char, char.shot, dt, ctx);
      if (target) skillHit(ctx, char, target, char.shot.damage, 'precision');
      if (ended) char.shot = undefined;
    }
    if (char.phase === 'escape') {
      char.skillDurationLeft -= dt;
      if (char.skillDurationLeft <= 0) { char.phase = undefined; char.skillActive = false; }
      return;
    }
    if (!char.phase) {
      const near = findSkillEnemy(char, ctx, C.closeRange);
      if (near && clock(ctx) >= (char.evadeAt ?? 0) && !isInterrupted(char)) {
        aim(char, { x: 2 * char.x - near.x, y: 2 * char.y - near.y }, C.evadeTurn);
        char.evadeAt = clock(ctx) + C.evadeInterval;
      }
      return;
    }
    if (isInterrupted(char)) { cancel(char, ctx); return; }
    char.skillDurationLeft -= dt;
    if (char.lockedAngle === undefined) {
      const target = ctx.characters.find((fighter) => fighter.id === char.targetId);
      if (!target || !isEnemy(char, target) || target.isTargetable?.(target) === false) { cancel(char, ctx); return; }
      const range = distance(char, target);
      if (range > scaleSkillDistance(char, C.range)) { cancel(char, ctx); return; }
      const travel = char.skillDurationLeft;
      const firingPosition = { x: char.x + char.vx * travel * 60 * C.aimSpeed, y: char.y + char.vy * travel * 60 * C.aimSpeed };
      const bulletSpeed = scaleSkillDistance(char, C.bulletSpeed);
      const estimated = predictBounce(target, travel + range / bulletSpeed, ctx);
      const intercept = predictBounce(target, travel + distance(firingPosition, estimated) / bulletSpeed, ctx);
      char.aimPoint = intercept;
      if (char.skillDurationLeft <= C.lockBefore) {
        char.lockedAngle = direction(firingPosition, intercept);
        char.shotDamage = range < scaleSkillDistance(char, C.short) ? C.damage[0] : range <= scaleSkillDistance(char, C.medium) ? C.damage[1] : C.damage[2];
      }
    }
    if (char.skillDurationLeft <= 0 && char.lockedAngle !== undefined) {
      char.shot = shoot(char, char.lockedAngle, C.bulletSpeed, C.range, C.bulletRadius, char.shotDamage!);
      setHeading(char, char.lockedAngle + Math.PI, CRUISE_SPEED * char.speed);
      char.phase = 'escape';
      char.skillDurationLeft = C.escape;
    }
  },
  getMovementMultiplier(source: Su, target) { return source === target && source.phase === 'aim' ? C.aimSpeed : 1; },
  // #endregion

  // #region COLLISION
  onBodyImpact(char: Su, _target, impact, ctx) {
    if (char.phase === 'aim' && impact.closingSpeed >= C.interruptSpeed) cancel(char, ctx);
  },
  // #endregion

  // #region DEATH
  onDeath(char: Su) {
    char.phase = char.shot = char.targetId = char.aimPoint = undefined;
    char.evadeAt = char.recoveryUntil = 0;
  },
  // #endregion

  // #region RENDER
  onRenderExtra(char: Su, canvas, radius, frame) {
    if (char.shot) {
      const heading = Math.atan2(char.shot.vy, char.shot.vx);
      const tail = polar(char.shot, heading + Math.PI, 72);
      aura(canvas, char.shot, 16, '#ff628e', 0.75);
      path(canvas, [tail, char.shot], '#fb4d7d', 8, 0.35);
      path(canvas, [tail, char.shot], '#ffe5ea', 2);
      renderShot(canvas, char.shot, '#ff8ba7');
    }
    const evading = (char.evadeAt ?? 0) - frame.time > C.evadeInterval - 0.25;
    if (evading) arcs(canvas, char, radius + 8, '#ffb9cc', 3, Math.atan2(char.vy, char.vx), 0.33, 2, 0.7);
    if (char.phase !== 'aim' || !char.aimPoint) return;
    const angle = char.lockedAngle ?? direction(char, char.aimPoint);
    line(canvas, char, polar(char, angle, scaleSkillDistance(char, C.range)), '#ff628e', char.lockedAngle === undefined ? 1.5 : 3, true);
    reticle(canvas, char.aimPoint, 14, '#ffd2e0', visualPhase(frame, 0.75));
  },
  getStatusEffects(char: Su, time = 0) {
    if (char.phase === 'aim') return [status(char, '데드아이 조준', char.skillDurationLeft, C.windup)];
    if (char.phase === 'escape') return [status(char, '사격 후 이탈', char.skillDurationLeft, C.escape)];
    const retry = (char.recoveryUntil ?? 0) - time;
    return retry > 0 ? [status(char, '재조준 대기', retry, C.retryDelay)] : [];
  },
  // #endregion
};
