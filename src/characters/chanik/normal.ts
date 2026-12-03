import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';
import { isEnemy } from '../targeting';

import { scaleSkillDistance, clock, distance, findSkillEnemy, ring, skillHit, status, type Point } from '../combatActions';
import { arc, arcs, aura, path, unitProgress, visualPhase } from '../combatVisuals';

// #region TYPES
type Shell = Point & { impactAt: number; fadesAt: number };
type Barrage = { launched: number; nextShot: number; reloadUntil?: number; shells: Shell[];
  damage: Record<string, number>; nextTick: Record<string, number> };
type Chanik = CharacterState & { barrage?: Barrage };
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 139, attackPower: 12, defense: 0, criticalChance: 0, baseAttackRange: 45, radius: 37, speed: 1.18 },
  chargeSeconds: 9.5,
  physics: { mass: 1.20, rebound: 0.90, recovery: 0.80, maxSpeedRatio: 2.80 },
  damageTakenPercent: { melee: 100, projectile: 100, precision: 103, impact: 100, area: 96, disruption: 100, attrition: 100 },
  shells: 3, range: 365, spacing: 0.75, radius: 64,
  damage: 8, zoneTime: 1.8, tick: 0.6, tickDamage: 2, targetCap: 27, reload: 2.7,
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

function fireShell(char: Chanik, barrage: Barrage, now: number, ctx: CharacterBehaviorContext) {
  const enemy = findSkillEnemy(char, ctx, C.range);
  barrage.launched++;
  barrage.nextShot += C.spacing;
  if (barrage.launched === C.shells) barrage.reloadUntil = now + C.reload;
  if (!enemy) return;

  const shell = { x: enemy.x, y: enemy.y, impactAt: now, fadesAt: now + C.zoneTime };
  barrage.shells.push(shell);
  const radius = scaleSkillDistance(char, C.radius);
  for (const target of ctx.characters) {
    if (char.isDead) break;
    if (isEnemy(char, target) && distance(shell, target) <= radius) {
      hit(char, target, C.damage, 'area', barrage, ctx);
      barrage.nextTick[target.id] ??= now + C.tick;
    }
  }
  ctx.createExplosion(shell.x, shell.y, char.color, 12);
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
  detailedDescription: '세 번의 순차 포격으로 이동 가능한 공간을 줄인다.',
  passiveDescription: `착탄 지대가 겹쳐도 같은 대상의 지속 피해 틱은 한 번만 실행한다.`,
  skillDescription: `발동 즉시 ${C.range}px 안의 적이 있는 위치에 첫 포탄을 떨어뜨린다. ${C.spacing}초 간격으로 표적을 다시 찾아 총 ${C.shells}발을 투하한다. 반경 ${C.radius}px에 착탄 피해 ${C.damage}, 이후 ${C.zoneTime}초간 ${C.tick}초마다 ${C.tickDamage}. 대상당 상한 ${C.targetCap}, 재장전 ${C.reload}초.`,
  profile: {
    archetype: '영역', secondary: '지속', trigger: 'gauge-in-range',
    movement: '세 번의 순차 포격으로 이동 가능한 공간을 줄인다.', strength: '적이 모이는 좁은 교전 구간', weakness: '잔류 지대를 빠르게 벗어나거나 포격 사거리 밖을 유지하는 적',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Chanik, ctx) { return !!findSkillEnemy(char, ctx, C.range); },
  onSkillTrigger(char: Chanik, ctx) {
    const now = clock(ctx);
    const barrage: Barrage = { launched: 0, nextShot: now, shells: [], damage: {}, nextTick: {} };
    char.barrage = barrage;
    fireShell(char, barrage, now, ctx);
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Chanik, _dt, ctx) {
    const barrage = char.barrage;
    if (!barrage) return;
    const now = clock(ctx);
    if (barrage.launched < C.shells && now >= barrage.nextShot) {
      fireShell(char, barrage, now, ctx);
      if (char.isDead) return;
    }
    for (let index = barrage.shells.length - 1; index >= 0; index--) {
      if (now >= barrage.shells[index].fadesAt) barrage.shells.splice(index, 1);
    }
    for (const target of ctx.characters) {
      if (char.isDead) return;
      if (!isEnemy(char, target) || !barrage.shells.some((shell) => distance(shell, target) <= scaleSkillDistance(char, C.radius))) continue;
      const due = barrage.nextTick[target.id] ??= now + C.tick;
      if (now >= due) {
        hit(char, target, C.tickDamage, 'attrition', barrage, ctx);
        barrage.nextTick[target.id] = now + C.tick;
      }
    }
    if (barrage.reloadUntil !== undefined && now >= barrage.reloadUntil) {
      char.barrage = undefined;
      char.skillActive = false;
    }
  },
  // #endregion

  // #region DEATH
  onDeath(char: Chanik) { char.barrage = undefined; },
  // #endregion

  // #region RENDER
  onRenderBackground(char: Chanik, canvas, _width, _height, frame) {
    const radius = scaleSkillDistance(char, C.radius);
    for (const shell of char.barrage?.shells ?? []) {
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
  onRenderExtra(char: Chanik, canvas, radius) {
    const barrage = char.barrage;
    if (!barrage) return;
    for (let shot = 0; shot < C.shells; shot++) {
      const x = char.x + (shot - 1) * 10;
      const y = char.y + radius + 12;
      path(canvas, [{ x, y }, { x, y: y + 8 }], shot < barrage.launched ? '#776047' : '#ffcf67', 5);
    }
  },
  getStatusEffects(char: Chanik, time = 0) {
    const barrage = char.barrage;
    if (!barrage) return [];
    if (barrage.reloadUntil !== undefined) return [status(char, '재장전', barrage.reloadUntil - time, C.reload)];
    return [status(char, `포격 ${barrage.launched}/${C.shells}`, barrage.nextShot - time, C.spacing)];
  },
  getStatusEffectsOnTarget(source: Chanik, target, time) {
    const barrage = source.barrage;
    if (!barrage || (barrage.damage[target.id] ?? 0) >= C.targetCap) return [];
    const radius = scaleSkillDistance(source, C.radius);
    const until = barrage.shells.reduce((latest, shell) => shell.impactAt <= time && distance(shell, target) <= radius
      ? Math.max(latest, shell.fadesAt) : latest, time);
    return until > time ? [status(source, '잔류 포격 지대', until - time, C.zoneTime, 'debuff')] : [];
  },
  // #endregion
};
