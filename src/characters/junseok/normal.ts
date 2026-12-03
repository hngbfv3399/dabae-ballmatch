import type { CharacterState, PlayableCharacterConfig } from '../character.interface';
import { isEnemy } from '../targeting';
import { predictBounce } from '../kinetics';

import { status, scaleSkillDistance, direction, distance, clock, findSkillEnemy, insideArena, line, meter, skillHit, type Point } from '../combatActions';
import { chevron, diamond, path, polar, reticle, visualPhase } from '../combatVisuals';

// #region TYPES
type Boundary = { start: Point; end: Point; crossed: Record<string, number> };
type Junseok = CharacterState & {
  intel?: number; lines?: Boundary[]; installedAt?: number; now?: number;
  activations?: number; ready?: Record<string, number>; slow?: Record<string, number>;
};
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 133, attackPower: 13, defense: 0, criticalChance: 0, baseAttackRange: 50, radius: 33, speed: 1.35 },
  chargeSeconds: 7.5,
  physics: { mass: 0.95, rebound: 0.98, recovery: 1.05, maxSpeedRatio: 3.10 },
  damageTakenPercent: { melee: 100, projectile: 100, precision: 100, impact: 95, area: 100, disruption: 96, attrition: 103 },
  attackGain: 10, contactGain: 6, cap: 60, extraLine: 40, range: 320, length: 165,
  predictions: [0.62, 0.94], warning: 0.5, duration: 4, damage: 9, slow: 0.20,
  slowTime: 0.65, targetInterval: 1.4, lineCap: 2, skillCap: 5,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function gain(char: Junseok, amount: number) { char.intel = Math.min(C.cap, (char.intel ?? 0) + amount); }
function crosses(start: Point, finish: Point, boundary: Boundary) {
  const side = (p: Point, a: Point, b: Point) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  const before = side(start, boundary.start, boundary.end);
  const after = side(finish, boundary.start, boundary.end);
  return before !== 0 && before * after <= 0 &&
    side(boundary.start, start, finish) * side(boundary.end, start, finish) <= 0;
}
// #endregion

export const junseokConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'junseok',
  name: '준석',
  color: '#7dd3fc',
  role: 'Disabler',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '택티컬 인터셉트', kind: 'disruption' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '택티컬 인터셉트',
  detailedDescription: '적의 이동 경로를 가로지르는 경계선을 설치한다.',
  passiveDescription: `평타 HP 적중으로 전술 자료 +${C.attackGain}, 적 몸통 충돌로 +${C.contactGain}. 상한 ${C.cap}.`,
  skillDescription: `${C.range}px 안 적의 예상 경로에 길이 ${C.length}px 경계선을 ${C.warning}초 예고하고 ${C.duration}초 설치한다. 자료 ${C.extraLine} 이상이면 두 줄. 실제 통과 시 피해 ${C.damage}, ${C.slowTime}초 ${Math.round(C.slow * 100)}% 감속. 대상 간격 ${C.targetInterval}초, 경계선마다 대상당 ${C.lineCap}회, 스킬당 ${C.skillCap}회까지.`,
  profile: {
    archetype: '영역', secondary: '제어', trigger: 'gauge-in-range',
    movement: '적의 이동 경로를 가로지르는 경계선을 설치한다.', strength: '움직임이 예측되는 돌진형', weakness: '설치 예고를 보고 경로를 바꾸는 상대',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Junseok, ctx) { return !!findSkillEnemy(char, ctx, C.range); },
  onSkillTrigger(char: Junseok, ctx) {
    const target = findSkillEnemy(char, ctx, C.range) ?? char;
    const heading = Math.atan2(target.vy, target.vx) + Math.PI / 2;
    const dx = Math.cos(heading) * scaleSkillDistance(char, C.length) / 2;
    const dy = Math.sin(heading) * scaleSkillDistance(char, C.length) / 2;
    const times = (char.intel ?? 0) >= C.extraLine ? C.predictions : C.predictions.slice(0, 1);
    char.lines = times.map((seconds) => {
      const center = predictBounce(target, seconds, ctx);
      return { start: insideArena({ x: center.x - dx, y: center.y - dy }, 0, ctx),
        end: insideArena({ x: center.x + dx, y: center.y + dy }, 0, ctx), crossed: {} };
    });
    char.intel = char.activations = 0;
    char.ready = {};
    char.slow = {};
    char.installedAt = clock(ctx) + C.warning;
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Junseok, _dt, ctx) {
    char.now = clock(ctx);
    if (char.installedAt !== undefined && char.now >= char.installedAt + C.duration) {
      char.lines = undefined;
      char.skillActive = false;
    }
  },
  onAfterPhysics(char: Junseok, ctx) {
    if (!char.lines || clock(ctx) < char.installedAt!) return;
    for (const boundary of char.lines) {
      for (const target of ctx.characters) {
        if ((char.activations ?? 0) >= C.skillCap) return;
        if (!isEnemy(char, target) || target.airborneHeight || (boundary.crossed[target.id] ?? 0) >= C.lineCap ||
            clock(ctx) < (char.ready![target.id] ?? 0)) continue;
        const start = { x: target.previousX ?? target.x, y: target.previousY ?? target.y };
        if (!crosses(start, target, boundary)) continue;
        char.activations = (char.activations ?? 0) + 1;
        boundary.crossed[target.id] = (boundary.crossed[target.id] ?? 0) + 1;
        char.ready![target.id] = clock(ctx) + C.targetInterval;
        if (skillHit(ctx, char, target, C.damage, 'disruption') > 0) char.slow![target.id] = clock(ctx) + C.slowTime;
      }
    }
  },
  getMovementMultiplier(source: Junseok, target) {
    return (source.slow?.[target.id] ?? 0) > (source.now ?? 0) ? 1 - C.slow : 1;
  },
  // #endregion

  // #region BASIC_ATTACK
  onBasicAttack(char: Junseok, _target, _ctx, hit) { if (hit) gain(char, C.attackGain); },
  // #endregion

  // #region COLLISION
  onBodyImpact(char: Junseok) { gain(char, C.contactGain); },
  // #endregion

  // #region DEATH
  onDeath(char: Junseok) { char.lines = char.slow = char.ready = undefined; char.intel = 0; },
  // #endregion

  // #region RENDER
  onRenderBackground(char: Junseok, canvas, _width, _height, frame) {
    const warning = (char.now ?? 0) < (char.installedAt ?? 0);
    for (const boundary of char.lines ?? []) {
      const color = warning ? '#6ab2d0' : '#4dd9ff';
      path(canvas, [boundary.start, boundary.end], color, 14, 0.15);
      line(canvas, boundary.start, boundary.end, color, warning ? 2 : 3, warning);
      reticle(canvas, boundary.start, 8, '#c6f8ff', 0, 1.4);
      reticle(canvas, boundary.end, 8, '#c6f8ff', 0, 1.4);
      const angle = direction(boundary.start, boundary.end);
      const span = distance(boundary.start, boundary.end);
      for (let i = 1; i <= 4; i++) {
        const amount = (i + visualPhase(frame, 0.8) % 1) / 6;
        chevron(canvas, polar(boundary.start, angle, span * amount), angle + Math.PI * 0.5, 5, '#c0f6ff', 1.6);
      }
    }
  },
  onRenderExtra(char: Junseok, canvas, radius) {
    meter(canvas, char, char.intel ?? 0, C.cap, '전술 자료');
    for (let i = 0; i < Math.ceil((char.intel ?? 0) / C.cap * 3); i++) diamond(canvas,
      { x: char.x + (i - 1) * 10, y: char.y - radius - 9 }, 3.7, '#9bedff', 0);
  },
  getStatusEffects(char: Junseok, time = 0) {
    if (!char.lines || char.installedAt === undefined) return [];
    if (time < char.installedAt) return [status(char, '경계선 예고', char.installedAt - time, C.warning)];
    return [status(char, '경계선 설치', char.installedAt + C.duration - time, C.duration)];
  },
  getStatusEffectsOnTarget(source: Junseok, target, time) {
    const slow = (source.slow?.[target.id] ?? 0) - time;
    return slow > 0 ? [status(source, '경계선 감속', slow, C.slowTime, 'debuff')] : [];
  },
  // #endregion
};
