import type { CharacterState, PlayableCharacterConfig } from '../character.interface';
import { isEnemy } from '../targeting';

import { scaleSkillDistance, aim, clock, CRUISE_SPEED, degrees, direction, distance, findSkillEnemy, isInterrupted, line, setHeading, skillHit, status } from '../combatActions';
import { aura, beam, chevron, disc, path, polar, visualPhase } from '../combatVisuals';

// #region TYPES
type Seunghwan = CharacterState & {
  phase?: 'charge' | 'grab' | 'combo' | 'throw' | 'recover'; captive?: CharacterState;
  heading?: number; timer?: number; hitCount?: number; captiveUntil?: number; steerAt?: number;
  lockouts?: Record<string, number>; now?: number;
};
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 142, attackPower: 12, defense: 1, criticalChance: 0, baseAttackRange: 45, radius: 40, speed: 1.20 },
  chargeSeconds: 9.4,
  physics: { mass: 1.48, rebound: 0.87, recovery: 0.75, maxSpeedRatio: 2.90 },
  damageTakenPercent: { melee: 97, projectile: 103, precision: 105, impact: 98, area: 100, disruption: 100, attrition: 100 },
  stepMin: 140, stepMax: 280, stepGauge: 70, stepTurn: degrees(20), stepInterval: 1,
  range: 170, chargeSpeed: 1.55, windup: 0.25, captureMargin: 46, captureSpeed: 1.18, captureTurn: degrees(370), hitInterval: 0.3, hits: 3, damage: 5,
  throwDamage: 6, throwForce: 5, maxHold: 1.4, recovery: 1, recapture: 3, interruptDamage: 12,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function release(char: Seunghwan) {
  const captive = char.captive;
  if (captive) {
    if (captive.restrainedBy === char) {
      captive.restrainedBy = undefined;
      if (!captive.isDead && !captive.isStunned && !captive.vx && !captive.vy) {
        setHeading(captive, direction(char, captive), CRUISE_SPEED * captive.speed);
      }
    }
    (char.lockouts ??= {})[captive.id] = (char.now ?? 0) + C.recapture;
  }
  char.captive = undefined;
  char.phase = 'recover';
  char.timer = C.recovery;
  char.baseAttackCooldown = Math.max(char.baseAttackCooldown, C.recovery);
  if (!char.isDead && !isInterrupted(char)) setHeading(char, Math.atan2(char.vy, char.vx), CRUISE_SPEED * char.speed);
}
// #endregion

export const seunghwanConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'seunghwan',
  name: '승환',
  color: '#fb955f',
  role: 'Disabler',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '아이언 케이지', kind: 'melee' }, { label: '아이언 케이지', kind: 'impact' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '아이언 케이지',
  detailedDescription: '짧은 돌진 접촉을 포획 준비와 난타, 던지기로 이어간다.',
  passiveDescription: `게이지 ${C.stepGauge}%부터 ${C.stepMin}~${C.stepMax}px의 적을 향해 ${C.stepInterval}초 간격으로 최대 20도 조향한다.`,
  skillDescription: `${C.range}px 돌진 후 적 접촉에 ${C.windup}초 포획 준비. 적이 이탈하면 실패한다. ${C.hitInterval}초마다 ${C.damage} 피해 ${C.hits}회와 던지기 ${C.throwDamage}. 구속 최대 ${C.maxHold}초, 재정비 ${C.recovery}초, 같은 적 재포획 ${C.recapture}초 대기. 제삼자의 HP 피해 ${C.interruptDamage} 이상 또는 제어로 해제된다.`,
  profile: {
    archetype: '제어', secondary: '중량', trigger: 'gauge-in-range',
    movement: '짧은 돌진 접촉을 포획 준비와 난타, 던지기로 이어간다.', strength: '이탈 수단이 적은 사격 준비 상태', weakness: '공중 이동과 제삼자의 제어에 포획이 끊김',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Seunghwan, ctx) {
    const target = findSkillEnemy(char, ctx, C.range);
    return !!target && target.airborneHeight === undefined && (char.lockouts?.[target.id] ?? 0) <= clock(ctx);
  },
  onSkillTrigger(char: Seunghwan, ctx) {
    const target = findSkillEnemy(char, ctx, C.range) ?? char;
    char.heading = direction(char, target);
    char.phase = 'charge';
    char.timer = C.range / (CRUISE_SPEED * char.speed * C.chargeSpeed * 60);
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Seunghwan, dt, ctx) {
    const now = clock(ctx);
    char.now = now;
    if (!char.phase) {
      if (char.skillGauge >= C.stepGauge && now >= (char.steerAt ?? 0) && !isInterrupted(char)) {
        const target = findSkillEnemy(char, ctx, C.stepMax);
        if (target && distance(char, target) >= scaleSkillDistance(char, C.stepMin)) {
          aim(char, target, C.stepTurn);
          char.steerAt = now + C.stepInterval;
        }
      }
      return;
    }
    char.timer = (char.timer ?? 0) - dt;
    if (char.phase === 'recover') {
      if (char.timer <= 0) { char.phase = undefined; char.skillActive = false; }
      return;
    }
    if (isInterrupted(char)) { release(char); return; }
    if (char.phase === 'charge') {
      if (char.timer <= 0) release(char);
      else setHeading(char, char.heading!, scaleSkillDistance(char, CRUISE_SPEED * char.speed * C.chargeSpeed));
      return;
    }
    const captive = char.captive;
    if (!captive || !isEnemy(char, captive) || captive.airborneHeight ||
        (char.phase !== 'grab' && (captive.restrainedBy !== char || now >= (char.captiveUntil ?? 0)))) {
      release(char);
      return;
    }
    if (char.phase === 'grab') {
      aim(char, captive, C.captureTurn * dt);
      setHeading(char, Math.atan2(char.vy, char.vx), scaleSkillDistance(char, CRUISE_SPEED * char.speed * C.captureSpeed));
      if (char.timer > 1e-9) return;
      if (distance(char, captive) > char.radius + captive.radius + scaleSkillDistance(char, C.captureMargin) ||
          ctx.applyRestraint(char, captive) === false) {
        release(char);
        return;
      }
      char.captiveUntil = now + C.maxHold;
      char.phase = 'combo';
      char.timer += C.hitInterval;
      return;
    }
    if (char.timer > 1e-9) return;
    if (char.phase === 'combo') {
      skillHit(ctx, char, captive, C.damage, 'melee');
      char.hitCount = (char.hitCount ?? 0) + 1;
      if (char.hitCount >= C.hits) { char.phase = 'throw'; char.timer = dt; }
      else char.timer += C.hitInterval;
      return;
    }
    if (skillHit(ctx, char, captive, C.throwDamage, 'impact') > 0 && !captive.isDead) {
      const heading = direction(char, captive);
      setHeading(captive, heading, CRUISE_SPEED * captive.speed + C.throwForce);
    }
    release(char);
  },
  getMovementMultiplier(source: Seunghwan, target) { return source === target && source.captive && source.phase !== 'grab' ? 0 : 1; },
  canBasicAttack(char: Seunghwan) { return !char.phase || char.phase === 'recover'; },
  // #endregion

  // #region COLLISION
  onWallCollision(char: Seunghwan) { if (char.phase === 'charge') release(char); },
  onBodyImpact(char: Seunghwan, target, _impact, ctx) {
    if (char.phase !== 'charge') return;
    if (target.airborneHeight || (char.lockouts?.[target.id] ?? 0) > clock(ctx)) {
      release(char);
      return;
    }
    setHeading(char, direction(char, target), scaleSkillDistance(char, CRUISE_SPEED * char.speed * C.captureSpeed));
    char.captive = target;
    char.captiveUntil = undefined;
    char.phase = 'grab';
    char.timer = C.windup;
    char.hitCount = 0;
  },
  // #endregion

  // #region DAMAGE
  onHealthDamage(char: Seunghwan, _ctx, attacker, damage) {
    if (char.captive && char.captive !== attacker && attacker !== char && damage >= C.interruptDamage) release(char);
  },
  onCrowdControlApplied(char: Seunghwan, type) {
    if (char.phase && char.phase !== 'recover' && type !== 'charm') release(char);
  },
  // #endregion

  // #region DEATH
  onDeath(char: Seunghwan) { release(char); char.phase = undefined; },
  // #endregion

  // #region RENDER
  onRenderExtra(char: Seunghwan, canvas, radius, frame) {
    const heading = char.heading ?? Math.atan2(char.vy, char.vx);
    if (!char.phase && char.skillGauge >= C.stepGauge) {
      for (const offset of [-0.45, 0.45]) chevron(canvas, polar(char, heading + offset, radius + 9), heading, 7, '#ffbc7f', 2);
    }
    if (char.phase === 'charge') {
      line(canvas, char, polar(char, heading, scaleSkillDistance(char, C.range)), '#ffb278', 2.5, true);
      for (let i = 1; i <= 3; i++) chevron(canvas, polar(char, heading, radius + i * 14), heading, 10, '#ffe0b6');
    }
    const captive = char.captive;
    if (!captive) return;
    const cage = captive.radius + 12;
    const corners = Array.from({ length: 7 }, (_, i) => polar(captive, -Math.PI / 2 + i * Math.PI / 3, cage));
    const color = char.phase === 'grab' ? '#ffcd8c' : '#fff0d4';
    aura(canvas, captive, cage * 1.4, '#ff8c5f', 0.45);
    path(canvas, corners, color, 3.5, char.phase === 'grab' ? 0.55 : 0.9);
    for (const i of [0, 2, 4]) path(canvas, [corners[i], corners[6 - i]], '#ffb580', 1.4, 0.65);
    beam(canvas, char, captive, '#ffa86c', 3, visualPhase(frame, 5), 3);
    for (let i = 0; i < (char.hitCount ?? 0); i++) disc(canvas,
      { x: captive.x + (i - 1) * 8, y: captive.y - cage - 7 }, 3.2, color);
  },
  getStatusEffects(char: Seunghwan) {
    const labels = { charge: '접근', grab: '포획', combo: '난타', throw: '던지기', recover: '재정비' };
    return char.phase ? [status(char, labels[char.phase], char.timer ?? 0)] : [];
  },
  // #endregion
};
