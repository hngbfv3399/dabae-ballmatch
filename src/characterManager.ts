import type { CharacterConfig, CharacterState, PlayableCharacterConfig } from './characters/character.interface';
import { getBaseCharacterStats } from './characters/characterStats';
import { hasProjectileOrPrecisionDamage } from './maingame/battleItems';
import { doyunConfig } from './characters/doyun/normal';
import { jihoConfig } from './characters/jiho/normal';
import { suConfig } from './characters/su/normal';
import { chanikConfig } from './characters/chanik/normal';
import { chanhwiConfig } from './characters/chanhwi/normal';
import { dongjunConfig } from './characters/dongjun/normal';
import { seyeonConfig } from './characters/seyeon/normal';
import { eunsuConfig } from './characters/eunsu/normal';
import { myeongseokConfig } from './characters/myeongseok/normal';
import { jujuConfig } from './characters/juju/normal';
import { mongshilConfig } from './characters/mongshil/normal';
import { jiwooConfig } from './characters/jiwoo/normal';
import { junseokConfig } from './characters/junseok/normal';
import { gaeunConfig } from './characters/gaeun/normal';
import { yunjiConfig } from './characters/yunji/normal';
import { seunghwanConfig } from './characters/seunghwan/normal';
import { hyeonkunConfig } from './characters/hyeonkun/normal';
import { yojiConfig } from './characters/yoji/normal';
import { youngchanConfig } from './characters/youngchan/normal';
import { seunConfig } from './characters/seun/normal';

// 이용 가능한 캐릭터 목록
export const availableCharacters: readonly PlayableCharacterConfig[] = [
  doyunConfig,
  jihoConfig,
  suConfig,
  chanikConfig,
  chanhwiConfig,
  dongjunConfig,
  seyeonConfig,
  eunsuConfig,
  myeongseokConfig,
  jujuConfig,
  mongshilConfig,
  jiwooConfig,
  junseokConfig,
  gaeunConfig,
  yunjiConfig,
  seunghwanConfig,
  hyeonkunConfig,
  yojiConfig,
  youngchanConfig,
  seunConfig,
];

/**
 * 캐릭터 설정을 게임 런타임 상태 객체로 변환합니다.
 */
export function createCharacterState(
  config: CharacterConfig,
  index: number,
  total: number,
  canvasWidth: number,
  canvasHeight: number,
  instanceId = config.id,
): CharacterState {
  const stats = getBaseCharacterStats(config);

  // 겹치지 않게 원형 배치
  const centerX = canvasWidth / 2;
  const centerY = canvasHeight / 2;
  const spawnRadius = Math.min(canvasWidth, canvasHeight) * 0.35;
  const angle = (index / total) * Math.PI * 2;

  const x = centerX + Math.cos(angle) * spawnRadius;
  const y = centerY + Math.sin(angle) * spawnRadius;
  const { damageSources: _damageSources, profile: _profile, ...combatConfig } = config;

  return {
    ...combatConfig,
    ...stats,
    hasProjectileOrPrecisionDamage: hasProjectileOrPrecisionDamage(config),
    id: instanceId,
    ...(instanceId === config.id ? {} : { characterId: config.id }),
    x,
    y,
    vx: 0,
    vy: 0,
    hp: config.maxHp,
    skillGauge: 0,
    isDead: false,
    baseAttackCooldown: 0,
    skillCooldown: 0,
    skillActive: false,
    skillDurationLeft: 0,
    opacity: 1,
    damageTakenQueue: [],
    isTyping: false,
    typingTimeLeft: 0,
    isStunned: false,
    stunTimeLeft: 0,
    scaleMultiplier: 1,
    totalDamageDealt: 0,
    totalDamageTaken: 0,
    totalCcDuration: 0,
    reflectedDamage: 0,
    objectiveContribution: 0,
    kills: 0,
    rank: 0,
    isMvp: false,
    mvpScore: 0,
    deathAnimationTime: 0,
  };
}
