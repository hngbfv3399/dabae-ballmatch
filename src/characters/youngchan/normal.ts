import type { CharacterState, PlayableCharacterConfig } from '../character.interface';
import { isEnemy } from '../targeting';

import { status, scaleSkillDistance, direction, aim, degrees, clock, distance, findSkillEnemy, isInterrupted, meter, percent, ring, skillHit } from '../combatActions';
import { arc, aura, beam, path, polar, unitProgress, visualPhase } from '../combatVisuals';

// #region TYPES
type Youngchan = CharacterState & { cup?: number; victim?: CharacterState; drinkAt?: number; ticks?: number;
  phase?: 'drink' | 'warning' | 'recover'; spent?: boolean; recoveries?: number; healRemaining?: number;
  healAt?: number; budget?: number };
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 153, attackPower: 13, defense: 0, criticalChance: 0, baseAttackRange: 50, radius: 36, speed: 1.33 },
  chargeSeconds: 7.0,
  physics: { mass: 1.10, rebound: 0.96, recovery: 0.90, maxSpeedRatio: 3.10 },
  damageTakenPercent: { melee: 98, projectile: 100, precision: 102, impact: 98, area: 105, disruption: 100, attrition: 96 },
  cupCap: 30, range: 145, approach: 265, approachTurn: degrees(28), prepareGauge: 75, linkTurn: degrees(80), ticks: 6, tick: 0.5, tickDamage: 4, healShare: 0.5,
  healThreshold: 0.45, healCost: 12, healDuration: 1.5, heal: 9, healCooldown: 8, healCount: 2,
  finalThreshold: 0.15, finalCost: 10, warning: 0.75, radius: 110, flatDamage: 8, perCup: 0.6,
  maxDamage: 45, finalHp: 5, failedRecovery: 0.45,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function endLink(char: Youngchan) {
  char.victim = undefined;
  char.phase = 'recover';
  char.skillDurationLeft = C.failedRecovery;
}
// #endregion

export const youngchanConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'youngchan',
  name: '영찬',
  color: '#b75467',
  role: 'Juggernaut',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '한 모금만 · 마지막 잔돈', kind: 'attrition' }, { label: '한 모금만 · 마지막 잔돈', kind: 'area' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '한 모금만 · 마지막 잔돈',
  detailedDescription: '연결로 빼앗은 실제 체력을 회복과 종이컵 자원에 나눈다.',
  passiveDescription: `흡혈 실제 HP 피해를 즉시 회복과 종이컵(최대 ${C.cupCap})에 반씩 나눈다. HP ${percent(C.healThreshold)}% 이하에서 ${C.healCost}를 써 ${C.healDuration}초에 ${C.heal} 회복, 최대 ${C.healCount}회.`,
  skillDescription: `${C.range}px 연결로 ${C.tick}초마다 피해 ${C.tickDamage}, 최대 ${C.ticks}회. HP ${percent(C.finalThreshold)}% 이하 및 컵 ${C.finalCost} 이상이면 한 번 ${C.warning}초 예고 후 ${C.radius}px 폭발 피해 ${C.flatDamage} + 컵 × ${C.perCup}, 총 원시 예산 ${C.maxDamage}. 폭발 직후 HP를 최대 ${C.finalHp}로 남긴다. 연결은 거리 이탈·기절·구속·사망으로 해제된다.`,
  profile: {
    archetype: '지속', secondary: '성장', trigger: 'gauge-in-range',
    movement: '연결로 빼앗은 실제 체력을 회복과 종이컵 자원에 나눈다.', strength: '연결을 유지할 수 있는 중장기 근접전', weakness: '연결이 끊기거나 빈사 예고를 넘기지 못하는 집중 공격',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Youngchan, ctx) { return !!findSkillEnemy(char, ctx, C.range); },
  onSkillTrigger(char: Youngchan, ctx) {
    char.victim = findSkillEnemy(char, ctx, C.range);
    char.phase = 'drink';
    char.drinkAt = clock(ctx) + C.tick;
    char.ticks = 0;
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Youngchan, dt, ctx) {
    const now = clock(ctx);
    if (!char.spent && char.hp <= char.maxHp * C.finalThreshold && (char.cup ?? 0) >= C.finalCost) {
      char.spent = true;
      char.victim = undefined;
      char.phase = 'warning';
      char.budget = C.flatDamage + (char.cup ?? 0) * C.perCup;
      char.cup = char.healRemaining = 0;
      char.skillDurationLeft = C.warning;
      char.skillActive = true;
      ctx.recordSkillActivation?.(char);
    }
    if (char.phase === 'warning') {
      char.skillDurationLeft -= dt;
      if (char.skillDurationLeft > 0) return;
      let budget: number = C.maxDamage;
      const targets = ctx.characters.filter((target) => isEnemy(char, target) && distance(char, target) <= scaleSkillDistance(char, C.radius))
        .sort((a, b) => distance(char, a) - distance(char, b) || a.id.localeCompare(b.id));
      for (const target of targets) {
        const damage = Math.min(char.budget ?? 0, budget);
        if (damage <= 0) break;
        budget -= damage;
        skillHit(ctx, char, target, damage, 'area');
      }
      char.hp = Math.min(char.hp, C.finalHp);
      ctx.createExplosion(char.x, char.y, char.color, 25);
      endLink(char);
      return;
    }
    if (char.hp <= char.maxHp * C.healThreshold && (char.cup ?? 0) >= C.healCost &&
        (char.recoveries ?? 0) < C.healCount && !char.healRemaining && now >= (char.healAt ?? 0)) {
      char.cup! -= C.healCost;
      char.recoveries = (char.recoveries ?? 0) + 1;
      char.healRemaining = C.healDuration;
      char.healAt = now + C.healCooldown;
    }
    if (char.healRemaining) {
      const period = Math.min(char.healRemaining, dt);
      char.hp = Math.min(char.maxHp, char.hp + C.heal * period / C.healDuration);
      char.healRemaining = Math.max(0, char.healRemaining - dt);
    }
    if (char.phase === 'recover') {
      char.skillDurationLeft -= dt;
      if (char.skillDurationLeft <= 0) { char.phase = undefined; char.skillActive = false; }
      return;
    }
    if (char.phase !== 'drink') return;
    const victim = char.victim;
    if (!victim || !isEnemy(char, victim) || isInterrupted(char) ||
        distance(char, victim) > scaleSkillDistance(char, C.range)) { endLink(char); return; }
    aim(char, victim, C.linkTurn * dt);
    if (now + 1e-9 < (char.drinkAt ?? 0)) return;
    const damage = skillHit(ctx, char, victim, C.tickDamage, 'attrition');
    if (damage > 0 && !char.isDead) {
      char.hp = Math.min(char.maxHp, char.hp + damage * C.healShare);
      char.cup = Math.min(C.cupCap, (char.cup ?? 0) + damage * (1 - C.healShare));
    }
    char.ticks = (char.ticks ?? 0) + 1;
    char.drinkAt! += C.tick;
    if (char.ticks >= C.ticks || victim.isDead) endLink(char);
  },
  // #endregion

  // #region COLLISION
  onWallCollision(char: Youngchan, ctx) {
    if (char.skillActive || char.skillGauge < C.prepareGauge || isInterrupted(char)) return;
    const target = findSkillEnemy(char, ctx, C.approach);
    if (target) aim(char, target, C.approachTurn);
  },
  // #endregion

  // #region DEATH
  onDeath(char: Youngchan) {
    char.phase = char.victim = undefined;
    char.cup = char.healRemaining = 0;
  },
  // #endregion

  // #region RENDER
  onRenderExtra(char: Youngchan, canvas, radius, frame) {
    const blastRadius = scaleSkillDistance(char, C.radius);
    const fill = unitProgress((char.cup ?? 0) / C.cupCap);
    meter(canvas, char, char.cup ?? 0, C.cupCap, '종이컵');
    if (fill > 0 || char.healRemaining) {
      const cup = { x: char.x + radius * 0.84, y: char.y - radius * 0.85 };
      path(canvas, [{ x: cup.x - 7, y: cup.y - 7 }, { x: cup.x - 4, y: cup.y + 7 },
        { x: cup.x + 4, y: cup.y + 7 }, { x: cup.x + 7, y: cup.y - 7 }], '#ffd9bf', 1.8);
      path(canvas, [{ x: cup.x, y: cup.y + 4 }, { x: cup.x, y: cup.y + 4 - fill * 11 }], '#f48b98', 5);
      if (char.healRemaining) aura(canvas, char, radius * 1.45, '#f9bcb5', 0.46);
    }
    if (char.phase === 'warning') {
      ring(canvas, char, blastRadius, '#ffac92', true);
      aura(canvas, char, blastRadius, '#f76b76', 0.36);
      arc(canvas, char, blastRadius, -Math.PI / 2, Math.PI * 2 * (1 - char.skillDurationLeft / C.warning), '#ffe0b9', 3);
    }
    if (char.victim && !char.victim.isDead) {
      beam(canvas, char.victim, char, '#f58a9c', 3.6, visualPhase(frame, 9), 4);
      const intake = polar(char, direction(char, char.victim), radius);
      aura(canvas, intake, 13, '#ffd4d2', 0.50);
    }
  },
  getStatusEffects(char: Youngchan) {
    const effects = char.healRemaining
      ? [status(char, '체력 회복', char.healRemaining, C.healDuration, 'buff')] : [];
    if (char.phase === 'drink') effects.push(status(char, '흡혈 연결', 0, 0, 'buff'));
    if (char.phase === 'warning') effects.push(status(char, '마지막 잔돈 예고', char.skillDurationLeft, C.warning));
    if (char.phase === 'recover') effects.push(status(char, '재정비', char.skillDurationLeft, C.failedRecovery));
    return effects;
  },
  getStatusEffectsOnTarget(source: Youngchan, target) {
    return source.phase === 'drink' && source.victim === target
      ? [status(source, '흡혈 연결', 0, 0, 'debuff')] : [];
  },
  // #endregion
};
