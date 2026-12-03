import type { CharacterState, PlayableCharacterConfig } from '../character.interface';

import { getBasicAttackStats } from '../../maingame/battleItems';
import { scaleSkillDistance, absorb, clock, CRUISE_SPEED, direction, findSkillEnemy, isInterrupted, isOrdinary, line, meter, point, setHeading, skillHit, status, type Point } from '../combatActions';
import { arc, arcs, aura, chevron, path, polar, visualPhase } from '../combatVisuals';

// #region TYPES
type Doyun = CharacterState & {
  momentum?: number; contacts?: Record<string, number>; spent?: number;
  aimAt?: Point; heading?: number; phase?: 'aim' | 'dash' | 'recover'; shield?: number; shieldLeft?: number;
};
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 146, attackPower: 11, defense: 0, criticalChance: 0, baseAttackRange: 42, radius: 38, speed: 1.28 },
  chargeSeconds: 7.0,
  physics: { mass: 1.40, rebound: 0.90, recovery: 0.65, maxSpeedRatio: 3.20 },
  damageTakenPercent: { melee: 100, projectile: 100, precision: 104, impact: 94, area: 100, disruption: 104, attrition: 100 },
  cap: 100, travelPerPoint: 10, impactGain: 8, impactInterval: 0.5, minimum: 40, range: 340,
  windup: 0.35, dashSpeed: 2.3, dashTime: 0.9, flat: 8, attackRatio: 0.7, momentumRatio: 0.075,
  knockback: 3.5, shield: 5, shieldTime: 2, recovery: 0.8, recoverySpeed: 0.85,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function recover(char: Doyun) {
  char.phase = 'recover';
  char.skillDurationLeft = C.recovery;
  setHeading(char, Math.atan2(char.vy, char.vx), CRUISE_SPEED * char.speed);
}
function reset(char: Doyun) {
  char.phase = char.aimAt = char.contacts = undefined;
  char.momentum = char.shield = char.shieldLeft = 0;
}
// #endregion

export const doyunConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'doyun',
  name: '도윤',
  color: '#ff6600',
  role: 'Juggernaut',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '브레이크어웨이 덩크', kind: 'impact' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '브레이크어웨이 덩크',
  detailedDescription: '이동 거리와 교전 충격을 모아 하나의 덩크 궤도에 싣는다.',
  passiveDescription: `이동 ${C.travelPerPoint}px마다 관성 1, 적 충돌마다 ${C.impactGain}. 최대 ${C.cap}, 같은 적 충돌 간격 ${C.impactInterval}초.`,
  skillDescription: `관성 ${C.minimum} 이상에서 ${C.range}px 안의 적을 ${C.windup}초 조준한 뒤 ${C.dashTime}초간 순항 속도 ${C.dashSpeed}배로 돌진한다. 첫 적중 피해 ${C.flat} + 공격력 × ${C.attackRatio} + 관성 × ${C.momentumRatio}, 보호막 ${C.shield}HP를 ${C.shieldTime}초 얻는다. 넉백은 정면 충격에 비례하며 빗나가면 보호막이 생기지 않는다. 종료 후 ${C.recovery}초간 속도가 ${Math.round((1 - C.recoverySpeed) * 100)}% 감소한다.`,
  profile: {
    archetype: '돌진', secondary: '중량', trigger: 'gauge-in-range',
    movement: '이동 거리와 교전 충격을 모아 하나의 덩크 궤도에 싣는다.', strength: '저격 준비와 장판 설치를 거리 좁히기로 압박', weakness: '조준 방향이 고정되어 회피나 공중 이동에 취약',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Doyun, ctx) {
    return (char.momentum ?? 0) >= C.minimum && !!findSkillEnemy(char, ctx, C.range);
  },
  onSkillTrigger(char: Doyun, ctx) {
    char.spent = char.momentum;
    char.momentum = 0;
    char.aimAt = point(findSkillEnemy(char, ctx, C.range) ?? char);
    char.phase = 'aim';
    char.skillDurationLeft = C.windup;
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Doyun, dt) {
    char.shieldLeft = Math.max(0, (char.shieldLeft ?? 0) - dt);
    if (!char.shieldLeft) char.shield = 0;
    if (!char.phase) return;
    char.skillDurationLeft -= dt;
    if (char.phase === 'aim' && char.skillDurationLeft <= 0) {
      char.heading = direction(char, char.aimAt!);
      char.phase = 'dash';
      char.skillDurationLeft = C.dashTime;
    }
    if (char.phase === 'dash') {
      if (char.skillDurationLeft <= 0 || isInterrupted(char)) recover(char);
      else setHeading(char, char.heading!, scaleSkillDistance(char, CRUISE_SPEED * char.speed * C.dashSpeed));
    } else if (char.phase === 'recover' && char.skillDurationLeft <= 0) {
      char.phase = undefined;
      char.skillActive = false;
    }
  },
  onAfterPhysics(char: Doyun) {
    if (char.phase === 'dash') return;
    const travel = (char.stepTravel ?? 0);
    char.momentum = Math.min(C.cap, (char.momentum ?? 0) + travel / C.travelPerPoint);
  },
  getMovementMultiplier(source: Doyun, target) {
    return source === target && source.phase === 'recover' ? C.recoverySpeed : 1;
  },
  // #endregion

  // #region COLLISION
  onWallCollision(char: Doyun) {
    if (char.phase === 'dash') recover(char);
  },
  onBodyImpact(char: Doyun, target, impact, ctx) {
    char.contacts ??= {};
    if ((char.contacts[target.id] ?? 0) <= clock(ctx)) {
      char.momentum = Math.min(C.cap, (char.momentum ?? 0) + C.impactGain);
      char.contacts[target.id] = clock(ctx) + C.impactInterval;
    }
    if (char.phase !== 'dash') return;
    const heading = char.heading!;
    if (skillHit(ctx, char, target, C.flat + getBasicAttackStats(char).attackPower * C.attackRatio +
        (char.spent ?? 0) * C.momentumRatio, 'impact') > 0) {
      const alignment = Math.max(0, Math.cos(heading) * impact.normalX + Math.sin(heading) * impact.normalY);
      target.vx += impact.normalX * C.knockback * alignment;
      target.vy += impact.normalY * C.knockback * alignment;
      char.shield = C.shield;
      char.shieldLeft = C.shieldTime;
    }
    recover(char);
  },
  // #endregion

  // #region DAMAGE
  onTakeDamage(char: Doyun, attacker, damage, _ctx, event) {
    if (attacker === char || !isOrdinary(event.kind)) return { finalDamage: damage, blocked: false };
    const result = absorb(damage, char.shield ?? 0);
    char.shield = (char.shield ?? 0) - result.absorbed;
    return result;
  },
  // #endregion

  // #region DEATH
  onDeath: reset,
  // #endregion

  // #region RENDER
  onRenderExtra(char: Doyun, canvas, radius, frame) {
    const charge = (char.momentum ?? 0) / C.cap;
    if (charge > 0) {
      arc(canvas, char, radius + 6, -Math.PI / 2, charge * Math.PI * 2, '#ffb766', 3);
      meter(canvas, char, char.momentum ?? 0, C.cap, '관성');
    }
    if (char.phase === 'aim' && char.aimAt) {
      line(canvas, char, char.aimAt, '#ffb766', 2.5, true);
      const heading = direction(char, char.aimAt);
      for (let i = 1; i <= 3; i++) chevron(canvas, polar(char, heading, radius + i * 15), heading, 9, '#fff0b8');
    } else if (char.phase === 'dash') {
      const heading = char.heading ?? 0;
      aura(canvas, char, radius * 1.55, '#fb5b1e', 0.55);
      for (const offset of [-0.25, 0, 0.25]) {
        path(canvas, [polar(char, heading + Math.PI + offset, radius * 2.6), polar(char, heading + Math.PI + offset, radius * 0.65)],
          '#ff974e', 4, 0.55);
      }
    }
    if ((char.shield ?? 0) > 0) arcs(canvas, char, radius + 11, '#ffe0a3', 5, visualPhase(frame, 1.6), 0.8, 3);
  },
  getStatusEffects(char: Doyun) {
    const effects = char.phase ? [status(char, { aim: '조준', dash: '돌진', recover: '재정비' }[char.phase],
      char.skillDurationLeft, undefined, char.phase === 'recover' ? 'debuff' : 'effect')] : [];
    if (char.shield && char.shieldLeft) effects.push(status(char, '덩크 보호막', char.shieldLeft, C.shieldTime, 'buff'));
    return effects;
  },
  // #endregion
};
