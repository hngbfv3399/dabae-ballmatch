import type { CharacterState } from './character.interface';

export function summonOwnerId(fighter: CharacterState) {
  return fighter.ownerId ?? (fighter.id.startsWith('eunsu_clone_') ? 'eunsu' : undefined);
}

export function rosterId(fighter: CharacterState) {
  return fighter.characterId ?? (fighter.id.startsWith('eunsu_clone_') ? 'eunsu' : fighter.id);
}

export function isEnemy(source: CharacterState, target: CharacterState): boolean {
  return !target.isDead && (summonOwnerId(source) ?? source.id) !== (summonOwnerId(target) ?? target.id) &&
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

export function firstProjectileTarget(
  char: CharacterState,
  projectile: { x: number; y: number; directionX: number; directionY: number },
  projectileRadius: number,
  distance: number,
  characters: readonly CharacterState[],
) {
  let closest: CharacterState | undefined;
  let firstContact = distance;
  for (const target of characters) {
    if (!isEnemy(char, target) || target.airborneHeight || target.isTargetable?.(target) === false) continue;
    const dx = target.x - projectile.x;
    const dy = target.y - projectile.y;
    const along = dx * projectile.directionX + dy * projectile.directionY;
    const across = dx * projectile.directionY - dy * projectile.directionX;
    const radius = target.radius + projectileRadius;
    if (Math.abs(across) > radius) continue;
    const intersection = Math.sqrt(radius ** 2 - across ** 2);
    if (along + intersection < 0) continue;
    const contact = Math.max(0, along - intersection);
    if (contact > firstContact) continue;
    firstContact = contact;
    closest = target;
  }
  return closest;
}
