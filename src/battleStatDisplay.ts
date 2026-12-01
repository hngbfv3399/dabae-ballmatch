import type { CharacterConfig } from "./characters/character.interface";
import { getBaseCharacterStats } from "./characters/characterStats";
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
