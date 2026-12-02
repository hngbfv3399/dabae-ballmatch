import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';
import type { DamageSource } from '../damageMatchups';
import { isEnemy } from '../targeting';

// #region TYPES
interface Drain {
  target: CharacterState;
  timeUntilTick: number;
  ticksLeft: number;
}

interface YoungchanState extends CharacterState {
  bloodDrain?: Drain;
  detonationTimeLeft?: number;
  detonationUsed?: boolean;
}
// #endregion TYPES

// #region CONSTANTS
const DAMAGE_SOURCES = {
  basic: { label: '기본 공격', kind: 'melee' },
  drain: { label: '한 모금만요', kind: 'attrition' },
  detonation: { label: '마지막 잔돈', kind: 'area' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  MAX_HP: 153,
  ATTACK_POWER: 15,
  ATTACK_RANGE: 54,
  SPEED: 1.44,
  BODY_RADIUS: 36,
  PHYSICS: { mass: 1.08, rebound: 1, recovery: 0.95, maxSpeedRatio: 3.25 },
  DAMAGE_TAKEN_PERCENT: { melee: 95, projectile: 105, precision: 110, impact: 95, area: 100, disruption: 100, attrition: 100 },
  CHARGE_SECONDS: 5.1,
  DRAIN_RANGE: 158,
  DRAIN_WINDUP: 0.28,
  DRAIN_INTERVAL: 0.27,
  DRAIN_TICKS: 3,
  DRAIN_DAMAGE: 6.7,
  DETONATION_HP: 10,
  DETONATION_WINDUP: 0.7,
  DETONATION_RADIUS: 110,
  DETONATION_DAMAGE: 20,
} as const;

const BLOOD_COLOR = '#ff546f';
const TIMER_EPSILON = 1e-9;
// #endregion CONSTANTS

// #region HELPERS
function distanceBetween(source: CharacterState, target: CharacterState) {
  return Math.hypot(target.x - source.x, target.y - source.y);
}

function canDrain(source: CharacterState, target: CharacterState) {
  return isEnemy(source, target) && target.isTargetable?.(target) !== false
    && distanceBetween(source, target) <= SKILL_CONSTANTS.DRAIN_RANGE;
}

function nearestDrainTarget(source: CharacterState, ctx: CharacterBehaviorContext) {
  let closest: CharacterState | undefined;
  let nearestDistance = Infinity;
  for (const target of ctx.characters) {
    if (!canDrain(source, target)) continue;
    const distance = distanceBetween(source, target);
    if (distance < nearestDistance) {
      closest = target;
      nearestDistance = distance;
    }
  }
  return closest;
}

function endDrain(char: YoungchanState) {
  char.bloodDrain = undefined;
  char.skillActive = false;
}

function isDrainInterrupted(char: CharacterState) {
  return char.isStunned || (char.restrainedBy !== undefined && !char.restrainedBy.isDead);
}
// #endregion HELPERS

// #region CONFIG
export const youngchanConfig: PlayableCharacterConfig = {
  id: 'youngchan',
  name: '영찬',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  attackPower: SKILL_CONSTANTS.ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.ATTACK_RANGE,
  speed: SKILL_CONSTANTS.SPEED,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
  physics: SKILL_CONSTANTS.PHYSICS,
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  color: '#b75467',
  role: 'Juggernaut',
  skillChargeRate: 100 / SKILL_CONSTANTS.CHARGE_SECONDS,
  skillChargeFromCombat: false,
  profile: {
    archetype: '지속',
    secondary: '폭발',
    movement: '벽 반사 · 흡혈과 자폭 예고 중에도 이동',
    trigger: 'gauge-in-range',
    strength: '가까이 머무는 적의 체력을 빼앗고, 빈사 상태에서 주변 적을 폭발에 휘말리게 합니다.',
    weakness: '거리 이탈, 기절, 구속으로 흡혈이 끊깁니다. 자폭 예고 중 마무리되거나 적이 범위를 벗어나면 피해를 주기 어렵습니다.',
  },
  skillName: DAMAGE_SOURCES.drain.label,
  skillDescription: `기본 ${SKILL_CONSTANTS.CHARGE_SECONDS}초 충전 후 중심 거리 ${SKILL_CONSTANTS.DRAIN_RANGE}px 이내의 가장 가까운 적을 고릅니다. ${SKILL_CONSTANTS.DRAIN_WINDUP}초 예고가 끝날 때부터 ${SKILL_CONSTANTS.DRAIN_INTERVAL}초 간격으로 지속 피해 ${SKILL_CONSTANTS.DRAIN_DAMAGE}를 최대 ${SKILL_CONSTANTS.DRAIN_TICKS}번 주고 실제 체력 피해만큼 회복합니다. 거리가 벌어지거나 기절·구속에 걸리면 끊깁니다.`,
  detailedDescription: `종이컵을 내밀어 적의 체력을 받아내는 근접 지속전 캐릭터입니다. [${DAMAGE_SOURCES.detonation.label}] 피격 후 체력 ${SKILL_CONSTANTS.DETONATION_HP} 이하로 살아남으면 경기당 한 번 흡혈을 끊고 자폭을 예고합니다. ${SKILL_CONSTANTS.DETONATION_WINDUP}초 뒤 반경 ${SKILL_CONSTANTS.DETONATION_RADIUS}px 안의 적에게 광역 피해 ${SKILL_CONSTANTS.DETONATION_DAMAGE}를 주고 쓰러집니다. 예고 중 먼저 쓰러지면 폭발이 취소됩니다.`,
  // #endregion CONFIG

  // #region SKILL_TRIGGER
  canStartSkill(char: YoungchanState, ctx) {
    return char.detonationTimeLeft === undefined && nearestDrainTarget(char, ctx) !== undefined;
  },

  onSkillTrigger(char: YoungchanState, ctx) {
    const target = nearestDrainTarget(char, ctx);
    if (!target) {
      endDrain(char);
      return;
    }
    char.bloodDrain = {
      target,
      timeUntilTick: SKILL_CONSTANTS.DRAIN_WINDUP,
      ticksLeft: SKILL_CONSTANTS.DRAIN_TICKS,
    };
  },
  // #endregion SKILL_TRIGGER

  // #region UPDATE
  onUpdate(char: YoungchanState, dt, ctx) {
    if (ctx.isGameOver) {
      endDrain(char);
      char.detonationTimeLeft = undefined;
      return;
    }

    if (char.detonationTimeLeft !== undefined) {
      char.detonationTimeLeft -= dt;
      if (char.detonationTimeLeft > TIMER_EPSILON) return;
      char.detonationTimeLeft = undefined;
      const targets = ctx.characters.filter((target) =>
        isEnemy(char, target) && distanceBetween(char, target) <= SKILL_CONSTANTS.DETONATION_RADIUS);
      ctx.createExplosion(char.x, char.y, BLOOD_COLOR, 36);
      for (const target of targets) {
        ctx.dealDamage(char, target, SKILL_CONSTANTS.DETONATION_DAMAGE, {
          kind: DAMAGE_SOURCES.detonation.kind, fromSkill: true, text: DAMAGE_SOURCES.detonation.label,
        });
      }
      ctx.defeatSelf(char);
      return;
    }

    const drain = char.bloodDrain;
    if (!drain) return;
    if (isDrainInterrupted(char) || !canDrain(char, drain.target)) {
      endDrain(char);
      return;
    }

    drain.timeUntilTick -= dt;
    while (drain.timeUntilTick <= TIMER_EPSILON) {
      drain.timeUntilTick += SKILL_CONSTANTS.DRAIN_INTERVAL;
      drain.ticksLeft--;
      const amount = ctx.dealHpDamage(char, drain.target, SKILL_CONSTANTS.DRAIN_DAMAGE, {
        kind: DAMAGE_SOURCES.drain.kind, fromSkill: true, knockback: false, text: DAMAGE_SOURCES.drain.label,
      });
      // A reflected hit can kill Youngchan or start the detonation during this tick.
      if (char.bloodDrain !== drain) return;
      char.hp = Math.min(char.maxHp, char.hp + amount);
      if (drain.ticksLeft === 0 || !canDrain(char, drain.target)) {
        endDrain(char);
        return;
      }
    }
  },
  // #endregion UPDATE

  // #region DAMAGE
  onHealthDamage(char: YoungchanState, ctx) {
    if (char.detonationUsed || char.hp > SKILL_CONSTANTS.DETONATION_HP) return;
    char.detonationUsed = true;
    char.detonationTimeLeft = SKILL_CONSTANTS.DETONATION_WINDUP;
    endDrain(char);
    ctx.recordSkillActivation?.(char);
    ctx.logMessage?.(`[${DAMAGE_SOURCES.detonation.label}] ${char.name} 자폭 예고`, 'skill');
  },

  onCrowdControlApplied(char: YoungchanState) {
    if (char.bloodDrain && isDrainInterrupted(char)) endDrain(char);
  },
  // #endregion DAMAGE

  // #region DEATH
  onDeath(char: YoungchanState) {
    endDrain(char);
    char.detonationTimeLeft = undefined;
  },
  // #endregion DEATH

  // #region RENDER
  onRenderBackground(char: YoungchanState, canvas) {
    if (char.isDead) return;
    const drain = char.bloodDrain;
    const fuse = char.detonationTimeLeft;
    canvas.save();
    if (fuse !== undefined) {
      const progress = 1 - fuse / SKILL_CONSTANTS.DETONATION_WINDUP;
      canvas.beginPath();
      canvas.arc(char.x, char.y, SKILL_CONSTANTS.DETONATION_RADIUS, 0, Math.PI * 2);
      canvas.fillStyle = `rgba(255, 65, 81, ${0.12 + progress * 0.22})`;
      canvas.fill();
      canvas.strokeStyle = BLOOD_COLOR;
      canvas.lineWidth = 3;
      canvas.stroke();
    } else if (drain && canDrain(char, drain.target)) {
      const windingUp = drain.ticksLeft === SKILL_CONSTANTS.DRAIN_TICKS;
      canvas.beginPath();
      canvas.moveTo(char.x, char.y);
      canvas.lineTo(drain.target.x, drain.target.y);
      canvas.strokeStyle = BLOOD_COLOR;
      canvas.lineWidth = windingUp ? 2 : 3;
      canvas.setLineDash(windingUp ? [5, 6] : []);
      canvas.stroke();
      if (!windingUp) {
        const portion = drain.timeUntilTick / SKILL_CONSTANTS.DRAIN_INTERVAL;
        canvas.beginPath();
        canvas.arc(char.x + (drain.target.x - char.x) * portion, char.y + (drain.target.y - char.y) * portion, 4, 0, Math.PI * 2);
        canvas.fillStyle = '#ffc0cb';
        canvas.fill();
      }
    }
    canvas.restore();
  },

  onRenderExtra(char: YoungchanState, canvas, radius) {
    canvas.save();
    canvas.translate(char.x + radius * 0.69, char.y + radius * 0.58);
    canvas.scale(radius / SKILL_CONSTANTS.BODY_RADIUS, radius / SKILL_CONSTANTS.BODY_RADIUS);
    canvas.rotate(char.detonationTimeLeft === undefined ? -0.18 : Math.sin(char.detonationTimeLeft * 65) * 0.3);
    canvas.beginPath();
    canvas.moveTo(-9, -7);
    canvas.lineTo(9, -7);
    canvas.lineTo(6, 11);
    canvas.lineTo(-6, 11);
    canvas.closePath();
    canvas.fillStyle = '#fff1d6';
    canvas.fill();
    canvas.fillStyle = char.detonationTimeLeft !== undefined || char.bloodDrain ? BLOOD_COLOR : '#c58175';
    canvas.fillRect(-9, -9, 18, 4);
    canvas.restore();
  },
  // #endregion RENDER
};
