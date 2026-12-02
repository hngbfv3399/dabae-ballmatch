import type { BattleVisualFrame } from './character.interface';
import { direction, distance, type Point } from './combatActions';

const FULL_TURN = Math.PI * 2;

export const polar = (origin: Point, angle: number, range: number): Point =>
  ({ x: origin.x + Math.cos(angle) * range, y: origin.y + Math.sin(angle) * range });
export const unitProgress = (value: number) => Math.max(0, Math.min(1, value));
export const visualPhase = (frame: BattleVisualFrame, rate: number) => frame.reducedMotion ? 0 : frame.time * rate;

export function aura(canvas: CanvasRenderingContext2D, center: Point, radius: number, color: string, alpha = 0.25) {
  canvas.save();
  canvas.globalAlpha *= alpha;
  const light = canvas.createRadialGradient(center.x, center.y, 0, center.x, center.y, radius);
  light.addColorStop(0, color);
  light.addColorStop(1, 'transparent');
  canvas.fillStyle = light;
  canvas.fillRect(center.x - radius, center.y - radius, radius * 2, radius * 2);
  canvas.restore();
}

export function arc(canvas: CanvasRenderingContext2D, center: Point, radius: number,
  start: number, sweep: number, color: string, width = 2, alpha = 1) {
  if (radius <= 0 || sweep <= 0) return;
  canvas.save();
  canvas.globalAlpha *= alpha;
  canvas.strokeStyle = color;
  canvas.lineWidth = width;
  canvas.lineCap = 'round';
  canvas.beginPath();
  canvas.arc(center.x, center.y, radius, start, start + sweep);
  canvas.stroke();
  canvas.restore();
}

export function arcs(canvas: CanvasRenderingContext2D, center: Point, radius: number, color: string,
  count: number, phase: number, sweepRatio = 0.52, width = 2, alpha = 0.8) {
  const spacing = FULL_TURN / count;
  for (let i = 0; i < count; i++) arc(canvas, center, radius, phase + spacing * i, spacing * sweepRatio, color, width, alpha);
}

export function path(canvas: CanvasRenderingContext2D, points: readonly Point[], color: string, width = 2, alpha = 1) {
  if (points.length < 2) return;
  canvas.save();
  canvas.strokeStyle = color;
  canvas.lineWidth = width;
  canvas.lineJoin = canvas.lineCap = 'round';
  canvas.globalAlpha *= alpha;
  canvas.beginPath();
  canvas.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) canvas.lineTo(points[i].x, points[i].y);
  canvas.stroke();
  canvas.restore();
}

export function disc(canvas: CanvasRenderingContext2D, center: Point, radius: number, color: string, alpha = 1) {
  canvas.save();
  canvas.fillStyle = color;
  canvas.globalAlpha *= alpha;
  canvas.beginPath();
  canvas.arc(center.x, center.y, radius, 0, FULL_TURN);
  canvas.fill();
  canvas.restore();
}

export function reticle(canvas: CanvasRenderingContext2D, center: Point, radius: number,
  color: string, angle = 0, width = 2) {
  arcs(canvas, center, radius, color, 4, angle + Math.PI / 7, 0.54, width);
  for (let index = 0; index < 4; index++) {
    const axis = angle + Math.PI * index / 2;
    path(canvas, [polar(center, axis, radius * 0.85), polar(center, axis, radius * 1.11)], color, width);
  }
  disc(canvas, center, 2, color);
}

export function chevron(canvas: CanvasRenderingContext2D, tip: Point, angle: number,
  size: number, color: string, width = 2, alpha = 1) {
  path(canvas, [polar(tip, angle + Math.PI * 0.78, size), tip, polar(tip, angle - Math.PI * 0.78, size)], color, width, alpha);
}

export function beam(canvas: CanvasRenderingContext2D, start: Point, end: Point,
  color: string, width: number, phase: number, count = 4) {
  path(canvas, [start, end], color, width * 2.8, 0.16);
  path(canvas, [start, end], color, width, 0.85);
  const angle = direction(start, end);
  const length = distance(start, end);
  for (let i = 0; i < count; i++) {
    const progress = ((i + phase) % count + count) % count / count;
    disc(canvas, polar(start, angle, length * progress), width, '#f5fbff', 0.75);
  }
}

export function diamond(canvas: CanvasRenderingContext2D, center: Point, size: number,
  color: string, angle = 0, width = 2, alpha = 1) {
  const corners = Array.from({ length: 5 }, (_, i) => polar(center, angle + i * Math.PI / 2, size));
  path(canvas, corners, color, width, alpha);
}
