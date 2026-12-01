import type { DamageSource } from '../damageMatchups';
import type { CharacterBehaviorContext, PlayableCharacterConfig, CharacterState } from '../character.interface';
import { nearestEnemy } from '../targeting';

// #region TYPES
interface Cage {
  x: number;
  y: number;
  radius: number;
  casterX: number;
  casterY: number;
  pullStartX: number;
  pullStartY: number;
  targetX: number;
  targetY: number;
  pullTimeLeft: number;
  target: CharacterState;
  hits: number;
  vx: number;
  vy: number;
  targetVx: number;
  targetVy: number;
}

interface SeunghwanState extends CharacterState {
  cage?: Cage;
}
// #endregion TYPES

// #region CONSTANTS
const DAMAGE_SOURCES = {
  cage: { label: '철장 난타', kind: 'impact' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  DAMAGE_TAKEN_PERCENT: { melee: 90, projectile: 105, precision: 110, impact: 95, area: 105, disruption: 105, attrition: 110 },
  MAX_HP: 155,
  SPEED: 1.22,
  ATTACK_POWER: 14,
  ATTACK_RANGE: 48,
  CHARGE_SECONDS: 8,
  REACH: 120,
  PULL_SECONDS: 0.18,
  DURATION: 3,
  HIT_INTERVAL: 0.5,
  DAMAGE_PER_HIT: 6,
  FIGHTER_GAP: 8,
  CAGE_PADDING: 14,
  TIMER_PRECISION: 0.000001,
};

const CAGE_COLOR = '#ffb26c';
const CAGE_SIDES = 8;
// #endregion CONSTANTS

// #region HELPERS
function findGrabTarget(char: CharacterState, characters: CharacterState[]) {
  return nearestEnemy(char, characters.filter((target) => !target.airborneHeight && !target.restrainedBy), SKILL_CONSTANTS.REACH);
}

function buildCage(char: CharacterState, target: CharacterState, ctx: CharacterBehaviorContext): Cage {
  const spacing = char.radius + target.radius + SKILL_CONSTANTS.FIGHTER_GAP;
  function targetPosition(angle: number) {
    return {
      x: Math.max(target.radius, Math.min(ctx.arenaWidth - target.radius, char.x + Math.cos(angle) * spacing)),
      y: Math.max(target.radius, Math.min(ctx.arenaHeight - target.radius, char.y + Math.sin(angle) * spacing)),
    };
  }
  let landing = targetPosition(Math.atan2(target.y - char.y, target.x - char.x));
  if (Math.hypot(landing.x - char.x, landing.y - char.y) + SKILL_CONSTANTS.TIMER_PRECISION < spacing) {
    landing = targetPosition(Math.atan2(ctx.arenaHeight / 2 - char.y, ctx.arenaWidth / 2 - char.x));
  }

  return {
    x: (char.x + landing.x) / 2,
    y: (char.y + landing.y) / 2,
    radius: Math.hypot(landing.x - char.x, landing.y - char.y) / 2
      + Math.max(char.radius, target.radius) + SKILL_CONSTANTS.CAGE_PADDING,
    casterX: char.x,
    casterY: char.y,
    pullStartX: target.x,
    pullStartY: target.y,
    targetX: landing.x,
    targetY: landing.y,
    pullTimeLeft: SKILL_CONSTANTS.PULL_SECONDS,
    target,
    hits: 0,
    vx: char.vx,
    vy: char.vy,
    targetVx: target.vx,
    targetVy: target.vy,
  };
}

function holdFighters(char: CharacterState, cage: Cage) {
  const { target } = cage;
  const progress = 1 - cage.pullTimeLeft / SKILL_CONSTANTS.PULL_SECONDS;
  char.x = cage.casterX;
  char.y = cage.casterY;
  target.x = cage.pullStartX + (cage.targetX - cage.pullStartX) * progress;
  target.y = cage.pullStartY + (cage.targetY - cage.pullStartY) * progress;
  char.vx = char.vy = target.vx = target.vy = 0;
}

function release(char: SeunghwanState) {
  const cage = char.cage;
  if (!cage) return;

  if (cage.target.restrainedBy === char) {
    cage.target.restrainedBy = undefined;
    if (!cage.target.isDead && !cage.target.isStunned) {
      cage.target.vx = cage.targetVx;
      cage.target.vy = cage.targetVy;
    }
  }
  char.cage = undefined;
  char.skillActive = false;
  char.skillDurationLeft = 0;
  if (!char.isDead && !char.isStunned && !char.isConfused && !char.restrainedBy) {
    char.vx = cage.vx;
    char.vy = cage.vy;
  }
}
// #endregion HELPERS

export const seunghwanConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'seunghwan',
  profile: {
    archetype: '제어', secondary: '지속', trigger: 'gauge-in-range',
    movement: '벽 반사 · 철장 시전 중 제자리에서 적 포획',
    strength: '한 명을 고정해 연속 난타',
    weakness: '제어기를 받으면 철장 즉시 해제',
  },
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '승환',
  color: '#fb955f',
  role: 'Disabler',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.SPEED,
  attackPower: SKILL_CONSTANTS.ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.ATTACK_RANGE,
  skillChargeRate: 100 / SKILL_CONSTANTS.CHARGE_SECONDS,
  skillName: '영역전개 · 철장 난타',
  skillDescription: `가장자리가 ${SKILL_CONSTANTS.REACH}px 이내인 적 중 가장 가까운 한 명을 승환 쪽으로 끌어당깁니다. 철장에 가둔 뒤 ${SKILL_CONSTANTS.DURATION}초 동안 ${SKILL_CONSTANTS.HIT_INTERVAL}초마다 ${SKILL_CONSTANTS.DAMAGE_PER_HIT} 피해를 줍니다.`,
  detailedDescription: '승환이 제자리에 철장을 펼치고 적을 안으로 끌어옵니다. 승환에게 기절, 혼란, 매혹, 속박이 적용되면 철장이 즉시 열립니다.',
  // #endregion CONFIG

  // #region SKILL_TRIGGER
  canStartSkill(char, ctx) {
    return !char.isCharmed && findGrabTarget(char, ctx.characters) !== undefined;
  },
  onSkillTrigger(char: SeunghwanState, ctx) {
    const target = findGrabTarget(char, ctx.characters);
    if (!target || target.isCcImmune || target.onReceiveCrowdControl?.(target, char, 'stun', SKILL_CONSTANTS.DURATION, ctx)) {
      char.skillActive = false;
      return;
    }

    char.cage = buildCage(char, target, ctx);
    char.skillDurationLeft = SKILL_CONSTANTS.DURATION;
    ctx.applyRestraint(char, target);
    holdFighters(char, char.cage);
  },
  // #endregion SKILL_TRIGGER

  // #region UPDATE
  onUpdate(char: SeunghwanState, dt, ctx) {
    const cage = char.cage;
    if (!cage) return;

    if (char.isStunned || char.isConfused || char.isCharmed || char.restrainedBy || cage.target.isDead || cage.target.restrainedBy !== char) {
      release(char);
      return;
    }

    const pullDt = Math.min(dt, cage.pullTimeLeft);
    cage.pullTimeLeft -= pullDt;
    holdFighters(char, cage);
    const activeDt = Math.min(dt - pullDt, char.skillDurationLeft);
    char.skillDurationLeft = Math.max(0, char.skillDurationLeft - activeDt);
    char.totalCcDuration = (char.totalCcDuration ?? 0) + pullDt + activeDt;
    const elapsed = SKILL_CONSTANTS.DURATION - char.skillDurationLeft;
    const dueHits = Math.floor((elapsed + SKILL_CONSTANTS.TIMER_PRECISION) / SKILL_CONSTANTS.HIT_INTERVAL);
    while (cage.hits < dueHits && !char.isDead && !cage.target.isDead) {
      cage.hits += 1;
      ctx.createExplosion(cage.target.x, cage.target.y, CAGE_COLOR, 12);
      ctx.dealDamage(char, cage.target, SKILL_CONSTANTS.DAMAGE_PER_HIT, { kind: DAMAGE_SOURCES.cage.kind, fromSkill: true, text: '🥊 철장 난타' });
    }

    if (cage.target.isDead || char.skillDurationLeft <= SKILL_CONSTANTS.TIMER_PRECISION) release(char);
  },
  onAfterPhysics(char: SeunghwanState) {
    if (char.cage?.target.restrainedBy === char) holdFighters(char, char.cage);
  },
  onCrowdControlApplied: release,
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
  onRenderBackground(char: SeunghwanState, ctx) {
    if (!char.cage) return;
    const { x, y, radius } = char.cage;
    ctx.save();
    ctx.translate(x, y);
    const floor = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    floor.addColorStop(0, '#282034');
    floor.addColorStop(1, '#442a2a');
    ctx.beginPath();
    for (let index = 0; index < CAGE_SIDES; index++) {
      const angle = (index + 0.5) * Math.PI * 2 / CAGE_SIDES;
      ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    ctx.closePath();
    ctx.fillStyle = floor;
    ctx.fill();
    ctx.strokeStyle = '#221a24';
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.strokeStyle = CAGE_COLOR;
    ctx.lineWidth = 2;
    ctx.shadowColor = '#ff7d40';
    ctx.shadowBlur = 15;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.clip();

    ctx.strokeStyle = 'rgba(255, 175, 128, 0.16)';
    ctx.lineWidth = 1;
    for (let offset = -radius * 2; offset <= radius * 2; offset += 16) {
      ctx.beginPath();
      ctx.moveTo(offset - radius, -radius);
      ctx.lineTo(offset + radius, radius);
      ctx.moveTo(offset + radius, -radius);
      ctx.lineTo(offset - radius, radius);
      ctx.stroke();
    }
    ctx.restore();
  },
  onRenderOverlay(char: SeunghwanState, ctx) {
    if (!char.cage) return;
    const { x, y, radius } = char.cage;
    const labelY = Math.min(ctx.canvas.height - 14, y + radius + 12);
    const progress = char.skillDurationLeft / SKILL_CONSTANTS.DURATION;
    ctx.save();

    if (char.cage.pullTimeLeft > 0) {
      ctx.beginPath();
      ctx.moveTo(char.x, char.y);
      ctx.lineTo(char.cage.target.x, char.cage.target.y);
      ctx.strokeStyle = CAGE_COLOR;
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    for (let index = 0; index < CAGE_SIDES; index++) {
      const angle = (index + 0.5) * Math.PI * 2 / CAGE_SIDES;
      const postX = x + Math.cos(angle) * radius;
      const postY = y + Math.sin(angle) * radius;
      ctx.fillStyle = '#33212a';
      ctx.fillRect(postX - 4, postY - 8, 8, 12);
      ctx.fillStyle = '#ffe0b3';
      ctx.fillRect(postX - 2, postY - 7, 4, 5);
    }

    ctx.fillStyle = '#1c141f';
    ctx.beginPath();
    ctx.roundRect(x - 37, labelY - 12, 74, 23, 4);
    ctx.fill();
    ctx.fillStyle = CAGE_COLOR;
    ctx.fillRect(x - 30, labelY + 7, 60 * progress, 2);
    ctx.fillStyle = '#fff0df';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('영역전개', x, labelY - 2);
    ctx.restore();
  },
  getStatusEffects(char) {
    return char.skillActive ? [{
      icon: '🥊', label: '영역전개', color: CAGE_COLOR,
      timeLeft: char.skillDurationLeft, duration: SKILL_CONSTANTS.DURATION,
    }] : [];
  },
  // #endregion RENDER
};
