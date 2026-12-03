import type { CharacterBehaviorContext, CharacterState, CharacterStatusEffect } from './character.interface';
import type { DamageKind, MatchupDamageKind } from './damageMatchups';
import { steerVelocity } from './kinetics';
import { isEnemy } from './targeting';

export type Point = { x: number; y: number };
export type TimedMark = { count: number; expires: number; ready: number; point: Point };
export type Shot = Point & { vx: number; vy: number; remaining: number; radius: number; damage: number };

export const CRUISE_SPEED = 3.5;
export const degrees = (value: number) => value * Math.PI / 180;
export const percent = (value: number) => Math.round(value * 100);
export const clock = (ctx: CharacterBehaviorContext) => ctx.time ?? 0;
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const direction = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x);
export const point = ({ x, y }: Point): Point => ({ x, y });
export const scaleSkillDistance = (source: Pick<CharacterState, 'combatScale'>, value: number) => value * (source.combatScale ?? 1);
export const isOrdinary = (kind: DamageKind): kind is MatchupDamageKind =>
  kind !== 'reflection' && kind !== 'self' && kind !== 'fixedHp' && kind !== 'gossip';

export function findEnemy(char: CharacterState, ctx: CharacterBehaviorContext, range: number) {
  let best: CharacterState | undefined;
  let bestDistance = range;
  for (const target of ctx.characters) {
    if (!isEnemy(char, target) || target.isTargetable?.(target) === false) continue;
    const separation = distance(char, target);
    if (separation > bestDistance) continue;
    if (separation === bestDistance && best && best.id < target.id) continue;
    best = target;
    bestDistance = separation;
  }
  return best;
}

export function findSkillEnemy(char: CharacterState, ctx: CharacterBehaviorContext, range: number) {
  return findEnemy(char, ctx, scaleSkillDistance(char, range));
}

export function isInterrupted(char: CharacterState) {
  return char.isStunned || char.isConfused || !!char.restrainedBy;
}

export function setHeading(body: { vx: number; vy: number }, angle: number, speed: number) {
  body.vx = Math.cos(angle) * speed;
  body.vy = Math.sin(angle) * speed;
}

export function aim(char: CharacterState, target: Point, maxTurn: number) {
  if (char.vx === 0 && char.vy === 0) setHeading(char, direction(char, target), CRUISE_SPEED * char.speed);
  else steerVelocity(char, target, maxTurn);
}

export function insideArena(p: Point, radius: number, ctx: CharacterBehaviorContext) {
  return {
    x: Math.min(ctx.arenaWidth - radius, Math.max(radius, p.x)),
    y: Math.min(ctx.arenaHeight - radius, Math.max(radius, p.y)),
  };
}

export function safePosition(char: CharacterState, p: Point, ctx: CharacterBehaviorContext, ignore?: CharacterState) {
  const clamped = insideArena(p, char.radius, ctx);
  if (clamped.x !== p.x || clamped.y !== p.y) return false;
  return !ctx.characters.some((target) => target !== char && target !== ignore && !target.isDead &&
    distance(p, target) < char.radius + target.radius);
}

export function skillHit(ctx: CharacterBehaviorContext, char: CharacterState, target: CharacterState, damage: number,
  kind: MatchupDamageKind | 'reflection', knockback = false) {
  return ctx.dealHpDamage(char, target, damage, { kind, fromSkill: true, text: char.skillName, knockback });
}

export function absorb(damage: number, budget: number, fraction = 1) {
  const absorbed = Math.min(damage * fraction, budget);
  return { absorbed, finalDamage: damage - absorbed, blocked: damage <= absorbed };
}

export function status(char: CharacterState, label: string, remaining = 0, duration = remaining,
  category: CharacterStatusEffect['category'] = 'effect'): CharacterStatusEffect {
  return { label, icon: '', timeLeft: remaining, duration, color: char.color, category };
}

export function ring(canvas: CanvasRenderingContext2D, center: Point, radius: number, color: string, warning = false) {
  canvas.save();
  canvas.globalAlpha *= warning ? 0.68 : 0.33;
  canvas.strokeStyle = color;
  canvas.fillStyle = color;
  canvas.lineWidth = warning ? 2 : 1.5;
  if (warning) canvas.setLineDash([5, 5]);
  canvas.beginPath();
  canvas.arc(center.x, center.y, radius, 0, Math.PI * 2);
  if (!warning) canvas.fill();
  canvas.stroke();
  canvas.restore();
}

export function line(canvas: CanvasRenderingContext2D, start: Point, end: Point, color: string, width = 2, warning = false) {
  canvas.save();
  canvas.globalAlpha *= warning ? 0.75 : 0.55;
  canvas.strokeStyle = color;
  canvas.lineWidth = width;
  if (warning) canvas.setLineDash([6, 5]);
  canvas.beginPath();
  canvas.moveTo(start.x, start.y);
  canvas.lineTo(end.x, end.y);
  canvas.stroke();
  canvas.restore();
}

export function label(canvas: CanvasRenderingContext2D, p: Point, value: string, color: string) {
  canvas.save();
  canvas.font = 'bold 11px sans-serif';
  canvas.textAlign = 'center';
  canvas.strokeStyle = '#111827';
  canvas.lineWidth = 3;
  canvas.strokeText(value, p.x, p.y);
  canvas.fillStyle = color;
  canvas.fillText(value, p.x, p.y);
  canvas.restore();
}

export function meter(canvas: CanvasRenderingContext2D, char: CharacterState, value: number, maximum: number, name: string) {
  if (!value) return;
  const y = char.y + char.radius + 11;
  const width = 42;
  canvas.save();
  canvas.fillStyle = '#101827';
  canvas.fillRect(char.x - width / 2, y, width, 4);
  canvas.fillStyle = char.color;
  canvas.fillRect(char.x - width / 2, y, width * Math.min(1, value / maximum), 4);
  canvas.restore();
  label(canvas, { x: char.x, y: y + 15 }, name, char.color);
}

export function markTarget(marks: Record<string, TimedMark>, target: CharacterState, ctx: CharacterBehaviorContext,
  max: number, lifetime: number, interval = 0) {
  const now = clock(ctx);
  const previous = Object.hasOwn(marks, target.id) ? marks[target.id] : undefined;
  if (previous && previous.ready > now) return previous.count;
  const count = Math.min(max, 1 + (previous && previous.expires > now ? previous.count : 0));
  marks[target.id] = { count, expires: now + lifetime, ready: now + interval, point: point(target) };
  return count;
}

export function updateMarks(marks: Record<string, TimedMark>, ctx: CharacterBehaviorContext) {
  for (const id of Object.keys(marks)) {
    const target = ctx.characters.find((fighter) => fighter.id === id);
    if (!target || target.isDead || marks[id].expires <= clock(ctx)) delete marks[id];
    else marks[id].point = { x: target.x, y: target.y - target.radius - 15 };
  }
}

export function shoot(from: Point & Pick<CharacterState, 'combatScale'>, angle: number, speed: number, reach: number, radius: number, damage: number): Shot {
  const shot: Shot = { ...point(from), vx: 0, vy: 0, remaining: scaleSkillDistance(from, reach), radius: scaleSkillDistance(from, radius), damage };
  setHeading(shot, angle, scaleSkillDistance(from, speed));
  return shot;
}

export function firstShotContact(char: CharacterState, shot: Shot, travel: number, ctx: CharacterBehaviorContext,
  ignored: readonly string[] = []) {
  const speed = Math.hypot(shot.vx, shot.vy);
  if (speed <= 0) return undefined;
  const ux = shot.vx / speed;
  const uy = shot.vy / speed;
  let first: { target: CharacterState; distance: number } | undefined;
  for (const target of ctx.characters) {
    if (!isEnemy(char, target) || ignored.includes(target.id)) continue;
    const dx = target.x - shot.x;
    const dy = target.y - shot.y;
    const along = dx * ux + dy * uy;
    const across = dx * uy - dy * ux;
    const radius = target.radius + shot.radius;
    if (Math.abs(across) > radius) continue;
    const halfChord = Math.sqrt(Math.max(0, radius ** 2 - across ** 2));
    if (along + halfChord < 0) continue;
    const entry = Math.max(0, along - halfChord);
    if (entry > travel || (first && (entry > first.distance || entry === first.distance && first.target.id < target.id))) continue;
    first = { target, distance: entry };
  }
  return first;
}

export function moveShot(shot: Shot, travel: number) {
  const speed = Math.hypot(shot.vx, shot.vy);
  if (!speed) return;
  shot.x += shot.vx * travel / speed;
  shot.y += shot.vy * travel / speed;
  shot.remaining -= travel;
}

export function advanceShot(char: CharacterState, shot: Shot, dt: number, ctx: CharacterBehaviorContext) {
  const travel = Math.min(shot.remaining, Math.hypot(shot.vx, shot.vy) * dt);
  const hit = firstShotContact(char, shot, travel, ctx);
  moveShot(shot, hit?.distance ?? travel);
  const ended = !!hit || shot.remaining <= 0 || shot.x < 0 || shot.x > ctx.arenaWidth || shot.y < 0 || shot.y > ctx.arenaHeight;
  return { target: hit?.target, ended };
}

export function renderShot(canvas: CanvasRenderingContext2D, shot: Shot, color: string) {
  line(canvas, { x: shot.x - shot.vx / 25, y: shot.y - shot.vy / 25 }, shot, color, shot.radius);
  ring(canvas, shot, shot.radius, color);
}
