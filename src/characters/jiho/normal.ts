import { isEnemy } from '../targeting';
import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState, CharacterBehaviorContext } from '../character.interface';

// ═══════════════════════════════════════════
// #region TYPES
interface JihoState extends CharacterState { bugTimers?: Map<string, number>; }
// #endregion TYPES

// #region CONSTANTS
// ═══════════════════════════════════════════
const DAMAGE_SOURCES = {
  crash: { label: '런타임 에러 · 본타', kind: 'disruption' },
  crashSplash: { label: '런타임 에러 · 주변 피해', kind: 'area' },
  compile: { label: '컴파일 성공 · 폭발', kind: 'area' },
  failure: { label: '컴파일 실패', kind: 'self' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  MAX_HP: 153,
  BASE_SPEED: 1.37,
  BASE_ATTACK_POWER: 13,
  BASE_ATTACK_RANGE: 47,
  PHYSICS: { mass: 1.04, rebound: 0.95, recovery: 0.85, maxSpeedRatio: 3.13 },
  BODY_RADIUS: 35,
  DAMAGE_TAKEN_PERCENT: { melee: 110, projectile: 100, precision: 105, impact: 105, area: 100, disruption: 90, attrition: 95 },
  COOLDOWN: 5,
  BUG_DURATION: 4.0,
  BUG_SPEED_DEBUFF: 18, // 30% speed reduction
  CRASH_DMG: 10,
  CRASH_STUN_DURATION: 1.0,
  CRASH_SPLASH_RADIUS: 120,
  CRASH_SPLASH_DMG: 9,
  TYPING_DURATION: 2.0,
  COMPILE_SUCCESS_CHANCE: 0.65,
  COMPILE_SUCCESS_SPLASH_RADIUS: 150,
  COMPILE_SUCCESS_SPLASH_DMG: 25,
  COMPILE_BUFF_DURATION: 5.0,
  COMPILE_HEAL_PCT: 24, // 30% heal
  COMPILE_SPEED_MULTIPLIER: 2.0,
  COMPILE_ATK_MULTIPLIER: 2.2,
  COMPILE_FAIL_STUN_DURATION: 1.7,
  COMPILE_FAIL_SELF_DMG_MULTIPLIER: 1.5,
};
// #endregion CONSTANTS

// ═══════════════════════════════════════════
// #region CONFIG — character stats & metadata
// ═══════════════════════════════════════════
export const jihoConfig: PlayableCharacterConfig = {
  id: 'jiho',
  profile: {
    archetype: '상태 전환', secondary: '제어', trigger: 'gauge',
    movement: '벽 반사 · 컴파일 중 정지',
    strength: '같은 적에게 두 번 적중하면 확정 런타임 에러',
    weakness: '버그가 만료되기 전 접전을 끊는 적',
  },
  physics: SKILL_CONSTANTS.PHYSICS,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '지호',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.BASE_SPEED,
  attackPower: SKILL_CONSTANTS.BASE_ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.BASE_ATTACK_RANGE,
  skillName: '버그 체인 · 런타임 에러',
  skillDescription: `평타가 적중하면 적에게 ${SKILL_CONSTANTS.BUG_DURATION}초간 버그를 남겨 이동을 ${SKILL_CONSTANTS.BUG_SPEED_DEBUFF}% 늦춥니다. 만료 전 같은 적을 다시 맞히면 버그를 지우면서 ${SKILL_CONSTANTS.CRASH_DMG} 피해와 ${SKILL_CONSTANTS.CRASH_STUN_DURATION}초 기절을 일으킵니다. 충전 후에는 멈춰 코딩하고 컴파일 결과에 따라 강화 또는 자해와 기절이 발생합니다.`,
  color: '#00ffcc',       // Terminal green
  skillChargeRate: 100 / SKILL_CONSTANTS.COOLDOWN,
  tier: 'A',
  role: 'Specialist',
  detailedDescription: '지호는 첫 유효 평타로 버그를 심고 두 번째 타격으로 실행합니다. 먼저 공격한 상대를 곧바로 따라잡을수록 연계가 살아납니다.',
// #endregion CONFIG

  // ═══════════════════════════════════════════
  // #region BASIC_ATTACK — basic attack hooks & effects
  // ═══════════════════════════════════════════
  onBasicAttack(char: JihoState, opponent: CharacterState, ctx, didDamage) {
    if (!didDamage || !isEnemy(char, opponent)) return;

    char.bugTimers ??= new Map();
    if (!char.bugTimers.delete(opponent.id)) {
      char.bugTimers.set(opponent.id, SKILL_CONSTANTS.BUG_DURATION);
      ctx.addFloatingText(opponent.x, opponent.y - opponent.radius, '버그 1/2', char.color);
      return;
    }

    const hit = ctx.dealDamage(char, opponent, SKILL_CONSTANTS.CRASH_DMG, { kind: DAMAGE_SOURCES.crash.kind, text: '런타임 에러' });
    if (hit) ctx.applyStun(char, opponent, SKILL_CONSTANTS.CRASH_STUN_DURATION);
    ctx.createExplosion(opponent.x, opponent.y, char.color, 12);

    for (const enemy of ctx.characters) {
      if (!isEnemy(char, enemy) || enemy === opponent || enemy.airborneHeight) continue;
      if (Math.hypot(enemy.x - opponent.x, enemy.y - opponent.y) <= SKILL_CONSTANTS.CRASH_SPLASH_RADIUS) {
        ctx.dealDamage(char, enemy, SKILL_CONSTANTS.CRASH_SPLASH_DMG, { kind: DAMAGE_SOURCES.crashSplash.kind, text: '연쇄 오류' });
      }
    }
  },
  // #endregion BASIC_ATTACK

  // ═══════════════════════════════════════════
  // #region SKILL_TRIGGER — start coding phase
  // ═══════════════════════════════════════════
  onSkillTrigger(char: CharacterState) {
    char.skillActive = false; // Waiting/coding stage, buff not active yet
    char.isTyping = true;
    char.typingTimeLeft = SKILL_CONSTANTS.TYPING_DURATION;
    char.vx = 0;
    char.vy = 0;
  },
  // #endregion SKILL_TRIGGER

  // ═══════════════════════════════════════════
  // #region UPDATE — coding timer, compile logic, debuff updates
  // ═══════════════════════════════════════════
  getMovementMultiplier(source: JihoState, target) {
    return source.bugTimers?.has(target.id) ? 1 - SKILL_CONSTANTS.BUG_SPEED_DEBUFF / 100 : 1;
  },
  onUpdate(char: JihoState, dt: number, ctx) {
    const timers = char.bugTimers;
    if (timers?.size) {
      for (const enemy of ctx.characters) {
        const remaining = timers.get(enemy.id);
        if (remaining === undefined) continue;
        if (enemy.isDead || remaining <= dt) {
          timers.delete(enemy.id);
          if (!enemy.isDead) ctx.addFloatingText(enemy.x, enemy.y - 25, '🐛 BUG FIXED', '#39ff14', 1.2);
        } else {
          timers.set(enemy.id, remaining - dt);
          if (Math.random() < 0.1) ctx.createParticle(enemy.x, enemy.y, '#00ffcc', 2, 5);
        }
      }
    }

    // Coding phase logic
    if (char.isTyping) {
      char.typingTimeLeft -= dt;
      char.vx = 0;
      char.vy = 0;

      // Typing particles
      if (Math.random() < 0.4) {
        ctx.createParticle(char.x + (Math.random() - 0.5) * 20, char.y + 10, '#00ffcc', 3, 10);
      }

      // Compile check when coding ends
      if (char.typingTimeLeft <= 0) {
        char.isTyping = false;

        // Resume movement with base speed
        const randomAngle = Math.random() * Math.PI * 2;
        const baseSpeed = 3.5 * char.speed;
        char.vx = Math.cos(randomAngle) * baseSpeed;
        char.vy = Math.sin(randomAngle) * baseSpeed;

        const isSuccess = Math.random() < SKILL_CONSTANTS.COMPILE_SUCCESS_CHANCE;

        if (isSuccess) {
          console.log(`💻 [컴파일 성공] 지호 컴파일 성공! 주변 ${SKILL_CONSTANTS.COMPILE_SUCCESS_SPLASH_RADIUS}px 광역 시스템 폭발 피해 가동 및 ${SKILL_CONSTANTS.COMPILE_BUFF_DURATION}초 버프`);
          ctx.logMessage?.(`💻 [컴파일 성공] 지호 ➡️ 성공! (주변 광역 ${SKILL_CONSTANTS.COMPILE_SUCCESS_SPLASH_DMG} 피해, HP ${SKILL_CONSTANTS.COMPILE_HEAL_PCT}% 회복, ${SKILL_CONSTANTS.COMPILE_BUFF_DURATION}초간 이속 ${SKILL_CONSTANTS.COMPILE_SPEED_MULTIPLIER}배 & 공격력 ${SKILL_CONSTANTS.COMPILE_ATK_MULTIPLIER}배)`, 'skill');
          
          // Splash damage and knockback
          ctx.characters.forEach((enemy) => {
            if (enemy.isDead || enemy.id === char.id) return;
            const dist = Math.hypot(enemy.x - char.x, enemy.y - char.y);
            if (dist <= SKILL_CONSTANTS.COMPILE_SUCCESS_SPLASH_RADIUS) {
              ctx.dealDamage(char, enemy, SKILL_CONSTANTS.COMPILE_SUCCESS_SPLASH_DMG, { kind: DAMAGE_SOURCES.compile.kind, fromSkill: true, text: '💻 SYSTEM BLAST!' });
              ctx.createExplosion(enemy.x, enemy.y, '#00ffcc', 8);
              
              // Knockback
              const kAngle = Math.atan2(enemy.y - char.y, enemy.x - char.x);
              enemy.vx += Math.cos(kAngle) * 5;
              enemy.vy += Math.sin(kAngle) * 5;
            }
          });

          // Gain buff & heal
          const wasActive = char.skillActive;
          char.skillActive = true;
          char.skillDurationLeft = SKILL_CONSTANTS.COMPILE_BUFF_DURATION;

          ctx.addFloatingText(char.x, char.y - 45, '💻 [SUCCESS] 컴파일 완료!', '#00ffcc', 1.8);
          ctx.createExplosion(char.x, char.y, '#00ffcc', 20);

          // Healing
          const healAmount = Math.round(char.maxHp * (SKILL_CONSTANTS.COMPILE_HEAL_PCT / 100));
          char.hp = Math.min(char.maxHp, char.hp + healAmount);
          ctx.addFloatingText(char.x, char.y - 25, `+${healAmount} HEAL`, '#39ff14', 1.5);

          // Green healing particles
          for (let i = 0; i < 12; i++) {
            ctx.createParticle(
              char.x + (Math.random() - 0.5) * 30,
              char.y + (Math.random() - 0.5) * 30,
              '#39ff14',
              3 + Math.random() * 3,
              15 + Math.random() * 12
            );
          }

          // Multiply velocity by speed buff factor
          if (!wasActive) {
            char.vx *= SKILL_CONSTANTS.COMPILE_SPEED_MULTIPLIER;
            char.vy *= SKILL_CONSTANTS.COMPILE_SPEED_MULTIPLIER;
          }
        } else {
          console.log(`⚠️ [컴파일 실패] 지호 컴파일 실패! ${SKILL_CONSTANTS.COMPILE_FAIL_STUN_DURATION}초 기절 및 자해 피해 발생`);
          ctx.logMessage?.(`⚠️ [컴파일 실패] 지호 ➡️ 실패! 자해 및 ${SKILL_CONSTANTS.COMPILE_FAIL_STUN_DURATION}초간 기절`, 'skill');
          ctx.addFloatingText(char.x, char.y - 45, '⚠️ [ERROR] 컴파일 실패! (역디버프)', '#ff3366', 1.8);
          ctx.createExplosion(char.x, char.y, '#ff3366', 25);

          char.isStunned = true;
          char.stunTimeLeft = SKILL_CONSTANTS.COMPILE_FAIL_STUN_DURATION;
          char.vx = 0;
          char.vy = 0;

          const selfDamage = Math.round(char.attackPower * SKILL_CONSTANTS.COMPILE_FAIL_SELF_DMG_MULTIPLIER);
          ctx.dealDamage(char, char, selfDamage, { kind: DAMAGE_SOURCES.failure.kind, fromSkill: true, text: 'RUNTIME ERROR!' });
        }
      }
      return;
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
      return;
    }

    // Buff duration tick & rollback
    if (char.skillActive) {
      char.skillDurationLeft -= dt;
      if (char.skillDurationLeft <= 0) {
        char.skillActive = false;
        // Rollback speed
        char.vx /= SKILL_CONSTANTS.COMPILE_SPEED_MULTIPLIER;
        char.vy /= SKILL_CONSTANTS.COMPILE_SPEED_MULTIPLIER;
      }
    }
  },
  // #endregion UPDATE

  // ═══════════════════════════════════════════
  // #region DAMAGE — compile success damage multiplier
  // ═══════════════════════════════════════════
  onDealDamage(char: CharacterState, _target: CharacterState, damage: number, _ctx: CharacterBehaviorContext) {
    if (char.skillActive) {
      // 2.2x damage multiplier during compile success buff
      return Math.round(damage * SKILL_CONSTANTS.COMPILE_ATK_MULTIPLIER);
    }
    return damage;
  },
  // #endregion DAMAGE

  // ═══════════════════════════════════════════
  // #region RENDER — glow effect, coding progress bar, stun stars
  // ═══════════════════════════════════════════
  onPreRender(char: CharacterState, canvasCtx: CanvasRenderingContext2D) {
    // Green glow effect around Jiho during skill active
    if (char.skillActive) {
      canvasCtx.save();
      canvasCtx.strokeStyle = 'rgba(0, 255, 196, 0.4)';
      canvasCtx.lineWidth = 6;
      canvasCtx.shadowBlur = 15;
      canvasCtx.shadowColor = '#00ffcc';
      canvasCtx.beginPath();
      // Current radius includes scaling, but jiho doesn't scale normally. Use radius * scaleMultiplier
      const r = char.radius * char.scaleMultiplier;
      canvasCtx.arc(char.x, char.y, r + 12 + Math.sin(Date.now() / 80) * 3, 0, Math.PI * 2);
      canvasCtx.stroke();
      canvasCtx.restore();
    }
  },

  onRenderExtra(char: CharacterState, canvasCtx: CanvasRenderingContext2D, currentRadius: number) {
    // Coding progress bar
    if (char.isTyping) {
      canvasCtx.save();
      canvasCtx.fillStyle = 'rgba(0, 255, 196, 0.9)';
      canvasCtx.font = '16px "Orbit", Arial';
      canvasCtx.textAlign = 'center';
      canvasCtx.fillText('⌨️ 코딩 중...', char.x, char.y - currentRadius - 28);
      
      const barW = 40;
      const barH = 5;
      const progress = (SKILL_CONSTANTS.TYPING_DURATION - char.typingTimeLeft) / SKILL_CONSTANTS.TYPING_DURATION;
      canvasCtx.fillStyle = 'rgba(255,255,255,0.1)';
      canvasCtx.fillRect(char.x - barW / 2, char.y - currentRadius - 18, barW, barH);
      canvasCtx.fillStyle = '#00ffcc';
      canvasCtx.fillRect(char.x - barW / 2, char.y - currentRadius - 18, barW * progress, barH);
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
