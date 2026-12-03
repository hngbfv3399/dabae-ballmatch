import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';
import { isEnemy } from '../targeting';
import { predictBounce } from '../kinetics';

import { status, scaleSkillDistance, clock, CRUISE_SPEED, direction, distance, findSkillEnemy, insideArena, isInterrupted, isOrdinary, label, percent, safePosition, skillHit, type Point } from '../combatActions';
import { arc, arcs, aura, diamond, disc, path, polar, unitProgress, visualPhase } from '../combatVisuals';

// #region TYPES
type GravityWell = Point & { fieldRadius?: number; burstRadius?: number; started: number; next: Record<string, number>; damage: Record<string, number> };
type Juju = CharacterState & { well?: GravityWell; phase?: 'pull' | 'orbit' | 'collapse'; transferred?: boolean; burst?: Point & { until: number; radius: number };
  transferFlash?: { from: Point; to: Point; until: number }; };
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 143, attackPower: 13, defense: 0, criticalChance: 0, baseAttackRange: 42, radius: 36, speed: 1.20 },
  chargeSeconds: 9.0,
  physics: { mass: 1.15, rebound: 0.94, recovery: 0.85, maxSpeedRatio: 2.90 },
  damageTakenPercent: { melee: 100, projectile: 104, precision: 105, impact: 95, area: 100, disruption: 98, attrition: 100 },
  targetRange: 260, predict: 0.28, radius: 170, inward: 1.5, orbit: 1.5, warning: 0.5,
  collapseRadius: 121, collapseDamage: 12, tick: 0.5, tickDamage: 1, targetCap: 18,
  orbitRadius: 77, radialCorrection: 3.3, controlRate: 3.28, pullSpeed: 0.9,
  orbitSpeed: 0.76, warningOrbit: 0.48, warningPull: 0.40,
  legacyFieldRadius: 155, legacyBurstRadius: 95, burstDisplay: 0.36, transferDisplay: 0.43,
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

function orbitTarget(char: Juju, target: CharacterState, well: GravityWell, phase: NonNullable<Juju['phase']>,
  range: number, dt: number) {
  if (range < 1e-6) return;
  const inwardX = (well.x - target.x) / range;
  const inwardY = (well.y - target.y) / range;
  const cruise = scaleSkillDistance(char, CRUISE_SPEED * target.speed);
  const wantedRadius = phase === 'orbit' ? scaleSkillDistance(char, C.orbitRadius) : 0;
  const radialSpeed = Math.max(-cruise * C.pullSpeed,
    Math.min(cruise * C.pullSpeed, (range - wantedRadius) * C.radialCorrection / 60));
  const tangentSpeed = cruise * (phase === 'orbit' ? C.orbitSpeed : phase === 'collapse' ? C.warningOrbit : 0);
  const control = 1 - Math.exp(-C.controlRate * dt * (phase === 'collapse' ? C.warningPull : 1));
  target.vx += (inwardX * radialSpeed - inwardY * tangentSpeed - target.vx) * control;
  target.vy += (inwardY * radialSpeed + inwardX * tangentSpeed - target.vy) * control;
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
  skillDescription: `반경 ${C.radius}px 중력장 ${C.inward}초 인력 → ${C.orbit}초 공전 → ${C.warning}초 붕괴 예고까지 안쪽으로 끌어당긴다. 체류 ${C.tick}초당 피해 ${C.tickDamage}, 붕괴 반경 ${C.collapseRadius}px 피해 ${C.collapseDamage}, 대상당 상한 ${C.targetCap}. 공중과 구속은 이동 제어 제외.`,
  profile: {
    archetype: '영역', secondary: '제어', trigger: 'gauge-in-range',
    movement: '인력으로 끌어들인 적을 공전시키고 중심에서 장을 붕괴시킨다.', strength: '고정 방향으로 들어오는 돌진과 검격', weakness: '중력장 밖의 원거리 압박',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Juju, ctx) { return !!findSkillEnemy(char, ctx, C.targetRange); },
  onSkillTrigger(char: Juju, ctx) {
    const target = findSkillEnemy(char, ctx, C.targetRange);
    char.well = {
      ...predictBounce(target ?? char, C.predict, ctx), started: clock(ctx),
      fieldRadius: scaleSkillDistance(char, C.radius), burstRadius: scaleSkillDistance(char, C.collapseRadius),
      next: {}, damage: {},
    };
    char.phase = 'pull';
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Juju, dt, ctx) {
    const now = clock(ctx);
    if (char.burst && now >= char.burst.until) char.burst = undefined;
    if (char.transferFlash && now >= char.transferFlash.until) char.transferFlash = undefined;
    const well = char.well;
    if (!well) return;
    const fieldRadius = well.fieldRadius ?? scaleSkillDistance(char, C.radius);
    const burstRadius = well.burstRadius ?? scaleSkillDistance(char, C.collapseRadius);
    const elapsed = now - well.started;
    char.phase = elapsed < C.inward ? 'pull' : elapsed < C.inward + C.orbit ? 'orbit' : 'collapse';
    const ends = elapsed >= C.inward + C.orbit + C.warning;
    for (const target of ctx.characters) {
      if (!isEnemy(char, target)) continue;
      const separation = distance(well, target);
      if (ends && separation <= burstRadius) hit(char, target, C.collapseDamage, 'area', well, ctx);
      if (ends || separation > fieldRadius) { delete well.next[target.id]; continue; }
      if (!target.airborneHeight && !isInterrupted(target)) {
        orbitTarget(char, target, well, char.phase, separation, dt);
      }
      if (now >= (well.next[target.id] ??= now + C.tick)) {
        hit(char, target, C.tickDamage, 'attrition', well, ctx);
        well.next[target.id] += C.tick;
      }
    }
    if (ends) {
      char.burst = { x: well.x, y: well.y, until: now + C.burstDisplay, radius: burstRadius };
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
    const travel = scaleSkillDistance(char, C.escapeDistance);
    for (const turn of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
      const angle = outward + turn;
      const p = insideArena({ x: char.x + Math.cos(angle) * travel, y: char.y + Math.sin(angle) * travel }, char.radius, ctx);
      if (distance(p, char) <= char.radius || !safePosition(char, p, ctx)) continue;
      char.transferFlash = { from: { x: char.x, y: char.y }, to: p, until: clock(ctx) + C.transferDisplay };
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
  onDeath(char: Juju) { char.well = char.phase = char.burst = char.transferFlash = undefined; },
  // #endregion

  // #region RENDER
  onRenderBackground(char: Juju, canvas, _width, _height, frame) {
    const well = char.well;
    const phase = char.phase;
    if (well && phase) {
      const radius = well.fieldRadius ?? C.legacyFieldRadius;
      const burst = well.burstRadius ?? C.legacyBurstRadius;
      const warning = phase === 'collapse';
      const edge = warning ? burst : radius;
      const color = warning ? '#ff91b3' : phase === 'orbit' ? '#9c7bff' : '#52ceff';
      aura(canvas, well, radius, color, warning ? 0.53 : 0.29);
      arc(canvas, well, edge, 0, 2 * Math.PI, color, warning ? 2.6 : 1.7, 0.74);
      const spin = visualPhase(frame, phase === 'orbit' ? 2.2 : 1.25);
      for (let arm = 0; arm < 3; arm++) {
        const samples = Array.from({ length: 19 }, (_, i) => {
          const t = i / 18;
          return polar(well, spin + arm * Math.PI * 2 / 3 + t * 3.4, edge * (0.16 + 0.78 * t));
        });
        path(canvas, samples, color, phase === 'orbit' ? 3 : 2, 0.58);
        disc(canvas, samples[11], 3.3, '#eff5ff', 0.85);
      }
      const core = Math.min(edge * 0.23, 27);
      disc(canvas, well, core, '#02020c');
      arcs(canvas, well, core + 4, '#e3ddff', 3, spin, 0.79, 2.5, 0.88);
      if (warning) {
        const progress = unitProgress((frame.time - well.started - C.inward - C.orbit) / C.warning);
        arc(canvas, well, burst, -Math.PI / 2, Math.PI * 2 * progress, '#fff3ed', 3.5);
      }
      label(canvas, { x: well.x, y: well.y + core + 15 }, warning ? '붕괴' : phase === 'orbit' ? '공전' : '인력', '#f2eaff');
    }
    const burst = char.burst;
    if (!burst || burst.until <= frame.time) return;
    const alpha = unitProgress((burst.until - frame.time) / C.burstDisplay);
    const radius = frame.reducedMotion ? burst.radius : Math.max(1, burst.radius * (1 - alpha * alpha));
    aura(canvas, burst, burst.radius, '#d2b5ff', 0.45 * alpha);
    arc(canvas, burst, radius, 0, Math.PI * 2, '#fff0ff', 5, alpha);
  },
  onRenderExtra(char: Juju, canvas, radius, frame) {
    if (!char.transferred && char.hp <= char.maxHp * C.hpThreshold) {
      diamond(canvas, { x: char.x, y: char.y - radius - 12 }, 8, '#a7eaff', Math.PI / 4, 2);
    }
    const transfer = char.transferFlash;
    if (!transfer || transfer.until <= frame.time) return;
    const alpha = unitProgress((transfer.until - frame.time) / C.transferDisplay);
    for (const endpoint of [transfer.from, transfer.to]) {
      aura(canvas, endpoint, radius * 1.5, '#70ddff', 0.47 * alpha);
      arcs(canvas, endpoint, radius + 6, '#dcf8ff', 4, visualPhase(frame, 1.2), 0.73, 2.6, alpha);
    }
  },
  getStatusEffects(char: Juju, time = 0) {
    const total = C.inward + C.orbit + C.warning;
    const remaining = char.well ? char.well.started + total - time : 0;
    if (!char.phase || remaining <= 0) return [];
    return [status(char, { pull: '블랙홀 인력', orbit: '블랙홀 공전', collapse: '붕괴 예고' }[char.phase], remaining, total)];
  },
  getStatusEffectsOnTarget(source: Juju, target, time) {
    const well = source.well;
    const total = C.inward + C.orbit + C.warning;
    if (!well || time >= well.started + total ||
        distance(well, target) > (well.fieldRadius ?? scaleSkillDistance(source, C.radius))) return [];
    return [status(source, '블랙홀 범위', well.started + total - time, total, 'debuff')];
  },
  // #endregion
};
