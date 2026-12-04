import type { CharacterState, PlayableCharacterConfig } from '../character.interface';
import {
  clock, direction, distance, findEnemy, isOrdinary, meter, percent, point, ring, scaleSkillDistance, skillHit, status, type Point,
} from '../combatActions';
import { arc, arcs, aura, diamond, disc, polar, unitProgress, visualPhase } from '../combatVisuals';
import { isEnemy } from '../targeting';

// #region TYPES
type Chanhwi = CharacterState & {
  pressure?: number;
  hurtAt?: number;
  spent?: number;
  releasedAt?: Point;
  phase?: 'warn' | 'exposed';
  shinra?: { origin: Point; released: boolean; castDuration?: number };
  shinraVoiceUntil?: number;
};
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 155, attackPower: 14, defense: 1, criticalChance: 0, baseAttackRange: 46, radius: 40, speed: 1.12 },
  chargeSeconds: 7.5,
  physics: { mass: 1.50, rebound: 0.85, recovery: 0.60, maxSpeedRatio: 2.60 },
  damageTakenPercent: { melee: 96, projectile: 103, precision: 106, impact: 94, area: 100, disruption: 100, attrition: 100 },
  cap: 100, impactMin: 8, impactMax: 15, pressurePerSpeed: 1,
  hurtGain: 0.4, hurtInterval: 0.25, minimum: 27, warning: 0.55, warningSpeed: 0.5,
  minRadius: 112, maxRadius: 155, coreRatio: 0.6, baseDamage: 17, pressureDamage: 0.17,
  waveDisplay: 0.26, edgeDamage: 0.6, knockback: 5, exposed: 1.5, vulnerability: 0.1,
} as const;
const C = SKILL_CONSTANTS;

const LEGACY_SHINRA = {
  cast: 15, release: 0.4, nearRange: 200, midRange: 400,
  dialogue: [
    '타미오 칸지로',
    '이타미오 칸가에로',
    '이타미오 우케토레',
    '이타미오 시레',
    '이타미오 시라누 모노니 혼또노 헤이와와 와카란',
    '코코요리 세카이니 이타미오',
  ],
  releaseLine: '신라텐세',
} as const;
// #endregion

// #region HELPERS
function gain(char: Chanhwi, amount: number) {
  char.pressure = Math.min(C.cap, (char.pressure ?? 0) + amount);
}

function blastRadius(char: Chanhwi) {
  const progress = unitProgress(((char.spent ?? 0) - C.minimum) / (C.cap - C.minimum));
  return scaleSkillDistance(char, C.minRadius + progress * (C.maxRadius - C.minRadius));
}
// #endregion

export const chanhwiConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'chanhwi',
  name: '찬휘',
  color: '#8a2be2',
  role: 'Guardian',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '신라천정 — 압력 방출', kind: 'area' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '신라천정 — 압력 방출',
  detailedDescription: '접근 충격과 HP 피해를 척력 방출의 압력으로 바꾼다.',
  passiveDescription: `적과 충돌하면 압력 ${C.impactMin}~${C.impactMax}를 얻는다. ${C.hurtInterval}초마다 실제로 받은 일반 피해의 ${percent(C.hurtGain)}%만큼 압력을 얻을 수 있다. 최대 ${C.cap}.`,
  skillDescription: `압력 ${C.minimum} 이상에서 ${C.maxRadius}px 안에 적이 있으면 압력을 소모하고 ${C.warning}초간 이동속도 ${percent(C.warningSpeed)}%로 움직인 뒤 충격파를 방출한다. 반경 ${C.minRadius}~${C.maxRadius}px, 중심부 피해 ${C.baseDamage} + 압력 × ${C.pressureDamage}, 외곽 피해 ${percent(C.edgeDamage)}%. 피해를 받은 적을 밀어내고, 방출 후 ${C.exposed}초 동안 받는 일반 피해가 ${percent(C.vulnerability)}% 증가한다.`,
  profile: {
    archetype: '반격', secondary: '중량', trigger: 'gauge-in-range',
    movement: '접근 충격과 HP 피해를 척력 방출의 압력으로 바꾼다.', strength: '근거리 돌진과 충돌을 자주 만드는 상대', weakness: '충격파 바깥에서 거리를 두는 저격과 투척',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Chanhwi, ctx) {
    return (char.pressure ?? 0) >= C.minimum && !!findEnemy(char, ctx, scaleSkillDistance(char, C.maxRadius));
  },
  onSkillTrigger(char: Chanhwi) {
    char.spent = char.pressure;
    char.pressure = 0;
    char.phase = 'warn';
    char.skillDurationLeft = C.warning;
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Chanhwi, dt, ctx) {
    if (!char.phase) return;
    char.skillDurationLeft -= dt;
    if (char.skillDurationLeft > 1e-9) return;
    if (char.phase === 'exposed') {
      char.phase = undefined;
      char.releasedAt = undefined;
      char.skillActive = false;
      return;
    }
    const origin = point(char);
    const range = blastRadius(char);
    const damage = C.baseDamage + (char.spent ?? 0) * C.pressureDamage;
    for (const target of ctx.characters) {
      if (!isEnemy(char, target)) continue;
      const separation = distance(origin, target);
      if (separation > range) continue;
      const applied = skillHit(ctx, char, target, damage * (separation <= range * C.coreRatio ? 1 : C.edgeDamage), 'area');
      if (char.isDead) return;
      if (applied > 0 && !target.isDead) {
        const angle = direction(origin, target);
        target.vx += Math.cos(angle) * C.knockback;
        target.vy += Math.sin(angle) * C.knockback;
      }
    }
    char.releasedAt = origin;
    char.phase = 'exposed';
    char.skillDurationLeft = C.exposed;
    ctx.createExplosion(origin.x, origin.y, char.color, 24);
  },
  getMovementMultiplier(source: Chanhwi, target) {
    return source === target && source.phase === 'warn' ? C.warningSpeed : 1;
  },
  // #endregion

  // #region COLLISION
  onBodyImpact(char: Chanhwi, _target, impact) {
    gain(char, Math.min(C.impactMax, C.impactMin + impact.closingSpeed * C.pressurePerSpeed));
  },
  // #endregion

  // #region DAMAGE
  onHealthDamage(char: Chanhwi, ctx, attacker, damage, event) {
    if (attacker === char || !isOrdinary(event.kind) || clock(ctx) < (char.hurtAt ?? 0)) return;
    gain(char, damage * C.hurtGain);
    char.hurtAt = clock(ctx) + C.hurtInterval;
  },
  onTakeDamage(char: Chanhwi, source, damage, _ctx, event) {
    const exposed = source !== char && char.phase === 'exposed' && isOrdinary(event.kind);
    return { finalDamage: exposed ? damage * (1 + C.vulnerability) : damage, blocked: false };
  },
  // #endregion

  // #region DEATH
  onDeath(char: Chanhwi) {
    char.phase = char.releasedAt = char.spent = undefined;
    char.pressure = char.hurtAt = 0;
  },
  // #endregion

  // #region RENDER
  onRenderBackground(char: Chanhwi, canvas, width, height, frame) {
    const cast = char.shinra;
    if (!cast) {
      if (char.phase === 'warn') ring(canvas, char, blastRadius(char), char.color, true);
      if (char.phase === 'exposed' && char.releasedAt) {
        const elapsed = C.exposed - char.skillDurationLeft;
        if (elapsed < C.waveDisplay) {
          canvas.save();
          canvas.globalAlpha *= 1 - elapsed / C.waveDisplay;
          ring(canvas, char.releasedAt, blastRadius(char), char.color);
          canvas.restore();
        }
      }
      return;
    }
    // Stored duels can still carry the arena-wide cast and its recorded duration.
    const midRange = scaleSkillDistance(char, LEGACY_SHINRA.midRange);
    const nearRange = scaleSkillDistance(char, LEGACY_SHINRA.nearRange);
    const origin = cast.origin;
    const progress = unitProgress(cast.released ? 1 - char.skillDurationLeft / LEGACY_SHINRA.release
      : 1 - (char.skillDurationLeft - LEGACY_SHINRA.release) / (cast.castDuration ?? LEGACY_SHINRA.cast));
    if (!cast.released) {
      canvas.save();
      canvas.fillStyle = '#180c2a';
      canvas.globalAlpha *= 0.30 + progress * 0.18;
      canvas.fillRect(0, 0, width, height);
      canvas.restore();
      aura(canvas, origin, midRange, '#8c4ee6', 0.30 + progress * 0.16);
      arc(canvas, origin, nearRange, 0, 2 * Math.PI, '#d6aaff', 1.8, 0.6);
      arc(canvas, origin, midRange, 0, 2 * Math.PI, '#b37deb', 1.6, 0.5);
      arcs(canvas, origin, 78 + progress * 20, '#bd83ff', 5, visualPhase(frame, 1.2), 0.65, 2.5, 0.82);
    } else {
      const far = Math.hypot(Math.max(origin.x, width - origin.x), Math.max(origin.y, height - origin.y));
      const radius = frame.reducedMotion ? midRange : Math.max(4, far * Math.sqrt(progress));
      aura(canvas, origin, Math.min(radius, nearRange), '#cc9aff', 0.42 * (1 - progress));
      arc(canvas, origin, radius, 0, 2 * Math.PI, '#e7c7ff', 7, 0.85 * (1 - progress));
      arc(canvas, origin, Math.max(1, radius - 17), 0, 2 * Math.PI, '#c578ff', 3, 0.68 * (1 - progress));
    }
  },
  onRenderExtra(char: Chanhwi, canvas, radius, frame) {
    const cast = char.shinra;
    if (!cast) {
      meter(canvas, char, char.pressure ?? 0, C.cap, '압력');
      return;
    }
    aura(canvas, cast.origin, radius * 1.9, '#b971ff', 0.54);
    const phase = visualPhase(frame, 1.7);
    arcs(canvas, char, radius + 11, '#ead4ff', 6, phase, 0.64, 3.2);
    for (let i = 0; i < 6; i++) {
      const angle = phase + i * Math.PI / 3;
      diamond(canvas, polar(char, angle, radius + 16), 4.4, '#e9c8ff', angle);
    }
    disc(canvas, { x: char.x, y: char.y - radius - 9 }, 3.3, '#f6dfff');
  },
  onRenderOverlay(char: Chanhwi, canvas, width, height, frame) {
    const cast = char.shinra;
    const releasing = cast?.released || (char.shinraVoiceUntil ?? 0) > frame.time;
    if (!cast && !releasing) return;
    const castDuration = cast?.castDuration ?? LEGACY_SHINRA.cast;
    const elapsed = castDuration + LEGACY_SHINRA.release - char.skillDurationLeft;
    const index = Math.min(LEGACY_SHINRA.dialogue.length - 1, Math.max(0, Math.floor(elapsed / castDuration * LEGACY_SHINRA.dialogue.length)));
    const caption = releasing ? LEGACY_SHINRA.releaseLine : LEGACY_SHINRA.dialogue[index];
    const y = height * 0.145;
    const fontSize = Math.min(releasing ? 30 : 20, width * 0.053);
    canvas.save();
    canvas.font = `750 ${fontSize}px "Noto Sans KR", system-ui, sans-serif`;
    canvas.textAlign = 'center';
    canvas.textBaseline = 'middle';
    const maxTextWidth = width * 0.86;
    const textWidth = Math.min(canvas.measureText(caption).width, maxTextWidth);
    const panelWidth = textWidth + 28;
    const panelHeight = fontSize + 14;
    canvas.fillStyle = releasing ? '#28113ef0' : '#120c25e0';
    canvas.strokeStyle = releasing ? '#e0b9ff' : '#9562ce';
    canvas.lineWidth = releasing ? 2 : 1.25;
    canvas.beginPath();
    canvas.roundRect((width - panelWidth) / 2, y - panelHeight / 2, panelWidth, panelHeight, 9);
    canvas.fill();
    canvas.stroke();
    canvas.fillStyle = releasing ? '#fae8ff' : '#f1e2ff';
    canvas.fillText(caption, width / 2, y, maxTextWidth);
    canvas.restore();
  },
  getStatusEffects(char: Chanhwi) {
    if (char.shinra) return [status(char, char.shinra.released ? '신라천정' : '척력 장벽',
      char.shinra.released ? char.skillDurationLeft : char.skillDurationLeft - LEGACY_SHINRA.release,
      char.shinra.released ? LEGACY_SHINRA.release : char.shinra.castDuration ?? LEGACY_SHINRA.cast,
      char.shinra.released ? 'effect' : 'buff')];
    const effects = [];
    if (char.phase === 'warn') effects.push(status(char, '압력 방출 예고', char.skillDurationLeft, C.warning));
    if (char.phase === 'exposed') effects.push(status(char, '방출 후 취약', char.skillDurationLeft, C.exposed, 'debuff'));
    if (char.pressure) effects.push(status(char, `압력 ${Math.floor(char.pressure)}/${C.cap}`));
    return effects;
  },
  // #endregion
};
