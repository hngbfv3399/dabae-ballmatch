import { isEnemy } from '../targeting';
import type { DamageSource } from '../damageMatchups';
import type { CharacterBehaviorContext, PlayableCharacterConfig, CharacterState } from '../character.interface';

// ═══════════════════════════════════════════
// #region TYPES
// ═══════════════════════════════════════════
interface JiwooState extends CharacterState {
  vanityReturnX?: number;
  vanityReturnY?: number;
  guardBudget?: number;
  echoEnergy?: number;
  realityFractureStacks?: Record<string, { stacks: number; timeLeft: number }>;
}
// #endregion TYPES

// ═══════════════════════════════════════════
// #region CONSTANTS
// ═══════════════════════════════════════════
const DAMAGE_SOURCES = {
  fracture: { label: '현실 균열', kind: 'disruption' },
  vanity: { label: '허식 · 반사', kind: 'reflection' },
  echo: { label: '허식 · 귀환 반향', kind: 'disruption' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  MAX_HP: 143,
  BASE_SPEED: 1.38,
  BASE_ATTACK_POWER: 13,
  BASE_ATTACK_RANGE: 46,
  PHYSICS: { mass: 0.99, rebound: 1.0, recovery: 0.9, maxSpeedRatio: 3.18 },
  BODY_RADIUS: 34,
  DAMAGE_TAKEN_PERCENT: { melee: 105, projectile: 95, precision: 95, impact: 110, area: 105, disruption: 90, attrition: 110 },
  COOLDOWN: 8,
  VANITY_DURATION: 3.8,
  REFLECT_DAMAGE_RATIO: 0.70,
  GUARD_LIMIT: 34,
  ECHO_CONVERSION: 0.45,
  ECHO_RADIUS: 105,
  REALITY_FRACTURE_MAX_STACKS: 3,
  REALITY_FRACTURE_DURATION: 5,
  REALITY_FRACTURE_DAMAGE: 18,
  REALITY_FRACTURE_CONFUSION_DURATION: 1,
};
// #endregion CONSTANTS

// ═══════════════════════════════════════════
// #region HELPERS
// ═══════════════════════════════════════════
function clearDebuffs(char: CharacterState): void {
  char.isStunned = false; char.stunTimeLeft = 0;
  char.isCharmed = false; char.charmTimeLeft = 0;
  char.isConfused = false; char.confusedTimeLeft = 0;
}

function updateFractureIndicator(target: CharacterState, sourceId: string, mark?: { stacks: number; timeLeft: number }) {
  const statuses = (target.statusIndicators ?? []).filter((effect) => effect.sourceId !== sourceId);
  if (mark) {
    statuses.push({
      sourceId, icon: '◈', label: `균열 ${mark.stacks}/${SKILL_CONSTANTS.REALITY_FRACTURE_MAX_STACKS}`,
      timeLeft: mark.timeLeft, duration: SKILL_CONSTANTS.REALITY_FRACTURE_DURATION, color: '#c084fc',
    });
  }
  target.statusIndicators = statuses;
}
// #endregion HELPERS

// ═══════════════════════════════════════════
// #region CONFIG
// ═══════════════════════════════════════════
export const jiwooConfig: PlayableCharacterConfig = {
  profile: {
    archetype: '반격', secondary: '영역', trigger: 'gauge',
    movement: '피해를 저장하고 허식의 발동 위치에서 방출',
    strength: '열린 반사 예산과 짧은 귀환 반향',
    weakness: '여러 공격으로 예산을 소진시키거나 귀환점 이탈',
  },
  physics: SKILL_CONSTANTS.PHYSICS,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  id: 'jiwoo', name: '지우', maxHp: SKILL_CONSTANTS.MAX_HP, speed: SKILL_CONSTANTS.BASE_SPEED, attackPower: SKILL_CONSTANTS.BASE_ATTACK_POWER, baseAttackRange: SKILL_CONSTANTS.BASE_ATTACK_RANGE,
  skillName: '허식 · 귀환 반향',
  skillDescription: `유효 평타 세 번으로 현실 균열을 일으킵니다. 허식은 ${SKILL_CONSTANTS.VANITY_DURATION}초간 총 ${SKILL_CONSTANTS.GUARD_LIMIT} 피해를 막아 그중 70%를 되돌립니다. 종료 시 발동 위치로 돌아오며 저장한 방어량의 45%를 반경 ${SKILL_CONSTANTS.ECHO_RADIUS}px 안 적에게 교란 피해로 방출합니다.`,
  color: '#b38cff', skillChargeRate: 100 / SKILL_CONSTANTS.COOLDOWN, tier: 'A', role: 'Disabler',
  detailedDescription: '지우는 허식으로 막은 양을 귀환점에 돌려줍니다. 한 번의 허식에는 방어 예산이 있어 여러 번의 공격으로 소진시킬 수 있습니다.',
// #endregion CONFIG

  // ═══════════════════════════════════════════
  // #region SKILL_TRIGGER
  // ═══════════════════════════════════════════
  onSkillTrigger(char: CharacterState, ctx: CharacterBehaviorContext) {
    const js = char as JiwooState;
    js.vanityReturnX = char.x; js.vanityReturnY = char.y;
    js.guardBudget = SKILL_CONSTANTS.GUARD_LIMIT;
    js.echoEnergy = 0;
    char.skillActive = true; char.skillDurationLeft = SKILL_CONSTANTS.VANITY_DURATION;
    clearDebuffs(char);

    ctx.addFloatingText(char.x, char.y - 55, '🪞 허식', char.color, 1.4);
  },
  // #endregion SKILL_TRIGGER

  // ═══════════════════════════════════════════
  // #region UPDATE
  // ═══════════════════════════════════════════
  onUpdate(char: CharacterState, dt: number, ctx: CharacterBehaviorContext) {
    const js = char as JiwooState;
    Object.entries(js.realityFractureStacks ?? {}).forEach(([targetId, mark]) => {
      mark.timeLeft -= dt;
      const target = ctx.characters.find((candidate) => candidate.id === targetId);
      if (target) updateFractureIndicator(target, char.id, mark.timeLeft > 0 ? mark : undefined);
      if (mark.timeLeft <= 0) delete js.realityFractureStacks?.[targetId];
    });
    if (!char.skillActive) return;
    char.skillDurationLeft -= dt;
    if (char.skillDurationLeft > 0) return;

    char.x = js.vanityReturnX ?? char.x; char.y = js.vanityReturnY ?? char.y;
    char.skillActive = false;
    const echo = (js.echoEnergy ?? 0) * SKILL_CONSTANTS.ECHO_CONVERSION;
    js.echoEnergy = 0;
    js.guardBudget = 0;
    if (echo <= 0) return;
    ctx.createExplosion(char.x, char.y, char.color, 16);
    for (const enemy of ctx.characters) {
      if (!isEnemy(char, enemy) || enemy.airborneHeight || Math.hypot(enemy.x - char.x, enemy.y - char.y) > SKILL_CONSTANTS.ECHO_RADIUS) continue;
      ctx.dealDamage(char, enemy, echo, { kind: DAMAGE_SOURCES.echo.kind, fromSkill: true, text: '귀환 반향' });
    }
  },
  // #endregion UPDATE

  // ═══════════════════════════════════════════
  // #region BASIC_ATTACK
  // ═══════════════════════════════════════════
  onBasicAttack(char: CharacterState, target: CharacterState, ctx: CharacterBehaviorContext, didDamage) {
    if (!didDamage || target.isDead || char.isDead) return;
    const js = char as JiwooState;
    const marks = js.realityFractureStacks ??= {};
    const mark = marks[target.id] ?? { stacks: 0, timeLeft: SKILL_CONSTANTS.REALITY_FRACTURE_DURATION };
    mark.stacks += 1;
    mark.timeLeft = SKILL_CONSTANTS.REALITY_FRACTURE_DURATION;

    if (mark.stacks < SKILL_CONSTANTS.REALITY_FRACTURE_MAX_STACKS) {
      marks[target.id] = mark;
      updateFractureIndicator(target, char.id, mark);
      ctx.addFloatingText(target.x, target.y - 48, `◈ 균열 ${mark.stacks}/${SKILL_CONSTANTS.REALITY_FRACTURE_MAX_STACKS}`, char.color, 0.8);
      return;
    }

    delete marks[target.id];
    updateFractureIndicator(target, char.id);
    ctx.dealDamage(char, target, SKILL_CONSTANTS.REALITY_FRACTURE_DAMAGE, { kind: DAMAGE_SOURCES.fracture.kind, text: '◈ 현실 균열' });
    ctx.applyConfusion(char, target, SKILL_CONSTANTS.REALITY_FRACTURE_CONFUSION_DURATION, 0.2);
    ctx.createExplosion(target.x, target.y, char.color, 18);
    ctx.addFloatingText(target.x, target.y - 55, '◈ 현실 균열!', char.color, 1.1);
  },
  // #endregion BASIC_ATTACK

  // ═══════════════════════════════════════════
  // #region DAMAGE
  // ═══════════════════════════════════════════
  onTakeDamage(target: JiwooState, attacker, damage, ctx, event) {
    if (!target.skillActive || target === attacker) return { finalDamage: damage, blocked: false };
    const absorbed = Math.min(damage, target.guardBudget ?? SKILL_CONSTANTS.GUARD_LIMIT);
    target.guardBudget = (target.guardBudget ?? SKILL_CONSTANTS.GUARD_LIMIT) - absorbed;
    if (absorbed > 0 && event.kind !== 'reflection') {
      target.echoEnergy = (target.echoEnergy ?? 0) + absorbed;
      ctx.dealDamage(target, attacker, absorbed * SKILL_CONSTANTS.REFLECT_DAMAGE_RATIO, { kind: DAMAGE_SOURCES.vanity.kind, fromSkill: true, text: '허식 반사' });
      ctx.addFloatingText(attacker.x, attacker.y - attacker.radius, `반사 ${Math.round(absorbed * SKILL_CONSTANTS.REFLECT_DAMAGE_RATIO)}`, target.color);
    }
    const finalDamage = damage - absorbed;
    return { finalDamage, blocked: finalDamage <= 0 };
  },
  onReceiveCrowdControl(target, source, type, duration, ctx) {
    const js = target as JiwooState;
    if (!js.skillActive || (js.guardBudget ?? SKILL_CONSTANTS.GUARD_LIMIT) <= 0) return false;
    if (type === 'stun') ctx.applyStun(target, source, duration, true);
    if (type === 'confusion') ctx.applyConfusion(target, source, duration, 0.2, true);
    if (type === 'charm') ctx.applyCharm(target, source, duration, true);
    ctx.addFloatingText(source.x, source.y - 52, `🪞 ${type.toUpperCase()} 반사!`, target.color, 1);
    return true;
  },
  // #endregion DAMAGE

  // #region DEATH
  onDeath(char: JiwooState, _killer, ctx) {
    for (const target of ctx.characters) {
      if (char.realityFractureStacks?.[target.id]) updateFractureIndicator(target, char.id);
    }
    char.realityFractureStacks = undefined;
  },
  // #endregion DEATH

  // ═══════════════════════════════════════════
  // #region RENDER
  // ═══════════════════════════════════════════
  onPreRender(char: CharacterState, canvasCtx: CanvasRenderingContext2D) {
    if (char.skillActive) canvasCtx.globalAlpha = 0.42;
  },
  onRenderExtra(char: CharacterState, canvasCtx: CanvasRenderingContext2D, currentRadius: number) {
    if (!char.skillActive) return;
    canvasCtx.save();
    canvasCtx.strokeStyle = '#f0d9ff';
    canvasCtx.globalAlpha = 0.72;
    canvasCtx.lineWidth = 2;
    canvasCtx.setLineDash([6, 5]);
    canvasCtx.beginPath();
    canvasCtx.arc(char.x, char.y, currentRadius + 8 + Math.sin(Date.now() / 90) * 4, 0, Math.PI * 2);
    canvasCtx.stroke();
    canvasCtx.setLineDash([]);
    canvasCtx.font = 'bold 12px Orbit';
    canvasCtx.textAlign = 'center';
    canvasCtx.fillStyle = '#f0d9ff';
    canvasCtx.fillText('ILLUSION', char.x, char.y - currentRadius - 16);
    canvasCtx.restore();
  },
  getStatusEffects: (char) => char.skillActive
    ? [{ icon: '🪞', label: '허식', timeLeft: char.skillDurationLeft, duration: SKILL_CONSTANTS.VANITY_DURATION, color: '#f0d9ff' }]
    : [],
  // #endregion RENDER
};
