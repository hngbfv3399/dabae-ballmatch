import { steerVelocity } from '../kinetics';
import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState } from '../character.interface';
import { firstProjectileTarget, isEnemy, nearestEnemy } from '../targeting';
import { getBasicAttackStats, rollBasicAttack, type BasicAttackStats } from '../../maingame/battleItems';

// #region TYPES
interface Ashtray {
  x: number;
  y: number;
  targetId: string;
  timeLeft: number;
  spin: number;
  vx: number;
  vy: number;
  attack?: BasicAttackStats;
}

interface SmokeScreen {
  x: number;
  y: number;
  element: HTMLDivElement | null;
}

interface HyeonkunState extends CharacterState {
  ashtrays?: Ashtray[];
  smokeScreen?: SmokeScreen;
}
// #endregion TYPES

// #region CONSTANTS
const DAMAGE_SOURCES = {
  basicAshtray: { label: '기본 공격 · 재떨이 투척', kind: 'projectile' },
  smoke: { label: '연막', kind: 'none' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  SMOKE_TURN_RATE: 7,
  PHYSICS: { mass: 0.94, rebound: 0.97, recovery: 1.12, maxSpeedRatio: 3.2 },
  BODY_RADIUS: 33,
  DAMAGE_TAKEN_PERCENT: { melee: 110, projectile: 90, precision: 90, impact: 110, area: 105, disruption: 95, attrition: 100 },
  MAX_HP: 151,
  SPEED: 1.34,
  ATTACK_POWER: 15,
  ATTACK_RANGE: 240,
  ASHTRAY_SPEED: 580,
  ASHTRAY_RADIUS: 9,
  ASHTRAY_FLIGHT_SECONDS: 1.5,
  CRIT_CHANCE: 0.14,
  CRIT_MULTIPLIER: 1.5,
  CHARGE_SECONDS: 7,
  SMOKE_SECONDS: 3,
  SMOKE_RADIUS: 112,
  SMOKE_SPEED_MULTIPLIER: 0.75,
};

const SMOKE_PUFFS = 8;
// #endregion CONSTANTS

// #region HELPERS
function createSmokeElement(layer: HTMLElement, width: number, height: number) {
  const element = document.createElement('div');
  element.className = 'hyeonkun-smoke';
  element.style.width = `${200 * SKILL_CONSTANTS.SMOKE_RADIUS / width}%`;
  element.style.height = `${200 * SKILL_CONSTANTS.SMOKE_RADIUS / height}%`;
  for (let index = 0; index < SMOKE_PUFFS; index++) {
    element.append(document.createElement('span'));
  }
  layer.append(element);
  return element;
}

function updateSmokeElement(element: HTMLElement, smoke: SmokeScreen, secondsLeft: number, width: number, height: number) {
  const progress = 1 - secondsLeft / SKILL_CONSTANTS.SMOKE_SECONDS;
  element.style.left = `${100 * smoke.x / width}%`;
  element.style.top = `${100 * smoke.y / height}%`;
  element.style.setProperty('--smoke-progress', progress.toFixed(3));
  element.style.setProperty('--smoke-opacity', Math.min(1, progress * 14, (1 - progress) * 6).toFixed(3));
}

function clearSmoke(char: HyeonkunState) {
  char.smokeScreen?.element?.remove();
  char.smokeScreen = undefined;
  char.skillDurationLeft = 0;
  char.skillActive = false;
}
// #endregion HELPERS

export const hyeonkunConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'hyeonkun',
  profile: {
    archetype: '원거리', secondary: '영역', trigger: 'gauge',
    movement: '재떨이가 직진하다 적이 연막에 들어오면 조향',
    strength: '연막 지역에 갇힌 적을 따라가는 투사체',
    weakness: '연막 바깥에서는 재떨이 궤도를 피할 수 있음',
  },
  physics: SKILL_CONSTANTS.PHYSICS,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '현쿤',
  color: '#78cbbb',
  role: 'Sniper',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.SPEED,
  attackPower: SKILL_CONSTANTS.ATTACK_POWER,
  criticalChance: SKILL_CONSTANTS.CRIT_CHANCE,
  criticalMultiplier: SKILL_CONSTANTS.CRIT_MULTIPLIER,
  baseAttackRange: SKILL_CONSTANTS.ATTACK_RANGE,
  skillChargeRate: 100 / SKILL_CONSTANTS.CHARGE_SECONDS,
  skillName: '연막 유도선',
  skillDescription: `평타 재떨이는 기본적으로 직진합니다. 발동한 연막 안의 표적을 향해 날 때만 궤도를 틉니다. 연막은 ${SKILL_CONSTANTS.SMOKE_SECONDS}초 동안 반경 ${SKILL_CONSTANTS.SMOKE_RADIUS}px 안 적을 늦춥니다.`,
  detailedDescription: '현쿤은 연막을 전술 유도 구역으로 씁니다. 연막 밖에서는 투사체를 옆으로 피할 수 있고, 연막 안에 머무르면 추적 재떨이를 상대해야 합니다.',
  // #endregion CONFIG

  // #region SKILL_TRIGGER
  onSkillTrigger(char: HyeonkunState, ctx) {
    const target = nearestEnemy(char, ctx.characters);
    if (!target) {
      char.skillActive = false;
      return;
    }

    const { x, y } = target;
    char.skillDurationLeft = SKILL_CONSTANTS.SMOKE_SECONDS;
    const element = ctx.arenaEffects ? createSmokeElement(ctx.arenaEffects, ctx.arenaWidth, ctx.arenaHeight) : null;
    char.smokeScreen = { x, y, element };
  },
  // #endregion SKILL_TRIGGER

  // #region UPDATE
  onUpdate(char: HyeonkunState, dt, ctx) {
    const ashtrays = char.ashtrays?.filter((ashtray) => {
      if (char.isDead) return false;
      const target = ctx.characters.find((candidate) => candidate.id === ashtray.targetId);
      const smoke = char.smokeScreen;
      const step = SKILL_CONSTANTS.ASHTRAY_SPEED * Math.min(dt, ashtray.timeLeft);
      if (smoke && target && isEnemy(char, target) && !target.airborneHeight && target.isTargetable?.(target) !== false &&
          Math.hypot(target.x - smoke.x, target.y - smoke.y) <= SKILL_CONSTANTS.SMOKE_RADIUS) {
        steerVelocity(ashtray, target, dt * SKILL_CONSTANTS.SMOKE_TURN_RATE);
      }
      const hit = firstProjectileTarget(char, {
        x: ashtray.x, y: ashtray.y, directionX: ashtray.vx, directionY: ashtray.vy,
      }, SKILL_CONSTANTS.ASHTRAY_RADIUS, step, ctx.characters);
      if (hit) {
        const { critical, damage } = rollBasicAttack(ashtray.attack ?? getBasicAttackStats(char));
        ctx.createExplosion(hit.x, hit.y, '#becdce', 8);
        ctx.dealDamage(char, hit, damage, { kind: DAMAGE_SOURCES.basicAshtray.kind, text: critical ? '✦ 재떨이 치명타' : '재떨이 투척' });
        return false;
      }
      ashtray.x += ashtray.vx * step;
      ashtray.y += ashtray.vy * step;
      ashtray.timeLeft -= dt;
      ashtray.spin += dt * 10;
      return ashtray.timeLeft > 0 && ashtray.x >= 0 && ashtray.x <= ctx.arenaWidth && ashtray.y >= 0 && ashtray.y <= ctx.arenaHeight;
    });
    if (char.isDead) return;
    char.ashtrays = ashtrays;

    const smoke = char.smokeScreen;
    if (!smoke) return;
    char.skillDurationLeft = Math.max(0, char.skillDurationLeft - dt);
    if (char.skillDurationLeft <= 0) {
      clearSmoke(char);
      return;
    }

    if (smoke.element) updateSmokeElement(smoke.element, smoke, char.skillDurationLeft, ctx.arenaWidth, ctx.arenaHeight);
  },
  getMovementMultiplier(source: HyeonkunState, target) {
    const smoke = source.smokeScreen;
    if (!smoke || !isEnemy(source, target) || target.airborneHeight) return 1;
    return Math.hypot(target.x - smoke.x, target.y - smoke.y) <= SKILL_CONSTANTS.SMOKE_RADIUS
      ? SKILL_CONSTANTS.SMOKE_SPEED_MULTIPLIER : 1;
  },
  // #endregion UPDATE

  // #region BASIC_ATTACK
  replaceBasicAttack(char: HyeonkunState, target) {
    const angle = Math.atan2(target.y - char.y, target.x - char.x);
    char.ashtrays ??= [];
    char.ashtrays.push({
      x: char.x,
      y: char.y,
      targetId: target.id,
      timeLeft: SKILL_CONSTANTS.ASHTRAY_FLIGHT_SECONDS,
      spin: angle,
      vx: Math.cos(angle),
      vy: Math.sin(angle),
      attack: getBasicAttackStats(char),
    });
  },
  // #endregion BASIC_ATTACK

  // #region DEATH
  onDeath(char: HyeonkunState) {
    clearSmoke(char);
    char.ashtrays = undefined;
  },
  // #endregion DEATH

  // #region RENDER
  onPlaybackEffects(char: HyeonkunState, previous, layer, { width, height }) {
    if (!char.smokeScreen) {
      previous?.remove();
      return null;
    }
    const element = previous ?? createSmokeElement(layer, width, height);
    updateSmokeElement(element, char.smokeScreen, char.skillDurationLeft, width, height);
    return element;
  },
  onRenderBackground(char: HyeonkunState, ctx) {
    const smoke = char.smokeScreen;
    if (!smoke) return;

    ctx.save();
    ctx.strokeStyle = 'rgba(172, 219, 227, 0.54)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 9]);
    ctx.beginPath();
    ctx.arc(smoke.x, smoke.y, SKILL_CONSTANTS.SMOKE_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  },
  onRenderOverlay(char: HyeonkunState, ctx) {
    if (!char.ashtrays?.length) return;

    for (const ashtray of char.ashtrays) {
      ctx.save();
      ctx.translate(ashtray.x, ashtray.y);
      ctx.rotate(ashtray.spin);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#c2dedc';
      ctx.fillStyle = '#49555f';
      ctx.beginPath();
      ctx.ellipse(0, 0, SKILL_CONSTANTS.ASHTRAY_RADIUS, SKILL_CONSTANTS.ASHTRAY_RADIUS * 0.68, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#243541';
      ctx.beginPath();
      ctx.ellipse(0, 0, SKILL_CONSTANTS.ASHTRAY_RADIUS * 0.63, SKILL_CONSTANTS.ASHTRAY_RADIUS * 0.35, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  },
  getStatusEffects(char) {
    return char.skillActive ? [{
      icon: '🌫', label: '연막', color: char.color,
      timeLeft: char.skillDurationLeft, duration: SKILL_CONSTANTS.SMOKE_SECONDS,
    }] : [];
  },
  // #endregion RENDER
};
