import { formatCombatNumber } from '../../formatCombatNumber';
import { getAttackPower } from '../../maingame/battleItems';
import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState } from '../character.interface';
import { isEnemy } from '../targeting';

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
  DAMAGE_TAKEN_PERCENT: { melee: 90, projectile: 105, precision: 105, impact: 95, area: 100, disruption: 115, attrition: 105 },
  MAX_HP: 135,
  SPEED: 1.45,
  ATTACK_POWER: 14,
  ATTACK_RANGE: 44,
  CHARGE_SECONDS: 8.5,
  IMMUNITY_SECONDS: 5,
  SPEED_PER_STACK: 0.05,
  MAX_WALL_CHARGE: 20,
  CONTACT_INTERVAL: 0.3,
};
// #endregion CONSTANTS

export const yunjiConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'yunji',
  profile: {
    archetype: '성장', secondary: '폭발', trigger: 'gauge',
    movement: '벽 반사로 가속 · 접촉할 때 검흔 저장',
    strength: '벽 반사 뒤 접촉 연계와 적별 검흔 폭발',
    weakness: '벽 강화나 적 접촉이 부족하면 폭발 피해 감소',
  },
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
  skillName: '초승달 참수',
  skillDescription: `기본 충전 시간은 ${SKILL_CONSTANTS.CHARGE_SECONDS}초입니다. ${SKILL_CONSTANTS.IMMUNITY_SECONDS}초 동안 피해 면역이 되고, 벽에 부딪힐 때마다 강화 1중첩과 이동속도 +${SKILL_CONSTANTS.SPEED_PER_STACK * 100}%를 얻습니다. 강화 상태에서 적에게 닿으면 그 순간의 강화 중첩 × 공격력을 검흔 피해로 기록합니다. 스킬 종료 시 적마다 기록한 피해를 합산해 줍니다.`,
  detailedDescription: `검흔 피해에는 장비의 공격력 보너스가 반영됩니다. 같은 적에게는 최소 ${SKILL_CONSTANTS.CONTACT_INTERVAL}초 간격으로 검흔을 쌓을 수 있습니다. 벽 강화는 최대 ${SKILL_CONSTANTS.MAX_WALL_CHARGE}중첩입니다.`,
  // #endregion CONFIG

  // #region SKILL_TRIGGER
  onSkillTrigger(char: YunjiState) {
    char.skillDurationLeft = SKILL_CONSTANTS.IMMUNITY_SECONDS;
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
    const elapsed = SKILL_CONSTANTS.IMMUNITY_SECONDS - char.skillDurationLeft;
    const previous = char.cutMarks.get(target.id);
    if (previous && elapsed - previous.lastContactAt < SKILL_CONSTANTS.CONTACT_INTERVAL) return;

    const stacks = (previous?.stacks ?? 0) + 1;
    const damage = (previous?.damage ?? 0) + chargedDamage;
    char.cutMarks.set(target.id, { target, stacks, damage, lastContactAt: elapsed });
    ctx.addFloatingText(target.x, target.y - target.radius - 14, `🌙 검흔 +${formatCombatNumber(chargedDamage)}`, char.color);
  },
  onWallCollision(char: YunjiState) {
    if (char.skillActive) char.frenzyStacks = Math.min(SKILL_CONSTANTS.MAX_WALL_CHARGE, (char.frenzyStacks ?? 0) + 1);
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
      timeLeft: char.skillDurationLeft, duration: SKILL_CONSTANTS.IMMUNITY_SECONDS,
    }] : [];
  },
  // #endregion RENDER
};
