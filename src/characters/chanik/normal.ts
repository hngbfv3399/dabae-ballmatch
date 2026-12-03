import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';
import { isEnemy } from '../targeting';

import { scaleSkillDistance, clock, distance, findSkillEnemy, ring, skillHit, status, type Point } from '../combatActions';
import { arc, arcs, aura, unitProgress, visualPhase } from '../combatVisuals';

// #region TYPES
type Shell = Point & { impactAt: number; fadesAt: number; radius?: number };
type Barrage = { reloadUntil: number; shells: Shell[];
  damage: Record<string, number>; nextTick: Record<string, number> };
type Chanik = CharacterState & { barrage?: Barrage };
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 139, attackPower: 12, defense: 0, criticalChance: 0, baseAttackRange: 45, radius: 37, speed: 1.18 },
  chargeSeconds: 9.5,
  physics: { mass: 1.20, rebound: 0.90, recovery: 0.80, maxSpeedRatio: 2.80 },
  damageTakenPercent: { melee: 100, projectile: 100, precision: 103, impact: 100, area: 96, disruption: 100, attrition: 100 },
  range: 365, radius: 128, recordedLegacyRadius: 64,
  damage: 16, zoneTime: 1.8, tick: 0.6, tickDamage: 3, targetCap: 22, reload: 2.4,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function hit(char: Chanik, target: CharacterState, damage: number, kind: 'area' | 'attrition',
  barrage: Barrage, ctx: CharacterBehaviorContext) {
  const used = barrage.damage[target.id] ?? 0;
  const amount = Math.min(damage, C.targetCap - used);
  if (amount <= 0) return;
  barrage.damage[target.id] = used + amount;
  skillHit(ctx, char, target, amount, kind);
}

function shellRadius(source: Chanik, shell: Shell) {
  return shell.radius ?? scaleSkillDistance(source, C.recordedLegacyRadius);
}
// #endregion

export const chanikConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'chanik',
  name: '찬익',
  color: '#4b5320',
  role: 'Nuker',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '포화 제압 작전', kind: 'area' }, { label: '포화 제압 작전', kind: 'attrition' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '포화 제압 작전',
  detailedDescription: '적이 모인 곳을 한 번의 광역 포격으로 제압한다.',
  passiveDescription: `잔류 포격 지대는 착탄 위치에 고정되며 대상당 총 기본 피해는 최대 ${C.targetCap}입니다.`,
  skillDescription: `발동 즉시 ${C.range}px 안의 가장 가까운 적 위치에 포탄 1발을 떨어뜨린다. 반경 ${C.radius}px에 착탄 피해 ${C.damage}, 이후 ${C.zoneTime}초간 ${C.tick}초마다 ${C.tickDamage}. 지대가 사라지면 ${C.reload}초간 재장전한다.`,
  profile: {
    archetype: '영역', secondary: '지속', trigger: 'gauge-in-range',
    movement: '적의 현재 위치에 포탄을 한 발 떨어뜨리고 착탄 위치의 잔류 지대로 공간을 제어한다.',
    strength: '적이나 소환물이 모이는 교전 구간', weakness: '잔류 지대를 빠르게 벗어나거나 포격 사거리 밖을 유지하는 적',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Chanik, ctx) { return !!findSkillEnemy(char, ctx, C.range); },
  onSkillTrigger(char: Chanik, ctx) {
    const enemy = findSkillEnemy(char, ctx, C.range);
    if (!enemy) {
      char.skillActive = false;
      return;
    }
    const now = clock(ctx);
    const shell = { x: enemy.x, y: enemy.y, impactAt: now, fadesAt: now + C.zoneTime, radius: scaleSkillDistance(char, C.radius) };
    const barrage: Barrage = { reloadUntil: shell.fadesAt + C.reload, shells: [shell], damage: {}, nextTick: {} };
    char.barrage = barrage;
    for (const target of ctx.characters) {
      if (char.isDead) break;
      if (isEnemy(char, target) && distance(shell, target) <= shell.radius) {
        hit(char, target, C.damage, 'area', barrage, ctx);
        barrage.nextTick[target.id] = now + C.tick;
      }
    }
    ctx.createExplosion(shell.x, shell.y, char.color, 12);
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Chanik, _dt, ctx) {
    const barrage = char.barrage;
    if (!barrage) return;
    const now = clock(ctx);
    if (now >= barrage.reloadUntil) {
      char.barrage = undefined;
      char.skillActive = false;
      return;
    }
    const [shell] = barrage.shells;
    if (now >= shell.fadesAt) return;
    const radius = shellRadius(char, shell);
    for (const target of ctx.characters) {
      if (char.isDead) return;
      if (!isEnemy(char, target) || distance(shell, target) > radius) continue;
      const due = barrage.nextTick[target.id] ??= now + C.tick;
      if (now >= due) {
        hit(char, target, C.tickDamage, 'attrition', barrage, ctx);
        barrage.nextTick[target.id] = now + C.tick;
      }
    }
  },
  // #endregion

  // #region DEATH
  onDeath(char: Chanik) { char.barrage = undefined; },
  // #endregion

  // #region RENDER
  onRenderBackground(char: Chanik, canvas, _width, _height, frame) {
    for (const shell of char.barrage?.shells ?? []) {
      if (frame.time >= shell.fadesAt) continue;
      const radius = shellRadius(char, shell);
      ring(canvas, shell, radius, '#ed811f');
      const age = frame.time - shell.impactAt;
      aura(canvas, shell, radius, '#ff713c', 0.45);
      if (age < 0.30) {
        const shock = frame.reducedMotion ? radius : radius * unitProgress(age / 0.30);
        arc(canvas, shell, shock, 0, Math.PI * 2, '#fff3ce', 4, 0.75);
      }
      arcs(canvas, shell, radius * 0.72, '#ffc276', 5, visualPhase(frame, 0.35), 0.65, 1.7, 0.62);
    }
  },
  getStatusEffects(char: Chanik, time = 0) {
    const barrage = char.barrage;
    if (!barrage) return [];
    const [shell] = barrage.shells;
    if (shell && shell.fadesAt > time) return [status(char, '잔류 포격 지대', shell.fadesAt - time, C.zoneTime)];
    if (barrage.reloadUntil !== undefined) return [status(char, '재장전', barrage.reloadUntil - time, C.reload)];
    return [];
  },
  getStatusEffectsOnTarget(source: Chanik, target, time) {
    const barrage = source.barrage;
    if (!barrage || (barrage.damage[target.id] ?? 0) >= C.targetCap) return [];
    const until = barrage.shells.reduce((latest, shell) => shell.impactAt <= time && distance(shell, target) <= shellRadius(source, shell)
      ? Math.max(latest, shell.fadesAt) : latest, time);
    return until > time ? [status(source, '잔류 포격 지대', until - time, C.zoneTime, 'debuff')] : [];
  },
  // #endregion
};
