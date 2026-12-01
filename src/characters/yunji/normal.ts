import { steerVelocity } from '../kinetics';
import { formatCombatNumber } from '../../formatCombatNumber';
import { getAttackPower } from '../../maingame/battleItems';
import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState } from '../character.interface';
import { isEnemy, nearestEnemy } from '../targeting';

// #region TYPES
interface CutMark {
  target: CharacterState;
  stacks: number;
  damage: number;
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
  GUIDANCE_WALL: 3,
  GUIDANCE_MAX_TURN: Math.PI / 4,
  ACTIVE_DAMAGE_FACTOR: 0.65,
  PHYSICS: { mass: 0.89, rebound: 1.04, recovery: 1.1, maxSpeedRatio: 3.48 },
  BODY_RADIUS: 33,
  DAMAGE_TAKEN_PERCENT: { melee: 90, projectile: 105, precision: 105, impact: 95, area: 100, disruption: 110, attrition: 105 },
  MAX_HP: 147,
  SPEED: 1.48,
  ATTACK_POWER: 14,
  ATTACK_RANGE: 44,
  CHARGE_SECONDS: 7.5,
  SLASH_SECONDS: 5,
  SPEED_PER_STACK: 0.05,
  MAX_WALL_CHARGE: 20,
  CONTACT_INTERVAL: 0.3,
};
// #endregion CONSTANTS

export const yunjiConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'yunji',
  profile: {
    archetype: '반발', secondary: '성장', trigger: 'gauge',
    movement: '세 번째 벽 반사에서 적 방향으로 한 번 조향',
    strength: '벽 강화×공격력을 접촉마다 적별 저장',
    weakness: '반동 방향을 피하거나 벽 강화 전에 압박',
  },
  physics: SKILL_CONSTANTS.PHYSICS,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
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
  skillName: '초승달 참수 · 삼각 반동',
  skillDescription: `참수 중 받는 피해가 35% 감소합니다. 벽은 강화 1과 이동속도를 올리고, 세 번째 반사에서는 가까운 적을 향해 한 번 궤도를 틉니다. 적에게 닿을 때마다 당시 강화 × 공격력을 적별로 기록해 ${SKILL_CONSTANTS.SLASH_SECONDS}초 뒤 합산합니다.`,
  detailedDescription: `벽 강화는 최대 ${SKILL_CONSTANTS.MAX_WALL_CHARGE}중첩이며, 같은 적에게 검흔을 새기는 간격은 최소 ${SKILL_CONSTANTS.CONTACT_INTERVAL}초입니다. 기록 시점의 장비 공격력도 반영됩니다.`,
  // #endregion CONFIG

  // #region SKILL_TRIGGER
  onSkillTrigger(char: YunjiState) {
    char.skillDurationLeft = SKILL_CONSTANTS.SLASH_SECONDS;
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
      ctx.dealDamage(char, mark.target, mark.damage, { kind: DAMAGE_SOURCES.marks.kind, fromSkill: true, text: '🌙 검흔 폭발' });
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
    const chargedDamage = (char.frenzyStacks ?? 0) * getAttackPower(char);
    if (chargedDamage <= 0) return;
    const elapsed = SKILL_CONSTANTS.SLASH_SECONDS - char.skillDurationLeft;
    const previous = char.cutMarks.get(target.id);
    if (previous && elapsed - previous.lastContactAt < SKILL_CONSTANTS.CONTACT_INTERVAL) return;

    const stacks = (previous?.stacks ?? 0) + 1;
    const damage = (previous?.damage ?? 0) + chargedDamage;
    char.cutMarks.set(target.id, { target, stacks, damage, lastContactAt: elapsed });
    ctx.addFloatingText(target.x, target.y - target.radius - 14, `🌙 검흔 +${formatCombatNumber(chargedDamage)}`, char.color);
  },
  onWallCollision(char: YunjiState, ctx) {
    if (!char.skillActive) return;
    char.frenzyStacks = Math.min(SKILL_CONSTANTS.MAX_WALL_CHARGE, (char.frenzyStacks ?? 0) + 1);
    if (char.frenzyStacks === SKILL_CONSTANTS.GUIDANCE_WALL) {
      const target = nearestEnemy(char, ctx.characters);
      if (target) steerVelocity(char, target, SKILL_CONSTANTS.GUIDANCE_MAX_TURN);
      ctx.addFloatingText(char.x, char.y - char.radius, '삼각 반동', char.color);
    }
  },
  // #endregion COLLISION

  // #region DAMAGE
  onTakeDamage(char, _attacker, damage) {
    return { finalDamage: char.skillActive ? damage * SKILL_CONSTANTS.ACTIVE_DAMAGE_FACTOR : damage, blocked: false };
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
    for (const { target, stacks, damage } of char.cutMarks?.values() ?? []) {
      if (target.isDead) continue;
      // Older duel recordings contain the mark count alone.
      const label = typeof damage === 'number' ? `☾ ×${stacks} · ${formatCombatNumber(damage)}` : `☾ ×${stacks}`;
      const y = target.y + target.radius + 18;
      ctx.strokeText(label, target.x, y);
      ctx.fillText(label, target.x, y);
    }
    ctx.restore();
  },
  getStatusEffects(char: YunjiState) {
    return char.skillActive ? [{
      icon: '🌙', label: `참수 · 무적 · 강화 ×${char.frenzyStacks ?? 0}`, color: char.color,
      timeLeft: char.skillDurationLeft, duration: SKILL_CONSTANTS.SLASH_SECONDS,
    }] : [];
  },
  // #endregion RENDER
};
