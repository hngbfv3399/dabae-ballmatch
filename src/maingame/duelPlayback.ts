import type { CharacterState } from "../characters/character.interface";
import type { DamageImpact } from "./damageImpact";

export const DUEL_FRAME_RATE = 30;

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

export interface DuelFrame {
  characters: CharacterState[];
  particles: Particle[];
  floatingTexts: FloatingText[];
  damageImpacts?: DamageImpact[];
  initialAngles: [string, number][];
  prepSeconds: number;
  roundTimer: number;
  isGameOver: boolean;
}

export function encodeDuelFrame(frame: DuelFrame): string {
  const references = new Map(frame.characters.map((fighter, index) => [fighter, index]));
  // Shallow copies keep the root fighter states intact and encode nested fighter references by index.
  const characters = frame.characters.map(({
    damageTakenPercent: _damageTakenPercent, damageSources: _damageSources,
    hasProjectileOrPrecisionDamage: _hasProjectileOrPrecisionDamage,
    passiveDescription: _passiveDescription, stepTravel: _stepTravel,
    previousX: _previousX, previousY: _previousY, ...fighter
  }) => fighter);
  return JSON.stringify({ ...frame, characters }, (_, value: unknown) => {
    if (value && typeof value === "object") {
      const index = references.get(value as CharacterState);
      if (index !== undefined) return { $fighter: index };
      if (value instanceof Map) return { $map: [...value] };
    }
    return typeof value === "number" && Number.isFinite(value) && Math.abs(value) < 1e9
      ? Math.round(value * 1000) / 1000
      : value;
  });
}

export function restoreDuelReferences(frame: DuelFrame) {
  function restore(value: unknown): unknown {
    if (!value || typeof value !== "object") return value;
    if ("$fighter" in value) return frame.characters[Number(value.$fighter)];
    if ("$map" in value && Array.isArray(value.$map)) return new Map(value.$map.map(([key, item]) => [key, restore(item)]));
    if (Array.isArray(value)) return value.map(restore);
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) record[key] = restore(record[key]);
    return value;
  }

  frame.characters.forEach(restore);
  return frame;
}
