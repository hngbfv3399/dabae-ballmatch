import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState, CharacterBehaviorContext } from '../character.interface';
import { isEnemy } from '../targeting';

// ═══════════════════════════════════════════
// #region CONSTANTS
// ═══════════════════════════════════════════
const DAMAGE_SOURCES = {
  repulsion: { label: '신라천정', kind: 'area' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  BASE_SPEED: 1.32,
  BASE_ATTACK_POWER: 17,
  BASE_ATTACK_RANGE: 43,
  PHYSICS: { mass: 1.25, rebound: 0.91, recovery: 0.7, maxSpeedRatio: 2.8 },
  BODY_RADIUS: 38,
  DAMAGE_TAKEN_PERCENT: { melee: 95, projectile: 95, precision: 110, impact: 90, area: 90, disruption: 110, attrition: 110 },
  MAX_HP: 128,
  CHARGE_SECONDS: 7.8,
  TOTAL_DURATION: 3.1,
  SLIDE_DURATION: 0.7,
  CASTING_DURATION: 2.0,
  BLAST_DURATION: 0.4,
  BLAST_TRIGGER_TIME: 2.7,
  DMG_REDUCTION: 0.60,
  CLOSE_RANGE: 150,
  BLAST_VISUAL_RADIUS: 290,
  INNER_DAMAGE: 56,
  OUTER_DAMAGE: 39,
  STUN_DURATION: 0.55,
  SHAKE_MAX_CASTING: 10,      // max screen shake px during casting
  SHAKE_MAX_BLAST: 25,        // max screen shake px at blast
  QUOTE_INTERVAL: 0.38,        // seconds between quote lines
};

const QUOTES = [
  '이타미오 칸지로',
  '이타미오 칸가에로',
  '이타미오 우케토레',
  '이타미오 시레',
  '이타미오 시라노 모노니 혼또노 헤이와오 와카란',
  '오레와 야히코노 이타미오 와스레나이',
  '코코요이 세카이니 이타미오',
];

const FINAL_QUOTE = '신라... 텐세!!!';
// #endregion CONSTANTS

// ═══════════════════════════════════════════
// #region CONFIG — character stats & metadata
// ═══════════════════════════════════════════
export const chanhwiConfig: PlayableCharacterConfig = {
  id: 'chanhwi',
  profile: {
    archetype: '중량', secondary: '폭발', trigger: 'gauge',
    movement: '중앙으로 이동한 뒤 예고된 원 안에 방출',
    strength: '중앙에 머문 적에게 높은 척력 피해',
    weakness: '척력권 밖에서 대기하거나 시전 중 압박',
  },
  physics: SKILL_CONSTANTS.PHYSICS,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '찬휘',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.BASE_SPEED,
  attackPower: SKILL_CONSTANTS.BASE_ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.BASE_ATTACK_RANGE,
  skillName: '신라천정 · 척력권',
  skillDescription: `중앙으로 이동해 척력권을 예고합니다. 발동 후 ${SKILL_CONSTANTS.BLAST_TRIGGER_TIME}초에 반경 ${SKILL_CONSTANTS.BLAST_VISUAL_RADIUS}px에 광역 피해를 주며, ${SKILL_CONSTANTS.CLOSE_RANGE}px 안쪽은 ${SKILL_CONSTANTS.INNER_DAMAGE}, 바깥쪽은 ${SKILL_CONSTANTS.OUTER_DAMAGE} 피해와 ${SKILL_CONSTANTS.STUN_DURATION}초 기절입니다. 시전 동안 받는 피해 40% 감소, 평타 사용 불가.`,
  color: '#8a2be2', // 보라색
  skillChargeRate: 100 / SKILL_CONSTANTS.CHARGE_SECONDS,
  tier: 'S',
  role: 'Nuker',
  detailedDescription: '찬휘는 중심에 자리를 잡고 경계를 먼저 보여 줍니다. 적이 원 안에 남으면 강한 척력에 맞지만 바깥으로 움직인 적은 피할 수 있습니다.',
// #endregion CONFIG

  // ═══════════════════════════════════════════
  // #region SKILL_TRIGGER — skill activation
  // ═══════════════════════════════════════════
  canBasicAttack: (char) => !char.skillActive,
  onSkillTrigger(char: CharacterState) {
    char.skillActive = true;
    char.skillDurationLeft = SKILL_CONSTANTS.TOTAL_DURATION;
    (char as any).blastTriggered = false;

    // Record starting position for slide animation
    (char as any).preX = char.x;
    (char as any).preY = char.y;
    char.vx = 0;
    char.vy = 0;
  },
  // #endregion SKILL_TRIGGER

  // ═══════════════════════════════════════════
  // #region UPDATE — per-frame update logic
  // ═══════════════════════════════════════════
  onUpdate(char: CharacterState, dt: number, ctx) {
    if (char.skillActive) {
      char.skillDurationLeft -= dt;

      // Lock movement during skill
      char.vx = 0;
      char.vy = 0;

      const elapsed = SKILL_CONSTANTS.TOTAL_DURATION - char.skillDurationLeft;
      const centerX = ctx.arenaWidth / 2;
      const centerY = ctx.arenaHeight / 2;

      // Phase 1: Teleport slide (0.0 ~ 2.0s)
      if (elapsed < SKILL_CONSTANTS.SLIDE_DURATION) {
        const t = elapsed / SKILL_CONSTANTS.SLIDE_DURATION;
        char.x = (char as any).preX + (centerX - (char as any).preX) * t;
        char.y = (char as any).preY + (centerY - (char as any).preY) * t;

        // Trail particles
        if (Math.random() < 0.6) {
          ctx.createParticle(char.x, char.y, '#da70d6', 3.0, 12);
        }
        (char as any).currentQuotes = undefined;
      } else {
        // Lock at center after slide
        char.x = centerX;
        char.y = centerY;

        // Phase 2: Quote display
        const quoteElapsed = elapsed - SKILL_CONSTANTS.SLIDE_DURATION;
        const quotes: string[] = [];

        for (let i = 0; i < QUOTES.length; i++) {
          if (quoteElapsed >= i * SKILL_CONSTANTS.QUOTE_INTERVAL) {
            quotes.push(QUOTES[i]);
          }
        }

        if (quoteElapsed >= SKILL_CONSTANTS.CASTING_DURATION) {
          (char as any).currentQuotes = [FINAL_QUOTE];
        } else {
          (char as any).currentQuotes = quotes;
        }

        // Casting suction particles
        if (quoteElapsed < SKILL_CONSTANTS.CASTING_DURATION) {
          if (Math.random() < 0.4) {
            const angle = Math.random() * Math.PI * 2;
            const dist = 120 + Math.random() * 180;
            const spawnX = char.x + Math.cos(angle) * dist;
            const spawnY = char.y + Math.sin(angle) * dist;
            ctx.createParticle(spawnX, spawnY, '#9933ff', 2.5, 8);
          }
        }

        // Phase 3: Blast trigger at 17.0s
        if (elapsed >= SKILL_CONSTANTS.BLAST_TRIGGER_TIME && !(char as any).blastTriggered) {
          (char as any).blastTriggered = true;

          ctx.addFloatingText(char.x, char.y - 60, '척력권 방출', '#ffcc00', 1.1);
          ctx.createExplosion(char.x, char.y, '#da70d6', 30);
          for (const enemy of ctx.characters) {
            if (!isEnemy(char, enemy) || enemy.airborneHeight) continue;
            const distance = Math.hypot(enemy.x - char.x, enemy.y - char.y);
            if (distance > SKILL_CONSTANTS.BLAST_VISUAL_RADIUS) continue;
            const damage = distance <= SKILL_CONSTANTS.CLOSE_RANGE ? SKILL_CONSTANTS.INNER_DAMAGE : SKILL_CONSTANTS.OUTER_DAMAGE;
            if (ctx.dealDamage(char, enemy, damage, { kind: DAMAGE_SOURCES.repulsion.kind, fromSkill: true, text: '척력권' })) {
              ctx.applyStun(char, enemy, SKILL_CONSTANTS.STUN_DURATION);
            }
          }
        }
      }

      // Skill end
      if (char.skillDurationLeft <= 0) {
        char.skillActive = false;
        (char as any).currentQuotes = undefined;

        const randomAngle = Math.random() * Math.PI * 2;
        const baseSpeed = 3.5 * char.speed;
        char.vx = Math.cos(randomAngle) * baseSpeed;
        char.vy = Math.sin(randomAngle) * baseSpeed;
      }
    } else {
      // Stun handling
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
    }
  },
  // #endregion UPDATE

  // ═══════════════════════════════════════════
  // #region DAMAGE — damage reduction while casting
  // ═══════════════════════════════════════════
  onTakeDamage(target: CharacterState, _attacker: CharacterState, damage: number, _ctx: CharacterBehaviorContext) {
    if (target.skillActive) {
      // Partial guard while visibly staging the blast.
      let finalDamage = Math.round(damage * SKILL_CONSTANTS.DMG_REDUCTION);
      if (finalDamage < 1 && damage >= 1) {
        finalDamage = 1; // Minimum 1 damage
      }
      return { finalDamage, blocked: false };
    }
    return { finalDamage: damage, blocked: false };
  },
  // #endregion DAMAGE

  // ═══════════════════════════════════════════
  // #region RENDER — visual effects
  // ═══════════════════════════════════════════

  // Pre-render: screen shake calculation is done in onRenderOverlay
  onPreRender(_char: CharacterState, _canvasCtx: CanvasRenderingContext2D) {
    // No per-character pre-render needed for chanhwi
  },

  // Fullscreen overlay: screen darkening, subtitles, screen shake
  onRenderOverlay(char: CharacterState, canvasCtx: CanvasRenderingContext2D, canvasWidth: number, canvasHeight: number) {
    if (!char.skillActive || char.isDead) return;

    const elapsed = SKILL_CONSTANTS.TOTAL_DURATION - char.skillDurationLeft;

    // Screen shake
    if (elapsed >= SKILL_CONSTANTS.SLIDE_DURATION && elapsed < SKILL_CONSTANTS.BLAST_TRIGGER_TIME) {
      const ratio = (elapsed - SKILL_CONSTANTS.SLIDE_DURATION) / SKILL_CONSTANTS.CASTING_DURATION;
      const shakeAmount = ratio * SKILL_CONSTANTS.SHAKE_MAX_CASTING;
      const dx = (Math.random() - 0.5) * shakeAmount;
      const dy = (Math.random() - 0.5) * shakeAmount;
      canvasCtx.translate(dx, dy);
    } else if (elapsed >= SKILL_CONSTANTS.BLAST_TRIGGER_TIME) {
      const blastElapsed = elapsed - SKILL_CONSTANTS.BLAST_TRIGGER_TIME;
      const shakeAmount = (1.0 - (blastElapsed / SKILL_CONSTANTS.BLAST_DURATION)) * SKILL_CONSTANTS.SHAKE_MAX_BLAST;
      if (shakeAmount > 0) {
        const dx = (Math.random() - 0.5) * shakeAmount;
        const dy = (Math.random() - 0.5) * shakeAmount;
        canvasCtx.translate(dx, dy);
      }
    }

    // Screen darkening during casting
    if (elapsed >= SKILL_CONSTANTS.SLIDE_DURATION && elapsed < SKILL_CONSTANTS.BLAST_TRIGGER_TIME) {
      const alpha = Math.min(0.55, ((elapsed - SKILL_CONSTANTS.SLIDE_DURATION) / SKILL_CONSTANTS.CASTING_DURATION) * 0.55);
      canvasCtx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
      canvasCtx.fillRect(-50, -50, canvasWidth + 100, canvasHeight + 100);
    } else if (elapsed >= SKILL_CONSTANTS.BLAST_TRIGGER_TIME) {
      // White flash at blast
      const blastElapsed = elapsed - SKILL_CONSTANTS.BLAST_TRIGGER_TIME;
      const flashAlpha = 1.0 - (blastElapsed / SKILL_CONSTANTS.BLAST_DURATION);
      if (flashAlpha > 0) {
        canvasCtx.fillStyle = `rgba(255, 255, 255, ${flashAlpha})`;
        canvasCtx.fillRect(-50, -50, canvasWidth + 100, canvasHeight + 100);
      }
    }

    // Subtitle rendering (on top of darkened overlay)
    if ((char as any).currentQuotes && (char as any).currentQuotes.length > 0) {
      canvasCtx.save();
      canvasCtx.fillStyle = '#ffffff';
      canvasCtx.strokeStyle = '#000000';
      canvasCtx.lineWidth = 4.5;
      canvasCtx.font = 'bold 20px "Noto Sans KR", Arial, sans-serif';
      canvasCtx.textAlign = 'center';
      canvasCtx.textBaseline = 'middle';

      const lines = (char as any).currentQuotes as string[];
      const isFinalBlast = lines[0].includes('신라');

      if (isFinalBlast) {
        canvasCtx.font = 'bold 46px "Noto Sans KR", Arial, sans-serif';
        canvasCtx.fillStyle = '#ffcc00';
        canvasCtx.strokeText(lines[0], canvasWidth / 2, canvasHeight / 2);
        canvasCtx.fillText(lines[0], canvasWidth / 2, canvasHeight / 2);
      } else {
        const currentLine = lines[lines.length - 1];
        canvasCtx.strokeText(currentLine, canvasWidth / 2, canvasHeight / 2);
        canvasCtx.fillText(currentLine, canvasWidth / 2, canvasHeight / 2);
      }
      canvasCtx.restore();
    }
  },

  // Character-level render: energy lines, barrier, shockwave
  onRenderExtra(char: CharacterState, canvasCtx: CanvasRenderingContext2D, currentRadius: number) {
    if (char.skillActive) {
      const elapsed = SKILL_CONSTANTS.TOTAL_DURATION - char.skillDurationLeft;

      // Gravity energy lines during casting
      if (elapsed < SKILL_CONSTANTS.BLAST_TRIGGER_TIME) {
        canvasCtx.save();
        canvasCtx.strokeStyle = 'rgba(220, 159, 255, .8)';
        canvasCtx.setLineDash([7, 5]);
        canvasCtx.beginPath();
        canvasCtx.arc(canvasCtx.canvas.width / 2, canvasCtx.canvas.height / 2, SKILL_CONSTANTS.BLAST_VISUAL_RADIUS, 0, Math.PI * 2);
        canvasCtx.stroke();
        canvasCtx.restore();
      }

      if (elapsed >= SKILL_CONSTANTS.SLIDE_DURATION && elapsed < SKILL_CONSTANTS.BLAST_TRIGGER_TIME) {
        canvasCtx.save();
        canvasCtx.strokeStyle = 'rgba(138, 43, 226, 0.2)';
        canvasCtx.lineWidth = 1.4;
        const timeSeed = Date.now() / 300;
        for (let i = 0; i < 12; i++) {
          const angle = timeSeed + (i * Math.PI * 2) / 12;
          const startDist = 240 - ((Date.now() / 3.5) % 220);
          const sX = char.x + Math.cos(angle) * startDist;
          const sY = char.y + Math.sin(angle) * startDist;
          canvasCtx.beginPath();
          canvasCtx.moveTo(sX, sY);
          canvasCtx.lineTo(char.x, char.y);
          canvasCtx.stroke();
        }

        // Gravity barrier circle
        const shieldPulse = currentRadius + 6 + Math.abs(Math.sin(Date.now() / 80)) * 6;
        canvasCtx.strokeStyle = 'rgba(186, 85, 211, 0.7)';
        canvasCtx.lineWidth = 2.5;
        canvasCtx.fillStyle = 'rgba(138, 43, 226, 0.08)';
        canvasCtx.beginPath();
        canvasCtx.arc(char.x, char.y, shieldPulse, 0, Math.PI * 2);
        canvasCtx.fill();
        canvasCtx.stroke();
        canvasCtx.restore();
      } else if (elapsed >= SKILL_CONSTANTS.BLAST_TRIGGER_TIME) {
        // Shockwave expansion
        const blastElapsed = elapsed - SKILL_CONSTANTS.BLAST_TRIGGER_TIME;
        const blastRatio = blastElapsed / SKILL_CONSTANTS.BLAST_DURATION;
        const blastRadius = blastRatio * SKILL_CONSTANTS.BLAST_VISUAL_RADIUS;

        canvasCtx.save();
        const alpha = 1.0 - blastRatio;
        canvasCtx.strokeStyle = `rgba(230, 230, 250, ${alpha})`;
        canvasCtx.lineWidth = 9 * (1 - blastRatio) + 2;
        canvasCtx.beginPath();
        canvasCtx.arc(char.x, char.y, blastRadius, 0, Math.PI * 2);
        canvasCtx.stroke();

        canvasCtx.fillStyle = `rgba(186, 85, 211, ${alpha * 0.18})`;
        canvasCtx.beginPath();
        canvasCtx.arc(char.x, char.y, blastRadius, 0, Math.PI * 2);
        canvasCtx.fill();
        canvasCtx.restore();
      }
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
