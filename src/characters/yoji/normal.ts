import type { DamageSource } from '../damageMatchups';
import { limitMinSpeed } from '../../maingame/physics';
import type { CharacterBehaviorContext, PlayableCharacterConfig, CharacterState } from '../character.interface';
import { isEnemy, rosterId } from '../targeting';

// #region TYPES
interface GossipHold {
  target: CharacterState;
  x: number;
  y: number;
  entryVx: number;
  entryVy: number;
  elapsed: number;
  ticks: number;
  damagePerTick: number;
}

interface YojiState extends CharacterState {
  gossipHold?: GossipHold;
  gossipSpeechLeft?: number;
}
// #endregion TYPES

// #region CONSTANTS
const DAMAGE_SOURCES = {
  gossip: { label: '개쓰레기발언 · 내상', kind: 'gossip' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  DAMAGE_TAKEN_PERCENT: { melee: 95, projectile: 110, precision: 110, impact: 110, area: 105, disruption: 90, attrition: 95 },
  MAX_HP: 145,
  SPEED: 1.04,
  ATTACK_POWER: 12,
  ATTACK_RANGE: 48,
  FULL_GAUGE: 100,
  COOLDOWN_SECONDS: 6,
  CATCH_CHANCE: 0.8,
  HOLD_CHANCE: 0.65,
  HOLD_SECONDS: 1.5,
  TICK_SECONDS: 0.5,
  BASE_TICK_DAMAGE: 12,
  ESCAPE_SPEED: 7,
  BASE_PURITY: 50,
  IMMUNE_TARGET: 'seyeon',
  TIMER_EPSILON: 0.000001,
};

export const YOJI_PURITY: Readonly<Record<string, number>> = {
  seyeon: 0,
  eunsu: 0,
  hyeonkun: 0,
  yoji: 0,
  jiwoo: 25,
  juju: 25,
  mongshil: 25,
  seunghwan: 25,
  chanik: 50,
  dongjun: 50,
  doyun: 50,
  myeongseok: 50,
  yunji: 50,
  chanhwi: 75,
  gaeun: 75,
  junseok: 75,
  su: 75,
  jiho: 100,
};

const GOSSIP_COLOR = '#ee80bd';
const GOSSIP_INK = '#211124';
const GOSSIP_HIGHLIGHT = '#ffe0f3';
const WHISPER = '나 어젯밤에 뭐 했게~♡';
const ESCAPE_LINE = '으으… 안 들어!';
const EARLY_ESCAPE_LINE = '으으… 그만 들을래!';
const SPEECH_SECONDS = 1.25;
// #endregion CONSTANTS

// #region HELPERS
function gossipDamage(target: CharacterState) {
  const matchupId = rosterId(target);
  if (matchupId === SKILL_CONSTANTS.IMMUNE_TARGET) return 0;
  const purity = YOJI_PURITY[matchupId] ?? SKILL_CONSTANTS.BASE_PURITY;
  return SKILL_CONSTANTS.BASE_TICK_DAMAGE * (SKILL_CONSTANTS.BASE_PURITY + purity) / 100;
}

function pinTarget(hold: GossipHold) {
  hold.target.x = hold.x;
  hold.target.y = hold.y;
  hold.target.vx = 0;
  hold.target.vy = 0;
}

function releaseTarget(char: YojiState) {
  const hold = char.gossipHold;
  char.gossipHold = undefined;
  if (!hold || hold.target.restrainedBy !== char) return;

  const { target } = hold;
  target.restrainedBy = undefined;
  if (target.isDead || target.isStunned) return;
  target.vx = hold.entryVx;
  target.vy = hold.entryVy;
  if (target.vx === 0 && target.vy === 0 && !target.isTyping) {
    const direction = Math.atan2(target.y - char.y, target.x - char.x);
    target.vx = Math.cos(direction);
    target.vy = Math.sin(direction);
    limitMinSpeed(target);
  }
}

function sendAway(char: CharacterState, target: CharacterState, ctx: CharacterBehaviorContext, wasHeld = false) {
  const direction = Math.atan2(target.y - char.y, target.x - char.x);
  const speed = Math.max(SKILL_CONSTANTS.ESCAPE_SPEED, Math.hypot(target.vx, target.vy));
  target.vx = Math.cos(direction) * speed;
  target.vy = Math.sin(direction) * speed;
  limitMinSpeed(target);
  ctx.addFloatingText(target.x, target.y - target.radius - 14, wasHeld ? EARLY_ESCAPE_LINE : ESCAPE_LINE, GOSSIP_HIGHLIGHT);
  ctx.logMessage?.(`[탈출] ${target.name}이(가) 요지의 귓속말을 ${wasHeld ? '듣다가' : '듣기 전에'} 달아났습니다.`, 'skill');
}
// #endregion HELPERS

export const yojiConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'yoji',
  profile: {
    archetype: '특수', secondary: '제어', trigger: 'gauge-contact',
    movement: '벽 반사 · 적 접촉으로 포획 시도',
    strength: '순수도 비례 내상과 연속 포획 판정',
    weakness: '접촉 실패와 세연의 내상 면역',
  },
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '요지',
  color: GOSSIP_COLOR,
  role: 'Disabler',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.SPEED,
  attackPower: SKILL_CONSTANTS.ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.ATTACK_RANGE,
  skillChargeRate: SKILL_CONSTANTS.FULL_GAUGE / SKILL_CONSTANTS.COOLDOWN_SECONDS,
  skillChargeFromCombat: false,
  skillName: '개쓰레기발언',
  skillDescription: `${SKILL_CONSTANTS.COOLDOWN_SECONDS}초 충전 후 적과 부딪히면 ${SKILL_CONSTANTS.CATCH_CHANCE * 100}% 확률로 ${SKILL_CONSTANTS.TICK_SECONDS}초간 가둡니다. ${SKILL_CONSTANTS.TICK_SECONDS}초마다 기본 ${SKILL_CONSTANTS.BASE_TICK_DAMAGE}의 내상을 주고, 최대 ${SKILL_CONSTANTS.HOLD_SECONDS}초까지 ${SKILL_CONSTANTS.HOLD_CHANCE * 100}% 확률로 포획을 이어갑니다. 첫 포획에 실패하면 적이 피해 없이 튕겨 나가고 쿨타임이 다시 시작됩니다.`,
  detailedDescription: '붙잡힌 적은 들은 이야기를 계속 곱씹으며 내상을 입습니다. 순수도가 높을수록 내상 피해가 커집니다. 세연은 붙잡혀도 내상 피해를 받지 않습니다.',
  // #endregion CONFIG

  // #region SKILL_TRIGGER
  canStartSkill() {
    return false; // 충전된 게이지는 충돌할 때까지 유지한다.
  },
  // #endregion SKILL_TRIGGER

  // #region UPDATE
  onUpdate(char: YojiState, dt, ctx) {
    char.gossipSpeechLeft = Math.max(0, (char.gossipSpeechLeft ?? 0) - dt);
    const hold = char.gossipHold;
    if (!hold) return;

    const { target } = hold;
    if (ctx.isGameOver || target.isDead || target.restrainedBy !== char) {
      releaseTarget(char);
      return;
    }

    let elapsed = Math.min(SKILL_CONSTANTS.HOLD_SECONDS, hold.elapsed + dt);
    let escaped = false;
    const dueTicks = Math.floor((elapsed + SKILL_CONSTANTS.TIMER_EPSILON) / SKILL_CONSTANTS.TICK_SECONDS);
    while (hold.ticks < dueTicks && !char.isDead && !target.isDead) {
      hold.ticks++;
      const tickTime = hold.ticks * SKILL_CONSTANTS.TICK_SECONDS;
      if (hold.damagePerTick > 0 && ctx.dealDamage(char, target, hold.damagePerTick, { kind: DAMAGE_SOURCES.gossip.kind, fromSkill: true, text: '내상' })) {
        ctx.createExplosion(target.x, target.y, GOSSIP_COLOR, 9);
      }
      if (char.isDead || target.isDead) {
        elapsed = tickTime;
        break;
      }
      // A completed interval deals damage before we roll for the next one.
      if (tickTime < SKILL_CONSTANTS.HOLD_SECONDS && Math.random() >= SKILL_CONSTANTS.HOLD_CHANCE) {
        elapsed = tickTime;
        escaped = true;
        break;
      }
    }

    char.totalCcDuration = (char.totalCcDuration ?? 0) + elapsed - hold.elapsed;
    hold.elapsed = elapsed;
    if (escaped || target.isDead || elapsed >= SKILL_CONSTANTS.HOLD_SECONDS - SKILL_CONSTANTS.TIMER_EPSILON) {
      releaseTarget(char);
    }
    if (escaped) sendAway(char, target, ctx, true);
  },
  onAfterPhysics(char: YojiState) {
    const hold = char.gossipHold;
    if (hold && hold.target.restrainedBy === char) pinTarget(hold);
  },
  // #endregion UPDATE

  // #region COLLISION
  onCollisionWithTarget(char: YojiState, target, ctx) {
    if (ctx.isGameOver || char.isDead || char.isStunned || char.isConfused || char.isTyping || char.restrainedBy ||
      char.gossipHold || char.skillGauge < SKILL_CONSTANTS.FULL_GAUGE) return;
    if (!isEnemy(char, target) || target.restrainedBy || target.airborneHeight || target.isTargetable?.(target) === false) return;

    char.skillGauge = 0;
    char.gossipSpeechLeft = SPEECH_SECONDS;
    ctx.logMessage?.(`[${char.skillName}] ${char.name}: ${WHISPER}`, 'skill');

    if (Math.random() >= SKILL_CONSTANTS.CATCH_CHANCE ||
      target.isCcImmune || target.onReceiveCrowdControl?.(target, char, 'stun', SKILL_CONSTANTS.TICK_SECONDS, ctx)) {
      sendAway(char, target, ctx);
      return;
    }

    const hold: GossipHold = {
      target,
      x: Math.max(target.radius, Math.min(ctx.arenaWidth - target.radius, target.x)),
      y: Math.max(target.radius, Math.min(ctx.arenaHeight - target.radius, target.y)),
      entryVx: target.vx,
      entryVy: target.vy,
      elapsed: 0,
      ticks: 0,
      damagePerTick: gossipDamage(target),
    };
    char.gossipHold = hold;
    ctx.applyRestraint(char, target);
    pinTarget(hold);
    ctx.createExplosion(hold.x, hold.y, GOSSIP_COLOR, 15);
    if (hold.damagePerTick === 0) {
      ctx.addFloatingText(hold.x, hold.y - target.radius - 14, '내상 면역', GOSSIP_HIGHLIGHT);
    }
  },
  // #endregion COLLISION

  // #region DEATH
  onDeath(char: YojiState) {
    releaseTarget(char);
    char.gossipSpeechLeft = undefined;
  },
  // #endregion DEATH

  // #region RENDER
  onRenderOverlay(char: YojiState, ctx, width, height) {
    const hold = char.gossipHold;
    if (hold?.target.restrainedBy === char) {
      const progress = hold.elapsed / SKILL_CONSTANTS.HOLD_SECONDS;
      const radius = hold.target.radius * hold.target.scaleMultiplier + 14;
      const end = -Math.PI / 2 + Math.PI * 2 * (1 - progress);

      ctx.save();
      ctx.translate(hold.x, hold.y);
      ctx.strokeStyle = '#9a376c';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 7]);
      ctx.beginPath();
      ctx.arc(0, 0, radius + 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = GOSSIP_COLOR;
      ctx.shadowColor = GOSSIP_COLOR;
      ctx.shadowBlur = 14;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, radius, -Math.PI / 2, end);
      ctx.stroke();

      ctx.font = 'bold 16px sans-serif';
      ctx.fillStyle = GOSSIP_HIGHLIGHT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let index = 0; index < 3; index++) {
        const angle = Math.PI * 2 * index / 3 + progress * Math.PI;
        ctx.fillText('♡', Math.cos(angle) * (radius - 2), Math.sin(angle) * (radius - 2));
      }
      ctx.restore();
    }

    const speechLeft = char.gossipSpeechLeft ?? 0;
    if (speechLeft <= 0 || char.isDead) return;

    ctx.save();
    ctx.globalAlpha = Math.min(1, speechLeft * 5);
    ctx.font = 'bold 16px sans-serif';
    const bubbleWidth = ctx.measureText(WHISPER).width + 30;
    const x = Math.max(8, Math.min(width - bubbleWidth - 8, char.x - bubbleWidth / 2));
    const above = char.y >= char.radius + 68;
    const y = above ? char.y - char.radius - 58 : Math.min(height - 42, char.y + char.radius + 20);
    ctx.fillStyle = GOSSIP_INK;
    ctx.strokeStyle = GOSSIP_COLOR;
    ctx.lineWidth = 2;
    ctx.shadowColor = GOSSIP_COLOR;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.roundRect(x, y, bubbleWidth, 33, 10);
    ctx.fill();
    ctx.stroke();

    const tailX = Math.max(x + 13, Math.min(x + bubbleWidth - 13, char.x));
    const edgeY = above ? y + 33 : y;
    ctx.beginPath();
    ctx.moveTo(tailX - 5, edgeY);
    ctx.lineTo(tailX, edgeY + (above ? 7 : -7));
    ctx.lineTo(tailX + 5, edgeY);
    ctx.stroke();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = GOSSIP_HIGHLIGHT;
    ctx.fillText(WHISPER, x + bubbleWidth / 2, y + 17);
    ctx.restore();
  },
  // #endregion RENDER
};
