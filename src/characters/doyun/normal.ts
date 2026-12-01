import { nearestEnemy, isEnemy } from '../targeting';
import { steerVelocity } from '../kinetics';
import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState, CharacterBehaviorContext } from '../character.interface';
import { formatCombatNumber } from '../../formatCombatNumber';
import { getAttackPower } from '../../maingame/battleItems';

// ═══════════════════════════════════════════
// #region TYPES
interface DoyunState extends CharacterState { slamTargetId?: string; }
// #endregion TYPES

// #region CONSTANTS
// ═══════════════════════════════════════════
const DAMAGE_SOURCES = {
  slam: { label: '관성 덩크', kind: 'impact' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  MAX_HP: 146,
  BASE_SPEED: 1.24,
  BASE_ATTACK_POWER: 12,
  BASE_ATTACK_RANGE: 44,
  FLIGHT_SECONDS: 0.74,
  LOCK_WINDOW: 0.34,
  TURN_PER_SECOND: 5,
  LAUNCH_FACTOR: 10,
  RECOIL_SPEED: 8,
  PHYSICS: { mass: 1.22, rebound: 0.95, recovery: 0.7, maxSpeedRatio: 3.1 },
  BODY_RADIUS: 37,
  DAMAGE_TAKEN_PERCENT: { melee: 90, projectile: 95, precision: 110, impact: 90, area: 100, disruption: 110, attrition: 110 },
  COOLDOWN: 5.65,
  SPLASH_RADIUS: 93,
  DMG_MULTIPLIER: 2.0,
  DMG_BASE: -5,
  SHIELD_AMOUNT: 5,
  SHIELD_DURATION: 3.0,
};
// #endregion CONSTANTS

// ═══════════════════════════════════════════
// #region CONFIG — character stats & metadata
// ═══════════════════════════════════════════
export const doyunConfig: PlayableCharacterConfig = {
  id: 'doyun',
  profile: {
    archetype: '돌진', secondary: '방어', trigger: 'gauge',
    movement: '짧게 노린 뒤 덩크 궤도 고정',
    strength: '유효 착지로 넉백과 보호막',
    weakness: '궤도 고정 뒤 옆으로 빠지는 상대',
  },
  physics: SKILL_CONSTANTS.PHYSICS,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '도윤',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.BASE_SPEED,
  attackPower: SKILL_CONSTANTS.BASE_ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.BASE_ATTACK_RANGE,
  skillName: '관성 덩크',
  skillDescription: `충전 후 가까운 적을 향해 뛰어오릅니다. 마지막 ${SKILL_CONSTANTS.LOCK_WINDOW}초에는 방향을 바꾸지 않습니다. 적과 충돌하거나 도약이 끝날 때 몸통 중심에서 반경 ${SKILL_CONSTANTS.SPLASH_RADIUS}px에 공격력 ${SKILL_CONSTANTS.DMG_MULTIPLIER}배 - ${-SKILL_CONSTANTS.DMG_BASE}의 피해를 주고, 유효 적중 시 ${SKILL_CONSTANTS.SHIELD_DURATION}초간 보호막 ${SKILL_CONSTANTS.SHIELD_AMOUNT}을 얻습니다.`,
  color: '#ff6600',       // 주황색
  skillChargeRate: 100 / SKILL_CONSTANTS.COOLDOWN,
  tier: 'C',
  role: 'Juggernaut',
  detailedDescription: '도윤은 접근할 때 덩크 각도를 정하고 마지막 구간은 속도를 실어 직진합니다. 착지에 성공해야 보호막으로 다음 교전을 이어갑니다.',
// #endregion CONFIG

  // ═══════════════════════════════════════════
  // #region SKILL_TRIGGER — air launch & targeting
  // ═══════════════════════════════════════════
  onSkillTrigger(char: DoyunState, ctx) {
    const target = nearestEnemy(char, ctx.characters);
    char.skillDurationLeft = SKILL_CONSTANTS.FLIGHT_SECONDS;
    char.scaleMultiplier = 1.6;
    char.slamTargetId = target?.id;
    const aim = target ? Math.atan2(target.y - char.y, target.x - char.x) : Math.atan2(char.vy, char.vx);
    const speed = char.speed * SKILL_CONSTANTS.LAUNCH_FACTOR;
    char.vx = Math.cos(aim) * speed;
    char.vy = Math.sin(aim) * speed;
  },
  // #endregion SKILL_TRIGGER

  // ═══════════════════════════════════════════
  // #region UPDATE — slam timing & shield decay
  // ═══════════════════════════════════════════
  onUpdate(char: DoyunState, dt: number, ctx) {
    // Shield timer update
    if (char.doyunShield && char.doyunShieldTimeLeft !== undefined && char.doyunShieldTimeLeft > 0) {
      char.doyunShieldTimeLeft -= dt;
      if (char.doyunShieldTimeLeft <= 0) {
        char.doyunShield = 0;
        char.doyunShieldTimeLeft = 0;
        console.log(`🛡️ [실드 소멸] 도윤의 보호막이 소멸했습니다.`);
      }
    }

    // Immune to stun while skill is active
    if (char.skillActive) {
      char.isStunned = false;
      char.stunTimeLeft = 0;
    }

    // Stun state handling
    if (char.isStunned) {
      char.stunTimeLeft -= dt;
      char.vx = 0;
      char.vy = 0;
      if (char.stunTimeLeft <= 0) {
        char.isStunned = false;
        const randomAngle = Math.random() * Math.PI * 2;
        const baseSpeed = 3.5 * char.speed;
        char.vx = Math.cos(randomAngle) * baseSpeed;
        char.vy = Math.sin(randomAngle) * baseSpeed;
      }
      return;
    }

    if (!char.skillActive) return;
    const target = ctx.characters.find((enemy) => enemy.id === char.slamTargetId && isEnemy(char, enemy));
    if (target && char.skillDurationLeft > SKILL_CONSTANTS.LOCK_WINDOW) {
      steerVelocity(char, target, SKILL_CONSTANTS.TURN_PER_SECOND * dt);
    }
    if (char.skillDurationLeft > SKILL_CONSTANTS.LOCK_WINDOW &&
        char.skillDurationLeft - dt <= SKILL_CONSTANTS.LOCK_WINDOW) {
      ctx.addFloatingText(char.x, char.y - char.radius, '궤도 고정', char.color);
    }
    char.skillDurationLeft -= dt;
    if (char.skillDurationLeft <= 0) executeDunkSlam(char, ctx);
  },
  // #endregion UPDATE

  // ═══════════════════════════════════════════
  // #region COLLISION — explode on target hit
  // ═══════════════════════════════════════════
  onCollisionWithTarget(char: CharacterState, opponent: CharacterState, ctx) {
    if (char.skillActive && isEnemy(char, opponent)) {
      executeDunkSlam(char, ctx);
    }
  },
  // #endregion COLLISION

  // ═══════════════════════════════════════════
  // #region DAMAGE — shield absorption logic
  // ═══════════════════════════════════════════
  onTakeDamage(target: CharacterState, _attacker: CharacterState, damage: number, ctx: CharacterBehaviorContext) {
    if (target.doyunShield && target.doyunShield > 0) {
      const absorb = Math.min(damage, target.doyunShield);
      target.doyunShield -= absorb;
      const finalDamage = damage - absorb;
      console.log(`🛡️ [실드 흡수] 도윤 -> 보호막이 ${formatCombatNumber(absorb)} 피해를 흡수했습니다. (남은 보호막: ${formatCombatNumber(target.doyunShield)})`);
      if (absorb > 0) {
        ctx.addFloatingText(target.x, target.y - 45, `🛡️ ABSORB ${formatCombatNumber(-absorb)}`, '#00ccff', 1.0);
      }
      return { finalDamage, blocked: finalDamage <= 0 };
    }
    return { finalDamage: damage, blocked: false };
  },
  // #endregion DAMAGE

  // ═══════════════════════════════════════════
  // #region RENDER — shield visual circle, stun stars
  // ═══════════════════════════════════════════
  onRenderExtra(char: CharacterState, canvasCtx: CanvasRenderingContext2D, currentRadius: number) {
    // Blue shield circle
    if (char.doyunShield && char.doyunShield > 0) {
      canvasCtx.save();
      canvasCtx.strokeStyle = '#00ccff';
      canvasCtx.lineWidth = 3.0;
      canvasCtx.shadowBlur = 10;
      canvasCtx.shadowColor = '#00ccff';
      canvasCtx.beginPath();
      canvasCtx.arc(char.x, char.y, currentRadius + 3, 0, Math.PI * 2);
      canvasCtx.stroke();
      canvasCtx.restore();
    }

    // Stun stars
    if (char.isStunned) {
      canvasCtx.save();
      const numStars = 3;
      const timeFactor = Date.now() / 150;
      canvasCtx.fillStyle = '#ffd700';
      canvasCtx.font = '12px Arial';
      canvasCtx.textAlign = 'center';
      canvasCtx.textBaseline = 'middle';
      for (let idx = 0; idx < numStars; idx++) {
        const starAngle = timeFactor + (idx * Math.PI * 2) / numStars;
        const starX = char.x + Math.cos(starAngle) * (currentRadius + 6);
        const starY = char.y - currentRadius - 10 + Math.sin(starAngle) * 4;
        canvasCtx.fillText('💫', starX, starY);
      }
      canvasCtx.restore();
    }
  }
  // #endregion RENDER
};

// ═══════════════════════════════════════════
// #region HELPERS — dunk slam execution
// ═══════════════════════════════════════════
function executeDunkSlam(char: DoyunState, ctx: CharacterBehaviorContext) {
  if (!char.skillActive) return;
  char.skillActive = false;
  char.scaleMultiplier = 1.0; // scale back

  const slamX = char.x;
  const slamY = char.y;
  char.slamTargetId = undefined;

  ctx.createExplosion(slamX, slamY, '#ff6600', 30);
  ctx.createExplosion(slamX, slamY, '#ffd700', 15);
  ctx.addFloatingText(slamX, slamY - 35, '🏀 SLAM DUNK!', '#ff6600', 1.6);

  let hitEnemy = false;

  // Splash damage and knockback within splash radius
  ctx.characters.forEach((enemy: CharacterState) => {
    if (!isEnemy(char, enemy) || enemy.airborneHeight) return;
    const dist = Math.hypot(enemy.x - slamX, enemy.y - slamY);
    if (dist <= SKILL_CONSTANTS.SPLASH_RADIUS) {
      const damage = Math.round(getAttackPower(char) * SKILL_CONSTANTS.DMG_MULTIPLIER) + SKILL_CONSTANTS.DMG_BASE;
      if (!ctx.dealDamage(char, enemy, damage, { kind: DAMAGE_SOURCES.slam.kind, fromSkill: true, text: '관성 덩크' })) return;
      hitEnemy = true;

      // Strong knockback
      const kAngle = Math.atan2(enemy.y - slamY, enemy.x - slamX);
      enemy.vx = Math.cos(kAngle) * SKILL_CONSTANTS.RECOIL_SPEED;
      enemy.vy = Math.sin(kAngle) * SKILL_CONSTANTS.RECOIL_SPEED;

      // Min speed guarantee
      const curSpd = Math.hypot(enemy.vx, enemy.vy);
      const baseSpd = 3.5 * enemy.speed;
      if (curSpd < baseSpd * 0.8) {
        enemy.vx = (enemy.vx / (curSpd || 1)) * baseSpd;
        enemy.vy = (enemy.vy / (curSpd || 1)) * baseSpd;
      }
    }
  });

  // Grant shield only on successful hits
  if (hitEnemy) {
    char.doyunShield = SKILL_CONSTANTS.SHIELD_AMOUNT;
    char.doyunShieldTimeLeft = SKILL_CONSTANTS.SHIELD_DURATION;
    ctx.addFloatingText(char.x, char.y - 65, `🛡️ SHIELD +${SKILL_CONSTANTS.SHIELD_AMOUNT}`, '#00ccff', 1.5);
    console.log(`🛡️ [실드 획득] 도윤 -> 덩크슛 적중으로 ${SKILL_CONSTANTS.SHIELD_DURATION}초간 ${SKILL_CONSTANTS.SHIELD_AMOUNT} 보호막 획득`);
    ctx.logMessage?.(`🛡️ [실드 획득] 도윤 ➡️ ${SKILL_CONSTANTS.SHIELD_DURATION}초간 ${SKILL_CONSTANTS.SHIELD_AMOUNT} 흡수 실드 활성화`, 'skill');
  } else {
    console.log(`🏀 [실드 미획득] 도윤 -> 덩크슛이 빗나가 실드를 획득하지 못했습니다.`);
    ctx.addFloatingText(char.x, char.y - 65, '❌ MISS! 실드 없음', '#888888', 1.2);
  }

  // Stabilize own velocity
  const currentSpeed = Math.hypot(char.vx, char.vy);
  char.vx = (char.vx / (currentSpeed || 1)) * (char.speed * 3.5);
  char.vy = (char.vy / (currentSpeed || 1)) * (char.speed * 3.5);
}

// #endregion HELPERS
