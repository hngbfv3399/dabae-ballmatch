export const DAMAGE_IMPACT_SECONDS = 0.32;

const colors = {
  hit: '#ff806f',
  skill: '#c8a9ff',
  critical: '#ffcb68',
  attrition: '#eb9ac8',
} as const;

export interface DamageImpact {
  x: number;
  y: number;
  radius: number;
  angle: number;
  strength: number;
  life: number;
  kind: keyof typeof colors;
}

export function drawDamageImpact(ctx: CanvasRenderingContext2D, impact: DamageImpact, reducedEffects: boolean) {
  const { x, y, radius, angle, strength, kind } = impact;
  const remaining = Math.max(0, Math.min(1, impact.life / DAMAGE_IMPACT_SECONDS));
  const progress = 1 - remaining;
  const reach = reducedEffects ? radius + 4 : radius * (0.84 + progress * (0.28 + strength * 0.3));
  const color = colors[kind];
  const pulse = kind === 'attrition';
  const ring = kind === 'skill' || pulse;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineCap = 'round';
  ctx.globalAlpha *= Math.sqrt(remaining);
  ctx.strokeStyle = color;
  ctx.lineWidth = reducedEffects ? 2 : 2 + strength * 2;
  ctx.beginPath();
  if (ring || reducedEffects) {
    ctx.arc(0, 0, reach, 0, Math.PI * 2);
  } else {
    ctx.arc(0, 0, reach, Math.PI * 0.52, Math.PI * 1.48);
  }
  ctx.stroke();

  if (!reducedEffects && !pulse) {
    const angles = ring ? [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2] : [Math.PI * 0.72, Math.PI, Math.PI * 1.28];
    const outer = reach + 5 + strength * 7;
    ctx.strokeStyle = '#fff1e5';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (const direction of angles) {
      const dx = Math.cos(direction);
      const dy = Math.sin(direction);
      ctx.moveTo(dx * reach, dy * reach);
      ctx.lineTo(dx * outer, dy * outer);
    }
    ctx.stroke();
  }
  ctx.restore();
}
