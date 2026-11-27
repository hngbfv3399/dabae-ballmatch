import type { CharacterState } from './character.interface';

export function isEnemy(source: CharacterState, target: CharacterState): boolean {
  return source.id !== target.id && !target.isDead &&
    (source.teamId === undefined || target.teamId !== source.teamId);
}

export function nearestEnemy(
  source: CharacterState,
  characters: readonly CharacterState[],
  reach = Infinity,
): CharacterState | undefined {
  let closest: CharacterState | undefined;
  let nearestDistance = Infinity;
  for (const target of characters) {
    if (!isEnemy(source, target) || target.isTargetable?.(target) === false) continue;
    const distance = Math.hypot(target.x - source.x, target.y - source.y);
    if (distance <= reach + source.radius + target.radius && distance < nearestDistance) {
      closest = target;
      nearestDistance = distance;
    }
  }
  return closest;
}
