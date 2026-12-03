import type { CharacterState, PlayableCharacterConfig } from '../character.interface';
import { isEnemy } from '../targeting';
import { predictBounce } from '../kinetics';

import { status, scaleSkillDistance, direction, clock, distance, findSkillEnemy, markTarget, point, ring, skillHit, updateMarks, type Point, type TimedMark } from '../combatActions';
import { aura, diamond, disc, path, polar, reticle, visualPhase } from '../combatVisuals';

// #region TYPES
type ToxicCloud = { centers: Point[]; opens: number; closes: number; active: boolean;
  dotBudget: number; reactionBudget: number; reacted: string[]; next: Record<string, number> };
type Mongshil = CharacterState & { marks?: Record<string, TimedMark>; toxins?: ToxicCloud; scissors?: Point; slashLeft?: number };
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 134, attackPower: 12, defense: 0, criticalChance: 0.1, baseAttackRange: 48, radius: 31, speed: 1.42 },
  chargeSeconds: 7.5,
  physics: { mass: 0.85, rebound: 1.02, recovery: 1.15, maxSpeedRatio: 3.30 },
  damageTakenPercent: { melee: 100, projectile: 100, precision: 104, impact: 100, area: 100, disruption: 100, attrition: 94 },
  markCap: 3, markTime: 5, range: 260, warning: 0.45, radius: 72, duration: 3.5,
  predictions: [0.55, 0.82], tick: 0.5, tickDamage: 2, reactionBase: 3, reactionPerMark: 3,
  reactionBudget: 24, tickBudget: 28, slashDisplay: 0.18,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS

// #endregion

export const mongshilConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'mongshil',
  name: '몽실',
  color: '#d4a900',
  role: 'Specialist',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '케미컬 리액션', kind: 'attrition' }, { label: '케미컬 리액션', kind: 'area' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '케미컬 리액션',
  detailedDescription: '가위질로 묻힌 촉매를 독성 영역에서 반응시킨다.',
  passiveDescription: `가위 평타가 HP에 적중하면 최대 ${C.markCap}개 촉매를 ${C.markTime}초 남긴다.`,
  skillDescription: `${C.range}px 내 적의 예측 위치 두 곳에 병을 던진다. ${C.warning}초 후 반경 ${C.radius}px 영역, ${C.duration}초 동안 ${C.tick}초당 피해 ${C.tickDamage}. 촉매 반응은 ${C.reactionBase} + 표식 × ${C.reactionPerMark}. 동일 대상에 반응은 1회, 지속 피해는 겹친 영역을 공유한다. 반응 및 지속 예산은 각각 ${C.reactionBudget}/${C.tickBudget}다.`,
  profile: {
    archetype: '지속', secondary: '영역', trigger: 'gauge-in-range',
    movement: '가위질로 묻힌 촉매를 독성 영역에서 반응시킨다.', strength: '이동이 느려 구역을 빠져나가기 힘든 상대', weakness: '표식과 독성 영역이 겹치기 전에 이탈하는 상대',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Mongshil, ctx) { return !!findSkillEnemy(char, ctx, C.range); },
  onSkillTrigger(char: Mongshil, ctx) {
    const enemy = findSkillEnemy(char, ctx, C.range) ?? char;
    const opens = clock(ctx) + C.warning;
    char.toxins = { centers: C.predictions.map((seconds) => predictBounce(enemy, seconds, ctx)),
      opens, closes: opens + C.duration, active: false, dotBudget: C.tickBudget,
      reactionBudget: C.reactionBudget, reacted: [], next: {} };
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Mongshil, dt, ctx) {
    if (char.marks) updateMarks(char.marks, ctx);
    char.slashLeft = Math.max(0, (char.slashLeft ?? 0) - dt);
    const zone = char.toxins;
    if (!zone) return;
    const now = clock(ctx);
    if (now >= zone.closes) { char.toxins = undefined; char.skillActive = false; return; }
    zone.active = now >= zone.opens;
    if (!zone.active) return;
    for (const target of ctx.characters) {
      if (!isEnemy(char, target) || !zone.centers.some((p) => distance(p, target) <= scaleSkillDistance(char, C.radius))) {
        delete zone.next[target.id];
        continue;
      }
      const mark = char.marks?.[target.id];
      if (mark && !zone.reacted.includes(target.id) && zone.reactionBudget > 0) {
        const damage = Math.min(zone.reactionBudget, C.reactionBase + mark.count * C.reactionPerMark);
        zone.reactionBudget -= damage;
        zone.reacted.push(target.id);
        delete char.marks![target.id];
        skillHit(ctx, char, target, damage, 'area');
        ctx.createExplosion(target.x, target.y, char.color, 8);
      }
      if (now >= (zone.next[target.id] ??= now + C.tick) && zone.dotBudget > 0 && !target.isDead) {
        const damage = Math.min(zone.dotBudget, C.tickDamage);
        zone.dotBudget -= damage;
        zone.next[target.id] += C.tick;
        skillHit(ctx, char, target, damage, 'attrition');
      }
    }
  },
  // #endregion

  // #region BASIC_ATTACK
  onBasicAttack(char: Mongshil, target, ctx, didDamage) {
    char.scissors = point(target);
    char.slashLeft = C.slashDisplay;
    if (!didDamage || target.isDead) return;
    markTarget(char.marks ??= {}, target, ctx, C.markCap, C.markTime);
  },
  // #endregion

  // #region DEATH
  onDeath(char: Mongshil) { char.marks = char.toxins = char.scissors = undefined; char.slashLeft = 0; },
  // #endregion

  // #region RENDER
  onRenderBackground(char: Mongshil, canvas, _width, _height, frame) {
    const radius = scaleSkillDistance(char, C.radius);
    for (const center of char.toxins?.centers ?? []) {
      const active = char.toxins?.active;
      ring(canvas, center, radius, active ? '#a6ea5a' : '#f8eb72', !active);
      if (!active) {
        reticle(canvas, center, radius * 0.57, '#e7f37e', 0, 1.6);
        continue;
      }
      aura(canvas, center, radius, '#91e347', 0.37);
      for (let i = 0; i < 7; i++) {
        const angle = i * 2.4 + visualPhase(frame, 0.5);
        disc(canvas, polar(center, angle, radius * (0.27 + (i % 4) * 0.14)), 3 + i % 3, '#c7f775', 0.65);
      }
    }
  },
  onRenderExtra(char: Mongshil, canvas) {
    for (const mark of Object.values(char.marks ?? {})) {
      for (let i = 0; i < mark.count; i++) diamond(canvas,
        { x: mark.point.x + (i - (mark.count - 1) / 2) * 8, y: mark.point.y }, 4, '#dcff90', 0, 1.6);
    }
    if (char.slashLeft && char.scissors) {
      const angle = direction(char, char.scissors);
      for (const offset of [-0.24, 0.24]) {
        path(canvas, [polar(char, angle + offset, 9), polar(char.scissors, angle - offset, 14)], '#f5ffbe', 3);
      }
    }
  },
  getStatusEffects(char: Mongshil, time = 0) {
    const zone = char.toxins;
    if (!zone || zone.closes <= time) return [];
    return zone.active ? [status(char, '독성 영역', zone.closes - time, C.duration)]
      : [status(char, '독성 병 착탄 예고', zone.opens - time, C.warning)];
  },
  getStatusEffectsOnTarget(source: Mongshil, target, time) {
    const mark = source.marks?.[target.id];
    const zone = source.toxins;
    const inZone = zone?.active && zone.closes > time && zone.dotBudget > 0 &&
      zone.centers.some((center) => distance(center, target) <= scaleSkillDistance(source, C.radius));
    return [
      ...(mark && mark.expires > time
        ? [status(source, `촉매 ${mark.count}/${C.markCap}`, mark.expires - time, C.markTime, 'debuff')] : []),
      ...(inZone ? [status(source, '독성 영역', zone.closes - time, C.duration, 'debuff')] : []),
    ];
  },
  // #endregion
};
