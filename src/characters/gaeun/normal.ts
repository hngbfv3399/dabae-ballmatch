import { predictBounce } from '../kinetics';
import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState } from '../character.interface';
import { isEnemy, nearestEnemy } from '../targeting';

// #region TYPES
interface Leap {
  directionX: number;
  directionY: number;
  speed: number;
  landingX: number;
  landingY: number;
}

interface GaeunState extends CharacterState {
  leap?: Leap;
}
// #endregion TYPES

// #region CONSTANTS
const DAMAGE_SOURCES = {
  landing: { label: '바람 타기 · 착지 강타', kind: 'impact' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  PHYSICS: { mass: 0.82, rebound: 1.02, recovery: 1.32, maxSpeedRatio: 3.6 },
  BODY_RADIUS: 32,
  DAMAGE_TAKEN_PERCENT: { melee: 95, projectile: 90, precision: 95, impact: 100, area: 105, disruption: 110, attrition: 105 },
  MAX_HP: 130,
  SPEED: 1.52,
  ATTACK_POWER: 12,
  ATTACK_RANGE: 43,
  CHARGE_SECONDS: 6.7,
  FLIGHT_SECONDS: 0.66,
  FLIGHT_HEIGHT: 62,
  LANDING_RADIUS: 65,
  LANDING_DAMAGE: 19,
  LEAD_SECONDS: 0.45,
  MAX_FLIGHT_DISTANCE: 440,
  EXIT_SPEED_MULTIPLIER: 1.22,
};
// #endregion CONSTANTS

// #region HELPERS
function clearLeap(char: GaeunState) {
  char.leap = undefined;
  char.airborneHeight = 0;
  char.skillDurationLeft = 0;
  char.skillActive = false;
}
// #endregion HELPERS

export const gaeunConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'gaeun',
  profile: {
    archetype: '고속', secondary: '회피', trigger: 'gauge',
    movement: '예고 착지점으로 활공하고 같은 방향으로 재가속',
    strength: '공중 회피와 착지 후 빠른 교전 이탈',
    weakness: '미리 표시된 착지점을 벗어나면 강타 회피',
  },
  physics: SKILL_CONSTANTS.PHYSICS,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '가은',
  color: '#c7a7fa',
  role: 'Speedster',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.SPEED,
  attackPower: SKILL_CONSTANTS.ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.ATTACK_RANGE,
  skillChargeRate: 100 / SKILL_CONSTANTS.CHARGE_SECONDS,
  skillName: '바람 항로',
  skillDescription: `가장 가까운 적의 예상 위치를 표시하고 ${SKILL_CONSTANTS.FLIGHT_SECONDS}초 동안 그쪽으로 활공합니다. 착지 지점에 ${SKILL_CONSTANTS.LANDING_DAMAGE} 충돌 피해를 주고 이동 방향을 유지하며 착지 후 재가속합니다. 공중에서는 피해와 몸통 충돌을 피합니다.`,
  detailedDescription: '가은은 이륙 순간에 항로를 확정합니다. 상대는 착지 원을 보고 피할 수 있고, 가은은 같은 방향으로 가속해 다음 반사를 노립니다.',
  // #endregion CONFIG

  // #region SKILL_TRIGGER
  canStartSkill(char, ctx) {
    return nearestEnemy(char, ctx.characters) !== undefined;
  },
  onSkillTrigger(char: GaeunState, ctx) {
    const target = nearestEnemy(char, ctx.characters);
    if (!target) {
      clearLeap(char);
      return;
    }

    const predicted = predictBounce(target, SKILL_CONSTANTS.LEAD_SECONDS, ctx);
    const dx = predicted.x - char.x;
    const dy = predicted.y - char.y;
    const distance = Math.hypot(dx, dy);
    const fraction = distance === 0 ? 1 : Math.min(1, SKILL_CONSTANTS.MAX_FLIGHT_DISTANCE / distance);
    const angle = distance > 0 ? Math.atan2(dy, dx) : Math.atan2(char.vy, char.vx);
    char.leap = {
      directionX: Math.cos(angle),
      directionY: Math.sin(angle),
      speed: 3.5 * char.speed * SKILL_CONSTANTS.EXIT_SPEED_MULTIPLIER,
      landingX: Math.min(ctx.arenaWidth - char.radius, Math.max(char.radius, char.x + dx * fraction)),
      landingY: Math.min(ctx.arenaHeight - char.radius, Math.max(char.radius, char.y + dy * fraction)),
    };
    char.skillDurationLeft = SKILL_CONSTANTS.FLIGHT_SECONDS;
    char.airborneHeight = 1;
    char.vx = 0;
    char.vy = 0;
    ctx.createExplosion(char.x, char.y, '#e9e3ff', 12);
  },
  // #endregion SKILL_TRIGGER

  // #region UPDATE
  onUpdate(char: GaeunState, dt, ctx) {
    const leap = char.leap;
    if (!leap) return;

    if (char.isStunned || char.isConfused || char.restrainedBy) {
      clearLeap(char);
      return;
    }

    const travelFraction = Math.min(1, dt / char.skillDurationLeft);
    char.x += (leap.landingX - char.x) * travelFraction;
    char.y += (leap.landingY - char.y) * travelFraction;
    char.vx = 0;
    char.vy = 0;

    char.skillDurationLeft = Math.max(0, char.skillDurationLeft - dt);
    if (char.skillDurationLeft > 0) {
      const progress = 1 - char.skillDurationLeft / SKILL_CONSTANTS.FLIGHT_SECONDS;
      char.airborneHeight = Math.max(1, Math.sin(progress * Math.PI) * SKILL_CONSTANTS.FLIGHT_HEIGHT);
      return;
    }

    char.vx = leap.directionX * leap.speed;
    char.vy = leap.directionY * leap.speed;
    ctx.createExplosion(char.x, char.y, '#e9e3ff', 24);
    for (const enemy of ctx.characters) {
      if (isEnemy(char, enemy) && !enemy.airborneHeight && Math.hypot(enemy.x - char.x, enemy.y - char.y) <= SKILL_CONSTANTS.LANDING_RADIUS + enemy.radius) {
        ctx.dealDamage(char, enemy, SKILL_CONSTANTS.LANDING_DAMAGE, { kind: DAMAGE_SOURCES.landing.kind, fromSkill: true, text: '🍃 도약 강타' });
      }
    }
    clearLeap(char);
  },
  // #endregion UPDATE

  // #region DAMAGE
  onTakeDamage(char: GaeunState, _attacker, damage) {
    return { finalDamage: damage, blocked: char.leap !== undefined };
  },
  // #endregion DAMAGE

  // #region DEATH
  onDeath: clearLeap,
  // #endregion DEATH

  // #region RENDER
  onRenderBackground(char: GaeunState, ctx) {
    if (!char.leap || char.isDead) return;
    ctx.save();
    ctx.fillStyle = 'rgba(8, 5, 22, 0.58)';
    ctx.beginPath();
    ctx.ellipse(char.x, char.y, char.radius * 0.86, char.radius * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#dcccff';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 5]);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(220, 204, 255, 0.58)';
    ctx.beginPath();
    ctx.arc(char.leap.landingX, char.leap.landingY, SKILL_CONSTANTS.LANDING_RADIUS, 0, Math.PI * 2);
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
      icon: '🪽', label: '도약 · 무적', color: char.color,
      timeLeft: char.skillDurationLeft, duration: SKILL_CONSTANTS.FLIGHT_SECONDS,
    }] : [];
  },
  // #endregion RENDER
};
