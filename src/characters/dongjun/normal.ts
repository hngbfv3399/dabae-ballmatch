import { isEnemy } from '../targeting';
import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState } from '../character.interface';

// ═══════════════════════════════════════════
// #region TYPES
// ═══════════════════════════════════════════
interface DongjunState extends CharacterState {
  currentRank?: number; // 0: Recruit, 1: Private, 2: Private First Class, 3: Corporal, 4: Sergeant, 5: Discharged
  merit?: number;
}
// #endregion TYPES

// ═══════════════════════════════════════════
// #region CONSTANTS
// ═══════════════════════════════════════════
const RANK_NAMES = ['훈련병', '이병', '일병', '상병', '병장', '전역'];

const DAMAGE_SOURCES = {
  discharge: { label: '전역 축하포', kind: 'area' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  MAX_HP: 165,
  BASE_ATTACK_RANGE: 50,
  PHYSICS: { mass: 1.1, rebound: 0.96, recovery: 0.72, maxSpeedRatio: 3.1 },
  BODY_RADIUS: 36,
  DAMAGE_TAKEN_PERCENT: { melee: 95, projectile: 100, precision: 105, impact: 105, area: 90, disruption: 95, attrition: 105 },
  RECRUIT_ATTACK_POWER: 15,
  RECRUIT_SPEED: 1.34,
  PROMOTION_COOLDOWN: 4.85,
  MAX_MERIT: 6,
  PROMOTION_COST: 1,
  DISCHARGE_COST: 3,
  LAST_REGULAR_RANK: 4,
  DISCHARGE_RANK: 5,
  RETURN_RANK: 2,
  HEAVY_IMPULSE: 3.8,
  DISCHARGE_BUFF_DURATION: 3.4,
  DISCHARGE_AOE_RADIUS: 167,
  DISCHARGE_AOE_DMG: 32,
  ACTIVE_SPEED_DURATION: 1.6,
  ACTIVE_SPEED_MULTIPLIER: 1.20,
  RANK_4_HEAL: 12,
  RANK_ATTACK_GAIN: 1.6,
  RANK_SPEED_GAIN: 0.045,
};
// #endregion CONSTANTS

// ═══════════════════════════════════════════
// #region CONFIG — character stats & metadata
// ═══════════════════════════════════════════
export const dongjunConfig: PlayableCharacterConfig = {
  id: 'dongjun',
  profile: {
    archetype: '성장', secondary: '상태 전환', trigger: 'gauge',
    movement: '벽과 충돌로 공적을 모으며 순차 진급',
    strength: '공적을 쌓은 뒤 확정 유리한 계급으로 성장',
    weakness: '공적이 없는 초반과 전역 직후',
  },
  physics: SKILL_CONSTANTS.PHYSICS,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '동준',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.RECRUIT_SPEED,
  attackPower: SKILL_CONSTANTS.RECRUIT_ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.BASE_ATTACK_RANGE,
  skillName: '복무 기록 · 진급',
  skillDescription: `벽 반사, 강한 몸통 충돌 또는 유효 평타로 공적을 최대 ${SKILL_CONSTANTS.MAX_MERIT} 모읍니다. 충전 후 공적 ${SKILL_CONSTANTS.PROMOTION_COST}로 한 단계 진급합니다. 병장일 때 공적 ${SKILL_CONSTANTS.DISCHARGE_COST}로 전역해 주변 ${SKILL_CONSTANTS.DISCHARGE_AOE_RADIUS}px에 ${SKILL_CONSTANTS.DISCHARGE_AOE_DMG} 피해를 주고, ${SKILL_CONSTANTS.DISCHARGE_BUFF_DURATION}초 뒤 일병으로 돌아옵니다.`,
  color: '#4d5d3b', // Military Khaki Green
  skillChargeRate: 100 / SKILL_CONSTANTS.PROMOTION_COOLDOWN, // 5s cooldown
  tier: 'B',
  role: 'Juggernaut',
  detailedDescription: '동준은 충돌과 평타를 통해 진급을 앞당깁니다. 성장한 계급은 잠시 유지되며, 전역하면 한 차례 전투가 폭발적으로 바뀌고 다시 일병에서 시작합니다.',
// #endregion CONFIG

  // ═══════════════════════════════════════════
  // #region SKILL_TRIGGER — active speed buff & roll promotion
  // ═══════════════════════════════════════════
  onSkillTrigger(char: DongjunState, ctx) {
    const rank = char.currentRank ?? 0;
    const merit = char.merit ?? 0;
    char.skillDurationLeft = SKILL_CONSTANTS.ACTIVE_SPEED_DURATION;
    if (rank < SKILL_CONSTANTS.LAST_REGULAR_RANK && merit >= SKILL_CONSTANTS.PROMOTION_COST) {
      char.currentRank = rank + 1;
      char.merit = merit - SKILL_CONSTANTS.PROMOTION_COST;
      if (char.currentRank === SKILL_CONSTANTS.LAST_REGULAR_RANK) {
        char.hp = Math.min(char.maxHp, char.hp + SKILL_CONSTANTS.RANK_4_HEAL);
      }
      ctx.addFloatingText(char.x, char.y - char.radius, RANK_NAMES[char.currentRank] + ' 진급', '#ffea00');
    } else if (rank === SKILL_CONSTANTS.LAST_REGULAR_RANK && merit >= SKILL_CONSTANTS.DISCHARGE_COST) {
      char.currentRank = SKILL_CONSTANTS.DISCHARGE_RANK;
      char.merit = merit - SKILL_CONSTANTS.DISCHARGE_COST;
      char.skillDurationLeft = SKILL_CONSTANTS.DISCHARGE_BUFF_DURATION;
      for (const enemy of ctx.characters) {
        if (!isEnemy(char, enemy) || enemy.airborneHeight) continue;
        if (Math.hypot(enemy.x - char.x, enemy.y - char.y) <= SKILL_CONSTANTS.DISCHARGE_AOE_RADIUS) {
          ctx.dealDamage(char, enemy, SKILL_CONSTANTS.DISCHARGE_AOE_DMG, { kind: DAMAGE_SOURCES.discharge.kind, fromSkill: true, text: '전역 축하포' });
        }
      }
      ctx.createExplosion(char.x, char.y, '#ffea00', 25);
      ctx.addFloatingText(char.x, char.y - char.radius, '만기 전역', '#ffea00');
    }
    applyRankStats(char);
  },
  // #endregion SKILL_TRIGGER

  // #region UPDATE
  onUpdate(char: DongjunState, dt) {
    if (!char.skillActive) return;
    char.skillDurationLeft -= dt;
    if (char.skillDurationLeft > 0) return;
    char.skillActive = false;
    if (char.currentRank === SKILL_CONSTANTS.DISCHARGE_RANK) char.currentRank = SKILL_CONSTANTS.RETURN_RANK;
    applyRankStats(char);
  },
  // #endregion UPDATE

  // #region BASIC_ATTACK
  onBasicAttack(char: DongjunState, _opponent, _ctx, didDamage) {
    if (didDamage) earnMerit(char);
  },
  // #endregion BASIC_ATTACK

  // #region COLLISION
  onWallCollision: earnMerit,
  onBodyImpact(char: DongjunState, _opponent, impact) {
    if (impact.impulse >= SKILL_CONSTANTS.HEAVY_IMPULSE) earnMerit(char);
  },
  // #endregion COLLISION

  // #region DEATH
  onDeath(char: DongjunState) {
    char.skillActive = false;
    char.merit = 0;
    if (char.currentRank === SKILL_CONSTANTS.DISCHARGE_RANK) char.currentRank = SKILL_CONSTANTS.RETURN_RANK;
    applyRankStats(char);
  },
  // #endregion DEATH

  // ═══════════════════════════════════════════
  // #region RENDER — draw rank badge name, golden aura on sergeant/discharge
  // ═══════════════════════════════════════════
  onRenderExtra(char: CharacterState, canvasCtx: CanvasRenderingContext2D, currentRadius: number) {
    const dj = char as DongjunState;
    const rank = dj.currentRank || 0;
    const rankName = RANK_NAMES[rank];

    // Draw rank badge name above head
    canvasCtx.save();
    canvasCtx.fillStyle = '#ffffff';
    canvasCtx.font = 'bold 10px Outfit, sans-serif';
    canvasCtx.textAlign = 'center';
    canvasCtx.fillText(`${rankName} · 공적 ${dj.merit ?? 0}/${SKILL_CONSTANTS.MAX_MERIT}`, dj.x, dj.y - currentRadius - 6);
    canvasCtx.restore();

    // Golden aura on Sergeant (4) or Cyan on Discharged (5)
    if (rank >= 4) {
      canvasCtx.save();
      canvasCtx.strokeStyle = rank === 5 ? '#00ffcc' : '#ffea00';
      canvasCtx.lineWidth = rank === 5 ? 4 : 3;
      canvasCtx.shadowBlur = 10;
      canvasCtx.shadowColor = rank === 5 ? '#00ffcc' : '#ffea00';
      canvasCtx.beginPath();
      canvasCtx.arc(dj.x, dj.y, currentRadius + 3, 0, Math.PI * 2);
      canvasCtx.stroke();
      canvasCtx.restore();
    }
  }
  // #endregion RENDER
};

// ═══════════════════════════════════════════
// #region HELPERS
function applyRankStats(char: DongjunState) {
  const rank = char.currentRank ?? 0;
  char.attackPower = SKILL_CONSTANTS.RECRUIT_ATTACK_POWER + rank * SKILL_CONSTANTS.RANK_ATTACK_GAIN;
  char.speed = (SKILL_CONSTANTS.RECRUIT_SPEED + rank * SKILL_CONSTANTS.RANK_SPEED_GAIN) *
    (char.skillActive ? SKILL_CONSTANTS.ACTIVE_SPEED_MULTIPLIER : 1);
}

function earnMerit(char: DongjunState) {
  if (char.isDead || char.currentRank === SKILL_CONSTANTS.DISCHARGE_RANK) return;
  char.merit = Math.min(SKILL_CONSTANTS.MAX_MERIT, (char.merit ?? 0) + 1);
}
// #endregion HELPERS
