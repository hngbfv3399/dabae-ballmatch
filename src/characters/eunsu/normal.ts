import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';
import { isEnemy } from '../targeting';
import { distanceToSegment } from '../kinetics';

import { status, scaleSkillDistance, aim, clock, degrees, distance, findSkillEnemy, isInterrupted, line, percent, point, safePosition, skillHit } from '../combatActions';
import { arcs, aura, beam, diamond, reticle, visualPhase } from '../combatVisuals';

// #region TYPES
type Eunsu = CharacterState & {
  history?: { time: number; vx: number; vy: number }[];
  clone?: CharacterState; expires?: number; swapsAt?: number; swapped?: boolean;
  hits?: number; ready?: Record<string, number>;
};
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 136, attackPower: 12, defense: 0, criticalChance: 0, baseAttackRange: 48, radius: 32, speed: 1.43 },
  chargeSeconds: 7.5,
  physics: { mass: 0.88, rebound: 0.99, recovery: 1.15, maxSpeedRatio: 3.30 },
  damageTakenPercent: { melee: 98, projectile: 98, precision: 100, impact: 100, area: 106, disruption: 100, attrition: 105 },
  hpRatio: 0.30, attackRatio: 0.45, radiusRatio: 0.85, lifetime: 7, delay: 0.45, turn: degrees(8),
  approachRange: 270, approachTurn: degrees(25), approachGauge: 65,
  connectRange: 220, crossRadius: 34, crossDamage: 8, crossInterval: 1.5, crossCap: 4,
  swapHp: 0.35, swapWarning: 0.3, spawnMargin: 3,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function spawnPosition(char: Eunsu, radius: number, ctx: CharacterBehaviorContext) {
  const spread = char.radius + radius + scaleSkillDistance(char, C.spawnMargin);
  const heading = Math.atan2(char.vy, char.vx);
  for (const offset of [Math.PI, Math.PI / 2, -Math.PI / 2, 0]) {
    const angle = heading + offset;
    const position = { x: char.x + Math.cos(angle) * spread, y: char.y + Math.sin(angle) * spread };
    if (safePosition({ ...char, radius }, position, ctx)) return position;
  }
}
function retire(char: Eunsu) {
  if (char.clone && !char.clone.isDead) {
    char.clone.isDead = true;
    char.clone.hp = 0;
  }
  char.clone = undefined;
  char.swapsAt = undefined;
  char.skillActive = false;
}
// #endregion

export const eunsuConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'eunsu',
  name: '은수',
  color: '#ff007f',
  role: 'Summoner',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '미러 더블', kind: 'disruption' }, { label: '미러 더블', kind: 'melee' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '미러 더블',
  detailedDescription: '이전 이동을 따라오는 분신과 연결선을 만들어 양쪽에서 협공한다.',
  passiveDescription: `분신과 거리가 ${C.connectRange}px 이내이고 적이 연결선 ${C.crossRadius}px 안에 있으면 피해 ${C.crossDamage}. 분신당 ${C.crossCap}회. HP ${percent(C.swapHp)}% 이하에서 1회 위치 교환을 예고한다.`,
  skillDescription: `본체 기본 HP의 ${percent(C.hpRatio)}%, 공격력 ${percent(C.attackRatio)}%인 분신 하나를 ${C.lifetime}초간 소환한다. 분신은 ${C.delay}초 지연된 이동 방향을 따라오며 기본 크기는 본체의 ${percent(C.radiusRatio)}%다. 분신은 장비와 스킬을 사용하지 않는다. 협공은 같은 대상을 ${C.crossInterval}초 간격으로 공격하고, 위치 교환은 ${C.swapWarning}초 예고한다.`,
  profile: {
    archetype: '소환', secondary: '제어', trigger: 'gauge',
    movement: '이전 이동을 따라오는 분신과 연결선을 만들어 양쪽에서 협공한다.', strength: '단일 대상을 노리는 투사체와 근접 압박', weakness: '두 개체를 함께 맞히는 광역이나 지속 피해',
  },
  // #endregion

  // #region SKILL_TRIGGER
  onSkillTrigger(char: Eunsu, ctx) {
    const radius = char.radius * C.radiusRatio;
    const position = spawnPosition(char, radius, ctx);
    if (!position) { char.expires = clock(ctx) + C.swapWarning; return; }
    const maxHp = C.stats.maxHp * C.hpRatio;
    const clone: CharacterState = {
      id: char.id + ':mirror', ownerId: char.id, name: char.name + ' 분신', color: char.color, role: char.role,
      teamId: char.teamId, combatScale: char.combatScale, radius, maxHp, hp: maxHp, speed: char.speed, physics: char.physics,
      attackPower: C.stats.attackPower * C.attackRatio, baseAttackRange: char.baseAttackRange,
      skillName: '', skillDescription: '', detailedDescription: '', skillChargeRate: 0, skillChargeFromCombat: false,
      ...position, vx: char.vx, vy: char.vy, skillGauge: 0, isDead: false, baseAttackCooldown: 0, skillCooldown: 0,
      skillActive: false, skillDurationLeft: 0, opacity: 0.55, damageTakenQueue: [], isTyping: false,
      typingTimeLeft: 0, isStunned: false, stunTimeLeft: 0, scaleMultiplier: 1, kills: 0, rank: 0,
      isMvp: false, mvpScore: 0, deathAnimationTime: 0,
    };
    char.clone = clone;
    char.expires = clock(ctx) + C.lifetime;
    char.hits = 0;
    char.ready = {};
    char.swapped = false;
    char.swapsAt = undefined;
    ctx.characters.push(clone);
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Eunsu, _dt, ctx) {
    const now = clock(ctx);
    char.history ??= [];
    char.history.push({ time: now, vx: char.vx, vy: char.vy });
    while (char.history.length > 1 && char.history[1].time <= now - C.delay) char.history.shift();
    if (!char.skillActive) return;
    const clone = char.clone;
    if ((!clone && now >= (char.expires ?? 0)) || clone?.isDead || now >= (char.expires ?? 0)) {
      retire(char);
      return;
    }
    if (!clone) return;
    const earlier = char.history[0];
    if (!isInterrupted(clone) && (earlier.vx || earlier.vy)) {
      aim(clone, { x: clone.x + earlier.vx, y: clone.y + earlier.vy }, C.turn);
    }
    if (!char.swapped && !char.restrainedBy && char.hp <= C.swapHp * char.maxHp) {
      char.swapped = true;
      char.swapsAt = now + C.swapWarning;
    }
    if (char.swapsAt !== undefined && now >= char.swapsAt) {
      char.swapsAt = undefined;
      if (!isInterrupted(char) && !isInterrupted(clone) &&
          safePosition(char, clone, ctx, clone) && safePosition(clone, char, ctx, char)) {
        const original = point(char);
        Object.assign(char, point(clone));
        Object.assign(clone, original);
        char.previousX = char.x; char.previousY = char.y;
        clone.previousX = clone.x; clone.previousY = clone.y;
      }
    }
  },
  onAfterPhysics(char: Eunsu, ctx) {
    const clone = char.clone;
    if (!clone || clone.isDead || distance(char, clone) > scaleSkillDistance(char, C.connectRange)) return;
    for (const enemy of ctx.characters) {
      if ((char.hits ?? 0) >= C.crossCap) break;
      if (!isEnemy(char, enemy) || clock(ctx) < (char.ready![enemy.id] ?? 0) ||
          distanceToSegment(enemy, char, clone) > scaleSkillDistance(char, C.crossRadius)) continue;
      char.hits = (char.hits ?? 0) + 1;
      char.ready![enemy.id] = clock(ctx) + C.crossInterval;
      skillHit(ctx, char, enemy, C.crossDamage, 'disruption');
    }
  },
  // #endregion

  // #region COLLISION
  onWallCollision(char: Eunsu, ctx) {
    if (char.skillActive || char.skillGauge < C.approachGauge || isInterrupted(char)) return;
    const target = findSkillEnemy(char, ctx, C.approachRange);
    if (target) aim(char, target, C.approachTurn);
  },
  // #endregion

  // #region DEATH
  onDeath(char: Eunsu) { retire(char); char.history = undefined; },
  // #endregion

  // #region RENDER
  onRenderExtra(char: Eunsu, canvas, radius, frame) {
    const clone = char.clone;
    if (!clone || clone.isDead) return;
    const canCrossAttack = distance(char, clone) <= scaleSkillDistance(char, C.connectRange) && (char.hits ?? 0) < C.crossCap;
    aura(canvas, clone, clone.radius * 1.55, '#ff62cf', 0.45);
    arcs(canvas, clone, clone.radius + 7, '#ffb4ea', 3, visualPhase(frame, -1.2), 0.66, 2.8);
    if (canCrossAttack) {
      canvas.save();
      canvas.globalAlpha *= 0.14;
      canvas.lineCap = 'round';
      line(canvas, char, clone, '#ff8dde', scaleSkillDistance(char, C.crossRadius) * 2);
      canvas.restore();
      beam(canvas, char, clone, '#ffa4e5', 2.8, visualPhase(frame, 7));
    } else line(canvas, char, clone, '#f978c8', 1.5, true);
    diamond(canvas, { x: char.x, y: char.y + radius + 14 }, 5, '#ff9fe4', 0, 2);
    if (char.swapsAt !== undefined) {
      reticle(canvas, char, radius + 6, '#ffdcfb');
      reticle(canvas, clone, clone.radius + 6, '#ffdcfb');
    }
  },
  getStatusEffects(char: Eunsu, time = 0) {
    if (!char.clone || char.clone.isDead || !char.expires || char.expires <= time) return [];
    const swap = (char.swapsAt ?? 0) - time;
    return [status(char, '분신', char.expires - time, C.lifetime),
      ...(swap > 0 ? [status(char, '위치 교환 예고', swap, C.swapWarning)] : [])];
  },
  // #endregion
};
