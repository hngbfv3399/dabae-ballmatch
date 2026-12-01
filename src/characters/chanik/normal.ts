import { isEnemy, nearestEnemy } from '../targeting';
import { predictBounce } from '../kinetics';
import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState } from '../character.interface';

// ═══════════════════════════════════════════
// #region TYPES
// ═══════════════════════════════════════════
interface Projectile {
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  progress: number;
  damageDealt: boolean;
}

interface ArtilleryStrike {
  targetX: number;
  targetY: number;
  radius: number;
  points?: { x: number; y: number }[];
  delayLeft: number;
  durationLeft: number;
  shellTimer: number;
}
interface ChanikState extends CharacterState { activeStrikes?: ArtilleryStrike[]; projectiles?: Projectile[]; }
// #endregion TYPES

// ═══════════════════════════════════════════
// #region CONSTANTS — balance tuning values
// ═══════════════════════════════════════════
const DAMAGE_SOURCES = {
  bombardment: { label: '포격 지원 요청', kind: 'area' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  MAX_HP: 160,
  BASE_SPEED: 1.36,
  BASE_ATTACK_POWER: 15,
  BASE_ATTACK_RANGE: 45,
  CHARGE_PER_SECOND: 12.5,
  PHYSICS: { mass: 1.11, rebound: 0.92, recovery: 0.91, maxSpeedRatio: 3 },
  BODY_RADIUS: 37,
  DAMAGE_TAKEN_PERCENT: { melee: 110, projectile: 100, precision: 110, impact: 105, area: 90, disruption: 110, attrition: 95 },
  WARNING_DURATION: 0.75,
  BOMBARDMENT_DURATION: 1.8,
  SHELL_COUNT: 5,
  SHELL_SPACING: 0.32,
  FLIGHT_SECONDS: 0.25,
  EXPLOSION_RADIUS: 110,
  SHELL_DAMAGE: 12,
  PUSH: 3.5,
  ALERT_SPEED_MULTIPLIER: 0.8,
};
// #endregion CONSTANTS

// ═══════════════════════════════════════════
// #region CONFIG — character stats & metadata
// ═══════════════════════════════════════════
export const chanikConfig: PlayableCharacterConfig = {
  id: 'chanik',
  profile: {
    archetype: '영역', secondary: '폭발', trigger: 'gauge',
    movement: '적의 예상 경로에 포격선 배치',
    strength: '예상이 맞으면 연속 폭발로 이동 방향 변경',
    weakness: '예고된 원 밖으로 벗어나는 적',
  },
  physics: SKILL_CONSTANTS.PHYSICS,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '찬익',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.BASE_SPEED,
  attackPower: SKILL_CONSTANTS.BASE_ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.BASE_ATTACK_RANGE,
  skillName: '차단 포격선',
  skillDescription: `충전 후 가장 가까운 적의 예상 이동 경로에 ${SKILL_CONSTANTS.SHELL_COUNT}개의 표식을 표시합니다. ${SKILL_CONSTANTS.WARNING_DURATION}초 뒤 순서대로 포격해 각 지점 반경 ${SKILL_CONSTANTS.EXPLOSION_RADIUS}px에 ${SKILL_CONSTANTS.SHELL_DAMAGE} 피해와 넉백을 줍니다. 경보 감속은 포격선 안의 적에게만 적용합니다.`,
  color: '#4b5320', // 군용 국방색
  skillChargeRate: SKILL_CONSTANTS.CHARGE_PER_SECOND,
  tier: 'A',
  role: 'Nuker',
  detailedDescription: '찬익은 적의 이동을 보고 예상 경로를 폭격합니다. 폭발들은 다른 위치에 떨어지고, 표식을 본 상대는 벽이나 충돌로 경로를 바꿀 수 있습니다.',
// #endregion CONFIG

  // ═══════════════════════════════════════════
  // #region SKILL_TRIGGER — request artillery strike
  // ═══════════════════════════════════════════
  onSkillTrigger(char: ChanikState, ctx) {
    const target = nearestEnemy(char, ctx.characters);
    if (!target) {
      char.skillActive = false;
      return;
    }
    const points = Array.from({ length: SKILL_CONSTANTS.SHELL_COUNT }, (_, index) =>
      predictBounce(target, SKILL_CONSTANTS.WARNING_DURATION + SKILL_CONSTANTS.FLIGHT_SECONDS + index * SKILL_CONSTANTS.SHELL_SPACING, ctx));
    char.activeStrikes = [{
      targetX: points[0].x, targetY: points[0].y, radius: SKILL_CONSTANTS.EXPLOSION_RADIUS,
      points, delayLeft: SKILL_CONSTANTS.WARNING_DURATION, durationLeft: SKILL_CONSTANTS.BOMBARDMENT_DURATION, shellTimer: 0,
    }];
    ctx.addFloatingText(char.x, char.y - char.radius, '포격선 예고', '#ff6633', SKILL_CONSTANTS.WARNING_DURATION);
  },
  // #endregion SKILL_TRIGGER

  // ═══════════════════════════════════════════
  // #region UPDATE — projectile flight & blast logic, target debuff updates
  // ═══════════════════════════════════════════
  onUpdate(char: CharacterState, dt: number, ctx) {
    const activeStrikes = ((char as any).activeStrikes || []) as ArtilleryStrike[];
    const projectiles = ((char as any).projectiles || []) as Projectile[];
    // 1. Strike timer and spawn projectiles
    activeStrikes.forEach((strike) => {
      if (strike.delayLeft > 0) {
        strike.delayLeft -= dt;
      } else if (strike.durationLeft > 0) {
        strike.durationLeft -= dt;
        strike.shellTimer -= dt;
        if (strike.shellTimer <= 0) {
          strike.shellTimer += SKILL_CONSTANTS.SHELL_SPACING;
          const point = strike.points?.shift();
          if (!point) return;
          const { x: bombX, y: bombY } = point;

          projectiles.push({
            startX: bombX - 100,
            startY: bombY - 400,
            targetX: bombX,
            targetY: bombY,
            progress: 0,
            damageDealt: false
          });
        }
      }
    });

    // Clean up finished strikes and start the cooldown only after the last
    // projectile from this cast has resolved.
    (char as any).activeStrikes = activeStrikes.filter((s) => s.delayLeft > 0 || s.durationLeft > 0);

    // 2. Missile flight and explosions
    projectiles.forEach((proj) => {
      proj.progress += dt / SKILL_CONSTANTS.FLIGHT_SECONDS;
      
      const curX = proj.startX + (proj.targetX - proj.startX) * proj.progress;
      const curY = proj.startY + (proj.targetY - proj.startY) * proj.progress;

      if (proj.progress < 1.0 && Math.random() < 0.3) {
        ctx.createParticle(curX, curY, '#ff6600', 3, 5);
      }

      if (proj.progress >= 1.0 && !proj.damageDealt) {
        proj.progress = 1.0;
        proj.damageDealt = true;

        console.log(`💥 [포탄 폭발] 찬익의 포격 명중! 위치: (${Math.round(proj.targetX)}, ${Math.round(proj.targetY)})`);

        ctx.createExplosion(proj.targetX, proj.targetY, '#ffaa00', 25);
        ctx.createExplosion(proj.targetX, proj.targetY, '#ff3300', 18);
        ctx.addFloatingText(proj.targetX, proj.targetY - 20, '💥 BOMB!', '#ff3300', 1.0);

        // Apply 10 damage within 135px radius
        const targetRadius = SKILL_CONSTANTS.EXPLOSION_RADIUS;
        ctx.characters.forEach((enemy) => {
          if (!isEnemy(char, enemy)) return;
          const dist = Math.hypot(enemy.x - proj.targetX, enemy.y - proj.targetY);
          if (dist <= targetRadius) {
            if (!ctx.dealDamage(char, enemy, SKILL_CONSTANTS.SHELL_DAMAGE, { kind: DAMAGE_SOURCES.bombardment.kind, fromSkill: true, text: '차단 포격' })) return;
            
            // Strong explosion knockback
            const kAngle = Math.atan2(enemy.y - proj.targetY, enemy.x - proj.targetX);
            enemy.vx += Math.cos(kAngle) * SKILL_CONSTANTS.PUSH;
            enemy.vy += Math.sin(kAngle) * SKILL_CONSTANTS.PUSH;
          }
        });
      }
    });

    (char as any).projectiles = projectiles.filter((p) => p.progress < 1.0);

    if (char.skillActive && (char as any).activeStrikes.length === 0 && (char as any).projectiles.length === 0) {
      char.skillActive = false;
      ctx.addFloatingText(char.x, char.y - 25, '📻 포격 종료 · 재충전 시작', '#00ffcc', 1.0);
    }

    // Stun logic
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
    }
  },
  getMovementMultiplier(source: ChanikState, target) {
    const inAlert = isEnemy(source, target) && source.activeStrikes?.some((strike) =>
      (strike.points ?? [{ x: strike.targetX, y: strike.targetY }]).some((point) => Math.hypot(target.x - point.x, target.y - point.y) <= strike.radius));
    return inAlert ? SKILL_CONSTANTS.ALERT_SPEED_MULTIPLIER : 1;
  },
  // #endregion UPDATE

  // ═══════════════════════════════════════════
  // #region DEATH — remove slow debuff on death
  // ═══════════════════════════════════════════
  onDeath(char: ChanikState) {
    char.activeStrikes = [];
    char.projectiles = [];
  },
  // #endregion DEATH

  // ═══════════════════════════════════════════
  // #region RENDER — alert area siren, falling missiles, stun stars
  // ═══════════════════════════════════════════
  onRenderExtra(char: CharacterState, canvasCtx: CanvasRenderingContext2D, currentRadius: number) {
    const activeStrikes = ((char as any).activeStrikes || []) as ArtilleryStrike[];
    const projectiles = ((char as any).projectiles || []) as Projectile[];

    // 1. Siren warnings and alert zone dashed lines
    canvasCtx.save();
    activeStrikes.forEach((strike) => {
      if (strike.points) {
        canvasCtx.strokeStyle = 'rgba(255, 112, 62, 0.72)';
        canvasCtx.lineWidth = 2;
        canvasCtx.setLineDash([4, 5]);
        for (const point of strike.points) {
          canvasCtx.beginPath();
          canvasCtx.arc(point.x, point.y, strike.radius, 0, Math.PI * 2);
          canvasCtx.stroke();
        }
        canvasCtx.setLineDash([]);
        return;
      }
      if (strike.radius >= Math.hypot(canvasCtx.canvas.width, canvasCtx.canvas.height)) {
        // Siren border lines
        canvasCtx.strokeStyle = 'rgba(255, 0, 0, 0.45)';
        canvasCtx.lineWidth = 10;
        canvasCtx.strokeRect(0, 0, canvasCtx.canvas.width, canvasCtx.canvas.height);

        // Slow flashing red overlay screen
        const pulse = Math.abs(Math.sin(Date.now() / 150)) * 0.08;
        canvasCtx.fillStyle = `rgba(255, 0, 0, ${pulse})`;
        canvasCtx.fillRect(0, 0, canvasCtx.canvas.width, canvasCtx.canvas.height);

        // Big alert text during warning delay
        if (strike.delayLeft > 0) {
          canvasCtx.save();
          canvasCtx.fillStyle = '#ff3300';
          canvasCtx.strokeStyle = '#000000';
          canvasCtx.lineWidth = 5.0;
          
          const textPulse = Math.abs(Math.sin(Date.now() / 80));
          canvasCtx.globalAlpha = 0.3 + textPulse * 0.7;
          
          canvasCtx.font = 'bold 52px "Noto Sans KR", Arial, sans-serif';
          canvasCtx.textAlign = 'center';
          canvasCtx.textBaseline = 'middle';
          
          canvasCtx.strokeText('🚨 공습경보!! 🚨', canvasCtx.canvas.width / 2, canvasCtx.canvas.height / 2 - 30);
          canvasCtx.fillText('🚨 공습경보!! 🚨', canvasCtx.canvas.width / 2, canvasCtx.canvas.height / 2 - 30);
          
          canvasCtx.font = 'bold 18px "Noto Sans KR", Arial, sans-serif';
          canvasCtx.fillStyle = '#ffffff';
          canvasCtx.strokeText('대공 포격 지원이 즉시 실시됩니다!', canvasCtx.canvas.width / 2, canvasCtx.canvas.height / 2 + 30);
          canvasCtx.fillText('대공 포격 지원이 즉시 실시됩니다!', canvasCtx.canvas.width / 2, canvasCtx.canvas.height / 2 + 30);
          
          canvasCtx.restore();
        }
      } else {
        canvasCtx.strokeStyle = 'rgba(255, 0, 0, 0.4)';
        canvasCtx.lineWidth = 2.5;
        canvasCtx.setLineDash([5, 3]);
        
        canvasCtx.beginPath();
        canvasCtx.arc(strike.targetX, strike.targetY, strike.radius, 0, Math.PI * 2);
        canvasCtx.stroke();
        canvasCtx.setLineDash([]);

        canvasCtx.fillStyle = 'rgba(255, 0, 0, 0.05)';
        canvasCtx.beginPath();
        canvasCtx.arc(strike.targetX, strike.targetY, strike.radius, 0, Math.PI * 2);
        canvasCtx.fill();
      }
    });
    canvasCtx.restore();

    // 2. Falling missiles
    canvasCtx.save();
    projectiles.forEach((proj) => {
      const curX = proj.startX + (proj.targetX - proj.startX) * proj.progress;
      const curY = proj.startY + (proj.targetY - proj.startY) * proj.progress;

      // Rocket tail lines
      canvasCtx.beginPath();
      canvasCtx.moveTo(curX, curY);
      const angle = Math.atan2(proj.targetY - proj.startY, proj.targetX - proj.startX);
      const fireX = curX - Math.cos(angle) * 15;
      const fireY = curY - Math.sin(angle) * 15;
      canvasCtx.lineTo(fireX, fireY);
      canvasCtx.strokeStyle = '#ff9900';
      canvasCtx.lineWidth = 4;
      canvasCtx.stroke();

      // Missile head
      canvasCtx.beginPath();
      canvasCtx.arc(curX, curY, 6, 0, Math.PI * 2);
      canvasCtx.fillStyle = '#4b5320';
      canvasCtx.strokeStyle = '#ff3300';
      canvasCtx.lineWidth = 1.5;
      canvasCtx.fill();
      canvasCtx.stroke();
    });
    canvasCtx.restore();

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
