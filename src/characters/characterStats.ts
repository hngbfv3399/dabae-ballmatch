import { DEFAULT_CRITICAL_MULTIPLIER } from '../maingame/battleItems';
import type { CharacterConfig, CharacterPhysics } from './character.interface';

export const CHARACTER_STAT_LIMITS = {
  maxHp: [1, 500],
  attackPower: [0, 100],
  defense: [0, 20],
  criticalChance: [0, 1],
  criticalMultiplier: [1, 5],
  speed: [0.1, 4],
  radius: [8, 80],
  baseAttackRange: [0, 400],
  skillChargeRate: [0, 100],
} as const;

export function getBaseCharacterStats(config: CharacterConfig) {
  return {
    maxHp: config.maxHp,
    attackPower: config.attackPower,
    defense: config.defense ?? 0,
    criticalChance: config.criticalChance ?? 0,
    criticalMultiplier: config.criticalMultiplier ?? DEFAULT_CRITICAL_MULTIPLIER,
    speed: config.speed,
    radius: config.radius ?? 35,
    baseAttackRange: config.baseAttackRange,
    skillChargeRate: config.skillChargeRate,
  };
}

export const CHARACTER_PHYSICS_LIMITS = {
  mass: [0.65, 1.65], rebound: [0.8, 1.08], recovery: [0, 2], maxSpeedRatio: [2, 4],
} as const;

const DEFAULT_CHARACTER_PHYSICS: Readonly<CharacterPhysics> = {
  mass: 1,
  rebound: 1,
  recovery: 0,
  maxSpeedRatio: 4,
};

export function getBaseCharacterPhysics(character: CharacterConfig): Readonly<CharacterPhysics> {
  return character.physics ?? DEFAULT_CHARACTER_PHYSICS;
}

export const SKILL_TRIGGER_LABELS = {
  gauge: '게이지 충전',
  'gauge-contact': '게이지 충전 후 접촉',
  'gauge-in-range': '게이지 충전 및 사거리 조건',
  'gauge-and-periodic': '게이지 충전 및 주기 발동',
} as const;
