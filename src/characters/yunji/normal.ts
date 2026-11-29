import type { DamageSource } from '../damageMatchups';
import type { CharacterConfig, CharacterState } from '../character.interface';
import { isEnemy } from '../targeting';

// #region TYPES
interface CutMark {
  target: CharacterState;
  stacks: number;
  lastContactAt: number;
}

interface YunjiState extends CharacterState {
  cutMarks?: Map<string, CutMark>;
  frenzyStacks?: number;
}
// #endregion TYPES

// #region CONSTANTS
const DAMAGE_SOURCES = {
  marks: { label: '초승달 참수 · 검흔 폭발', kind: 'melee' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  DAMAGE_TAKEN_PERCENT: { melee: 90, projectile: 105, precision: 105, impact: 95, area: 100, disruption: 115, attrition: 105 },
  MAX_HP: 135,
  SPEED: 1.45,
  ATTACK_POWER: 14,
  ATTACK_RANGE: 44,
  CHARGE_SECONDS: 8.5,
  IMMUNITY_SECONDS: 5,
  DAMAGE_PER_STACK: 14,
  SPEED_PER_STACK: 0.05,
  ATTACK_PER_STACK: 2,
  CONTACT_INTERVAL: 0.3,
};
// #endregion CONSTANTS

export const yunjiConfig: CharacterConfig = {
  // #region CONFIG
  id: 'yunji',
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '윤지',
  color: '#f58f9c',
  role: 'Nuker',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.SPEED,
  attackPower: SKILL_CONSTANTS.ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.ATTACK_RANGE,
  skillChargeRate: 100 / SKILL_CONSTANTS.CHARGE_SECONDS,
  skillName: '초승달 참수',
  skillDescription: `기본 충전 시간은 ${SKILL_CONSTANTS.CHARGE_SECONDS}초입니다. ${SKILL_CONSTANTS.IMMUNITY_SECONDS}초 동안 피해 면역이 되고, 부딪힌 적에게 검흔을 남깁니다. 종료 시 적마다 검흔 하나당 ${SKILL_CONSTANTS.DAMAGE_PER_STACK} 피해를 한꺼번에 줍니다.`,
  detailedDescription: `적에게 검흔을 남기거나 벽에 부딪힐 때마다 스킬이 끝날 때까지 이동속도 +${SKILL_CONSTANTS.SPEED_PER_STACK * 100}%, 평타 피해 +${SKILL_CONSTANTS.ATTACK_PER_STACK}를 얻습니다. 검흔과 강화는 중첩 상한이 없습니다.`,
  // #endregion CONFIG

  // #region SKILL_TRIGGER
  onSkillTrigger(char: YunjiState) {
    char.skillDurationLeft = SKILL_CONSTANTS.IMMUNITY_SECONDS;
    char.cutMarks = new Map();
    char.frenzyStacks = 0;
  },
  // #endregion SKILL_TRIGGER

  // #region UPDATE
  onUpdate(char: YunjiState, dt, ctx) {
    if (!char.skillActive) return;

    char.skillDurationLeft = Math.max(0, char.skillDurationLeft - dt);
    if (char.skillDurationLeft > 0) return;

    char.skillActive = false;
    char.frenzyStacks = 0;
    const marks = char.cutMarks;
    char.cutMarks = undefined;
    for (const mark of marks?.values() ?? []) {
      if (!isEnemy(char, mark.target)) continue;
      ctx.createExplosion(mark.target.x, mark.target.y, char.color, 18);
      ctx.dealDamage(char, mark.target, mark.stacks * SKILL_CONSTANTS.DAMAGE_PER_STACK, { kind: DAMAGE_SOURCES.marks.kind, fromSkill: true, text: '🌙 검흔 폭발' });
    }
  },
  getMovementMultiplier(source: YunjiState, target) {
    return source === target && source.skillActive
      ? 1 + (source.frenzyStacks ?? 0) * SKILL_CONSTANTS.SPEED_PER_STACK : 1;
  },
  // #endregion UPDATE

  // #region COLLISION
  onCollisionWithTarget(char: YunjiState, target, ctx) {
    if (ctx.isGameOver || char.isDead || !char.skillActive || !char.cutMarks || !isEnemy(char, target) || target.isTargetable?.(target) === false) return;
    const elapsed = SKILL_CONSTANTS.IMMUNITY_SECONDS - char.skillDurationLeft;
    const previous = char.cutMarks.get(target.id);
    if (previous && elapsed - previous.lastContactAt < SKILL_CONSTANTS.CONTACT_INTERVAL) return;

    const stacks = (previous?.stacks ?? 0) + 1;
    char.cutMarks.set(target.id, { target, stacks, lastContactAt: elapsed });
    char.frenzyStacks = (char.frenzyStacks ?? 0) + 1;
    ctx.addFloatingText(target.x, target.y - target.radius - 14, `🌙 검흔 ×${stacks}`, char.color);
  },
  onWallCollision(char: YunjiState) {
    if (char.skillActive) char.frenzyStacks = (char.frenzyStacks ?? 0) + 1;
  },
  // #endregion COLLISION

  // #region DAMAGE
  onTakeDamage(char, _attacker, damage) {
    return { finalDamage: damage, blocked: char.skillActive };
  },
  onDealDamage(char: YunjiState, _target, damage) {
    return char.skillActive ? damage + (char.frenzyStacks ?? 0) * SKILL_CONSTANTS.ATTACK_PER_STACK : damage;
  },
  // #endregion DAMAGE

  // #region DEATH
  onDeath(char: YunjiState) {
    char.skillActive = false;
    char.cutMarks = undefined;
    char.frenzyStacks = 0;
  },
  // #endregion DEATH

  // #region RENDER
  onRenderExtra(char, ctx, radius) {
    if (!char.skillActive) return;
    ctx.save();
    ctx.strokeStyle = '#ffbacd';
    ctx.lineWidth = 4;
    const angle = char.skillDurationLeft * 2;
    ctx.beginPath();
    ctx.arc(char.x, char.y, radius + 10, angle, angle + Math.PI * 1.45);
    ctx.stroke();
    ctx.restore();
  },
  onRenderOverlay(char: YunjiState, ctx) {
    if (!char.skillActive || char.isDead) return;
    ctx.save();
    ctx.fillStyle = '#ffd3e1';
    ctx.strokeStyle = '#432238';
    ctx.lineWidth = 3;
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    for (const { target, stacks } of char.cutMarks?.values() ?? []) {
      if (target.isDead) continue;
      const label = `☾ ×${stacks}`;
      const y = target.y + target.radius + 18;
      ctx.strokeText(label, target.x, y);
      ctx.fillText(label, target.x, y);
    }
    ctx.restore();
  },
  getStatusEffects(char: YunjiState) {
    return char.skillActive ? [{
      icon: '🌙', label: `참수 · 무적 · 강화 ×${char.frenzyStacks ?? 0}`, color: char.color,
      timeLeft: char.skillDurationLeft, duration: SKILL_CONSTANTS.IMMUNITY_SECONDS,
    }] : [];
  },
  // #endregion RENDER
};
