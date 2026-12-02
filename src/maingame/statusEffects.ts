import type { CharacterState, CharacterStatusEffect } from '../characters/character.interface';

function timed(
  icon: string,
  label: string,
  timeLeft: number | undefined,
  color: string,
): CharacterStatusEffect {
  return {
    icon,
    label,
    timeLeft: Math.max(0, timeLeft ?? 0),
    duration: Math.max(1, timeLeft ?? 1),
    color,
  };
}

/** 전장 캔버스와 우측 HUD가 같은 순서·정보로 표시하는 현재 상태 목록. */
export function getCharacterStatusEffects(char: CharacterState, showEquipment = false): CharacterStatusEffect[] {
  const equipment = showEquipment ? char.battleItems?.equipment.flatMap((item) => {
    const state = char.battleItems?.effects?.[item.id];
    const effect = item.effect;
    return state && state.remaining > 0 && effect && "duration" in effect
      ? [{ icon: '', label: item.name, timeLeft: state.remaining, duration: effect.duration, color: '#7bd6bb' }]
      : [];
  }) : undefined;
  return [
    ...(char.isStunned ? [timed('💫', '기절', char.stunTimeLeft, '#facc15')] : []),
    ...(char.isCharmed ? [timed('♡', '매혹', char.charmTimeLeft, '#f9a8d4')] : []),
    ...(char.restrainedBy ? [timed('⊗', '구속', undefined, '#fdba74')] : []),
    ...(char.isConfused ? [timed('🌀', '혼란', char.confusedTimeLeft, '#fb7185')] : []),
    ...(char.isImmune ? [timed('🛡', '무적', char.immuneTimeLeft, '#67e8f9')] : []),
    ...(char.isSuInvisible ? [timed('◌', '은신', char.skillDurationLeft, '#67e8f9')] : []),
    ...(char.statusIndicators ?? []),
    ...(char.getStatusEffects?.(char) ?? []),
    ...(equipment ?? []),
  ].slice(0, 3);
}
