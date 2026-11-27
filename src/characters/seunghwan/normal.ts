import type { CharacterConfig, CharacterState } from '../character.interface';
import { nearestEnemy } from '../targeting';

// #region TYPES
interface Grab {
  target: CharacterState;
  hits: number;
  vx: number;
  vy: number;
  targetVx: number;
  targetVy: number;
}

interface SeunghwanState extends CharacterState {
  grab?: Grab;
}
// #endregion TYPES

// #region CONSTANTS
const SKILL_CONSTANTS = {
  MAX_HP: 155,
  SPEED: 1.22,
  ATTACK_POWER: 14,
  ATTACK_RANGE: 48,
  CHARGE_SECONDS: 8,
  REACH: 45,
  DURATION: 3,
  HIT_INTERVAL: 0.5,
  DAMAGE_PER_HIT: 7,
  TIMER_PRECISION: 0.000001,
};
// #endregion CONSTANTS

// #region HELPERS
function findGrabTarget(char: CharacterState, characters: CharacterState[]) {
  return nearestEnemy(char, characters.filter((target) => !target.airborneHeight && !target.restrainedBy), SKILL_CONSTANTS.REACH);
}

function release(char: SeunghwanState) {
  const grab = char.grab;
  if (!grab) return;

  if (grab.target.restrainedBy === char) {
    grab.target.restrainedBy = undefined;
    if (!grab.target.isDead && !grab.target.isStunned) {
      grab.target.vx = grab.targetVx;
      grab.target.vy = grab.targetVy;
    }
  }
  char.grab = undefined;
  char.skillActive = false;
  char.skillDurationLeft = 0;
  if (!char.isDead && !char.isStunned && !char.isConfused) {
    char.vx = grab.vx;
    char.vy = grab.vy;
  }
}
// #endregion HELPERS

export const seunghwanConfig: CharacterConfig = {
  // #region CONFIG
  id: 'seunghwan',
  name: '승환',
  color: '#fb955f',
  role: 'Disabler',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.SPEED,
  attackPower: SKILL_CONSTANTS.ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.ATTACK_RANGE,
  skillChargeRate: 100 / SKILL_CONSTANTS.CHARGE_SECONDS,
  skillName: '붙들고 연타',
  skillDescription: `가까운 적을 붙잡아 ${SKILL_CONSTANTS.DURATION}초 동안 ${SKILL_CONSTANTS.HIT_INTERVAL}초마다 ${SKILL_CONSTANTS.DAMAGE_PER_HIT} 피해를 줍니다.`,
  detailedDescription: '가까운 적이 들어올 때 스킬을 발동합니다. 승환이 기절하거나 혼란에 빠지면 붙잡힌 적이 풀려납니다.',
  // #endregion CONFIG

  // #region SKILL_TRIGGER
  canStartSkill(char, ctx) {
    return findGrabTarget(char, ctx.characters) !== undefined;
  },
  onSkillTrigger(char: SeunghwanState, ctx) {
    const target = findGrabTarget(char, ctx.characters);
    if (!target || target.isCcImmune || target.onReceiveCrowdControl?.(target, char, 'stun', SKILL_CONSTANTS.DURATION, ctx)) {
      char.skillActive = false;
      return;
    }

    char.grab = { target, hits: 0, vx: char.vx, vy: char.vy, targetVx: target.vx, targetVy: target.vy };
    char.skillDurationLeft = SKILL_CONSTANTS.DURATION;
    char.vx = 0;
    char.vy = 0;
    target.restrainedBy = char;
    target.vx = 0;
    target.vy = 0;
  },
  // #endregion SKILL_TRIGGER

  // #region UPDATE
  onUpdate(char: SeunghwanState, dt, ctx) {
    const grab = char.grab;
    if (!grab) return;

    if (char.isStunned || char.isConfused || char.restrainedBy || grab.target.isDead || grab.target.restrainedBy !== char) {
      release(char);
      return;
    }

    char.vx = 0;
    char.vy = 0;
    const activeDt = Math.min(dt, char.skillDurationLeft);
    char.skillDurationLeft = Math.max(0, char.skillDurationLeft - activeDt);
    char.totalCcDuration = (char.totalCcDuration ?? 0) + activeDt;
    const elapsed = SKILL_CONSTANTS.DURATION - char.skillDurationLeft;
    const dueHits = Math.floor((elapsed + SKILL_CONSTANTS.TIMER_PRECISION) / SKILL_CONSTANTS.HIT_INTERVAL);
    while (grab.hits < dueHits && !char.isDead && !grab.target.isDead) {
      grab.hits += 1;
      ctx.createExplosion(grab.target.x, grab.target.y, char.color, 8);
      ctx.dealDamage(char, grab.target, SKILL_CONSTANTS.DAMAGE_PER_HIT, '🥊 붙들고 연타');
    }

    if (grab.target.isDead || char.skillDurationLeft <= SKILL_CONSTANTS.TIMER_PRECISION) release(char);
  },
  // #endregion UPDATE

  // #region BASIC_ATTACK
  canBasicAttack(char) {
    return !char.skillActive;
  },
  // #endregion BASIC_ATTACK

  // #region DEATH
  onDeath(char: SeunghwanState) {
    release(char);
  },
  // #endregion DEATH

  // #region RENDER
  onRenderExtra(char: SeunghwanState, ctx) {
    if (!char.grab) return;
    const { target } = char.grab;
    ctx.save();
    ctx.strokeStyle = '#ffc499';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(char.x, char.y);
    ctx.lineTo(target.x, target.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(target.x, target.y, target.radius + 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  },
  getStatusEffects(char) {
    return char.skillActive ? [{
      icon: '🥊', label: '연타', color: char.color,
      timeLeft: char.skillDurationLeft, duration: SKILL_CONSTANTS.DURATION,
    }] : [];
  },
  // #endregion RENDER
};
