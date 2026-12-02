import type { CharacterState, PlayableCharacterConfig } from '../character.interface';
import { isEnemy } from '../targeting';

import { clock, direction, distance, findEnemy, isOrdinary, meter, percent, point, ring, skillHit, type Point } from '../combatActions';

// #region TYPES
type Chanhwi = CharacterState & {
  pressure?: number; hurtAt?: number; spent?: number; releasedAt?: Point; phase?: 'warn' | 'exposed';
};
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 155, attackPower: 14, defense: 1, criticalChance: 0, baseAttackRange: 46, radius: 40, speed: 1.12 },
  chargeSeconds: 7.5,
  physics: { mass: 1.50, rebound: 0.85, recovery: 0.60, maxSpeedRatio: 2.60 },
  damageTakenPercent: { melee: 96, projectile: 103, precision: 106, impact: 94, area: 100, disruption: 100, attrition: 100 },
  cap: 100, impactMin: 8, impactMax: 15, pressurePerSpeed: 1,
  hurtGain: 0.4, hurtInterval: 0.25, minimum: 27, warning: 0.55, warningSpeed: 0.5,
  minRadius: 112, maxRadius: 155, coreRatio: 0.6, baseDamage: 17, pressureDamage: 0.17,
  waveDisplay: 0.26, edgeDamage: 0.6, knockback: 5, exposed: 1.5, vulnerability: 0.1,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function gain(char: Chanhwi, amount: number) { char.pressure = Math.min(C.cap, (char.pressure ?? 0) + amount); }
function radius(char: Chanhwi) {
  const progress = Math.max(0, (char.spent ?? 0) - C.minimum) / (C.cap - C.minimum);
  return C.minRadius + progress * (C.maxRadius - C.minRadius);
}
// #endregion

export const chanhwiConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'chanhwi',
  name: '찬휘',
  color: '#8a2be2',
  role: 'Guardian',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '신라천정 — 압력 방출', kind: 'area' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '신라천정 — 압력 방출',
  detailedDescription: '접근 충격과 HP 피해를 척력 방출의 압력으로 바꾼다.',
  passiveDescription: `적 충돌로 압력 ${C.impactMin}~${C.impactMax}, 일반 HP 피해의 ${percent(C.hurtGain)}%만큼 추가한다. 최대 ${C.cap}.`,
  skillDescription: `압력 ${C.minimum}부터 ${C.warning}초간 예고한다. 반경 ${C.minRadius}~${C.maxRadius}px 충격파 중심 피해 ${C.baseDamage} + 압력 × ${C.pressureDamage}, 외곽 ${percent(C.edgeDamage)}%. 방출 후 ${C.exposed}초 받는 일반 피해 +${percent(C.vulnerability)}%.`,
  profile: {
    archetype: '반격', secondary: '중량', trigger: 'gauge-in-range',
    movement: '접근 충격과 HP 피해를 척력 방출의 압력으로 바꾼다.', strength: '근거리 돌진과 충돌을 자주 만드는 상대', weakness: '충격파 바깥에서 거리를 두는 저격과 투척',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Chanhwi, ctx) { return (char.pressure ?? 0) >= C.minimum && !!findEnemy(char, ctx, C.maxRadius); },
  onSkillTrigger(char: Chanhwi) {
    char.spent = char.pressure;
    char.pressure = 0;
    char.phase = 'warn';
    char.skillDurationLeft = C.warning;
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Chanhwi, dt, ctx) {
    if (!char.phase) return;
    char.skillDurationLeft -= dt;
    if (char.skillDurationLeft > 0) return;
    if (char.phase === 'exposed') { char.phase = undefined; char.skillActive = false; return; }
    const range = radius(char);
    const damage = C.baseDamage + (char.spent ?? 0) * C.pressureDamage;
    for (const target of ctx.characters) {
      if (!isEnemy(char, target)) continue;
      const separation = distance(char, target);
      if (separation > range) continue;
      if (skillHit(ctx, char, target, damage * (separation <= range * C.coreRatio ? 1 : C.edgeDamage), 'area') > 0) {
        const angle = direction(char, target);
        target.vx += Math.cos(angle) * C.knockback;
        target.vy += Math.sin(angle) * C.knockback;
      }
    }
    char.releasedAt = point(char);
    char.phase = 'exposed';
    char.skillDurationLeft = C.exposed;
    ctx.createExplosion(char.x, char.y, char.color, 24);
  },
  getMovementMultiplier(source: Chanhwi, target) {
    return source === target && source.phase === 'warn' ? C.warningSpeed : 1;
  },
  // #endregion

  // #region COLLISION
  onBodyImpact(char: Chanhwi, _target, impact) {
    gain(char, Math.min(C.impactMax, C.impactMin + impact.closingSpeed * C.pressurePerSpeed));
  },
  // #endregion

  // #region DAMAGE
  onHealthDamage(char: Chanhwi, ctx, attacker, damage, event) {
    if (attacker === char || !isOrdinary(event.kind) || clock(ctx) < (char.hurtAt ?? 0)) return;
    gain(char, damage * C.hurtGain);
    char.hurtAt = clock(ctx) + C.hurtInterval;
  },
  onTakeDamage(char: Chanhwi, source, damage, _ctx, event) {
    return { finalDamage: damage * (source !== char && char.phase === 'exposed' && isOrdinary(event.kind) ? 1 + C.vulnerability : 1), blocked: false };
  },
  // #endregion

  // #region DEATH
  onDeath(char: Chanhwi) { char.phase = char.releasedAt = undefined; char.pressure = char.hurtAt = 0; },
  // #endregion

  // #region RENDER

  onRenderExtra(char: Chanhwi, canvas) {
    meter(canvas, char, char.pressure ?? 0, C.cap, '압력');
    if (char.phase === 'warn') ring(canvas, char, radius(char), char.color, true);
    if (char.phase === 'exposed' && char.releasedAt) {
      const elapsed = C.exposed - char.skillDurationLeft;
      if (elapsed < C.waveDisplay) {
        canvas.save();
        canvas.globalAlpha *= 1 - elapsed / C.waveDisplay;
        ring(canvas, char.releasedAt, radius(char), char.color);
        canvas.restore();
      }
    }
  },
  // #endregion
};
