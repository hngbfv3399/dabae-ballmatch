import type { CharacterConfig } from "./characters/character.interface";
import { getBaseCharacterPhysics, getBaseCharacterStats } from "./characters/characterStats";
import { formatCombatNumber } from "./formatCombatNumber";

export function getBattleBaseStatEntries(character: CharacterConfig) {
  const stats = getBaseCharacterStats(character);
  const format = formatCombatNumber;

  return [
    ["최대 체력", format(stats.maxHp)],
    ["공격력", format(stats.attackPower)],
    ["방어력", format(stats.defense)],
    ["이동속도", `${format(stats.speed)}배`],
    ["치명타율", `${format(stats.criticalChance * 100)}%`],
    ["치명타 배율", `${format(stats.criticalMultiplier)}배`],
    ["평타 사거리", `${format(stats.baseAttackRange)}px`],
    ["반지름", `${format(stats.radius)}px`],
    ["스킬 충전", `${format(stats.skillChargeRate)}%p/초`],
  ] as const;
}


export function getBattlePhysicsStatEntries(character: CharacterConfig) {
  const { mass, rebound, recovery, maxSpeedRatio } = getBaseCharacterPhysics(character);
  return [
    ["질량", formatCombatNumber(mass)],
    ["반발 계수", formatCombatNumber(rebound)],
    ["기준 속도 복귀율", `${formatCombatNumber(recovery)}/초`],
    ["물리 속도 상한", `${formatCombatNumber(maxSpeedRatio)}배`],
  ] as const;
}
