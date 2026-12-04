import type { CharacterState, PlayableCharacterConfig } from '../character.interface';
import { isEnemy } from '../targeting';
import { distanceToSegment } from '../kinetics';

import { status, scaleSkillDistance, direction, aim, clock, CRUISE_SPEED, degrees, findSkillEnemy, isInterrupted, meter, point, setHeading, skillHit, type Point } from '../combatActions';
import { arc, aura, chevron, path, polar, visualPhase } from '../combatVisuals';

// #region TYPES
type BladeTrail = { start: Point; end: Point };
type Yunji = CharacterState & { moonlight?: number; wallAt?: number; bumpAt?: number;
  phase?: 'slash' | 'recover'; slashDamageImmune?: true; spent?: number; trails?: BladeTrail[];
  startAt?: number; dir?: number; hits?: number; targets?: Record<string, { count: number; ready: number }>;
};
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 141, attackPower: 12, defense: 0, criticalChance: 0, baseAttackRange: 47, radius: 32, speed: 1.55 },
  chargeSeconds: 7.0,
  physics: { mass: 0.82, rebound: 1.06, recovery: 1.20, maxSpeedRatio: 3.60 },
  damageTakenPercent: { melee: 100, projectile: 98, precision: 100, impact: 96, area: 100, disruption: 106, attrition: 100 },
  cap: 6, wallDelay: 0.35, contactDelay: 0.5, minimum: 2, aimRange: 295, turn: degrees(78),
  speed: 1.65, duration: 1.8, paths: 3, width: 30, flat: 7, perMoonlight: 1.5,
  hitInterval: 0.7, maxPerTarget: 2, allHits: 5, recovery: 0.65,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function gain(char: Yunji) { char.moonlight = Math.min(C.cap, (char.moonlight ?? 0) + 1); }
function turnTrail(char: Yunji) {
  char.dir = Math.atan2(char.vy, char.vx);
  const trail = char.trails!.at(-1)!;
  trail.end = point(char);
  if (char.trails!.length < C.paths) char.trails!.push({ start: point(char), end: point(char) });
  else {
    char.phase = 'recover';
    char.trails = undefined;
    char.skillDurationLeft = C.recovery;
  }
}
// #endregion

export const yunjiConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'yunji',
  name: '윤지',
  color: '#f58f9c',
  role: 'Speedster',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '월영참', kind: 'impact' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '월영참',
  detailedDescription: '벽과 적의 반동으로 월광을 모아 현재 이동 방향을 검격으로 남긴다.',
  passiveDescription: `벽 반사와 적 충돌마다 월광 1, 최대 ${C.cap}. 획득 간격은 각각 ${C.wallDelay}초와 ${C.contactDelay}초다.`,
  skillDescription: `월광 ${C.minimum}부터 ${C.aimRange}px 안으로 제한 조향해 순항 속도 ${C.speed}배로 최대 ${C.duration}초 이동한다. 검격 중에는 모든 피해에 면역이다. 폭 ${C.width}px 검격 최대 ${C.paths}개, 피해 ${C.flat} + 월광 × ${C.perMoonlight}. 대상당 ${C.maxPerTarget}회, 전체 ${C.allHits}회, 재정비 ${C.recovery}초.`,
  profile: {
    archetype: '반발', secondary: '돌진', trigger: 'gauge-in-range',
    movement: '벽과 적의 반동으로 월광을 모아 현재 이동 방향을 검격으로 남긴다.', strength: '고정 위치를 선호하는 원거리 상대', weakness: '이동 방향을 흔들거나 검격 자리를 비우는 제어',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Yunji, ctx) {
    return (char.moonlight ?? 0) >= C.minimum && !!findSkillEnemy(char, ctx, C.aimRange);
  },
  onSkillTrigger(char: Yunji, ctx) {
    const target = findSkillEnemy(char, ctx, C.aimRange);
    if (target) aim(char, target, C.turn);
    char.dir = Math.atan2(char.vy, char.vx);
    char.spent = char.moonlight;
    char.moonlight = 0;
    char.phase = 'slash';
    char.slashDamageImmune = true;
    char.startAt = clock(ctx);
    char.skillDurationLeft = C.duration;
    char.trails = [{ start: point(char), end: point(char) }];
    char.hits = 0;
    char.targets = {};
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Yunji, dt) {
    if (!char.phase) return;
    char.skillDurationLeft -= dt;
    if (char.phase === 'slash') {
      if (char.skillDurationLeft <= 1e-9 || isInterrupted(char)) {
        char.phase = 'recover';
        char.trails = undefined;
        char.skillDurationLeft = C.recovery;
        if (!isInterrupted(char)) setHeading(char, Math.atan2(char.vy, char.vx), CRUISE_SPEED * char.speed);
      } else {
        setHeading(char, char.dir!, scaleSkillDistance(char, CRUISE_SPEED * char.speed * C.speed));
      }
    } else if (char.skillDurationLeft <= 0) {
      char.phase = undefined;
      char.skillActive = false;
    }
  },
  onAfterPhysics(char: Yunji, ctx) {
    const trail = char.trails?.at(-1);
    if (!trail) return;
    trail.end = point(char);
    for (const target of ctx.characters) {
      if ((char.hits ?? 0) >= C.allHits) break;
      if (!isEnemy(char, target) || target.airborneHeight) continue;
      const hit = char.targets![target.id];
      if (hit && (hit.count >= C.maxPerTarget || hit.ready > clock(ctx))) continue;
      if (!char.trails!.some((path) => distanceToSegment(target, path.start, path.end) <= scaleSkillDistance(char, C.width) / 2 + target.radius)) continue;
      char.targets![target.id] = { count: (hit?.count ?? 0) + 1, ready: clock(ctx) + C.hitInterval };
      char.hits = (char.hits ?? 0) + 1;
      skillHit(ctx, char, target, C.flat + (char.spent ?? 0) * C.perMoonlight, 'impact');
    }
  },
  // #endregion

  // #region COLLISION
  onWallCollision(char: Yunji, ctx) {
    if (char.phase === 'slash') { turnTrail(char); return; }
    if (clock(ctx) < (char.wallAt ?? 0)) return;
    char.wallAt = clock(ctx) + C.wallDelay;
    gain(char);
  },
  onBodyImpact(char: Yunji, _target, _impact, ctx) {
    if (char.phase === 'slash') { turnTrail(char); return; }
    if (clock(ctx) < (char.bumpAt ?? 0)) return;
    char.bumpAt = clock(ctx) + C.contactDelay;
    gain(char);
  },
  // #endregion

  // #region DAMAGE
  onTakeDamage(char: Yunji, _attacker, damage) {
    if (char.phase === 'slash' && char.slashDamageImmune) return { finalDamage: 0, blocked: true };
    return { finalDamage: damage, blocked: false };
  },
  // #endregion

  // #region DEATH
  onDeath(char: Yunji) { char.moonlight = char.wallAt = char.bumpAt = 0; char.phase = char.trails = undefined; },
  // #endregion

  // #region RENDER
  onRenderExtra(char: Yunji, canvas, radius, frame) {
    meter(canvas, char, char.moonlight ?? 0, C.cap, '월광');
    for (let i = 0; i < (char.moonlight ?? 0); i++) {
      const angle = -Math.PI / 2 + (i + 0.5) * Math.PI * 2 / C.cap;
      path(canvas, [polar(char, angle, radius + 3), polar(char, angle, radius + 10)], '#ffd2ae', 2.5, 0.9);
    }
    for (const trail of char.trails ?? []) {
      const heading = direction(trail.start, trail.end);
      path(canvas, [trail.start, trail.end], '#fc7599', scaleSkillDistance(char, C.width), 0.22);
      path(canvas, [trail.start, trail.end], '#ffc4d0', 3.5, 0.82);
      const tail = polar(trail.end, heading + Math.PI, 10);
      arc(canvas, tail, 18, heading - 1.1, 2.2, '#fff3de', 2.5, 0.88);
      if (!frame.reducedMotion) chevron(canvas, polar(trail.end, heading, visualPhase(frame, 25) % 13), heading, 8, '#ffe0ca');
    }
    if (char.phase === 'slash') aura(canvas, char, radius * 1.45, '#ff8cad', 0.38);
  },
  getStatusEffects(char: Yunji) {
    if (char.phase === 'slash') return [char.slashDamageImmune
      ? status(char, '월영참 · 피해 면역', char.skillDurationLeft, C.duration, 'buff')
      : status(char, '월영참', char.skillDurationLeft, C.duration)];
    if (char.phase === 'recover') return [status(char, '재정비', char.skillDurationLeft, C.recovery)];
    return char.moonlight ? [status(char, `월광 ${char.moonlight}/${C.cap}`)] : [];
  },
  // #endregion
};
