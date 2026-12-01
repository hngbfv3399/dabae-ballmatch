import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState, CharacterBehaviorContext } from '../character.interface';
import { isEnemy, nearestEnemy, rosterId, summonOwnerId } from '../targeting';

// #region TYPES
interface EunsuState extends CharacterState {
  cloneSequence?: number;
  relayCooldown?: number;
}
// #endregion TYPES

// ═══════════════════════════════════════════
// #region CONSTANTS
const DAMAGE_SOURCES = {
  doubleHit: { label: '접촉 2연타', kind: 'melee' },
  cloneBasic: { label: '도플갱어 · 분신 평타', kind: 'melee' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  MAX_HP: 141,
  BASE_SPEED: 1.39,
  BASE_ATTACK_POWER: 15,
  BASE_ATTACK_RANGE: 45,
  CHARGE_PER_SECOND: 11.5,
  PHYSICS: { mass: 0.97, rebound: 0.98, recovery: 1.0, maxSpeedRatio: 3.2 },
  BODY_RADIUS: 34,
  CLONE_HP: 46,
  CLONE_ATTACK: 10,
  CLONE_RADIUS: 24,
  CLONE_SPEED: 1,
  CLONE_ATTACK_RANGE: 45,
  FLANK_DISTANCE: 126,
  CLONE_LAUNCH_SPEED: 3.9,
  RELAY_RADIUS: 140,
  RELAY_DELAY: 1.5,
  RELAY_HIT_DAMAGE: 7,
  RELAY_STUN: 0.4,
  DAMAGE_TAKEN_PERCENT: { melee: 90, projectile: 110, precision: 95, impact: 105, area: 110, disruption: 100, attrition: 105 },
};
// #endregion CONSTANTS

// #region CONFIG — character stats & metadata
// ═══════════════════════════════════════════
export const eunsuConfig: PlayableCharacterConfig = {
  id: 'eunsu',
  profile: {
    archetype: '소환', secondary: '돌진', trigger: 'gauge',
    movement: '표적의 반대쪽으로 분신을 보내 협공',
    strength: '분신 근처에서 본체가 충돌하면 확정 협공',
    weakness: '분신과의 사각이 생기거나 광역 피해에 노출',
  },
  physics: SKILL_CONSTANTS.PHYSICS,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '은수',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.BASE_SPEED,
  attackPower: SKILL_CONSTANTS.BASE_ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.BASE_ATTACK_RANGE,
  skillName: '도플갱어 협공',
  skillDescription: `적의 반대편에 체력 ${SKILL_CONSTANTS.CLONE_HP}의 분신 하나를 소환합니다. 분신이 살아 있으면 새 소환은 대기합니다. 본체가 분신 ${SKILL_CONSTANTS.RELAY_RADIUS}px 안에 있는 적과 튕기면 ${SKILL_CONSTANTS.RELAY_DELAY}초 간격으로 ${SKILL_CONSTANTS.RELAY_HIT_DAMAGE}씩 두 번 타격하고 짧게 기절시킵니다.`,
  color: '#ff007f', // 딥 마젠타
  skillChargeRate: SKILL_CONSTANTS.CHARGE_PER_SECOND,
  tier: 'A',
  role: 'Summoner',
  detailedDescription: '은수는 표적의 반대편에 분신을 보내 이동 경로를 교차시킵니다. 분신이 적과 가까워야 본체의 몸통 충돌이 협공으로 이어집니다.',
// #endregion CONFIG

  // ═══════════════════════════════════════════
  // #region SKILL_TRIGGER — spawn clone
  // ═══════════════════════════════════════════
  canStartSkill(char, ctx) {
    return !ctx.characters.some((other) => !other.isDead && summonOwnerId(other) === char.id);
  },
  onSkillTrigger(char: EunsuState, ctx) {
    // Restart cooldown immediately
    char.skillActive = false;
    char.skillDurationLeft = 0;

    if (ctx.characters.some((other) => !other.isDead && summonOwnerId(other) === char.id)) return;
    const target = nearestEnemy(char, ctx.characters);
    if (!target) return;
    char.cloneSequence = (char.cloneSequence ?? 0) + 1;
    const cloneId = `${char.id}_clone_${char.cloneSequence}`;
    const angle = Math.atan2(target.y - char.y, target.x - char.x);
    const radius = SKILL_CONSTANTS.CLONE_RADIUS;
    const x = Math.max(radius, Math.min(ctx.arenaWidth - radius, target.x + Math.cos(angle) * SKILL_CONSTANTS.FLANK_DISTANCE));
    const y = Math.max(radius, Math.min(ctx.arenaHeight - radius, target.y + Math.sin(angle) * SKILL_CONSTANTS.FLANK_DISTANCE));
    const heading = Math.atan2(target.y - y, target.x - x);

    const cloneState: CharacterState = {
      id: cloneId,
      characterId: rosterId(char),
      ownerId: char.id,
      teamId: char.teamId,
      damageTakenPercent: char.damageTakenPercent,
      name: '은수 분신',
      maxHp: SKILL_CONSTANTS.CLONE_HP,
      hp: SKILL_CONSTANTS.CLONE_HP,
      speed: SKILL_CONSTANTS.CLONE_SPEED,
      attackPower: SKILL_CONSTANTS.CLONE_ATTACK,
      baseAttackRange: SKILL_CONSTANTS.CLONE_ATTACK_RANGE,
      skillName: '분신 일격',
      skillDescription: '소환된 은수의 복제품입니다.',
      color: '#ff007f',
      skillChargeRate: 0,
      role: 'Summoner',
      detailedDescription: '은수가 소환한 복제 분신체입니다.',
      
      x, y,
      vx: Math.cos(heading) * SKILL_CONSTANTS.CLONE_LAUNCH_SPEED,
      vy: Math.sin(heading) * SKILL_CONSTANTS.CLONE_LAUNCH_SPEED,
      radius,
      opacity: 0.6, // translucent clone opacity
      isDead: false,
      skillGauge: 0,
      baseAttackCooldown: 0,
      skillCooldown: 0,
      skillActive: false,
      skillDurationLeft: 0,
      damageTakenQueue: [],
      isTyping: false,
      typingTimeLeft: 0,
      isStunned: false,
      stunTimeLeft: 0,
      scaleMultiplier: 1,
      totalDamageDealt: 0,
      totalDamageTaken: 0,
      kills: 0,
      rank: 0,
      isMvp: false,
      mvpScore: 0,
      deathAnimationTime: 0,

      // Simple clone basic attack hook
      onBasicAttack(c, opp, cx) {
        cx.createExplosion((c.x + opp.x) / 2, (c.y + opp.y) / 2, '#ff007f', 4);
      }
    };

    // Dynamically push to characters array
    ctx.characters.push(cloneState);

    ctx.addFloatingText(char.x, char.y - 65, '👥 분신 소환 완료!', '#ff007f', 1.8);
    ctx.createExplosion(char.x, char.y, '#ff007f', 20);
    ctx.logMessage?.(`👥 [분신 성공] 은수 ➡️ 체력 ${SKILL_CONSTANTS.CLONE_HP}, 공격력 ${SKILL_CONSTANTS.CLONE_ATTACK} 분신 소환`, 'skill');
  },
  // #endregion SKILL_TRIGGER

  // ═══════════════════════════════════════════
  // #region COLLISION — passive stun & double strike
  // ═══════════════════════════════════════════
  onCollisionWithTarget(char: EunsuState, opponent: CharacterState, ctx) {
    if (!isEnemy(char, opponent) || (char.relayCooldown ?? 0) > 0) return;
    const clone = ctx.characters.find((other) => !other.isDead && summonOwnerId(other) === char.id);
    if (!clone || Math.hypot(opponent.x - clone.x, opponent.y - clone.y) > SKILL_CONSTANTS.RELAY_RADIUS) return;
    char.relayCooldown = SKILL_CONSTANTS.RELAY_DELAY;
    const event = { kind: DAMAGE_SOURCES.doubleHit.kind, fromSkill: true, text: '도플갱어 협공' } as const;
    if (ctx.dealDamage(char, opponent, SKILL_CONSTANTS.RELAY_HIT_DAMAGE, event)) {
      ctx.dealDamage(char, opponent, SKILL_CONSTANTS.RELAY_HIT_DAMAGE, event);
      ctx.applyStun(char, opponent, SKILL_CONSTANTS.RELAY_STUN);
    }
    ctx.createExplosion(opponent.x, opponent.y, char.color, 12);
  },
  // #endregion COLLISION

  // #region UPDATE
  onUpdate(char: EunsuState, dt: number, ctx) {
    if (char.relayCooldown) char.relayCooldown = Math.max(0, char.relayCooldown - dt);
    if (Math.random() < 0.08) ctx.createParticle(char.x, char.y, '#ff007f', 2.5, 12);
  },
  // #endregion UPDATE

  // ═══════════════════════════════════════════
  // #region DEATH — destroy all clones on main death
  // ═══════════════════════════════════════════
  onDeath(char: CharacterState, _killer: CharacterState, ctx: CharacterBehaviorContext) {
    ctx.characters.forEach((clone) => {
      if (clone.isDead || summonOwnerId(clone) !== char.id) return;
      clone.hp = 0;
      clone.isDead = true;
      clone.opacity = 0.8;
      clone.deathAnimationTime = 1.5;
      ctx.createExplosion(clone.x, clone.y, '#ff007f', 20);
      ctx.addFloatingText(clone.x, clone.y - 10, '분신 소멸', '#ff007f', 1.5);
    });
  },
  // #endregion DEATH

  // ═══════════════════════════════════════════
  // #region RENDER — pink glow ring
  // ═══════════════════════════════════════════
  onRenderExtra(char: CharacterState, canvasCtx: CanvasRenderingContext2D, currentRadius: number) {
    canvasCtx.save();
    canvasCtx.strokeStyle = '#ff007f';
    canvasCtx.lineWidth = 1.5;
    canvasCtx.shadowBlur = 8;
    canvasCtx.shadowColor = '#ff007f';
    canvasCtx.beginPath();
    canvasCtx.arc(char.x, char.y, currentRadius + 3, 0, Math.PI * 2);
    canvasCtx.stroke();
    canvasCtx.restore();
  }
  // #endregion RENDER
};
