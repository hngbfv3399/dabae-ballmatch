import type { CharacterBehaviorContext, CharacterState } from './character.interface';

type Point = { x: number; y: number };
type Velocity = { vx: number; vy: number };

export function steerVelocity(body: Point & Velocity, destination: Point, maxRadians: number) {
  const speed = Math.hypot(body.vx, body.vy);
  const dx = destination.x - body.x;
  const dy = destination.y - body.y;
  if (speed === 0 || (dx === 0 && dy === 0)) return;
  const current = Math.atan2(body.vy, body.vx);
  const desired = Math.atan2(dy, dx);
  const delta = Math.atan2(Math.sin(desired - current), Math.cos(desired - current));
  const next = current + Math.max(-maxRadians, Math.min(maxRadians, delta));
  body.vx = Math.cos(next) * speed;
  body.vy = Math.sin(next) * speed;
}

export function predictBounce(target: CharacterState, seconds: number, arena: Pick<CharacterBehaviorContext, 'arenaWidth' | 'arenaHeight'>): Point {
  const mirror = (value: number, edge: number) => {
    const size = edge - 2 * target.radius;
    if (size <= 0) return edge / 2;
    const cycle = ((value - target.radius) % (2 * size) + 2 * size) % (2 * size);
    return target.radius + (cycle <= size ? cycle : 2 * size - cycle);
  };
  return {
    x: mirror(target.x + target.vx * seconds * 60, arena.arenaWidth),
    y: mirror(target.y + target.vy * seconds * 60, arena.arenaHeight),
  };
}

export function distanceToSegment(point: Point, start: Point, end: Point) {
  const x = end.x - start.x;
  const y = end.y - start.y;
  const lengthSquared = x * x + y * y;
  const progress = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - start.x) * x + (point.y - start.y) * y) / lengthSquared));
  return Math.hypot(point.x - start.x - progress * x, point.y - start.y - progress * y);
}
