import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';

import { getBasicAttackStats, rollBasicAttack } from '../../maingame/battleItems';
import { status, advanceShot, degrees, direction, findSkillEnemy, firstShotContact, label, moveShot, renderShot, shoot, skillHit, type Shot } from '../combatActions';
import { steerVelocity } from '../kinetics';
import { arcs, aura, disc, path, polar, visualPhase } from '../combatVisuals';

// #region TYPES
type BankShot = Shot & { bounces: number; targets: string[]; budget: number; rewarded: boolean };
type Myeongseok = CharacterState & { ball?: BankShot; throws?: Shot[]; bonus?: number };
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 138, attackPower: 12, defense: 0, criticalChance: 0, baseAttackRange: 45, radius: 39, speed: 1.15 },
  chargeSeconds: 7.0,
  physics: { mass: 1.35, rebound: 0.90, recovery: 0.75, maxSpeedRatio: 2.80 },
  damageTakenPercent: { melee: 100, projectile: 95, precision: 101, impact: 99, area: 100, disruption: 103, attrition: 100 },
  basicSpeed: 550, basicRadius: 7, basicReach: 115, range: 360, speed: 480, radius: 16,
  lifetime: 3, maxBounces: 3, damage: 18, bounceDamage: 4, damageCap: 30, targetCap: 3,
  firstTurn: degrees(20), speedLoss: 0.15, budget: 50, rewardHits: 2, rewardBounce: 2, reward: 10,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function moveBank(char: Myeongseok, ball: BankShot, dt: number, ctx: CharacterBehaviorContext) {
  let remaining = dt;
  while (remaining > 1e-9 && ball.bounces <= C.maxBounces && ball.targets.length < C.targetCap && ball.budget > 0) {
    const speed = Math.hypot(ball.vx, ball.vy);
    const side = ball.vx === 0 ? Infinity : Math.max(0, ((ball.vx > 0 ? ctx.arenaWidth - ball.radius : ball.radius) - ball.x) / ball.vx);
    const end = ball.vy === 0 ? Infinity : Math.max(0, ((ball.vy > 0 ? ctx.arenaHeight - ball.radius : ball.radius) - ball.y) / ball.vy);
    const segment = Math.min(side, end, remaining);
    const hit = firstShotContact(char, ball, speed * segment, ctx, ball.targets);
    if (hit) {
      moveShot(ball, hit.distance);
      remaining -= hit.distance / speed;
      ball.targets.push(hit.target.id);
      const damage = Math.min(C.damageCap, C.damage + ball.bounces * C.bounceDamage, ball.budget);
      ball.budget -= damage;
      const applied = skillHit(ctx, char, hit.target, damage, 'projectile');
      if (applied > 0 && !ball.rewarded && (ball.targets.length >= C.rewardHits || ball.bounces >= C.rewardBounce)) {
        ball.rewarded = true;
        char.bonus = C.reward;
      }
      ball.vx *= 1 - C.speedLoss;
      ball.vy *= 1 - C.speedLoss;
      continue;
    }
    moveShot(ball, speed * segment);
    remaining -= segment;
    if (side > segment && end > segment) break;
    if (side <= segment) ball.vx *= -1;
    if (end <= segment) ball.vy *= -1;
    ball.bounces++;
    if (ball.bounces !== 1) continue;
    const target = findSkillEnemy(char, ctx, C.range);
    if (!target) continue;
    const x = ball.vx, y = ball.vy;
    steerVelocity(ball, target, C.firstTurn);
    if ((side <= segment && ball.vx * x < 0) || (end <= segment && ball.vy * y < 0)) {
      ball.vx = x; ball.vy = y;
    }
  }
}
// #endregion

export const myeongseokConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'myeongseok',
  name: '명석',
  color: '#905085',
  role: 'Sniper',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '기본 투척', kind: 'projectile' }, { label: '트릭 스트라이크', kind: 'projectile' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '트릭 스트라이크',
  detailedDescription: '벽과 적을 거치는 볼링공의 경로로 다음 적중을 강화한다.',
  passiveDescription: `두 적에게 적중하거나 두 번 이상 반사된 공이 적중하면 다음 충전에 게이지 +${C.reward}%p. 평타는 작은 직선 볼링공을 던진다.`,
  skillDescription: `${C.speed}px/s, 반경 ${C.radius}px의 공이 최대 ${C.lifetime}초간 날아간다. 벽 반사 ${C.maxBounces}회까지 피해 ${C.damage}에서 반사당 +${C.bounceDamage}. 한 대상 상한 ${C.damageCap}, 최대 ${C.targetCap}명과 전체 예산 ${C.budget}이다. 적중 시 탄속이 ${Math.round(C.speedLoss * 100)}% 감소한다.`,
  profile: {
    archetype: '반발', secondary: '원거리', trigger: 'gauge-in-range',
    movement: '벽과 적을 거치는 볼링공의 경로로 다음 적중을 강화한다.', strength: '반사각을 내주는 규칙적인 이동', weakness: '빠르게 각을 바꾸거나 경로를 벗어나는 상대',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Myeongseok, ctx) { return !!findSkillEnemy(char, ctx, C.range); },
  onSkillTrigger(char: Myeongseok, ctx) {
    const enemy = findSkillEnemy(char, ctx, C.range);
    if (!enemy) return;
    char.ball = { ...shoot(char, direction(char, enemy), C.speed, C.lifetime * C.speed, C.radius, C.damage),
      bounces: 0, targets: [], budget: C.budget, rewarded: false };
    char.skillDurationLeft = C.lifetime;
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Myeongseok, dt, ctx) {
    char.throws = char.throws?.filter((shot) => {
      const { target, ended } = advanceShot(char, shot, dt, ctx);
      if (target) ctx.dealHpDamage(char, target, shot.damage, { kind: 'projectile', text: '기본 볼링공' });
      return !ended;
    });
    const ball = char.ball;
    if (!ball) return;
    char.skillDurationLeft -= dt;
    if (char.skillDurationLeft > 0) moveBank(char, ball, dt, ctx);
    if (char.skillDurationLeft <= 0 || ball.bounces > C.maxBounces || ball.targets.length >= C.targetCap || ball.budget <= 0) {
      char.ball = undefined;
      char.skillActive = false;
      char.skillGauge = Math.min(100, char.skillGauge + (char.bonus ?? 0));
      char.bonus = 0;
    }
  },
  // #endregion

  // #region BASIC_ATTACK
  replaceBasicAttack(char: Myeongseok, target, ctx) {
    const { damage } = rollBasicAttack(getBasicAttackStats(char), ctx.random);
    (char.throws ??= []).push(shoot(char, direction(char, target), C.basicSpeed, C.basicReach, C.basicRadius, damage));
  },
  // #endregion

  // #region DEATH
  onDeath(char: Myeongseok) { char.ball = char.throws = undefined; char.bonus = 0; },
  // #endregion

  // #region RENDER
  onRenderExtra(char: Myeongseok, canvas, radius, frame) {
    if ((char.bonus ?? 0) > 0) {
      arcs(canvas, char, radius + 7, '#ffcf8f', 3, visualPhase(frame, 0.8), 0.65, 3);
      label(canvas, { x: char.x, y: char.y - radius - 10 }, 'STRIKE', '#ffe0a8');
    }
    for (const shot of char.throws ?? []) renderShot(canvas, shot, '#d7b5fc');
    const ball = char.ball;
    if (!ball) return;
    const angle = Math.atan2(ball.vy, ball.vx);
    const colors = ['#bf7bed', '#9a9cfc', '#ffd37c', '#fff1bd'];
    const color = colors[Math.min(ball.bounces, colors.length - 1)];
    path(canvas, [polar(ball, angle + Math.PI, 63), ball], color, 11, 0.55);
    aura(canvas, ball, ball.radius * 2.15, color, 0.6);
    disc(canvas, ball, ball.radius, '#261a42');
    arcs(canvas, ball, ball.radius - 1, color, 3, visualPhase(frame, 5), 0.82, 3);
    for (const p of [[-0.14, -0.32], [0.29, -0.17], [-0.05, 0.25]]) {
      disc(canvas, { x: ball.x + ball.radius * p[0], y: ball.y + ball.radius * p[1] }, 2.3, '#e4ccff');
    }
    label(canvas, { x: ball.x, y: ball.y - ball.radius - 5 }, `반사 ${ball.bounces}`, color);
  },
  getStatusEffects(char: Myeongseok) {
    return char.ball ? [status(char, `볼링공 반사 ${char.ball.bounces}회`, char.skillDurationLeft, C.lifetime)] : [];
  },
  // #endregion
};
