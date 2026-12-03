import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';

import { scaleSkillDistance, absorb, aim, clock, CRUISE_SPEED, degrees, direction, findSkillEnemy, isInterrupted, isOrdinary, meter, setHeading, skillHit, status } from '../combatActions';
import { arc, aura, beam, chevron, diamond, polar, visualPhase } from '../combatVisuals';

// #region TYPES
type Dongjun = CharacterState & {
  merit?: number; grade?: number; wallAt?: number; contactAt?: Record<string, number>;
  hits?: number; orders?: number; shield?: number; dashAngle?: number; dashTravel?: number; steerAt?: number;
};
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 145, attackPower: 12, defense: 0, criticalChance: 0, baseAttackRange: 48, radius: 36, speed: 1.24 },
  chargeSeconds: 7.0,
  physics: { mass: 1.15, rebound: 0.95, recovery: 0.85, maxSpeedRatio: 3.00 },
  damageTakenPercent: { melee: 98, projectile: 100, precision: 100, impact: 98, area: 105, disruption: 100, attrition: 97 },
  ranks: ['이병', '일병', '상병', '병장', '전역'], thresholds: [0, 30, 65, 110, 160],
  attackMerit: 6, impactMerit: 5, wallMerit: 2, wallInterval: 1, contactInterval: 0.5,
  recoveryBonus: 0.15, attackCycle: 3, cycleBonus: 5, promotedHp: 12, promotedHeal: 8,
  dashRange: 220, dashDamage: 12, dashSpeed: 1.8, promotionTurn: degrees(16), approachRange: 260, approachInterval: 1.5,
  orderHits: 2, orderDamage: 4, orderWindow: 5, shield: 8, shieldTime: 3, shieldSpeed: 0.10,
  finalTime: 4, finalAttack: 4, finalBonus: 5,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function finish(char: Dongjun) {
  if (char.dashAngle !== undefined && !char.isDead) setHeading(char, Math.atan2(char.vy, char.vx), CRUISE_SPEED * char.speed);
  char.dashAngle = undefined;
  char.orders = char.shield = 0;
  char.skillActive = false;
}
function merit(char: Dongjun, amount: number, ctx: CharacterBehaviorContext) {
  const grade = char.grade ?? 0;
  char.merit = Math.min(C.thresholds[C.thresholds.length - 1], (char.merit ?? 0) + amount);
  const next = grade + 1;
  if (next >= C.ranks.length || char.merit < C.thresholds[next]) return;
  finish(char);
  char.grade = next;
  char.physics = { ...C.physics, recovery: C.physics.recovery * (next === 1 ? 1 + C.recoveryBonus : 1) };
  if (next === 3) {
    char.maxHp += C.promotedHp;
    char.hp = Math.min(char.maxHp, char.hp + C.promotedHeal);
  }
  ctx.addFloatingText(char.x, char.y - char.radius, C.ranks[next] + ' 진급', char.color);
}
// #endregion

export const dongjunConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'dongjun',
  name: '동준',
  color: '#4d5d3b',
  role: 'Juggernaut',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '작전 개시', kind: 'impact' }, { label: '작전 개시', kind: 'melee' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '작전 개시',
  detailedDescription: '유효한 교전 행동을 누적해 다음 계급과 작전을 얻는다.',
  passiveDescription: `평타 +${C.attackMerit}, 적 충돌 +${C.impactMerit}, 벽 반사 +${C.wallMerit}. 공적 ${C.thresholds.join(" / ")}에서 다섯 단계 계급에 차례로 진급한다.`,
  skillDescription: `계급별 작전은 ${C.dashRange}px 돌격 피해 ${C.dashDamage}, 다음 평타 ${C.orderHits}회에 추가 피해 ${C.orderDamage}, ${C.shieldTime}초 보호막 ${C.shield}HP와 이동 +${Math.round(C.shieldSpeed * 100)}%, ${C.finalTime}초 공격력 +${C.finalAttack}과 두 번의 추가 피해 ${C.finalBonus} 순으로 바뀐다. 상병은 유효 평타 ${C.attackCycle}회마다 추가 피해 ${C.cycleBonus}, 병장은 최대 HP +${C.promotedHp}와 회복 ${C.promotedHeal}을 얻는다.`,
  profile: {
    archetype: '성장', secondary: '상태 전환', trigger: 'gauge-in-range',
    movement: '유효한 교전 행동을 누적해 다음 계급과 작전을 얻는다.', strength: '전투가 길어지는 근거리 교전', weakness: '초반에 큰 피해를 주는 폭발형',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Dongjun, ctx) {
    return (char.grade ?? 0) >= 2 || !!findSkillEnemy(char, ctx, C.dashRange);
  },
  onSkillTrigger(char: Dongjun, ctx) {
    const rank = char.grade ?? 0;
    if (rank < 2) {
      char.dashAngle = direction(char, findSkillEnemy(char, ctx, C.dashRange) ?? char);
      char.dashTravel = 0;
      char.skillDurationLeft = C.dashRange / (CRUISE_SPEED * char.speed * C.dashSpeed * 60);
    } else if (rank === 2) {
      char.orders = C.orderHits;
      char.skillDurationLeft = C.orderWindow;
    } else if (rank === 3) {
      char.shield = C.shield;
      char.skillDurationLeft = C.shieldTime;
    } else {
      char.orders = C.orderHits;
      char.skillDurationLeft = C.finalTime;
    }
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Dongjun, dt, ctx) {
    const rank = char.grade ?? 0;
    if ((rank === 1 || rank === 3) && !char.skillActive && !isInterrupted(char) && clock(ctx) >= (char.steerAt ?? 0)) {
      const target = findSkillEnemy(char, ctx, C.approachRange);
      if (target) { aim(char, target, C.promotionTurn); char.steerAt = clock(ctx) + C.approachInterval; }
    }
    if (!char.skillActive) return;
    char.skillDurationLeft -= dt;
    if (char.skillDurationLeft <= 0 || (char.dashTravel ?? 0) >= scaleSkillDistance(char, C.dashRange) || char.dashAngle !== undefined && isInterrupted(char)) {
      finish(char);
      return;
    }
    if (char.dashAngle !== undefined) setHeading(char, char.dashAngle, scaleSkillDistance(char, CRUISE_SPEED * char.speed * C.dashSpeed));
  },
  onAfterPhysics(char: Dongjun) {
    if (char.dashAngle !== undefined) char.dashTravel = (char.dashTravel ?? 0) +
      (char.stepTravel ?? 0);
  },
  getMovementMultiplier(char: Dongjun, target) {
    return char === target && char.skillActive && char.grade === 3 ? 1 + C.shieldSpeed : 1;
  },
  // #endregion

  // #region BASIC_ATTACK
  onBasicAttack(char: Dongjun, target, ctx, hit) {
    if (!hit) return;
    const rank = char.grade ?? 0;
    if (rank >= 2) {
      char.hits = (char.hits ?? 0) + 1;
      if (char.hits % C.attackCycle === 0) skillHit(ctx, char, target, C.cycleBonus, 'melee');
    }
    if ((char.orders ?? 0) > 0 && char.skillActive) {
      char.orders!--;
      skillHit(ctx, char, target, rank === 4 ? C.finalBonus : C.orderDamage, 'melee');
    }
    merit(char, C.attackMerit, ctx);
  },
  // #endregion

  // #region COLLISION
  onBodyImpact(char: Dongjun, target, _impact, ctx) {
    if (char.dashAngle !== undefined) { skillHit(ctx, char, target, C.dashDamage, 'impact'); finish(char); }
    char.contactAt ??= {};
    if (clock(ctx) < (char.contactAt[target.id] ?? 0)) return;
    char.contactAt[target.id] = clock(ctx) + C.contactInterval;
    merit(char, C.impactMerit, ctx);
  },
  onWallCollision(char: Dongjun, ctx) {
    if (char.dashAngle !== undefined) finish(char);
    if (clock(ctx) < (char.wallAt ?? 0)) return;
    char.wallAt = clock(ctx) + C.wallInterval;
    merit(char, C.wallMerit, ctx);
  },
  // #endregion

  // #region DAMAGE
  onDealDamage(char: Dongjun, _target, damage, _ctx, event) {
    return char.grade === 4 && char.skillActive && !event.fromSkill ? damage + C.finalAttack : damage;
  },
  onTakeDamage(char: Dongjun, attacker, damage, _ctx, event) {
    if (attacker === char || !isOrdinary(event.kind)) return { finalDamage: damage, blocked: false };
    const result = absorb(damage, char.shield ?? 0);
    char.shield = (char.shield ?? 0) - result.absorbed;
    return result;
  },
  // #endregion

  // #region DEATH
  onDeath: finish,
  // #endregion

  // #region RENDER
  onRenderExtra(char: Dongjun, canvas, radius, frame) {
    const rank = char.grade ?? 0;
    meter(canvas, char, char.merit ?? 0, C.thresholds[C.thresholds.length - 1], C.ranks[rank]);
    const insignia = { x: char.x, y: char.y - radius - 11 };
    diamond(canvas, insignia, 12, '#a2c981', Math.PI / 4, 2.1);
    for (let i = 0; i < rank; i++) chevron(canvas, { x: insignia.x, y: insignia.y - 7 + 4 * i }, -Math.PI / 2, 5, '#edf7bb', 1.7);
    if (!char.skillActive) return;
    aura(canvas, char, radius * 1.45, '#a7ca62', 0.33);
    if (char.dashAngle !== undefined) {
      beam(canvas, char, polar(char, char.dashAngle, Math.max(radius, scaleSkillDistance(char, C.dashRange) - (char.dashTravel ?? 0))), '#ddef8f', 2.5, visualPhase(frame, 8));
    } else {
      arc(canvas, char, radius + 8, -Math.PI / 2, Math.PI * 2, (char.shield ?? 0) > 0 ? '#eaffe0' : '#f6cf75', 3);
    }
  },
  getStatusEffects(char: Dongjun) {
    const rank = char.grade ?? 0;
    const effects = [status(char, C.ranks[rank])];
    if (char.skillActive) effects.push(status(char, char.skillName, char.skillDurationLeft, undefined, rank > 0 ? 'buff' : 'effect'));
    return effects;
  },
  // #endregion
};
