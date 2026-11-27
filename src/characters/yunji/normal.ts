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
}
// #endregion TYPES

// #region CONSTANTS
const SKILL_CONSTANTS = {
  MAX_HP: 135,
  SPEED: 1.45,
  ATTACK_POWER: 14,
  ATTACK_RANGE: 44,
  CHARGE_SECONDS: 9,
  IMMUNITY_SECONDS: 5,
  DAMAGE_PER_STACK: 14,
  MAX_STACKS: 4,
  CONTACT_INTERVAL: 0.3,
};
// #endregion CONSTANTS

export const yunjiConfig: CharacterConfig = {
  // #region CONFIG
  id: 'yunji',
  name: '윤지',
  color: '#f58f9c',
  role: 'Nuker',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.SPEED,
  attackPower: SKILL_CONSTANTS.ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.ATTACK_RANGE,
  skillChargeRate: 100 / SKILL_CONSTANTS.CHARGE_SECONDS,
  skillName: '초승달 참수',
  skillDescription: `${SKILL_CONSTANTS.IMMUNITY_SECONDS}초 동안 피해 면역이 되고, 부딪힌 적에게 최대 ${SKILL_CONSTANTS.MAX_STACKS}중첩의 검흔을 남깁니다. 종료 시 적마다 중첩당 ${SKILL_CONSTANTS.DAMAGE_PER_STACK} 피해를 한꺼번에 줍니다.`,
  detailedDescription: '초승달이 켜진 동안 여러 적에게 검흔을 남길 수 있습니다. 같은 적을 다시 스치면 마지막 일격이 강해집니다.',
  // #endregion CONFIG

  // #region SKILL_TRIGGER
  onSkillTrigger(char: YunjiState) {
    char.skillDurationLeft = SKILL_CONSTANTS.IMMUNITY_SECONDS;
    char.cutMarks = new Map();
  },
  // #endregion SKILL_TRIGGER

  // #region UPDATE
  onUpdate(char: YunjiState, dt, ctx) {
    if (!char.skillActive) return;

    char.skillDurationLeft = Math.max(0, char.skillDurationLeft - dt);
    if (char.skillDurationLeft > 0) return;

    char.skillActive = false;
    const marks = char.cutMarks;
    char.cutMarks = undefined;
    for (const mark of marks?.values() ?? []) {
      if (!isEnemy(char, mark.target)) continue;
      ctx.createExplosion(mark.target.x, mark.target.y, char.color, 18);
      ctx.dealDamage(char, mark.target, mark.stacks * SKILL_CONSTANTS.DAMAGE_PER_STACK, '🌙 검흔 폭발');
    }
  },
  // #endregion UPDATE

  // #region BASIC_ATTACK
  canBasicAttack(char) {
    return !char.skillActive;
  },
  // #endregion BASIC_ATTACK

  // #region COLLISION
  onCollisionWithTarget(char: YunjiState, target, ctx) {
    if (!char.skillActive || !isEnemy(char, target) || target.isTargetable?.(target) === false) return;
    const elapsed = SKILL_CONSTANTS.IMMUNITY_SECONDS - char.skillDurationLeft;
    const previous = char.cutMarks?.get(target.id);
    if (previous && (previous.stacks >= SKILL_CONSTANTS.MAX_STACKS || elapsed - previous.lastContactAt < SKILL_CONSTANTS.CONTACT_INTERVAL)) return;

    const stacks = (previous?.stacks ?? 0) + 1;
    char.cutMarks?.set(target.id, { target, stacks, lastContactAt: elapsed });
    ctx.addFloatingText(target.x, target.y - target.radius - 14, `🌙 검흔 ×${stacks}`, char.color);
  },
  // #endregion COLLISION

  // #region DAMAGE
  onTakeDamage(char, _attacker, damage) {
    return { finalDamage: damage, blocked: char.skillActive };
  },
  // #endregion DAMAGE

  // #region DEATH
  onDeath(char: YunjiState) {
    char.skillActive = false;
    char.cutMarks = undefined;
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
  getStatusEffects(char) {
    return char.skillActive ? [{
      icon: '🌙', label: '참수 준비 · 무적', color: char.color,
      timeLeft: char.skillDurationLeft, duration: SKILL_CONSTANTS.IMMUNITY_SECONDS,
    }] : [];
  },
  // #endregion RENDER
};
