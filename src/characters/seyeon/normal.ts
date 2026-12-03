import type { CharacterState, PlayableCharacterConfig } from '../character.interface';
import { isEnemy } from '../targeting';

import { status, scaleSkillDistance, clock, distance, findSkillEnemy, label, markTarget, percent, skillHit, updateMarks, type TimedMark } from '../combatActions';
import { arc, aura, disc, polar, visualPhase } from '../combatVisuals';

// #region TYPES
type Seyeon = CharacterState & {
  marks?: Record<string, TimedMark>; charmed?: string[]; slows?: Record<string, number>;
  beats?: number; beatTimer?: number; beatFlash?: number; now?: number;
};
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 142, attackPower: 13, defense: 0, criticalChance: 0, baseAttackRange: 46, radius: 33, speed: 1.40 },
  chargeSeconds: 7.0,
  physics: { mass: 0.90, rebound: 1.02, recovery: 1.10, maxSpeedRatio: 3.20 },
  damageTakenPercent: { melee: 100, projectile: 105, precision: 105, impact: 100, area: 100, disruption: 94, attrition: 98 },
  marks: 3, markLife: 4, beats: 4, spacing: 0.8, firstBeat: 0.18, duration: 3.2, range: 150, damage: 5,
  speed: 0.12, slow: 0.18, slowTime: 0.45, charm: 0.65, finisher: 5, flash: 0.22,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS

// #endregion

export const seyeonConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'seyeon',
  name: '세연',
  color: '#ff66b2',
  role: 'Disabler',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '리듬 오브 템테이션', kind: 'disruption' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '리듬 오브 템테이션',
  detailedDescription: '같은 적을 연속 박자로 맞혀 짧은 매혹과 추가 타격을 만든다.',
  passiveDescription: `파동에 맞은 적에게 최대 ${C.marks}단계 리듬 표식을 남긴다. 표식은 ${C.markLife}초 유지된다.`,
  skillDescription: `${C.spacing}초 간격으로 반경 ${C.range}px 파동 ${C.beats}회, 회당 피해 ${C.damage}. 홀수 박자는 자신의 속도 +${percent(C.speed)}%, 짝수 박자는 적을 ${C.slowTime}초간 ${percent(C.slow)}% 감속한다. 표식 ${C.marks}개를 소모해 ${C.charm}초 매혹과 추가 피해 ${C.finisher}.`,
  profile: {
    archetype: '제어', secondary: '지속', trigger: 'gauge-in-range',
    movement: '같은 적을 연속 박자로 맞혀 짧은 매혹과 추가 타격을 만든다.', strength: '파동 안에서 오래 교전하는 상대', weakness: '파동 범위 밖에서 쏘는 원거리 상대',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Seyeon, ctx) { return !!findSkillEnemy(char, ctx, C.range); },
  onSkillTrigger(char: Seyeon) {
    char.beats = 0;
    char.beatTimer = C.firstBeat;
    char.charmed = [];
    char.slows = {};
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Seyeon, dt, ctx) {
    char.now = clock(ctx);
    if (char.marks) updateMarks(char.marks, ctx);
    char.beatFlash = Math.max(0, (char.beatFlash ?? 0) - dt);
    if (!char.skillActive) return;
    char.beatTimer = (char.beatTimer ?? 0) - dt;
    if (char.beatTimer > 1e-9) return;
    if ((char.beats ?? 0) === C.beats) { char.skillActive = false; return; }
    char.beats = (char.beats ?? 0) + 1;
    char.beatTimer += C.spacing;
    char.beatFlash = C.flash;
    char.marks ??= {};
    for (const target of ctx.characters) {
      if (!isEnemy(char, target) || distance(char, target) > scaleSkillDistance(char, C.range)) continue;
      if (skillHit(ctx, char, target, C.damage, 'disruption') <= 0 || target.isDead) continue;
      if (char.beats % 2 === 0) char.slows![target.id] = clock(ctx) + C.slowTime;
      if (markTarget(char.marks, target, ctx, C.marks, C.markLife) < C.marks || char.charmed!.includes(target.id)) continue;
      delete char.marks[target.id];
      char.charmed!.push(target.id);
      ctx.applyCharm(char, target, C.charm);
      skillHit(ctx, char, target, C.finisher, 'disruption');
    }
    if (char.beats === C.beats) char.beatTimer = C.duration - C.firstBeat - (C.beats - 1) * C.spacing;
  },
  getMovementMultiplier(source: Seyeon, target) {
    if (source === target && source.skillActive && (source.beats ?? 0) % 2 === 1) return 1 + C.speed;
    return (source.slows?.[target.id] ?? 0) > (source.now ?? 0) ? 1 - C.slow : 1;
  },
  // #endregion

  // #region DEATH
  onDeath(char: Seyeon) { char.marks = char.charmed = char.slows = undefined; char.beatFlash = 0; },
  // #endregion

  // #region RENDER
  onRenderExtra(char: Seyeon, canvas, _radius, frame) {
    const radius = scaleSkillDistance(char, C.range);
    if (char.beatFlash) {
      const odd = (char.beats ?? 0) % 2 === 1;
      const hue = odd ? '#ff8cd2' : '#ba94ff';
      const progress = 1 - char.beatFlash / C.flash;
      aura(canvas, char, radius, hue, 0.40);
      arc(canvas, char, radius, 0, 2 * Math.PI, hue, 2.5, 0.72);
      const wave = frame.reducedMotion ? radius * 0.75 : Math.max(1, radius * progress);
      arc(canvas, char, wave, 0, 2 * Math.PI, '#ffe5f6', 3.5, 0.57);
      for (let i = 0; i < 6; i++) {
        const note = polar(char, visualPhase(frame, 1.4) + i * Math.PI / 3, wave);
        label(canvas, note, i % 2 ? '♪' : '♫', '#ffe4f2');
      }
    }
    for (const mark of Object.values(char.marks ?? {})) {
      for (let i = 0; i < mark.count; i++) disc(canvas, { x: mark.point.x + (i - (mark.count - 1) / 2) * 7, y: mark.point.y }, 2.5, '#ffc5ef');
      label(canvas, { x: mark.point.x, y: mark.point.y - 7 }, mark.count === C.marks ? '♥' : '♪', '#ff9fda');
    }
  },
  getStatusEffects(char: Seyeon) {
    if (!char.skillActive) return [];
    const beats = char.beats ?? 0;
    return [status(char, `리듬 ${beats}/${C.beats}`), ...(beats % 2 === 1
      ? [status(char, '리듬 가속', char.beatTimer, C.spacing, 'buff')] : [])];
  },
  getStatusEffectsOnTarget(source: Seyeon, target, time) {
    const slow = (source.slows?.[target.id] ?? 0) - time;
    const mark = source.marks?.[target.id];
    return [
      ...(slow > 0 ? [status(source, '리듬 감속', slow, C.slowTime, 'debuff')] : []),
      ...(mark && mark.expires > time
        ? [status(source, `리듬 표식 ${mark.count}/${C.marks}`, mark.expires - time, C.markLife, 'debuff')] : []),
    ];
  },
  // #endregion
};
