import type { CharacterState, CharacterStatusEffect } from '../characters/character.interface';
import { status } from '../characters/combatActions';
import { isEnemy } from '../characters/targeting';

const categories = {
  buff: { label: '버프', symbol: '↑' },
  debuff: { label: '디버프', symbol: '↓' },
  effect: { label: '효과', symbol: '◇' },
} as const;

export function getCharacterStatusEffects(
  char: CharacterState,
  time: number,
  fighters: readonly CharacterState[],
): CharacterStatusEffect[] {
  if (char.isDead) return [];
  const own = char.getStatusEffects?.(char, time) ?? [];
  const equipment = char.battleItems?.equipment.flatMap((item) => {
    const state = char.battleItems?.effects?.[item.id];
    const effect = item.effect;
    return state && state.remaining > 0 && effect && 'duration' in effect
      ? [status(char, item.name, state.remaining, effect.duration, 'buff')]
      : [];
  }) ?? [];
  const inflicted = fighters.flatMap((source) => source.getStatusEffectsOnTarget &&
    !source.isDead && isEnemy(source, char) ? source.getStatusEffectsOnTarget(source, char, time) : []);
  return [
    ...(char.isStunned && (!char.stunHeldBy || char.stunTimeLeft > 0) ? [status(char, '기절', char.stunTimeLeft, undefined, 'debuff')] : []),
    ...(char.isCharmed ? [status(char, '매혹', char.charmTimeLeft, undefined, 'debuff')] : []),
    ...(char.restrainedBy && !char.restrainedBy.isDead ? [status(char, '구속', 0, 0, 'debuff')] : []),
    ...(char.isConfused ? [status(char, '혼란', char.confusedTimeLeft, undefined, 'debuff')] : []),
    ...inflicted,
    ...(char.isImmune ? [status(char, '무적', char.immuneTimeLeft, undefined, 'buff')] : []),
    ...(char.isCcImmune ? [status(char, '제어 면역', 0, 0, 'buff')] : []),
    ...(char.isSuInvisible ? [status(char, '은신', char.skillDurationLeft, undefined, 'buff')] : []),
    ...(char.knockbackInertiaLeft ? [status(char, '충격 관성', char.knockbackInertiaLeft)] : []),
    ...(char.statusIndicators ?? []),
    ...own,
    ...(char.skillActive && !own.length ? [status(char, char.skillName)] : []),
    ...(!char.skillActive && char.skillGauge >= 100 ? [status(char, '스킬 충전 완료')] : []),
    ...equipment,
  ];
}

export function createStatusList(effects: readonly CharacterStatusEffect[]): HTMLUListElement {
  const list = document.createElement('ul');
  list.className = 'hud-status-list';
  list.setAttribute('aria-label', '현재 상태 효과');
  for (const effect of effects) {
    const category = effect.category ?? 'effect';
    const { label, symbol } = categories[category];
    const chip = document.createElement('li');
    chip.className = 'hud-status-chip';
    chip.dataset.category = category;
    chip.title = `${label} · ${effect.label}`;

    const marker = document.createElement('span');
    marker.className = 'hud-status-icon';
    marker.setAttribute('aria-hidden', 'true');
    marker.textContent = effect.icon || symbol;
    const caption = document.createElement('span');
    caption.className = 'hud-status-label';
    caption.textContent = effect.label;
    chip.append(marker, caption);
    const time = effect.timeLeft > 0 ? `${(Math.ceil(effect.timeLeft * 10 - 1e-9) / 10).toFixed(1)}초` : '';
    if (time) {
      const duration = document.createElement('strong');
      duration.textContent = time;
      chip.append(duration);
    }
    chip.setAttribute('aria-label', [label, effect.label, time].filter(Boolean).join(' '));
    list.append(chip);
  }
  return list;
}
