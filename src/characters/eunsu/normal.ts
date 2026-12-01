import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState, CharacterBehaviorContext } from '../character.interface';
import { isEnemy, rosterId, summonOwnerId } from '../targeting';

// #region TYPES
interface EunsuState extends CharacterState {
  cloneSequence?: number;
}
// #endregion TYPES

// ═══════════════════════════════════════════
// #region CONSTANTS
const DAMAGE_SOURCES = {
  doubleHit: { label: '접촉 2연타', kind: 'melee' },
  cloneBasic: { label: '도플갱어 · 분신 평타', kind: 'melee' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  CLONE_HP: 60,
  CLONE_ATTACK: 11,
  DAMAGE_TAKEN_PERCENT: { melee: 90, projectile: 110, precision: 95, impact: 105, area: 115, disruption: 100, attrition: 105 },
};
// #endregion CONSTANTS

// #region CONFIG — character stats & metadata
// ═══════════════════════════════════════════
export const eunsuConfig: PlayableCharacterConfig = {
  id: 'eunsu',
  profile: {
    archetype: '소환', secondary: '제어', trigger: 'gauge',
    movement: '벽 반사 · 독립적으로 움직이는 분신',
    strength: '분신으로 타격 기회를 늘리고 접촉 기절',
    weakness: '소환 실패와 분신을 함께 맞히는 광역 피해',
  },
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '은수',
  maxHp: 130,
  speed: 1.3,
  attackPower: 16,
  baseAttackRange: 45,
  skillName: '색욕의 도플갱어',
  skillDescription: '10초 쿨타임. 스킬 사용 시 80% 확률로 자신과 비슷한 약체 분신(은수 분신)을 소환하고, 20% 확률로 실패합니다. 패시브: 적과 접촉 충돌 시 25% 확률로 상대를 0.8초간 기절시키며 "팡! 팡!" 연속 2연타 타격 대미지를 입힙니다.',
  color: '#ff007f', // 딥 마젠타
  skillChargeRate: 10, // 10초 쿨타임
  tier: 'A',
  role: 'Summoner',
  detailedDescription: '은수는 접촉으로 적을 기절시키고 도플갱어와 함께 싸우는 소환형 캐릭터입니다. 스킬이 성공할 때마다 약화된 분신 하나가 나타나 본체와 같은 팀에서 적을 공격합니다.',
// #endregion CONFIG

  // ═══════════════════════════════════════════
  // #region SKILL_TRIGGER — spawn clone
  // ═══════════════════════════════════════════
  onSkillTrigger(char: EunsuState, ctx) {
    // Restart cooldown immediately
    char.skillActive = false;
    char.skillDurationLeft = 0;

    // 20% chance to fail clone spawn
    if (Math.random() < 0.2) {
      ctx.addFloatingText(char.x, char.y - 50, '⚠️ 분신 소환 실패!', '#888888', 1.5);
      ctx.logMessage?.(`⚠️ [분신 실패] 은수 ➡️ 20% 소환 실패 확률을 뚫지 못했습니다.`, 'skill');
      return;
    }

    // Success: create clone state
    char.cloneSequence = (char.cloneSequence ?? 0) + 1;
    const cloneId = `${char.id}_clone_${char.cloneSequence}`;
    const angle = Math.random() * Math.PI * 2;
    const spawnDist = 45;
    
    const cloneState: CharacterState = {
      id: cloneId,
      characterId: rosterId(char),
      ownerId: char.id,
      teamId: char.teamId,
      damageTakenPercent: char.damageTakenPercent,
      name: '은수 분신',
      maxHp: SKILL_CONSTANTS.CLONE_HP,
      hp: SKILL_CONSTANTS.CLONE_HP,
      speed: 1.0,
      attackPower: SKILL_CONSTANTS.CLONE_ATTACK,
      baseAttackRange: 45,
      skillName: '분신 일격',
      skillDescription: '소환된 은수의 복제품입니다.',
      color: '#ff007f',
      skillChargeRate: 0,
      role: 'Summoner',
      detailedDescription: '은수가 소환한 복제 분신체입니다.',
      
      x: char.x + Math.cos(angle) * spawnDist,
      y: char.y + Math.sin(angle) * spawnDist,
      vx: Math.cos(angle + 1) * 3,
      vy: Math.sin(angle + 1) * 3,
      radius: 24, // slightly smaller radius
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
  onCollisionWithTarget(char: CharacterState, opponent: CharacterState, ctx) {
    if (!isEnemy(char, opponent) || summonOwnerId(opponent)) return;

    // Passive: 25% chance to stun (0.8s) and deal double strike
    if (Math.random() < 0.25) {
      ctx.applyStun(char, opponent, 0.8);

      ctx.dealDamage(char, opponent, 6, { kind: DAMAGE_SOURCES.doubleHit.kind, text: '🥊 팡!' });
      ctx.dealDamage(char, opponent, 6, { kind: DAMAGE_SOURCES.doubleHit.kind, text: '🥊 팡!' });

      ctx.addFloatingText(opponent.x, opponent.y - 50, '🥊 팡! 팡! (기절)', '#ff007f', 1.6);
      ctx.createExplosion((char.x + opponent.x) / 2, (char.y + opponent.y) / 2, '#ff007f', 15);
      ctx.logMessage?.(`🥊 [패시브] 은수 ➡️ ${opponent.name}에게 충돌 기절(0.8초) 및 2연격 대미지(12)`, 'damage');
    }
  },
  // #endregion COLLISION

  // ═══════════════════════════════════════════
  // #region UPDATE — passive aura particles
  // ═══════════════════════════════════════════
  onUpdate(char: CharacterState, _dt: number, ctx) {
    if (Math.random() < 0.08) {
      ctx.createParticle(char.x, char.y, '#ff007f', 2.5, 12);
    }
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
