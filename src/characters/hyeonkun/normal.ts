import type { CharacterConfig, CharacterState } from '../character.interface';
import { firstProjectileTarget, isEnemy, nearestEnemy } from '../targeting';

// #region TYPES
interface Ashtray {
  x: number;
  y: number;
  directionX: number;
  directionY: number;
  distanceLeft: number;
  spin: number;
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
const SKILL_CONSTANTS = {
  MAX_HP: 135,
  SPEED: 1.25,
  ATTACK_POWER: 12,
  ATTACK_RANGE: 230,
  ASHTRAY_SPEED: 480,
  ASHTRAY_RADIUS: 9,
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

export const hyeonkunConfig: CharacterConfig = {
  // #region CONFIG
  id: 'hyeonkun',
  name: '현쿤',
  color: '#78cbbb',
  role: 'Specialist',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.SPEED,
  attackPower: SKILL_CONSTANTS.ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.ATTACK_RANGE,
  skillChargeRate: 100 / SKILL_CONSTANTS.CHARGE_SECONDS,
  skillName: '연막',
  skillDescription: `가까운 적 위치에 ${SKILL_CONSTANTS.SMOKE_SECONDS}초 동안 연막을 깔아, 안에 있는 적의 이동속도를 ${Math.round((1 - SKILL_CONSTANTS.SMOKE_SPEED_MULTIPLIER) * 100)}% 줄입니다. 기본 공격은 날아가는 재떨이입니다.`,
  detailedDescription: '재떨이를 멀리 던져 첫 적중 대상에게 피해를 주고, 연막으로 적의 이동을 방해합니다.',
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
      const distance = Math.min(ashtray.distanceLeft, SKILL_CONSTANTS.ASHTRAY_SPEED * dt);
      const target = firstProjectileTarget(char, ashtray, SKILL_CONSTANTS.ASHTRAY_RADIUS, distance, ctx.characters);
      if (target) {
        ctx.createExplosion(target.x, target.y, '#becdce', 8);
        ctx.dealDamage(char, target, char.attackPower, '재떨이 투척');
        return false;
      }

      ashtray.x += ashtray.directionX * distance;
      ashtray.y += ashtray.directionY * distance;
      ashtray.distanceLeft -= distance;
      ashtray.spin += dt * 10;
      return ashtray.distanceLeft > 0 && ashtray.x >= 0 && ashtray.y >= 0 &&
        ashtray.x <= ctx.arenaWidth && ashtray.y <= ctx.arenaHeight;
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
      directionX: Math.cos(angle),
      directionY: Math.sin(angle),
      distanceLeft: SKILL_CONSTANTS.ATTACK_RANGE,
      spin: angle,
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
