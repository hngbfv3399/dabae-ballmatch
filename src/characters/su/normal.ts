import { nearestEnemy } from '../targeting';
import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState, CharacterBehaviorContext } from '../character.interface';

// ═══════════════════════════════════════════
// #region TYPES
// ═══════════════════════════════════════════
interface LaserTrail {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  timeLeft: number;
  maxTime: number;
  color: string;
}
// #endregion TYPES

// ═══════════════════════════════════════════
// #region CONSTANTS
// ═══════════════════════════════════════════
const DAMAGE_SOURCES = {
  shot: { label: '거리별 정밀 저격', kind: 'precision' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  MAX_HP: 122,
  BASE_SPEED: 1.49,
  BASE_ATTACK_POWER: 0,
  BASE_ATTACK_RANGE: 0,
  PHYSICS: { mass: 0.83, rebound: 1.035, recovery: 1.25, maxSpeedRatio: 3.4 },
  BODY_RADIUS: 32,
  DAMAGE_TAKEN_PERCENT: { melee: 110, projectile: 90, precision: 95, impact: 110, area: 110, disruption: 105, attrition: 100 },
  COOLDOWN: 5.8,
  INVISIBILITY_DURATION: 1.1,
  LONG_RANGE: 220,
  CLOSE_RANGE: 105,
  CLOSE_DAMAGE: 17,
  STANDARD_DAMAGE: 26,
  LONG_DAMAGE: 31,
  RETREAT_SPEED_FACTOR: 4.2,
  TRAIL_DURATION: 0.3,
  INVISIBLE_ALPHA: 0.25,   // render alpha when invisible
};
// #endregion CONSTANTS

// ═══════════════════════════════════════════
// #region HELPERS
// ═══════════════════════════════════════════
function playHeadshotSound() {
  if (typeof window === 'undefined') return;
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const audioCtx = new AudioContextClass();

    // Rising pitch oscillator
    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();
    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1200, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(150, audioCtx.currentTime + 0.45);
    gainNode.gain.setValueAtTime(0.25, audioCtx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.45);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.45);

    // White noise burst
    const bufferSize = audioCtx.sampleRate * 0.3;
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = audioCtx.createBufferSource();
    noise.buffer = buffer;
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 800;
    const noiseGain = audioCtx.createGain();
    noiseGain.gain.setValueAtTime(0.2, audioCtx.currentTime);
    noiseGain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.3);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(audioCtx.destination);
    noise.start();
    noise.stop(audioCtx.currentTime + 0.3);
  } catch (e) {
    console.warn('Web Audio API headshot sound block:', e);
  }
}
// #endregion HELPERS

// ═══════════════════════════════════════════
// #region CONFIG — character stats & metadata
// ═══════════════════════════════════════════
export const suConfig: PlayableCharacterConfig = {
  id: 'su',
  profile: {
    archetype: '원거리', secondary: '회피', trigger: 'gauge',
    movement: '저격 뒤 표적의 반대 방향으로 이탈',
    strength: '거리를 확보했을 때 확정 정밀 피해',
    weakness: '근거리에서는 저격 위력이 낮음',
  },
  physics: SKILL_CONSTANTS.PHYSICS,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '수',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.BASE_SPEED,
  attackPower: SKILL_CONSTANTS.BASE_ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.BASE_ATTACK_RANGE,
  skillName: '이탈 저격',
  skillDescription: `평타 대신 가장 가까운 적에게 거리별 피해를 줍니다. ${SKILL_CONSTANTS.CLOSE_RANGE}px 이내 ${SKILL_CONSTANTS.CLOSE_DAMAGE}, 이후 ${SKILL_CONSTANTS.STANDARD_DAMAGE}, ${SKILL_CONSTANTS.LONG_RANGE}px 이상 ${SKILL_CONSTANTS.LONG_DAMAGE}의 정밀 피해입니다. 발사 후 적과 반대 방향으로 이탈하며 ${SKILL_CONSTANTS.INVISIBILITY_DURATION}초간 은신합니다.`,
  color: '#ff2d55',
  skillChargeRate: 100 / SKILL_CONSTANTS.COOLDOWN,
  tier: 'C',
  role: 'Sniper',
  detailedDescription: '수는 거리 확보 자체가 화력인 저격수입니다. 발사 위치의 거리를 보고 탄의 위력이 결정되며, 짧은 은신으로 다음 각도를 만듭니다.',
// #endregion CONFIG

  // ═══════════════════════════════════════════
  // #region SKILL_TRIGGER — sniper shot + invisibility
  // ═══════════════════════════════════════════
  canBasicAttack: () => false,
  onSkillTrigger(char: CharacterState, ctx) {
    const target = nearestEnemy(char, ctx.characters.filter((enemy) => !enemy.airborneHeight));
    if (!target) {
      char.skillActive = false;
      return;
    }
    char.skillDurationLeft = SKILL_CONSTANTS.INVISIBILITY_DURATION;
    char.isSuInvisible = true;
    const dx = char.x - target.x;
    const dy = char.y - target.y;
    const distance = Math.hypot(dx, dy);
    const long = distance >= SKILL_CONSTANTS.LONG_RANGE;
    const damage = long ? SKILL_CONSTANTS.LONG_DAMAGE
      : distance <= SKILL_CONSTANTS.CLOSE_RANGE ? SKILL_CONSTANTS.CLOSE_DAMAGE : SKILL_CONSTANTS.STANDARD_DAMAGE;
    const color = long ? '#ffd700' : char.color;
    if (long) playHeadshotSound();
    ctx.dealDamage(char, target, damage, { kind: DAMAGE_SOURCES.shot.kind, fromSkill: true, text: long ? '장거리 명중' : '이탈 저격' });
    const trail: LaserTrail = {
      startX: char.x, startY: char.y, endX: target.x, endY: target.y,
      timeLeft: SKILL_CONSTANTS.TRAIL_DURATION, maxTime: SKILL_CONSTANTS.TRAIL_DURATION, color,
    };
    const sniper = char as CharacterState & { activeTrails?: LaserTrail[] };
    sniper.activeTrails = [trail];
    ctx.createExplosion(target.x, target.y, color, 10);
    const direction = distance > 0 ? Math.atan2(dy, dx) : Math.atan2(char.vy, char.vx);
    const speed = char.speed * SKILL_CONSTANTS.RETREAT_SPEED_FACTOR;
    char.vx = Math.cos(direction) * speed;
    char.vy = Math.sin(direction) * speed;
  },
  // #endregion SKILL_TRIGGER

  // ═══════════════════════════════════════════
  // #region UPDATE — trail cooldown & invisibility timer
  // ═══════════════════════════════════════════
  onUpdate(char: CharacterState, dt: number, ctx) {
    if (!(char as any).activeTrails) {
      (char as any).activeTrails = [];
    }
    const activeTrails = (char as any).activeTrails as LaserTrail[];
    activeTrails.forEach((trail) => { trail.timeLeft -= dt; });
    (char as any).activeTrails = activeTrails.filter((t) => t.timeLeft > 0);

    // Invisibility timer
    if (char.skillActive) {
      char.skillDurationLeft -= dt;
      if (char.skillDurationLeft <= 0) {
        char.skillActive = false;
        char.isSuInvisible = false;
        ctx.addFloatingText(char.x, char.y - 25, '은신 해제', '#ff3366', 1.0);
        console.log(`👤 [은신 해제] 수의 은신 상태가 종료되었습니다.`);
      }
    }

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
  },
  // #endregion UPDATE

  // ═══════════════════════════════════════════
  // #region DAMAGE — invisible = immune to damage
  // ═══════════════════════════════════════════
  onTakeDamage(target: CharacterState, _attacker: CharacterState, damage: number, _ctx: CharacterBehaviorContext) {
    if (target.isSuInvisible) {
      console.log(`🛡️ [은신 면역] ${target.name}이 은신 상태이므로 피해를 받지 않습니다.`);
      return { finalDamage: 0, blocked: true };
    }
    return { finalDamage: damage, blocked: false };
  },
  // #endregion DAMAGE

  // ═══════════════════════════════════════════
  // #region RENDER — laser trails, invisibility alpha, stun stars
  // ═══════════════════════════════════════════

  // Targeting exclusion when invisible
  isTargetable(char: CharacterState) {
    return !char.isSuInvisible;
  },

  // Semi-transparent when invisible
  onPreRender(char: CharacterState, canvasCtx: CanvasRenderingContext2D) {
    if (char.isSuInvisible) {
      canvasCtx.globalAlpha = SKILL_CONSTANTS.INVISIBLE_ALPHA;
    }
  },

  onRenderExtra(char: CharacterState, canvasCtx: CanvasRenderingContext2D, currentRadius: number) {
    // Laser trails
    const activeTrails = ((char as any).activeTrails || []) as LaserTrail[];
    canvasCtx.save();
    activeTrails.forEach((trail) => {
      const progress = trail.timeLeft / trail.maxTime;
      canvasCtx.strokeStyle = trail.color;
      canvasCtx.lineWidth = 3.5 * progress;
      canvasCtx.shadowBlur = 12;
      canvasCtx.shadowColor = trail.color;
      canvasCtx.beginPath();
      canvasCtx.moveTo(trail.startX, trail.startY);
      canvasCtx.lineTo(trail.endX, trail.endY);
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
