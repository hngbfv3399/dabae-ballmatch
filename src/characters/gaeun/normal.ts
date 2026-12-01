import type { DamageSource } from '../damageMatchups';
import type { CharacterBehaviorContext, PlayableCharacterConfig, CharacterState } from '../character.interface';
import { isEnemy, nearestEnemy } from '../targeting';

// #region TYPES
interface Leap {
  target: CharacterState;
  directionX: number;
  directionY: number;
  approachOffset: number;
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
  DAMAGE_TAKEN_PERCENT: { melee: 95, projectile: 85, precision: 95, impact: 100, area: 105, disruption: 115, attrition: 105 },
  MAX_HP: 130,
  SPEED: 1.45,
  ATTACK_POWER: 13,
  ATTACK_RANGE: 44,
  CHARGE_SECONDS: 6,
  FLIGHT_SECONDS: 1.2,
  FLIGHT_HEIGHT: 62,
  LANDING_RADIUS: 72,
  LANDING_DAMAGE: 20,
};
// #endregion CONSTANTS

// #region HELPERS
function updateLandingPoint(char: CharacterState, leap: Leap, ctx: CharacterBehaviorContext) {
  const x = leap.target.x - leap.directionX * leap.approachOffset;
  const y = leap.target.y - leap.directionY * leap.approachOffset;
  leap.landingX = Math.min(ctx.arenaWidth - char.radius, Math.max(char.radius, x));
  leap.landingY = Math.min(ctx.arenaHeight - char.radius, Math.max(char.radius, y));
}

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
    archetype: '고속', secondary: '폭발', trigger: 'gauge',
    movement: '벽 반사 · 적을 추적하는 공중 도약',
    strength: '도약 중 충돌·피해 회피와 확정 위치 압박',
    weakness: '도약 사이 교란 피해',
  },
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
  skillName: '바람 타기',
  skillDescription: `가장 가까운 적을 향해 ${SKILL_CONSTANTS.FLIGHT_SECONDS}초 동안 도약한 뒤, 착지 지점 주변의 적에게 기본 ${SKILL_CONSTANTS.LANDING_DAMAGE} 피해를 줍니다. 착지 공격이 끝날 때까지 피해를 받지 않습니다.`,
  detailedDescription: '도약 중 다른 공 위를 지나가며 처음 조준한 적을 따라갑니다. 바닥의 원으로 착지 지점을 확인할 수 있습니다.',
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

    const dx = target.x - char.x;
    const dy = target.y - char.y;
    const angle = Math.atan2(dy, dx);
    char.leap = {
      target,
      directionX: Math.cos(angle),
      directionY: Math.sin(angle),
      approachOffset: Math.min(char.radius + target.radius, Math.hypot(dx, dy)),
      speed: Math.hypot(char.vx, char.vy) || 3.5 * char.speed,
      landingX: char.x,
      landingY: char.y,
    };
    updateLandingPoint(char, char.leap, ctx);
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

    if (isEnemy(char, leap.target) && leap.target.isTargetable?.(leap.target) !== false) {
      updateLandingPoint(char, leap, ctx);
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
      if (isEnemy(char, enemy) && Math.hypot(enemy.x - char.x, enemy.y - char.y) <= SKILL_CONSTANTS.LANDING_RADIUS + enemy.radius) {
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
