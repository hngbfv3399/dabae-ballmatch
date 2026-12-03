import type { CharacterState, PlayableCharacterConfig } from '../character.interface';

import { getBasicAttackStats, rollBasicAttack } from '../../maingame/battleItems';
import { scaleSkillDistance, advanceShot, aim, clock, degrees, direction, distance, findSkillEnemy, isInterrupted, point, renderShot, shoot, status, type Point, type Shot } from '../combatActions';
import { arc, arcs, aura, path, polar, visualPhase } from '../combatVisuals';

// #region TYPES
type Smoke = Point & { expires: number; hits: number; ready: Record<string, number> };
type Hyeonkun = CharacterState & { smoke?: Smoke; shots?: Shot[]; now?: number; revealUntil?: number; recoverAt?: number; steerAt?: number };
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 130, attackPower: 11, defense: 0, criticalChance: 0.14, baseAttackRange: 190, radius: 32, speed: 1.30 },
  chargeSeconds: 7.5,
  physics: { mass: 0.92, rebound: 0.96, recovery: 1.05, maxSpeedRatio: 3.10 },
  damageTakenPercent: { melee: 100, projectile: 96, precision: 100, impact: 100, area: 106, disruption: 100, attrition: 104 },
  throwSpeed: 580, throwReach: 250, throwRadius: 5, deployRange: 160, radius: 100,
  duration: 4, reveal: 0.7, bonus: 5, interval: 1.2, cap: 4, turn: degrees(15),
  steerInterval: 0.5, recovery: 1,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function hidden(char: Hyeonkun) {
  return !!char.smoke && (char.now ?? 0) >= (char.revealUntil ?? 0) && distance(char, char.smoke) <= scaleSkillDistance(char, C.radius);
}
// #endregion

export const hyeonkunConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'hyeonkun',
  name: '현쿤',
  color: '#78cbbb',
  role: 'Sniper',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '기본 투척', kind: 'projectile' }, { label: '스모크 앰부시', kind: 'projectile' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '스모크 앰부시',
  detailedDescription: '연막으로 자동 조준을 피하며 노출과 투척 타이밍을 조절한다.',
  passiveDescription: `기본 투척 탐색 ${C.stats.baseAttackRange}px, 최대 비행 ${C.throwReach}px, 탄속 ${C.throwSpeed}px/s. 연막 속에선 자동 표적에서 숨으며 평타를 던지면 ${C.reveal}초 노출된다.`,
  skillDescription: `${C.deployRange}px 이내에 반경 ${C.radius}px 연막을 ${C.duration}초 만든다. 연막 안의 적에게 투척 적중 시 추가 피해 ${C.bonus}, 대상별 ${C.interval}초 간격과 연막당 ${C.cap}회 한도.`,
  profile: {
    archetype: '원거리', secondary: '회피', trigger: 'gauge-in-range',
    movement: '연막으로 자동 조준을 피하며 노출과 투척 타이밍을 조절한다.', strength: '자동 표적을 요구하는 단일 공격', weakness: '연막 자체를 때리는 광역과 지속 압박',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Hyeonkun, ctx) { return clock(ctx) >= (char.recoverAt ?? 0) && !!findSkillEnemy(char, ctx, C.throwReach); },
  onSkillTrigger(char: Hyeonkun, ctx) {
    const target = findSkillEnemy(char, ctx, C.deployRange);
    const center = target ? { x: (char.x + target.x) / 2, y: (char.y + target.y) / 2 } : point(char);
    char.smoke = { ...center, expires: clock(ctx) + C.duration, hits: 0, ready: {} };
    char.steerAt = clock(ctx);
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Hyeonkun, dt, ctx) {
    const now = clock(ctx);
    char.now = now;
    if (char.smoke && now >= char.smoke.expires) {
      char.smoke = undefined;
      char.recoverAt = now + C.recovery;
      char.skillActive = false;
    }
    const cloud = char.smoke;
    if (cloud && distance(char, cloud) > scaleSkillDistance(char, C.radius) && now >= (char.steerAt ?? 0) && !isInterrupted(char)) {
      aim(char, cloud, C.turn);
      char.steerAt = now + C.steerInterval;
    }
    char.shots = char.shots?.filter((shot) => {
      const { target, ended } = advanceShot(char, shot, dt, ctx);
      if (!target) return !ended;
      const bonus = cloud && cloud.hits < C.cap && now >= (cloud.ready[target.id] ?? 0) && distance(cloud, target) <= scaleSkillDistance(char, C.radius);
      const dealt = ctx.dealHpDamage(char, target, shot.damage + (bonus ? C.bonus : 0), { kind: 'projectile', text: bonus ? '연막 투척' : '재떨이' });
      if (bonus && dealt > 0) {
        cloud.hits++;
        cloud.ready[target.id] = now + C.interval;
      }
      return false;
    });
  },
  isTargetable(char: Hyeonkun) { return !hidden(char); },
  // #endregion

  // #region BASIC_ATTACK
  replaceBasicAttack(char: Hyeonkun, target, ctx) {
    const { damage } = rollBasicAttack(getBasicAttackStats(char), ctx.random);
    (char.shots ??= []).push(shoot(char, direction(char, target), C.throwSpeed, C.throwReach, C.throwRadius, damage));
    char.revealUntil = clock(ctx) + C.reveal;
  },
  // #endregion

  // #region DEATH
  onDeath(char: Hyeonkun) { char.smoke = char.shots = undefined; char.revealUntil = char.recoverAt = 0; },
  // #endregion

  // #region RENDER
  onRenderBackground(char: Hyeonkun, canvas, _width, _height, frame) {
    const radius = scaleSkillDistance(char, C.radius);
    const smoke = char.smoke;
    if (!smoke) return;
    arc(canvas, smoke, radius, 0, Math.PI * 2, '#9ed9cb', 1.6, 0.46);
    aura(canvas, smoke, radius, '#879f9f', 0.46);
    for (let i = 0; i < 6; i++) {
      const angle = i * Math.PI / 3 + visualPhase(frame, 0.53);
      aura(canvas, polar(smoke, angle, radius * 0.48), radius * 0.49, i % 2 ? '#9eb5ac' : '#6e9692', 0.29);
    }
    arcs(canvas, smoke, radius * 0.86, '#cbe9de', 4, visualPhase(frame, 0.35), 0.63, 1.3, 0.36);
  },
  onRenderExtra(char: Hyeonkun, canvas, radius, frame) {
    if (hidden(char)) arcs(canvas, char, radius + 7, '#c4eadd', 3, visualPhase(frame, -0.55), 0.48, 1.7);
    for (const shot of char.shots ?? []) {
      const angle = Math.atan2(shot.vy, shot.vx);
      path(canvas, [polar(shot, angle + Math.PI, 42), shot], '#bbd6cc', 5, 0.5);
      renderShot(canvas, shot, '#98e0ce');
    }
  },
  onPreRender(char: Hyeonkun, canvas) { if (hidden(char)) canvas.globalAlpha *= 0.5; },
  getStatusEffects(char: Hyeonkun) {
    if (!char.smoke) return [];
    const concealed = hidden(char);
    return [status(char, concealed ? '은폐' : '연막', char.smoke.expires - (char.now ?? 0), C.duration,
      concealed ? 'buff' : 'effect')];
  },
  // #endregion
};
