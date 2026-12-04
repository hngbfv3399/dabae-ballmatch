import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';
import { scaleSkillDistance, clock, CRUISE_SPEED, distance, percent, point, setHeading, status, type Point } from '../combatActions';
import { isEnemy } from '../targeting';
import { arc, arcs, aura, diamond, disc, polar, unitProgress, visualPhase } from '../combatVisuals';

// #region TYPES
type Chanhwi = CharacterState & {
  shinra?: { origin: Point; released: boolean; castDuration?: number };
  shinraVoiceUntil?: number;
  phase?: 'warn' | 'exposed';
  spent?: number;
};
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 70, attackPower: 25, defense: 0, criticalChance: 0, baseAttackRange: 45, radius: 35, speed: 1.6 },
  physics: { mass: 1.5, rebound: 0.85, recovery: 0.6, maxSpeedRatio: 2.6 },
  damageTakenPercent: { melee: 100, projectile: 100, precision: 100, impact: 100, area: 100, disruption: 100, attrition: 100 },
  chargeSeconds: 6, cast: 15, legacyCast: 15, release: 0.4, remainingDamage: 0.03,
  dialogue: [
    '타미오 칸지로',
    '이타미오 칸가에로',
    '이타미오 우케토레',
    '이타미오 시레',
    '이타미오 시라누 모노니 혼또노 헤이와와 와카란',
    '코코요리 세카이니 이타미오',
  ],
  releaseLine: '신라텐세',
  releaseCaptionSeconds: 1.25,
  legacyField: { minRadius: 112, maxRadius: 155, minPressure: 27, maxPressure: 100 },
  nearRange: 200, midRange: 400, nearHp: 0.03, midHp: 0.18, farHp: 0.38, stun: 1.8,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function release(char: Chanhwi, origin: Point, ctx: CharacterBehaviorContext) {
  const nearRange = scaleSkillDistance(char, C.nearRange);
  const midRange = scaleSkillDistance(char, C.midRange);
  for (const target of ctx.characters) {
    if (!isEnemy(char, target)) continue;
    const range = distance(origin, target);
    const hpRatio = range <= nearRange ? C.nearHp : range <= midRange ? C.midHp : C.farHp;
    const amount = Math.max(1, target.hp - Math.round(target.maxHp * hpRatio));
    ctx.dealHpDamage(char, target, amount, { kind: 'fixedHp', fromSkill: true, knockback: false, text: '신라천정' });
    if (!target.isDead) ctx.applyStun(char, target, C.stun);
  }
  ctx.createExplosion(origin.x, origin.y, '#dbc4ff', 32);
}

// #endregion

export const chanhwiConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'chanhwi',
  name: '찬휘',
  color: '#8a2be2',
  role: 'Nuker',
  ...C.stats,
  physics: C.physics,
  skillChargeRate: 100 / C.chargeSeconds,
  damageSources: [{ label: '신라천정', kind: 'fixedHp' }],
  damageTakenPercent: C.damageTakenPercent,
  skillName: '신라천정',
  detailedDescription: '시전한 위치에서 척력을 모아 전장 전체에 거리별 충격파를 방출한다.',
  passiveDescription: `척력 장벽 · 시전과 방출 중 피해를 ${percent(1 - C.remainingDamage)}% 줄인다. 1 이상 피해는 최소 1 받는다.`,
  skillDescription: `현재 위치에서 ${C.cast}초 시전하고 전장 전체의 적을 타격한다. 시전 지점에서 ${C.nearRange}px 이내·${C.midRange}px 이내·그 밖의 적은 최대 HP의 ${percent(C.nearHp)}%·${percent(C.midHp)}%·${percent(C.farHp)}%까지 줄어들며, 이미 낮으면 피해 1을 받는다. 생존한 적은 ${C.stun}초 기절한다.`,
  profile: {
    archetype: '폭발', secondary: '중량', trigger: 'gauge',
    movement: '발동한 위치에서 멈춰 척력 장벽을 펼치고 전장 전체에 방출',
    strength: '가까운 적이 많을수록 큰 체력 압박', weakness: `낮은 기본 체력과 ${C.cast}초의 시전 시간`,
  },
  // #endregion

  // #region SKILL_TRIGGER
  onSkillTrigger(char: Chanhwi) {
    char.shinra = { origin: point(char), released: false, castDuration: C.cast };
    char.skillDurationLeft = C.cast + C.release;
    char.vx = char.vy = 0;
  },
  // #endregion

  // #region UPDATE
  isPhysicsAnchored(char: Chanhwi) { return !!char.shinra; },
  canBasicAttack(char: Chanhwi) { return !char.shinra; },
  onUpdate(char: Chanhwi, dt, ctx) {
    const now = clock(ctx);
    if (char.shinraVoiceUntil !== undefined && now >= char.shinraVoiceUntil) char.shinraVoiceUntil = undefined;
    const cast = char.shinra;
    if (!cast) return;
    char.skillDurationLeft -= dt;
    if (!cast.released && char.skillDurationLeft <= C.release + 1e-9) {
      cast.released = true;
      char.shinraVoiceUntil = now + C.releaseCaptionSeconds;
      release(char, cast.origin, ctx);
    }
    if (char.skillDurationLeft > 1e-9) return;
    char.shinra = undefined;
    char.skillActive = false;
    if (!char.isStunned && !char.restrainedBy) setHeading(char, (ctx.random?.() ?? 0) * Math.PI * 2, CRUISE_SPEED * char.speed);
  },
  // #endregion

  // #region DAMAGE
  onTakeDamage(char: Chanhwi, attacker, damage) {
    if (char.shinra && attacker !== char) {
      const reduced = Math.round(damage * C.remainingDamage);
      return { finalDamage: damage >= 1 ? Math.max(1, reduced) : reduced, blocked: false };
    }
    return { finalDamage: damage, blocked: false };
  },
  // #endregion

  // #region DEATH
  onDeath(char: Chanhwi) { char.shinra = undefined; },
  // #endregion

  // #region RENDER
  onRenderBackground(char: Chanhwi, canvas, width, height, frame) {
    const midRange = scaleSkillDistance(char, C.midRange);
    const nearRange = scaleSkillDistance(char, C.nearRange);
    const cast = char.shinra;
    if (!cast) {
      // Earlier replay frames carry the pressure-cast state.
      if (char.phase === 'warn') {
        const old = C.legacyField;
        const fraction = unitProgress(((char.spent ?? 0) - old.minPressure) / (old.maxPressure - old.minPressure));
        arc(canvas, char, old.minRadius + (old.maxRadius - old.minRadius) * fraction, 0, Math.PI * 2, '#c997ff', 2, 0.62);
      }
      return;
    }
    const origin = cast.origin;
    const progress = unitProgress(cast.released ? 1 - char.skillDurationLeft / C.release
      : 1 - (char.skillDurationLeft - C.release) / (cast.castDuration ?? C.legacyCast));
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
    if (!cast) return;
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
    const castDuration = cast?.castDuration ?? C.legacyCast;
    const elapsed = castDuration + C.release - char.skillDurationLeft;
    const index = Math.min(C.dialogue.length - 1, Math.max(0, Math.floor(elapsed / castDuration * C.dialogue.length)));
    const caption = releasing ? C.releaseLine : C.dialogue[index];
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
    return char.shinra ? [status(char, char.shinra.released ? '신라천정' : '척력 장벽',
      char.shinra.released ? char.skillDurationLeft : char.skillDurationLeft - C.release,
      char.shinra.released ? C.release : char.shinra.castDuration ?? C.legacyCast,
      char.shinra.released ? 'effect' : 'buff')] : [];
  },
  // #endregion
};
