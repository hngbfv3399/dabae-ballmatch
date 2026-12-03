import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';
import { isEnemy } from '../targeting';
import { predictBounce } from '../kinetics';

import { status, scaleSkillDistance, CRUISE_SPEED, degrees, direction, distance, findSkillEnemy, insideArena, isInterrupted, isOrdinary, line, meter, percent, point, ring, setHeading, skillHit, type Point } from '../combatActions';
import { arc, arcs, aura, chevron, path, polar, visualPhase } from '../combatVisuals';

// #region TYPES
type Flight = { destination: Point; origin: Point; initialAngle: number; track?: string;
  velocity: Point; damage: number; remaining: number };
type Gaeun = CharacterState & { airflow?: number; flight?: Flight; exposed?: number; expiredFlight?: boolean };
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 120, attackPower: 10, defense: 0, criticalChance: 0, baseAttackRange: 40, radius: 29, speed: 1.62 },
  chargeSeconds: 7.0,
  physics: { mass: 0.70, rebound: 1.04, recovery: 1.45, maxSpeedRatio: 3.70 },
  damageTakenPercent: { melee: 96, projectile: 104, precision: 102, impact: 96, area: 105, disruption: 100, attrition: 100 },
  movementPerPoint: 30, wallGain: 5, cap: 40, maxLeap: 260, airtime: 0.85,
  predict: 0.48, maxCorrection: degrees(25), maxHeight: 64, impactRadius: 60, baseDamage: 10,
  resourceDamage: 0.20, recovery: 0.6, exposure: 0.10, exitSpeed: 1.15,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function gain(char: Gaeun, resource: number) {
  char.airflow = Math.min(C.cap, (char.airflow ?? 0) + resource);
}
function landing(char: Gaeun, origin: Point, angle: number, range: number, ctx: CharacterBehaviorContext) {
  const travel = Math.min(range, scaleSkillDistance(char, C.maxLeap));
  return insideArena({ x: origin.x + Math.cos(angle) * travel, y: origin.y + Math.sin(angle) * travel }, char.radius, ctx);
}
// #endregion

export const gaeunConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'gaeun',
  name: '가은',
  color: '#c7a7fa',
  role: 'Speedster',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '윈드 다이브', kind: 'area' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '윈드 다이브',
  detailedDescription: '활공 자원을 소모해 공중 경로를 수정하고 착지 피해를 준다.',
  passiveDescription: `이동 ${C.movementPerPoint}px당 활공 1, 벽 반사당 ${C.wallGain}. 최대 ${C.cap}, 공중에서 획득이 정지된다.`,
  skillDescription: `최대 ${C.maxLeap}px, ${C.airtime}초 도약. 비행 전반부에 방향을 최대 25도 수정한다. 지상 몸통·근접 평타를 피하고 예고 위치 반경 ${C.impactRadius}px에 ${C.baseDamage} + 활공 × ${C.resourceDamage} 피해. 착지 후 ${C.recovery}초 일반 피해 +${percent(C.exposure)}%.`,
  profile: {
    archetype: '회피', secondary: '고속', trigger: 'gauge-in-range',
    movement: '활공 자원을 소모해 공중 경로를 수정하고 착지 피해를 준다.', strength: '지상 근접과 포획을 공중 이동으로 회피', weakness: '예고된 착지점에 쌓이는 광역과 투사체',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Gaeun, ctx) { return !!findSkillEnemy(char, ctx, C.maxLeap); },
  onSkillTrigger(char: Gaeun, ctx) {
    const target = findSkillEnemy(char, ctx, C.maxLeap);
    if (!target) return;
    const origin = point(char);
    const predicted = predictBounce(target, C.predict, ctx);
    const initialAngle = direction(origin, predicted);
    const destination = landing(char, origin, initialAngle, distance(origin, predicted), ctx);
    char.flight = { origin, destination, initialAngle, track: target.id, velocity: point(char),
      remaining: C.airtime, damage: C.baseDamage + (char.airflow ?? 0) * C.resourceDamage };
    char.airborneHeight = Number.EPSILON;
    char.airflow = 0;
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Gaeun, dt, ctx) {
    char.expiredFlight = false;
    char.exposed = Math.max(0, (char.exposed ?? 0) - dt);
    const flight = char.flight;
    if (!flight) {
      if (!char.exposed) char.skillActive = false;
      return;
    }
    const target = ctx.characters.find((enemy) => enemy.id === flight.track && isEnemy(char, enemy));
    if (target && !isInterrupted(char) && flight.remaining > C.airtime / 2) {
      const predicted = predictBounce(target, flight.remaining, ctx);
      const candidate = direction(flight.origin, predicted);
      const offset = Math.atan2(Math.sin(candidate - flight.initialAngle), Math.cos(candidate - flight.initialAngle));
      flight.destination = landing(char, flight.origin,
        flight.initialAngle + Math.max(-C.maxCorrection, Math.min(C.maxCorrection, offset)), distance(flight.origin, predicted), ctx);
    }
    const ratio = Math.min(1, dt / flight.remaining);
    const dx = (flight.destination.x - char.x) * ratio;
    const dy = (flight.destination.y - char.y) * ratio;
    char.x += dx;
    char.y += dy;
    if (dx || dy) flight.velocity = { x: dx, y: dy };
    flight.remaining -= dt;
    char.airborneHeight = Math.max(Number.EPSILON, Math.sin(Math.PI * flight.remaining / C.airtime) * scaleSkillDistance(char, C.maxHeight));
    if (flight.remaining > 1e-9) return;
    Object.assign(char, flight.destination);
    char.flight = undefined;
    char.airborneHeight = undefined;
    char.expiredFlight = true;
    char.exposed = C.recovery;
    setHeading(char, Math.atan2(flight.velocity.y, flight.velocity.x), CRUISE_SPEED * char.speed * C.exitSpeed);
    for (const enemy of ctx.characters) {
      if (isEnemy(char, enemy) && distance(char, enemy) <= scaleSkillDistance(char, C.impactRadius)) skillHit(ctx, char, enemy, flight.damage, 'area');
    }
    ctx.createExplosion(char.x, char.y, char.color, 18);
  },
  onAfterPhysics(char: Gaeun) {
    if (!char.flight && !char.expiredFlight) {
      gain(char, (char.stepTravel ?? 0) / C.movementPerPoint);
    }
  },
  getMovementMultiplier(source: Gaeun, target) { return source === target && (source.flight || source.expiredFlight) ? 0 : 1; },
  // #endregion

  // #region COLLISION
  onWallCollision(char: Gaeun) { if (!char.flight && !char.expiredFlight) gain(char, C.wallGain); },
  // #endregion

  // #region DAMAGE
  onTakeDamage(char: Gaeun, attacker, damage, _ctx, event) {
    return { finalDamage: damage * (attacker !== char && isOrdinary(event.kind) && char.exposed ? 1 + C.exposure : 1), blocked: false };
  },
  // #endregion

  // #region DEATH
  onDeath(char: Gaeun) { char.flight = undefined; char.exposed = char.airflow = 0; },
  // #endregion

  // #region RENDER
  onRenderBackground(char: Gaeun, canvas, _width, _height, frame) {
    if (!char.flight) return;
    const center = char.flight.destination;
    ring(canvas, center, scaleSkillDistance(char, C.impactRadius), '#d6c7ff', true);
    aura(canvas, center, scaleSkillDistance(char, C.impactRadius), '#b9b0ff', 0.30);
    const progress = 1 - char.flight.remaining / C.airtime;
    arc(canvas, center, scaleSkillDistance(char, C.impactRadius), -Math.PI / 2, Math.PI * 2 * progress, '#f0e6ff', 2.6);
    arcs(canvas, center, scaleSkillDistance(char, C.impactRadius) * 0.58, '#d4c7ff', 3, visualPhase(frame, 1), 0.6, 2);
  },
  onRenderExtra(char: Gaeun, canvas, radius, frame) {
    const charge = (char.airflow ?? 0) / C.cap;
    meter(canvas, char, char.airflow ?? 0, C.cap, '활공');
    if (charge > 0) arcs(canvas, char, radius + 7, '#d5e5ff', 3, visualPhase(frame, 0.6), charge * 0.72, 2.4, 0.7);
    if (!char.flight) return;
    const high = { x: char.x, y: char.y - (char.airborneHeight ?? 0) };
    const heading = direction(char, char.flight.destination);
    const tail = polar(high, heading + Math.PI, radius * 2.15);
    const left = polar(high, heading + Math.PI / 2, radius);
    const right = polar(high, heading - Math.PI / 2, radius);
    path(canvas, [left, tail, right], '#d8eefe', 3, 0.78);
    line(canvas, char, char.flight.destination, '#e0d7ff', 1.5, true);
    chevron(canvas, char.flight.destination, heading, 10, '#f4efff');
  },
  getStatusEffects(char: Gaeun) {
    if (char.flight) return [status(char, '공중 회피', char.flight.remaining, C.airtime, 'buff')];
    return char.exposed ? [status(char, '착지 후 피해 증가', char.exposed, C.recovery, 'debuff')] : [];
  },
  // #endregion
};
