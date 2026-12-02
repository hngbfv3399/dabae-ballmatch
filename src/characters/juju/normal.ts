import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';
import { isEnemy } from '../targeting';
import { predictBounce } from '../kinetics';

import { aim, clock, CRUISE_SPEED, degrees, direction, distance, findEnemy, insideArena, isInterrupted, isOrdinary, label, percent, ring, safePosition, setHeading, skillHit, type Point } from '../combatActions';

// #region TYPES
type GravityWell = Point & { started: number; next: Record<string, number>; damage: Record<string, number> };
type Juju = CharacterState & { well?: GravityWell; phase?: 'pull' | 'orbit' | 'collapse'; transferred?: boolean };
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 143, attackPower: 13, defense: 0, criticalChance: 0, baseAttackRange: 42, radius: 36, speed: 1.20 },
  chargeSeconds: 9.0,
  physics: { mass: 1.15, rebound: 0.94, recovery: 0.85, maxSpeedRatio: 2.90 },
  damageTakenPercent: { melee: 100, projectile: 104, precision: 105, impact: 95, area: 100, disruption: 98, attrition: 100 },
  targetRange: 260, predict: 0.28, radius: 155, inward: 1.5, orbit: 1.5, warning: 0.5,
  collapseRadius: 95, collapseDamage: 20, tick: 0.5, tickDamage: 2, targetCap: 30,
  pullAccel: 8, inwardTurn: degrees(85), orbitTurn: degrees(135), speedCap: 1.45,
  hpThreshold: 0.3, escapeDistance: 90, damageReduction: 0.5,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function hit(char: Juju, target: CharacterState, raw: number, kind: 'area' | 'attrition',
  well: GravityWell, ctx: CharacterBehaviorContext) {
  const spent = well.damage[target.id] ?? 0;
  const amount = Math.min(raw, C.targetCap - spent);
  if (amount > 0) {
    well.damage[target.id] = spent + amount;
    skillHit(ctx, char, target, amount, kind);
  }
}
// #endregion

export const jujuConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'juju',
  name: '주주',
  color: '#00bfff',
  role: 'Disabler',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '이벤트 호라이즌', kind: 'area' }, { label: '이벤트 호라이즌', kind: 'attrition' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '이벤트 호라이즌',
  detailedDescription: '인력으로 끌어들인 적을 공전시키고 중심에서 장을 붕괴시킨다.',
  passiveDescription: `HP ${percent(C.hpThreshold)}% 이하에서 생존 가능한 일반 피해를 받으면 1회 ${percent(C.damageReduction)}% 감면과 최대 ${C.escapeDistance}px 전이.`,
  skillDescription: `중력장 ${C.inward}초 인력 → ${C.orbit}초 공전 → ${C.warning}초 붕괴 예고. 체류 ${C.tick}초당 피해 ${C.tickDamage}, 붕괴 반경 ${C.collapseRadius}px 피해 ${C.collapseDamage}, 대상당 상한 ${C.targetCap}. 공중과 구속은 이동 제어 제외.`,
  profile: {
    archetype: '영역', secondary: '제어', trigger: 'gauge-in-range',
    movement: '인력으로 끌어들인 적을 공전시키고 중심에서 장을 붕괴시킨다.', strength: '고정 방향으로 들어오는 돌진과 검격', weakness: '중력장 밖의 원거리 압박',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Juju, ctx) { return !!findEnemy(char, ctx, C.targetRange); },
  onSkillTrigger(char: Juju, ctx) {
    const target = findEnemy(char, ctx, C.targetRange);
    char.well = { ...predictBounce(target ?? char, C.predict, ctx), started: clock(ctx), next: {}, damage: {} };
    char.phase = 'pull';
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Juju, dt, ctx) {
    const well = char.well;
    if (!well) return;
    const now = clock(ctx);
    const elapsed = now - well.started;
    char.phase = elapsed < C.inward ? 'pull' : elapsed < C.inward + C.orbit ? 'orbit' : 'collapse';
    const ends = elapsed >= C.inward + C.orbit + C.warning;
    for (const target of ctx.characters) {
      if (!isEnemy(char, target)) continue;
      const separation = distance(well, target);
      if (ends && separation <= C.collapseRadius) hit(char, target, C.collapseDamage, 'area', well, ctx);
      if (ends || separation > C.radius) { delete well.next[target.id]; continue; }
      if (!target.airborneHeight && !isInterrupted(target)) {
        const heading = direction(target, well);
        if (char.phase === 'pull') {
          aim(target, well, C.inwardTurn * dt);
          target.vx += Math.cos(heading) * C.pullAccel * dt;
          target.vy += Math.sin(heading) * C.pullAccel * dt;
          const cap = CRUISE_SPEED * target.speed * C.speedCap;
          if (Math.hypot(target.vx, target.vy) > cap) setHeading(target, Math.atan2(target.vy, target.vx), cap);
        } else if (char.phase === 'orbit') {
          aim(target, { x: target.x - Math.sin(heading), y: target.y + Math.cos(heading) }, C.orbitTurn * dt);
        }
      }
      if (now >= (well.next[target.id] ??= now + C.tick)) {
        hit(char, target, C.tickDamage, 'attrition', well, ctx);
        well.next[target.id] += C.tick;
      }
    }
    if (ends) {
      ctx.createExplosion(well.x, well.y, char.color, 24);
      char.well = char.phase = undefined;
      char.skillActive = false;
    }
  },
  // #endregion

  // #region DAMAGE
  onTakeDamage(char: Juju, attacker, damage, ctx, event) {
    if (attacker === char || char.transferred || !isOrdinary(event.kind) || damage >= char.hp || char.hp > char.maxHp * C.hpThreshold) {
      return { finalDamage: damage, blocked: false };
    }
    const outward = direction(attacker, char);
    for (const turn of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
      const angle = outward + turn;
      const p = insideArena({ x: char.x + Math.cos(angle) * C.escapeDistance, y: char.y + Math.sin(angle) * C.escapeDistance }, char.radius, ctx);
      if (distance(p, char) <= char.radius || !safePosition(char, p, ctx)) continue;
      ctx.createExplosion(char.x, char.y, char.color, 12);
      Object.assign(char, p);
      char.previousX = char.x; char.previousY = char.y;
      char.transferred = true;
      break;
    }
    return { finalDamage: damage * (char.transferred ? 1 - C.damageReduction : 1), blocked: false };
  },
  // #endregion

  // #region DEATH
  onDeath(char: Juju) { char.well = char.phase = undefined; },
  // #endregion

  // #region RENDER

  onRenderBackground(char: Juju, canvas) {
    if (!char.well || !char.phase) return;
    ring(canvas, char.well, char.phase === 'collapse' ? C.collapseRadius : C.radius,
      { pull: '#38bdf8', orbit: '#a78bfa', collapse: '#fb7185' }[char.phase], char.phase === 'collapse');
    label(canvas, char.well, { pull: '인력', orbit: '공전', collapse: '붕괴' }[char.phase], char.color);
  },
  // #endregion
};
