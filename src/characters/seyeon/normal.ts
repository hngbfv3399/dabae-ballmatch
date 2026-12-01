import { isEnemy } from '../targeting';
import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState, CharacterBehaviorContext } from '../character.interface';

// ═══════════════════════════════════════════
// #region TYPES
// ═══════════════════════════════════════════
interface SeyeonState extends CharacterState {
  charmAuraRadius?: number;
  charmDamageTimer?: number;
}
// #endregion TYPES

// ═══════════════════════════════════════════
// #region CONSTANTS
const DAMAGE_SOURCES = {
  dance: { label: '유혹의 댄스 · 지속 피해', kind: 'attrition' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  MAX_HP: 154,
  BASE_SPEED: 1.35,
  BASE_ATTACK_POWER: 16,
  BASE_ATTACK_RANGE: 47,
  CHARGE_PER_SECOND: 14.3,
  PHYSICS: { mass: 0.98, rebound: 1.015, recovery: 0.87, maxSpeedRatio: 3.1 },
  BODY_RADIUS: 34,
  DAMAGE_TAKEN_PERCENT: { melee: 100, projectile: 110, precision: 110, impact: 105, area: 105, disruption: 90, attrition: 90 },
  DANCE_DAMAGE_PER_TICK: 10,
  AURA_RADIUS: 204,
  DANCE_DURATION: 3.0,
  FIRST_BEAT: 0.24,
  BEAT_INTERVAL: 0.76,
  CHARM_TIME: 0.38,
  PULL_SPEED: 3.2,
  DANCE_SPEED: 1.12,
};
// #endregion CONSTANTS

// #region CONFIG — character stats & metadata
// ═══════════════════════════════════════════
export const seyeonConfig: PlayableCharacterConfig = {
  id: 'seyeon',
  profile: {
    archetype: '제어', secondary: '영역', trigger: 'gauge',
    movement: '주변에 간격을 두고 유혹 파동',
    strength: '맥동에 맞은 적은 주의를 빼앗기고 조금 당겨짐',
    weakness: '박자 사이에 이탈하는 상대와 원거리',
  },
  physics: SKILL_CONSTANTS.PHYSICS,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '세연',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.BASE_SPEED,
  attackPower: SKILL_CONSTANTS.BASE_ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.BASE_ATTACK_RANGE,
  skillName: '유혹의 맥동',
  skillDescription: `충전 후 ${SKILL_CONSTANTS.DANCE_DURATION}초간 반경 ${SKILL_CONSTANTS.AURA_RADIUS}px에 ${SKILL_CONSTANTS.BEAT_INTERVAL}초 간격으로 맥동을 일으킵니다. 맥동에 맞은 적은 ${SKILL_CONSTANTS.DANCE_DAMAGE_PER_TICK} 지속 피해와 ${SKILL_CONSTANTS.CHARM_TIME}초 매혹을 받고 세연 쪽으로 살짝 끌려갑니다. 세연은 자신이 매혹한 적에게서 받는 피해를 막습니다.`,
  color: '#ff66b2', // 하트 핑크
  skillChargeRate: SKILL_CONSTANTS.CHARGE_PER_SECOND,
  tier: 'S',
  role: 'Disabler',
  detailedDescription: '세연은 박자마다 짧게 상대를 유혹합니다. 파동과 파동 사이에는 자유롭게 움직일 수 있어 서로의 궤도가 교전의 길이를 결정합니다.',
// #endregion CONFIG

  // ═══════════════════════════════════════════
  // #region SKILL_TRIGGER — start dancing & grant immunity
  // ═══════════════════════════════════════════
  onSkillTrigger(char: SeyeonState, ctx) {
    char.skillDurationLeft = SKILL_CONSTANTS.DANCE_DURATION;
    char.charmAuraRadius = SKILL_CONSTANTS.AURA_RADIUS;
    char.charmDamageTimer = SKILL_CONSTANTS.FIRST_BEAT;
    ctx.addFloatingText(char.x, char.y - char.radius, '유혹의 맥동', char.color);
  },
  // #endregion SKILL_TRIGGER

  // #region UPDATE
  onUpdate(char: SeyeonState, dt: number, ctx) {
    if (!char.skillActive) return;
    const step = Math.min(dt, char.skillDurationLeft);
    char.skillDurationLeft -= step;
    char.charmDamageTimer = (char.charmDamageTimer ?? SKILL_CONSTANTS.FIRST_BEAT) - step;
    while (char.charmDamageTimer <= 0) {
      char.charmDamageTimer += SKILL_CONSTANTS.BEAT_INTERVAL;
      ctx.createExplosion(char.x, char.y, char.color, 8);
      for (const enemy of ctx.characters) {
        if (!isEnemy(char, enemy) || enemy.airborneHeight) continue;
        const dx = char.x - enemy.x;
        const dy = char.y - enemy.y;
        const distance = Math.hypot(dx, dy);
        if (distance > SKILL_CONSTANTS.AURA_RADIUS) continue;
        if (ctx.applyCharm(char, enemy, SKILL_CONSTANTS.CHARM_TIME) && distance > 0) {
          enemy.vx += dx / distance * SKILL_CONSTANTS.PULL_SPEED;
          enemy.vy += dy / distance * SKILL_CONSTANTS.PULL_SPEED;
        }
        ctx.dealDamage(char, enemy, SKILL_CONSTANTS.DANCE_DAMAGE_PER_TICK, { kind: DAMAGE_SOURCES.dance.kind, fromSkill: true, text: '유혹의 맥동' });
      }
    }
    if (char.skillDurationLeft > 0) return;
    char.skillActive = false;
    for (const enemy of ctx.characters) {
      if (enemy.charmedById !== char.id) continue;
      enemy.isCharmed = false;
      enemy.charmedById = undefined;
      enemy.charmTimeLeft = 0;
    }
  },
  getMovementMultiplier(char, target) {
    return char === target && char.skillActive ? SKILL_CONSTANTS.DANCE_SPEED : 1;
  },
  // #endregion UPDATE

  // ═══════════════════════════════════════════
  // #region DAMAGE — charm immunity & damage amplification
  // ═══════════════════════════════════════════
  onTakeDamage(target: CharacterState, attacker: CharacterState, damage: number, _ctx: CharacterBehaviorContext) {
    // 1. Charmed targets deal 0 damage to Seyeon
    if (attacker.isCharmed && attacker.charmedById === target.id) {
      console.log(`🛡️ [매혹 면역] ${attacker.name} ➡️ 세연 | 매혹 상태의 적이 세연에게 입히는 피해는 무효화됩니다.`);
      return { finalDamage: 0, blocked: true };
    }

    // 2. Charmed targets take 50% amplified damage
    if (target.isCharmed) {
      const finalDamage = Math.round(damage * 1.5);
      return { finalDamage, blocked: false };
    }

    return { finalDamage: damage, blocked: false };
  },
  // #endregion DAMAGE

  // ═══════════════════════════════════════════
  // #region RENDER — dance aura circle, head hearts
  // ═══════════════════════════════════════════
  onRenderExtra(char: CharacterState, canvasCtx: CanvasRenderingContext2D, currentRadius: number) {
    const sy = char as SeyeonState;

    // Render dance aura range
    if (char.skillActive) {
      const radius = sy.charmAuraRadius || 220;
      canvasCtx.save();
      
      const grad = canvasCtx.createRadialGradient(char.x, char.y, currentRadius, char.x, char.y, radius);
      grad.addColorStop(0, 'rgba(255, 102, 178, 0.25)');
      grad.addColorStop(0.5, 'rgba(255, 102, 178, 0.1)');
      grad.addColorStop(1, 'rgba(255, 102, 178, 0)');
      
      canvasCtx.fillStyle = grad;
      canvasCtx.beginPath();
      canvasCtx.arc(char.x, char.y, radius, 0, Math.PI * 2);
      canvasCtx.fill();

      // Outer dashed boundary
      canvasCtx.strokeStyle = 'rgba(255, 102, 178, 0.45)';
      canvasCtx.lineWidth = 1.5;
      canvasCtx.setLineDash([4, 4]);
      canvasCtx.beginPath();
      canvasCtx.arc(char.x, char.y, radius, 0, Math.PI * 2);
      canvasCtx.stroke();

      canvasCtx.restore();
    }

    // Head floating decoration hearts
    canvasCtx.save();
    canvasCtx.fillStyle = '#ff66b2';
    canvasCtx.shadowBlur = 8;
    canvasCtx.shadowColor = '#ff66b2';
    
    if (char.skillActive) {
      canvasCtx.font = '16px sans-serif';
      const bounce = Math.sin(Date.now() / 80) * 4;
      canvasCtx.fillText('💃💝', char.x - 12, char.y - currentRadius - 12 + bounce);
    } else {
      canvasCtx.font = '10px Outfit, sans-serif';
      canvasCtx.textAlign = 'center';
      canvasCtx.fillText('💝', char.x, char.y - currentRadius - 6);
    }
    canvasCtx.restore();
  }
  // #endregion RENDER
};
