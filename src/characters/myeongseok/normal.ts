import { steerVelocity } from '../kinetics';
import { isEnemy, nearestEnemy } from '../targeting';
import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState } from '../character.interface';
import { firstProjectileTarget } from '../targeting';
import { getBasicAttackStats, rollBasicAttack } from '../../maingame/battleItems';

// ═══════════════════════════════════════════
// #region TYPES
// ═══════════════════════════════════════════
interface BowlingBall {
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  radius: number;
  timeLeft: number;
  lastHitTargetId: string; // Used to manage hit cooldowns for the same target
  hitCooldown: number;
  banked?: boolean;
}

interface MyeongseokState extends CharacterState {
  bowlingBalls?: BowlingBall[];
  basicBalls?: BasicBowlingBall[];
}

interface BasicBowlingBall {
  x: number;
  y: number;
  directionX: number;
  directionY: number;
  remainingDistance: number;
  radius: number;
  damage: number;
  critical?: boolean;
}
// #endregion TYPES

// ═══════════════════════════════════════════
// #region CONSTANTS
// ═══════════════════════════════════════════
const DAMAGE_SOURCES = {
  basicBall: { label: '기본 공격 · 볼링공', kind: 'projectile' },
  strike: { label: '퍼펙트 스트라이크', kind: 'projectile' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  MAX_HP: 136,
  BASE_SPEED: 1.19,
  BASE_ATTACK_POWER: 11,
  BASE_ATTACK_RANGE: 45,
  PHYSICS: { mass: 1.29, rebound: 0.93, recovery: 0.72, maxSpeedRatio: 2.9 },
  BODY_RADIUS: 38,
  DAMAGE_TAKEN_PERCENT: { melee: 90, projectile: 90, precision: 105, impact: 90, area: 105, disruption: 110, attrition: 110 },
  COOLDOWN: 6.2,
  BALL_DURATION: 2.8,          // reduced from 5s to 3s (nerf)
  BALL_START_DMG: 15,
  WALL_DMG_INCREMENT: 4,
  CHAR_DMG_INCREMENT: 4,
  MAX_BALL_DAMAGE: 27,
  BANK_TURN: Math.PI / 4,
  BALL_SPEED: 11.5,
  BALL_RADIUS: 15,
  BASIC_BALL_RADIUS: 22,
  BASIC_BALL_SPEED: 620,
};
// #endregion CONSTANTS

// ═══════════════════════════════════════════
// #region CONFIG — character stats & metadata
// ═══════════════════════════════════════════
export const myeongseokConfig: PlayableCharacterConfig = {
  id: 'myeongseok',
  profile: {
    archetype: '반발', secondary: '원거리', trigger: 'gauge',
    movement: '볼링공의 첫 벽 반사에서 조향',
    strength: '벽을 쓴 공은 한 번 궤도가 보정됨',
    weakness: '첫 반사 각도를 피하거나 가까이 접근',
  },
  physics: SKILL_CONSTANTS.PHYSICS,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '명석',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.BASE_SPEED,
  attackPower: SKILL_CONSTANTS.BASE_ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.BASE_ATTACK_RANGE,
  skillName: '퍼펙트 뱅크 샷',
  skillDescription: `스킬 볼링공은 ${SKILL_CONSTANTS.BALL_DURATION}초간 튕깁니다. 첫 벽 반사에서 가까운 적을 향해 최대 45도 조향하며, 벽이나 적에 튕길 때마다 피해가 올라 최대 ${SKILL_CONSTANTS.MAX_BALL_DAMAGE}가 됩니다.`,
  color: '#4a154b', // Heavy eggplant / purple
  skillChargeRate: 100 / SKILL_CONSTANTS.COOLDOWN, // 6s cooldown
  tier: 'B',
  role: 'Sniper',
  detailedDescription: '명석은 첫 벽에서 공의 각도를 보정해 두 번째 궤도를 만드는 볼러입니다. 공 자체의 반사와 본체의 움직임은 따로 계산됩니다.',
// #endregion CONFIG

  // ═══════════════════════════════════════════
  // #region SKILL_TRIGGER — shoot bowling ball
  // ═══════════════════════════════════════════
  onSkillTrigger(char: CharacterState, ctx) {
    // Cooldown starts immediately
    char.skillActive = false;
    char.skillDurationLeft = 0;

    const target = nearestEnemy(char, ctx.characters);
    const angle = target ? Math.atan2(target.y - char.y, target.x - char.x) : Math.atan2(char.vy, char.vx);

    const ms = char as MyeongseokState;
    const bowlingBalls = ms.bowlingBalls || [];
    
    // Launch bowling ball at high velocity
    bowlingBalls.push({
      x: char.x,
      y: char.y,
      vx: Math.cos(angle) * SKILL_CONSTANTS.BALL_SPEED,
      vy: Math.sin(angle) * SKILL_CONSTANTS.BALL_SPEED,
      damage: SKILL_CONSTANTS.BALL_START_DMG,
      radius: SKILL_CONSTANTS.BALL_RADIUS,
      timeLeft: SKILL_CONSTANTS.BALL_DURATION,
      lastHitTargetId: '',
      hitCooldown: 0
    });
    ms.bowlingBalls = bowlingBalls;

    ctx.addFloatingText(char.x, char.y - 50, '🎳 퍼펙트 스트라이크!', '#4a154b', 1.5);
    ctx.createExplosion(char.x, char.y, '#4a154b', 15);
  },
  // #endregion SKILL_TRIGGER

  // ═══════════════════════════════════════════
  // #region UPDATE — ball movement, wall bounces, enemy hit resolutions
  // ═══════════════════════════════════════════
  onUpdate(char: CharacterState, dt: number, ctx) {
    const ms = char as MyeongseokState;
    const basicBalls = ms.basicBalls?.filter((ball) => {
      if (char.isDead) return false;
      const distance = Math.min(ball.remainingDistance, SKILL_CONSTANTS.BASIC_BALL_SPEED * dt);
      const target = firstProjectileTarget(char, ball, ball.radius, distance, ctx.characters);
      if (target) {
        ctx.dealDamage(char, target, ball.damage, { kind: DAMAGE_SOURCES.basicBall.kind, text: ball.critical ? '✦ 볼링공 치명타' : '🎳 볼링공' });
        ctx.createExplosion(target.x, target.y, char.color, 8);
        return false;
      }
      ball.x += ball.directionX * distance;
      ball.y += ball.directionY * distance;
      ball.remainingDistance -= distance;
      return ball.remainingDistance > 0 && ball.x >= 0 && ball.y >= 0 &&
        ball.x <= ctx.arenaWidth && ball.y <= ctx.arenaHeight;
    });
    if (char.isDead) return;
    ms.basicBalls = basicBalls;
    if (ms.bowlingBalls === undefined) ms.bowlingBalls = [];

    ms.bowlingBalls.forEach((ball) => {
      ball.timeLeft -= dt;

      // 1. Physical translation
      ball.x += ball.vx * dt * 60;
      ball.y += ball.vy * dt * 60;

      // Decrement hit cooldowns
      if (ball.hitCooldown > 0) {
        ball.hitCooldown -= dt;
      }

      // 2. Wall bounce handling (gain damage +4)
      let wallHit = false;
      const restitution = 1.0;
      
      if (ball.x - ball.radius < 0) {
        ball.x = ball.radius;
        ball.vx = -ball.vx * restitution;
        wallHit = true;
      } else if (ball.x + ball.radius > ctx.arenaWidth) {
        ball.x = ctx.arenaWidth - ball.radius;
        ball.vx = -ball.vx * restitution;
        wallHit = true;
      }

      if (ball.y - ball.radius < 0) {
        ball.y = ball.radius;
        ball.vy = -ball.vy * restitution;
        wallHit = true;
      } else if (ball.y + ball.radius > ctx.arenaHeight) {
        ball.y = ctx.arenaHeight - ball.radius;
        ball.vy = -ball.vy * restitution;
        wallHit = true;
      }

      if (wallHit) {
        ball.damage = Math.min(SKILL_CONSTANTS.MAX_BALL_DAMAGE, ball.damage + SKILL_CONSTANTS.WALL_DMG_INCREMENT);
        if (!ball.banked) {
          ball.banked = true;
          const target = nearestEnemy(char, ctx.characters);
          if (target) steerVelocity(ball, target, SKILL_CONSTANTS.BANK_TURN);
          ctx.addFloatingText(ball.x, ball.y - ball.radius, '뱅크 샷', char.color);
        }
        ball.lastHitTargetId = ''; // Reset hit lock on wall bounce
        ctx.addFloatingText(ball.x, ball.y - 12, `🎳 +${SKILL_CONSTANTS.WALL_DMG_INCREMENT} 대미지 (벽)`, '#ffc107', 0.8);
        ctx.createExplosion(ball.x, ball.y, '#ffffff', 4);
      }

      // 3. Enemy collision handling (bounce & damage increase +6, apply damage)
      ctx.characters.forEach((enemy) => {
        if (!isEnemy(char, enemy) || enemy.airborneHeight) return;
        
        // Cooldown check
        if (ball.lastHitTargetId === enemy.id && ball.hitCooldown > 0) return;

        const dist = Math.hypot(enemy.x - ball.x, enemy.y - ball.y);
        const minDist = enemy.radius + ball.radius;

        if (dist < minDist) {
          // Bounce mathematics
          const dx = enemy.x - ball.x;
          const dy = enemy.y - ball.y;
          const nx = dist > 0 ? dx / dist : 1;
          const ny = dist > 0 ? dy / dist : 0;

          // Push out of overlapping circles
          ball.x -= nx * ((minDist - dist) / 2);
          ball.y -= ny * ((minDist - dist) / 2);

          const kx = ball.vx - enemy.vx;
          const ky = ball.vy - enemy.vy;
          const vn = kx * nx + ky * ny;

          if (vn > 0) {
            // Speed reflection
            ball.vx -= vn * nx * 2;
            ball.vy -= vn * ny * 2;
          } else {
            return;
          }

          // Damage application & knockback
          ctx.dealDamage(char, enemy, ball.damage, { kind: DAMAGE_SOURCES.strike.kind, fromSkill: true, text: '🎳 STRIKE!' });
          
          enemy.vx += nx * 4.5;
          enemy.vy += ny * 4.5;
          
          ball.damage = Math.min(SKILL_CONSTANTS.MAX_BALL_DAMAGE, ball.damage + SKILL_CONSTANTS.CHAR_DMG_INCREMENT);
          ball.lastHitTargetId = enemy.id;
          ball.hitCooldown = 0.5; // 0.5s hit immunity for same target

          ctx.addFloatingText(enemy.x, enemy.y - 45, `🎳 +${SKILL_CONSTANTS.CHAR_DMG_INCREMENT} 대미지 (명중)`, '#ff5722', 1.2);
          ctx.createExplosion(ball.x, ball.y, '#ff5722', 12);
          ctx.logMessage?.(`🎳 [스트라이크] 명석 ➡️ ${enemy.name} | ${ball.damage - SKILL_CONSTANTS.CHAR_DMG_INCREMENT} 피해 (스탯 증가 후: ${ball.damage})`, 'skill');
        }
      });
    });

    // Filter out expired balls
    ms.bowlingBalls = ms.bowlingBalls.filter((b) => b.timeLeft > 0);
  },
  // #endregion UPDATE

  // #region BASIC_ATTACK
  replaceBasicAttack(char: MyeongseokState, target) {
    const angle = Math.atan2(target.y - char.y, target.x - char.x);
    const { damage, critical } = rollBasicAttack(getBasicAttackStats(char));
    char.basicBalls ??= [];
    char.basicBalls.push({
      x: char.x,
      y: char.y,
      directionX: Math.cos(angle),
      directionY: Math.sin(angle),
      remainingDistance: char.baseAttackRange,
      radius: SKILL_CONSTANTS.BASIC_BALL_RADIUS,
      damage,
      critical,
    });
  },
  // #endregion BASIC_ATTACK

  // #region DEATH
  onDeath(char: MyeongseokState) {
    char.basicBalls = undefined;
  },
  // #endregion DEATH

  // ═══════════════════════════════════════════
  // #region RENDER — draw bowling balls and holes, damage indicators
  // ═══════════════════════════════════════════
  onRenderExtra(char: CharacterState, canvasCtx: CanvasRenderingContext2D, _currentRadius: number) {
    const ms = char as MyeongseokState;
    const bowlingBalls = [...(ms.bowlingBalls ?? []), ...(ms.basicBalls ?? [])];

    // Render bowling balls
    bowlingBalls.forEach((ball) => {
      canvasCtx.save();
      canvasCtx.fillStyle = '#1c0d24'; // Dark purple/black
      canvasCtx.shadowBlur = 8;
      canvasCtx.shadowColor = '#4a154b';
      
      // Main body
      canvasCtx.beginPath();
      canvasCtx.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
      canvasCtx.fill();

      // 3 finger holes (with rotation effects)
      const rot = (Date.now() / 100) % (Math.PI * 2);
      canvasCtx.fillStyle = '#ffffff';
      
      const offsets = [
        { r: 5, a: 0 },
        { r: 5, a: Math.PI * 0.7 },
        { r: 5, a: Math.PI * 1.3 }
      ];

      offsets.forEach((off) => {
        const hx = ball.x + Math.cos(rot + off.a) * off.r;
        const hy = ball.y + Math.sin(rot + off.a) * off.r;
        canvasCtx.beginPath();
        canvasCtx.arc(hx, hy, 2.2, 0, Math.PI * 2);
        canvasCtx.fill();
      });

      // Damage indicator text
      canvasCtx.fillStyle = '#ffc107';
      canvasCtx.font = 'bold 9px Outfit, sans-serif';
      canvasCtx.textAlign = 'center';
      canvasCtx.fillText(ball.damage.toString(), ball.x, ball.y - ball.radius - 4);

      canvasCtx.restore();
    });
  }
  // #endregion RENDER
};
