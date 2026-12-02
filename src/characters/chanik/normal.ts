import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';
import { isEnemy } from '../targeting';
import { predictBounce } from '../kinetics';

import { scaleSkillDistance, clock, distance, findSkillEnemy, ring, skillHit, status, type Point } from '../combatActions';
import { arc, arcs, aura, chevron, path, polar, reticle, unitProgress, visualPhase } from '../combatVisuals';

// #region TYPES
type Shell = Point & { impactAt: number; fadesAt: number; impacted: boolean };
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
  shells: 3, range: 365, spacing: 0.75, predict: 0.35, warning: 0.55, radius: 64,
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
  detailedDescription: '세 번의 예측 포격으로 이동 가능한 공간을 줄인다.',
  passiveDescription: `착탄 지대가 겹쳐도 같은 대상의 지속 피해 틱은 한 번만 실행한다.`,
  skillDescription: `${C.range}px 안의 적을 ${C.predict}초 앞서 예측해 ${C.spacing}초 간격으로 포탄 ${C.shells}발을 발사한다. ${C.warning}초 후 반경 ${C.radius}px에 피해 ${C.damage}, 이후 ${C.zoneTime}초간 ${C.tick}초마다 ${C.tickDamage}. 대상당 상한 ${C.targetCap}, 재장전 ${C.reload}초.`,
  profile: {
    archetype: '영역', secondary: '지속', trigger: 'gauge-in-range',
    movement: '세 번의 예측 포격으로 이동 가능한 공간을 줄인다.', strength: '저속 상대와 좁은 교전 구간', weakness: '착탄 전에 방향을 바꾸는 고속 상대',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Chanik, ctx) { return !!findSkillEnemy(char, ctx, C.range); },
  onSkillTrigger(char: Chanik, ctx) {
    char.barrage = { launched: 0, nextShot: clock(ctx), shells: [], damage: {}, nextTick: {} };
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Chanik, _dt, ctx) {
    const barrage = char.barrage;
    if (!barrage) return;
    const now = clock(ctx);
    if (barrage.launched < C.shells && now >= barrage.nextShot) {
      const enemy = findSkillEnemy(char, ctx, C.range);
      if (enemy) barrage.shells.push({ ...predictBounce(enemy, C.predict, ctx), impactAt: now + C.warning,
        fadesAt: now + C.warning + C.zoneTime, impacted: false });
      barrage.launched++;
      barrage.nextShot += C.spacing;
      if (barrage.launched === C.shells) barrage.reloadUntil = now + C.warning + C.reload;
    }
    for (let index = barrage.shells.length - 1; index >= 0; index--) {
      if (now >= barrage.shells[index].fadesAt) barrage.shells.splice(index, 1);
    }
    for (const shell of barrage.shells) {
      if (shell.impacted || now < shell.impactAt) continue;
      shell.impacted = true;
      for (const target of ctx.characters) {
        if (isEnemy(char, target) && distance(shell, target) <= scaleSkillDistance(char, C.radius)) {
          hit(char, target, C.damage, 'area', barrage, ctx);
          barrage.nextTick[target.id] ??= now + C.tick;
        }
      }
      ctx.createExplosion(shell.x, shell.y, char.color, 12);
    }
    for (const target of ctx.characters) {
      if (!isEnemy(char, target) || !barrage.shells.some((shell) => shell.impacted && now < shell.fadesAt && distance(shell, target) <= scaleSkillDistance(char, C.radius))) continue;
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
      ring(canvas, shell, radius, shell.impacted ? '#ed811f' : '#ffd26f', !shell.impacted);
      if (!shell.impacted) {
        reticle(canvas, shell, radius * 0.63, '#ffd26f', visualPhase(frame, 0.5), 1.6);
        for (const angle of [-Math.PI / 2, 0, Math.PI / 2, Math.PI]) chevron(canvas, polar(shell, angle, radius - 9), angle + Math.PI, 8, '#fff2b8');
        const p = unitProgress(1 - (shell.impactAt - frame.time) / C.warning);
        arc(canvas, shell, radius, -Math.PI / 2, Math.PI * 2 * p, '#fff4bc', 3);
      } else {
        const age = frame.time - shell.impactAt;
        aura(canvas, shell, radius, '#ff713c', 0.45);
        if (age < 0.30) {
          const shock = frame.reducedMotion ? radius : radius * unitProgress(age / 0.30);
          arc(canvas, shell, shock, 0, Math.PI * 2, '#fff3ce', 4, 0.75);
        }
        arcs(canvas, shell, radius * 0.72, '#ffc276', 5, visualPhase(frame, 0.35), 0.65, 1.7, 0.62);
      }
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
  getStatusEffects(char: Chanik) {
    return char.barrage ? [status(char, char.barrage.reloadUntil ? '재장전' : `포격 ${char.barrage.launched}/${C.shells}`, C.reload)] : [];
  },
  // #endregion
};
