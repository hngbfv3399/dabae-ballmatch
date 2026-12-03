import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';
import { clock, degrees, direction, distance, findSkillEnemy, point, ring, scaleSkillDistance, skillHit, status, type Point } from '../combatActions';
import { arc, disc, path, polar, unitProgress } from '../combatVisuals';
import { predictBounce } from '../kinetics';
import { isEnemy } from '../targeting';

// #region TYPES
type Crosscut = Point & {
  heading: number;
  fired: number;
  nextAt: number;
  lastAt?: number;
  damage: Record<string, number>;
};
type Seun = CharacterState & { crosscut?: Crosscut };
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 144, attackPower: 14, defense: 0, criticalChance: 0, baseAttackRange: 46, radius: 34, speed: 1.44 },
  chargeSeconds: 8.5,
  physics: { mass: 1.04, rebound: 0.98, recovery: 0.98, maxSpeedRatio: 3.15 },
  damageTakenPercent: { melee: 100, projectile: 102, precision: 105, impact: 100, area: 96, disruption: 100, attrition: 100 },
  radius: 185, sectorDegrees: 70, turn: degrees(90),
  windup: 0.65, interval: 0.6, waves: 4, waveDamage: 6, damageCap: 18, flashTime: 0.18,
  clockEpsilon: 1e-9,
} as const;
const C = SKILL_CONSTANTS;
const HALF_SECTOR = degrees(C.sectorDegrees / 2);
// #endregion

// #region HELPERS
function findAimPoint(char: Seun, ctx: CharacterBehaviorContext) {
  const target = findSkillEnemy(char, ctx, C.radius);
  if (!target) return;
  const predicted = predictBounce(target, C.windup, ctx);
  if (distance(char, predicted) <= scaleSkillDistance(char, C.radius)) return predicted;
}

function axis(field: Crosscut, wave: number) {
  return field.heading + wave % 2 * C.turn;
}

function inSectors(field: Crosscut, target: Point, radius: number, heading: number) {
  const range = distance(field, target);
  if (range > radius) return false;
  const projection = (target.x - field.x) * Math.cos(heading) + (target.y - field.y) * Math.sin(heading);
  return Math.abs(projection) >= range * Math.cos(HALF_SECTOR);
}

function release(char: Seun, field: Crosscut, ctx: CharacterBehaviorContext) {
  const radius = scaleSkillDistance(char, C.radius);
  const heading = axis(field, field.fired);
  for (const target of ctx.characters) {
    if (char.isDead || ctx.isGameOver) break;
    if (!isEnemy(char, target) || !inSectors(field, target, radius, heading)) continue;
    const used = field.damage[target.id] ?? 0;
    const amount = Math.min(C.waveDamage, C.damageCap - used);
    if (amount <= 0) continue;
    field.damage[target.id] = used + amount;
    skillHit(ctx, char, target, amount, 'area');
  }
}

function drawSector(canvas: CanvasRenderingContext2D, center: Point, radius: number,
  heading: number, color: string, fillOpacity: number, lineOpacity: number) {
  const start = heading - HALF_SECTOR;
  const end = heading + HALF_SECTOR;
  canvas.save();
  canvas.globalAlpha *= fillOpacity;
  canvas.fillStyle = color;
  canvas.beginPath();
  canvas.moveTo(center.x, center.y);
  canvas.arc(center.x, center.y, radius, start, end);
  canvas.closePath();
  canvas.fill();
  canvas.restore();

  path(canvas, [polar(center, start, radius), center, polar(center, end, radius)], color, 1.4, lineOpacity);
  arc(canvas, center, radius, start, end - start, color, 2.4, lineOpacity);
}
// #endregion

export const seunConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'seun',
  name: '세운',
  color: '#ed6577',
  role: 'Nuker',
  ...C.stats,
  physics: C.physics,
  skillChargeRate: 100 / C.chargeSeconds,
  damageSources: [{ label: '교차 참격', kind: 'area' }],
  damageTakenPercent: C.damageTakenPercent,
  skillName: '교차 참격',
  detailedDescription: '같은 자리에서 참격 방향을 번갈아 바꿔 적의 이동 경로를 압박한다.',
  passiveDescription: '가장 가까운 적이 첫 참격 때 영역에 남을 것으로 예상되면 시전한다. 첫 참격 방향은 적의 예상 위치로 고정된다.',
  skillDescription: `충전 후 ${C.radius}px 안의 적을 향해 열린 영역을 설치한다. ${C.windup}초 예고 후 마주 보는 ${C.sectorDegrees}도 부채꼴 두 곳을 베고, ${C.interval}초마다 직각 방향으로 번갈아 총 ${C.waves}회 참격한다. 적에게 회당 광역 피해 ${C.waveDamage}, 시전당 대상별 기본 피해 상한 ${C.damageCap}.`,
  profile: {
    archetype: '영역', secondary: '지속', trigger: 'gauge-in-range',
    movement: '참격 영역은 시전 지점에 남고 세운은 계속 이동한다.',
    strength: '벽에 막혀 오래 머무는 적과 좁게 모인 적',
    weakness: '측면 안전 구간으로 빠르게 튕기거나 바깥에서 견제하는 적',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Seun, ctx) { return !!findAimPoint(char, ctx); },
  onSkillTrigger(char: Seun, ctx) {
    const aimPoint = findAimPoint(char, ctx);
    if (!aimPoint) {
      char.skillActive = false;
      return;
    }
    char.crosscut = { ...point(char), heading: direction(char, aimPoint), fired: 0,
      nextAt: clock(ctx) + C.windup, damage: {} };
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Seun, _dt, ctx) {
    const field = char.crosscut;
    if (!field) return;
    const now = clock(ctx);
    if (field.fired < C.waves && now + C.clockEpsilon >= field.nextAt) {
      release(char, field, ctx);
      if (char.isDead) return;
      field.fired++;
      field.lastAt = now;
      field.nextAt = field.fired === C.waves ? now + C.flashTime : field.nextAt + C.interval;
    }
    if (field.fired === C.waves && now + C.clockEpsilon >= field.nextAt) {
      char.crosscut = undefined;
      char.skillActive = false;
    }
  },
  // #endregion

  // #region DEATH
  onDeath(char: Seun) { char.crosscut = undefined; },
  // #endregion

  // #region RENDER
  onRenderBackground(char: Seun, canvas, _width, _height, frame) {
    const field = char.crosscut;
    if (!field) return;
    const radius = scaleSkillDistance(char, C.radius);
    ring(canvas, field, radius, '#c14659');
    disc(canvas, field, 3.5, '#fb8190');

    if (field.fired < C.waves) {
      const heading = axis(field, field.fired);
      const interval = field.fired === 0 ? C.windup : C.interval;
      const progress = unitProgress(1 - (field.nextAt - frame.time) / interval);
      const intensity = frame.reducedMotion ? 0.16 : 0.10 + progress * 0.12;
      for (const angle of [heading, heading + Math.PI]) {
        drawSector(canvas, field, radius, angle, '#ff526a', intensity, 0.84);
      }
    }
    if (field.lastAt !== undefined) {
      const remaining = unitProgress(1 - (frame.time - field.lastAt) / C.flashTime);
      if (remaining <= 0) return;
      const heading = axis(field, field.fired - 1);
      for (const angle of [heading, heading + Math.PI]) {
        drawSector(canvas, field, radius, angle, '#fff0eb', remaining * 0.23, remaining);
        if (!frame.reducedMotion) {
          path(canvas, [field, polar(field, angle, radius)], '#fff4ef', 3.2, remaining);
          path(canvas, [polar(field, angle, radius * 0.33), polar(field, angle + HALF_SECTOR * 0.46, radius * 0.84)],
            '#ffb2b5', 1.4, remaining);
        }
      }
    }
  },
  getStatusEffects(char: Seun, time = 0) {
    const field = char.crosscut;
    if (!field) return [];
    return [status(char, `${char.skillName} · ${field.fired}/${C.waves}`, field.nextAt - time)];
  },
  getStatusEffectsOnTarget(source: Seun, target, time) {
    const field = source.crosscut;
    if (!field || field.fired >= C.waves || (field.damage[target.id] ?? 0) >= C.damageCap ||
        !inSectors(field, target, scaleSkillDistance(source, C.radius), axis(field, field.fired))) return [];
    return [status(source, '참격 예고', field.nextAt - time, undefined, 'debuff')];
  },
  // #endregion
};
