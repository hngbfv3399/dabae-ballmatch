import type { CharacterConfig } from '../character.interface';
import { isEnemy } from '../targeting';

// #region CONSTANTS
const SKILL_CONSTANTS = {
  MAX_HP: 130,
  SPEED: 1.45,
  ATTACK_POWER: 13,
  ATTACK_RANGE: 44,
  CHARGE_SECONDS: 6,
  FLIGHT_SECONDS: 1.2,
  FLIGHT_SPEED: 1.3,
  FLIGHT_HEIGHT: 62,
  LANDING_RADIUS: 72,
  LANDING_DAMAGE: 20,
};
// #endregion CONSTANTS

export const gaeunConfig: CharacterConfig = {
  // #region CONFIG
  id: 'gaeun',
  name: '가은',
  color: '#c7a7fa',
  role: 'Speedster',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.SPEED,
  attackPower: SKILL_CONSTANTS.ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.ATTACK_RANGE,
  skillChargeRate: 100 / SKILL_CONSTANTS.CHARGE_SECONDS,
  skillName: '바람 타기',
  skillDescription: `${SKILL_CONSTANTS.FLIGHT_SECONDS}초 동안 다른 공 위를 날아간 뒤, 착지 지점 주변의 적에게 ${SKILL_CONSTANTS.LANDING_DAMAGE} 피해를 줍니다.`,
  detailedDescription: '바닥에 남은 그림자를 따라 전장을 가로지르고, 착지하는 순간 바람을 퍼뜨립니다.',
  // #endregion CONFIG

  // #region SKILL_TRIGGER
  onSkillTrigger(char, ctx) {
    char.skillDurationLeft = SKILL_CONSTANTS.FLIGHT_SECONDS;
    char.airborneHeight = 1;
    ctx.createExplosion(char.x, char.y, '#e9e3ff', 12);
  },
  // #endregion SKILL_TRIGGER

  // #region UPDATE
  onUpdate(char, dt, ctx) {
    if (!char.skillActive) return;

    char.skillDurationLeft = Math.max(0, char.skillDurationLeft - dt);
    if (char.skillDurationLeft > 0) {
      const progress = 1 - char.skillDurationLeft / SKILL_CONSTANTS.FLIGHT_SECONDS;
      char.airborneHeight = Math.max(1, Math.sin(progress * Math.PI) * SKILL_CONSTANTS.FLIGHT_HEIGHT);
      return;
    }

    char.airborneHeight = 0;
    char.skillActive = false;
    ctx.createExplosion(char.x, char.y, '#e9e3ff', 24);
    for (const enemy of ctx.characters) {
      if (isEnemy(char, enemy) && Math.hypot(enemy.x - char.x, enemy.y - char.y) <= SKILL_CONSTANTS.LANDING_RADIUS + enemy.radius) {
        ctx.dealDamage(char, enemy, SKILL_CONSTANTS.LANDING_DAMAGE, '🍃 바람 착지');
      }
    }
  },
  getMovementMultiplier(source, target) {
    return source === target && source.airborneHeight ? SKILL_CONSTANTS.FLIGHT_SPEED : 1;
  },
  // #endregion UPDATE

  // #region DEATH
  onDeath(char) {
    char.airborneHeight = 0;
    char.skillActive = false;
  },
  // #endregion DEATH

  // #region RENDER
  onRenderBackground(char, ctx) {
    if (!char.airborneHeight || char.isDead) return;
    ctx.save();
    ctx.fillStyle = 'rgba(8, 5, 22, 0.58)';
    ctx.beginPath();
    ctx.ellipse(char.x, char.y, char.radius * 0.86, char.radius * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#dcccff';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 5]);
    ctx.stroke();
    ctx.restore();
  },
  onRenderExtra(char, ctx, radius) {
    if (!char.airborneHeight) return;
    ctx.save();
    ctx.strokeStyle = '#eee9ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(char.x, char.y, radius + 8, Math.PI * 0.14, Math.PI * 0.86);
    ctx.stroke();
    ctx.restore();
  },
  getStatusEffects(char) {
    return char.airborneHeight ? [{
      icon: '🪽', label: '비행', color: char.color,
      timeLeft: char.skillDurationLeft, duration: SKILL_CONSTANTS.FLIGHT_SECONDS,
    }] : [];
  },
  // #endregion RENDER
};
