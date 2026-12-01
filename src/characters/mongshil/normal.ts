import type { DamageSource } from '../damageMatchups';
import type { CharacterBehaviorContext, PlayableCharacterConfig, CharacterState } from '../character.interface';
import { isEnemy } from '../targeting';
import { getBasicAttackStats, rollBasicAttack } from '../../maingame/battleItems';

// ═══════════════════════════════════════════
// #region TYPES
// ═══════════════════════════════════════════
interface MagicResidue {
  x: number;
  y: number;
  timeLeft: number;
  affectedIds: string[];
}

interface ToxicBottle {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  hasLanded: boolean;
}

interface ScissorSwing {
  x: number;
  y: number;
  angle: number;
  radius: number;
  critical: boolean;
  timeLeft: number;
}

interface MongshilState extends CharacterState {
  magicResidues?: MagicResidue[];
  toxicBottles?: ToxicBottle[];
  cuttingStacks?: number;
  cuttingTimeLeft?: number;
  snip?: ScissorSwing;
}
// #endregion TYPES

// ═══════════════════════════════════════════
// #region CONSTANTS
// ═══════════════════════════════════════════
const DAMAGE_SOURCES = {
  basicSnip: { label: '기본 공격 · 가위질', kind: 'melee' },
  toxicResidue: { label: '독성 잔향', kind: 'attrition' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  DAMAGE_TAKEN_PERCENT: { melee: 95, projectile: 105, precision: 110, impact: 105, area: 105, disruption: 100, attrition: 85 },
  COOLDOWN: 6,
  BASE_RADIUS: 35,
  ATTACK_RANGE: 50,
  MAX_CUTTING_STACKS: 4,
  CUTTING_STACK_SECONDS: 4,
  ATTACK_INTERVAL_REDUCTION_PER_STACK: 0.1,
  SNIP_EFFECT_SECONDS: 0.22,
  SNIP_HALF_ANGLE: Math.PI / 4,
  CRIT_CHANCE: 0.10,
  CRIT_MULTIPLIER: 1.5,
  RESIDUE_COUNT: 3,
  RESIDUE_LIFETIME: 5,
  RESIDUE_RADIUS: 82,
  RESIDUE_ENEMY_DAMAGE: 10,
  RESIDUE_ALLY_HEAL: 8,
  RESIDUE_SPREAD: 52,
  PROJECTILE_SPEED: 13,
  PROJECTILE_HIT_DISTANCE: 10,
};
// #endregion CONSTANTS

// ═══════════════════════════════════════════
// #region HELPERS
// ═══════════════════════════════════════════
function isAlly(first: CharacterState, second: CharacterState): boolean {
  return first.teamId !== undefined && second.teamId !== undefined && first.teamId === second.teamId;
}

function snipRange(char: CharacterState): number {
  return char.baseAttackRange + char.radius - SKILL_CONSTANTS.BASE_RADIUS;
}

function touchesSnip(swing: ScissorSwing, target: CharacterState): boolean {
  const dx = target.x - swing.x;
  const dy = target.y - swing.y;
  if (Math.hypot(dx, dy) > swing.radius + target.radius) return false;

  const relativeAngle = Math.atan2(dy, dx) - swing.angle;
  const offset = Math.atan2(Math.sin(relativeAngle), Math.cos(relativeAngle));
  if (Math.abs(offset) <= SKILL_CONSTANTS.SNIP_HALF_ANGLE) return true;

  // The target's edge can still touch either side of the fan when its center lies outside.
  const edge = swing.angle + Math.sign(offset) * SKILL_CONSTANTS.SNIP_HALF_ANGLE;
  const edgeX = Math.cos(edge);
  const edgeY = Math.sin(edge);
  const projection = Math.max(0, Math.min(swing.radius, dx * edgeX + dy * edgeY));
  return Math.hypot(dx - projection * edgeX, dy - projection * edgeY) <= target.radius;
}
// #endregion HELPERS

// ═══════════════════════════════════════════
// #region CONFIG
// ═══════════════════════════════════════════
export const mongshilConfig: PlayableCharacterConfig = {
  id: 'mongshil',
  profile: {
    archetype: '지속', secondary: '제어', trigger: 'gauge',
    movement: '벽 반사 · 전방 부채꼴 베기',
    strength: '적중으로 공격 간격 단축, 독성 잔상과 아군 회복',
    weakness: '사거리 밖 저격과 연속 적중이 끊기는 상황',
  },
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '몽실',
  radius: SKILL_CONSTANTS.BASE_RADIUS,
  maxHp: 145,
  speed: 1.35,
  attackPower: 13,
  criticalChance: SKILL_CONSTANTS.CRIT_CHANCE,
  criticalMultiplier: SKILL_CONSTANTS.CRIT_MULTIPLIER,
  baseAttackRange: SKILL_CONSTANTS.ATTACK_RANGE,
  skillName: '독성 잔향',
  skillDescription: `${SKILL_CONSTANTS.COOLDOWN}초마다 가장 가까운 적의 위치로 독성 물질을 투척합니다. 착탄 지점에는 ${SKILL_CONSTANTS.RESIDUE_LIFETIME}초간 독성 잔상 ${SKILL_CONSTANTS.RESIDUE_COUNT}개가 남습니다. 적은 잔상당 ${SKILL_CONSTANTS.RESIDUE_ENEMY_DAMAGE} 피해를 받고, 아군은 ${SKILL_CONSTANTS.RESIDUE_ALLY_HEAL} 회복합니다. 가위질 기본 공격 적중 시 ${SKILL_CONSTANTS.CUTTING_STACK_SECONDS}초 동안 최대 ${SKILL_CONSTANTS.MAX_CUTTING_STACKS}중첩이 쌓이며, 중첩당 기본 공격 간격이 ${SKILL_CONSTANTS.ATTACK_INTERVAL_REDUCTION_PER_STACK * 100}% 짧아집니다.`,
  color: '#FEE500',
  skillChargeRate: 100 / SKILL_CONSTANTS.COOLDOWN,
  tier: 'B',
  role: 'Specialist',
  detailedDescription: `전방 ${SKILL_CONSTANTS.SNIP_HALF_ANGLE * 360 / Math.PI}도 부채꼴에 닿은 적을 가위로 베며, ${SKILL_CONSTANTS.CRIT_CHANCE * 100}% 확률로 ${SKILL_CONSTANTS.CRIT_MULTIPLIER}배의 치명타 피해를 줍니다. 팀전에서는 독성 잔상으로 아군을 회복시킬 수 있습니다.`,
// #endregion CONFIG

  // ═══════════════════════════════════════════
  // #region SKILL_TRIGGER
  // ═══════════════════════════════════════════
  onSkillTrigger(char: CharacterState, ctx: CharacterBehaviorContext) {
    const ms = char as MongshilState;
    ms.magicResidues ??= [];
    ms.toxicBottles ??= [];
    char.skillActive = false;
    const target = ctx.characters
      .filter((candidate) => !candidate.isDead && candidate.id !== char.id && !isAlly(char, candidate))
      .sort((first, second) => Math.hypot(first.x - char.x, first.y - char.y) - Math.hypot(second.x - char.x, second.y - char.y))[0];
    if (!target) return;
    ms.toxicBottles.push({ x: char.x, y: char.y, targetX: target.x, targetY: target.y, hasLanded: false });
    ctx.addFloatingText(char.x, char.y - 55, '🧪 독성 물질 투척!', char.color, 1.4);
    ctx.logMessage?.(`🧪 [독성 투척] 몽실이 ${target.name} 방향으로 독성 물질을 던졌습니다.`, 'skill');
  },
  // #endregion SKILL_TRIGGER

  // ═══════════════════════════════════════════
  // #region UPDATE
  // ═══════════════════════════════════════════
  onUpdate(char: CharacterState, dt: number, ctx: CharacterBehaviorContext) {
    const ms = char as MongshilState;
    ms.magicResidues ??= [];
    ms.toxicBottles ??= [];

    ms.toxicBottles.forEach((bottle) => {
      if (bottle.hasLanded) return;
      const dx = bottle.targetX - bottle.x;
      const dy = bottle.targetY - bottle.y;
      const distance = Math.hypot(dx, dy);
      if (distance > SKILL_CONSTANTS.PROJECTILE_HIT_DISTANCE) {
        bottle.x += (dx / distance) * SKILL_CONSTANTS.PROJECTILE_SPEED * dt * 60;
        bottle.y += (dy / distance) * SKILL_CONSTANTS.PROJECTILE_SPEED * dt * 60;
        return;
      }
      for (let index = 0; index < SKILL_CONSTANTS.RESIDUE_COUNT; index++) {
        const angle = (index / SKILL_CONSTANTS.RESIDUE_COUNT) * Math.PI * 2;
        ms.magicResidues!.push({
          x: bottle.targetX + Math.cos(angle) * SKILL_CONSTANTS.RESIDUE_SPREAD,
          y: bottle.targetY + Math.sin(angle) * SKILL_CONSTANTS.RESIDUE_SPREAD,
          timeLeft: SKILL_CONSTANTS.RESIDUE_LIFETIME,
          affectedIds: [],
        });
      }
      bottle.hasLanded = true;
      ctx.createExplosion(bottle.x, bottle.y, char.color, SKILL_CONSTANTS.RESIDUE_COUNT * 4);
    });
    ms.toxicBottles = ms.toxicBottles.filter((bottle) => !bottle.hasLanded);

    ms.cuttingTimeLeft = Math.max(0, (ms.cuttingTimeLeft ?? 0) - dt);
    if (ms.cuttingTimeLeft <= 0) ms.cuttingStacks = 0;
    if (ms.snip) {
      ms.snip.timeLeft -= dt;
      if (ms.snip.timeLeft <= 0) ms.snip = undefined;
    }

    ms.magicResidues.forEach((residue) => {
      residue.timeLeft -= dt;
      ctx.characters.forEach((target) => {
        if (target.isDead || target.id === char.id || residue.affectedIds.includes(target.id)) return;
        if (Math.hypot(target.x - residue.x, target.y - residue.y) > SKILL_CONSTANTS.RESIDUE_RADIUS) return;
        residue.affectedIds.push(target.id);
        if (isAlly(char, target)) {
          target.hp = Math.min(target.maxHp, target.hp + SKILL_CONSTANTS.RESIDUE_ALLY_HEAL);
          ctx.addFloatingText(target.x, target.y - 35, `+${SKILL_CONSTANTS.RESIDUE_ALLY_HEAL} 독성 케어`, '#39ff14', 1);
        } else {
          ctx.dealDamage(char, target, SKILL_CONSTANTS.RESIDUE_ENEMY_DAMAGE, { kind: DAMAGE_SOURCES.toxicResidue.kind, fromSkill: true, text: '🧪 독성 잔향' });
        }
      });
    });
    ms.magicResidues = ms.magicResidues.filter((residue) => residue.timeLeft > 0);
  },
  // #endregion UPDATE

  // ═══════════════════════════════════════════
  // #region BASIC_ATTACK
  // ═══════════════════════════════════════════
  getBasicAttackRange: snipRange,
  replaceBasicAttack(char: MongshilState, target, ctx) {
    const { critical, damage } = rollBasicAttack(getBasicAttackStats(char));
    const snip = {
      x: char.x, y: char.y,
      angle: Math.atan2(target.y - char.y, target.x - char.x),
      radius: snipRange(char), critical, timeLeft: SKILL_CONSTANTS.SNIP_EFFECT_SECONDS,
    };
    char.snip = snip;
    const hitLabel = critical ? '✂️ 가위질 치명타' : '✂️ 가위질';
    const targets = ctx.characters.filter((enemy) => isEnemy(char, enemy) && !enemy.airborneHeight &&
      enemy.isTargetable?.(enemy) !== false && touchesSnip(snip, enemy));
    let didDamage = false;
    for (const enemy of targets) {
      if (char.isDead) break;
      if (ctx.dealDamage(char, enemy, damage, { kind: DAMAGE_SOURCES.basicSnip.kind, text: hitLabel })) didDamage = true;
    }
    if (!didDamage || char.isDead) return;

    char.cuttingStacks = Math.min(SKILL_CONSTANTS.MAX_CUTTING_STACKS, (char.cuttingStacks ?? 0) + 1);
    char.cuttingTimeLeft = SKILL_CONSTANTS.CUTTING_STACK_SECONDS;
    char.baseAttackCooldown *= 1 - char.cuttingStacks * SKILL_CONSTANTS.ATTACK_INTERVAL_REDUCTION_PER_STACK;
  },
  // #endregion BASIC_ATTACK

  // #region DEATH
  onDeath(char: MongshilState) {
    char.cuttingStacks = 0;
    char.cuttingTimeLeft = 0;
    char.snip = undefined;
  },
  // #endregion DEATH

  // ═══════════════════════════════════════════
  // #region RENDER
  // ═══════════════════════════════════════════
  onRenderExtra(char: MongshilState, canvasCtx: CanvasRenderingContext2D) {
    const residues = char.magicResidues ?? [];
    const bottles = char.toxicBottles ?? [];
    if (char.snip) {
      const { x, y, radius, angle, timeLeft, critical } = char.snip;
      const progress = 1 - timeLeft / SKILL_CONSTANTS.SNIP_EFFECT_SECONDS;
      const opening = (1 - progress) * 0.55;
      canvasCtx.save();
      canvasCtx.translate(x, y);
      canvasCtx.rotate(angle);
      canvasCtx.globalAlpha = 1 - progress;
      canvasCtx.beginPath();
      canvasCtx.moveTo(0, 0);
      canvasCtx.arc(0, 0, radius, -SKILL_CONSTANTS.SNIP_HALF_ANGLE, SKILL_CONSTANTS.SNIP_HALF_ANGLE);
      canvasCtx.closePath();
      canvasCtx.fillStyle = critical ? 'rgba(255, 154, 88, 0.42)' : 'rgba(255, 231, 102, 0.25)';
      canvasCtx.fill();
      canvasCtx.strokeStyle = critical ? '#ffb467' : '#fff3a0';
      canvasCtx.stroke();
      canvasCtx.lineWidth = 3;
      canvasCtx.lineCap = 'round';
      for (const side of [-1, 1]) {
        canvasCtx.beginPath();
        canvasCtx.moveTo(char.radius * 0.48, 0);
        canvasCtx.quadraticCurveTo(radius * 0.6, side * 8, radius * 0.95, side * opening * char.radius);
        canvasCtx.stroke();
      }
      canvasCtx.restore();
    }
    canvasCtx.save();
    residues.forEach((residue) => {
      const progress = Math.max(0, residue.timeLeft / SKILL_CONSTANTS.RESIDUE_LIFETIME);
      canvasCtx.globalAlpha = progress * 0.45;
      canvasCtx.fillStyle = char.color;
      canvasCtx.beginPath();
      canvasCtx.arc(residue.x, residue.y, SKILL_CONSTANTS.RESIDUE_RADIUS, 0, Math.PI * 2);
      canvasCtx.fill();
      canvasCtx.globalAlpha = 0.9;
      canvasCtx.strokeStyle = '#fff3a0'; canvasCtx.lineWidth = 3;
      canvasCtx.beginPath(); canvasCtx.arc(residue.x, residue.y, SKILL_CONSTANTS.RESIDUE_RADIUS, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress); canvasCtx.stroke();
      canvasCtx.fillStyle = '#fff'; canvasCtx.font = 'bold 10px Orbit'; canvasCtx.textAlign = 'center'; canvasCtx.fillText(`🧪 ${residue.timeLeft.toFixed(1)}s`, residue.x, residue.y + 4);
    });
    canvasCtx.globalAlpha = 1;
    canvasCtx.fillStyle = char.color;
    bottles.forEach((bottle) => {
      canvasCtx.strokeStyle = 'rgba(254,229,0,0.72)'; canvasCtx.lineWidth = 2; canvasCtx.setLineDash([6, 5]); canvasCtx.beginPath(); canvasCtx.moveTo(bottle.x, bottle.y); canvasCtx.lineTo(bottle.targetX, bottle.targetY); canvasCtx.stroke(); canvasCtx.setLineDash([]);
      canvasCtx.strokeStyle = '#fff3a0'; canvasCtx.lineWidth = 2; canvasCtx.beginPath(); canvasCtx.arc(bottle.targetX, bottle.targetY, SKILL_CONSTANTS.RESIDUE_RADIUS, 0, Math.PI * 2); canvasCtx.stroke();
      canvasCtx.beginPath();
      canvasCtx.arc(bottle.x, bottle.y, 8, 0, Math.PI * 2);
      canvasCtx.fill();
    });
    canvasCtx.restore();
  },
  getStatusEffects(char: MongshilState) {
    return char.cuttingStacks && char.cuttingTimeLeft ? [{
      icon: '✂️', label: `가위질 ×${char.cuttingStacks}`, color: char.color,
      timeLeft: char.cuttingTimeLeft, duration: SKILL_CONSTANTS.CUTTING_STACK_SECONDS,
    }] : [];
  },
  // #endregion RENDER
};
