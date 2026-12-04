import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig, SkillObservation } from '../character.interface';
import { advanceShot, aim, clock, CRUISE_SPEED, degrees, direction, distance, findSkillEnemy, isInterrupted, percent, point, ring,
  scaleSkillDistance, setHeading, shoot, skillHit, status, type Point, type Shot } from '../combatActions';
import { arc, disc, path, polar, unitProgress, visualPhase } from '../combatVisuals';
import { isEnemy } from '../targeting';
import { getBasicAttackStats, rollBasicAttack } from '../../maingame/battleItems';

// #region TYPES
type Grasp = { target: CharacterState; vx: number; vy: number; startedAt: number };
type Casting = { phase: 'casting'; until: number; origin?: Point; grasp?: Grasp };
type DomainTarget = { nextAt: number; hits: number; spent: number };
type Domain = Point & {
  phase: 'active'; startedAt: number; radius: number; pulses: number; pulseLimit?: number;
  remaining: number; received: number; targets: Partial<Record<string, DomainTarget>>; grasp?: Grasp;
  spent?: Record<string, number>;
};
type Technique = Casting | Domain | { phase: 'burnout'; until: number };
type SlashShot = Shot & { critical: boolean };
type SlashFlash = Point & { until: number };
type Collapse = Point & { radius: number; until: number; broken: boolean };
type LegacyCrosscut = Point & { heading: number; fired: number; nextAt: number; lastAt?: number };
type Seun = CharacterState & {
  technique?: Technique; cleaveReadyAt?: number; approachReadyAt?: number; readyShotDelay?: number; slashShots?: SlashShot[];
  slashFlashes?: SlashFlash[]; collapse?: Collapse;
  crosscut?: LegacyCrosscut;
};
type CloseReason = Extract<SkillObservation, { stage: 'closed' }>['reason'];
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 95.4, attackPower: 12, defense: 0, criticalChance: 0, criticalMultiplier: 1.5, baseAttackRange: 160, radius: 35, speed: 1.32 },
  physics: { mass: 1.08, rebound: 0.96, recovery: 0.95, maxSpeedRatio: 3.1 },
  damageTakenPercent: { melee: 95, projectile: 105, precision: 110, impact: 100, area: 95, disruption: 110, attrition: 100 },
  chargeRate: 10,
  slash: { name: '해(解)', attackScale: 1, reach: 200, speed: 800, radius: 5, maxRangeScale: 1.08 },
  cleave: { name: '팔(捌)', attackScale: 0.65, cooldown: 3, hpBase: 130, perHp: 0.04, maxBonus: 2 },
  cast: { time: 0.6, speed: 0.4, approachRange: 220, approachTurn: degrees(55), approachInterval: 1.5, readyAttackDelay: 6 },
  domain: { radius: 235, duration: 4.5, maxPulses: 6, damage: 3, hpBase: 130, perHp: 0.025,
    maxBonus: 1, budget: 90, breakDamage: 22 },
  burnout: 2, epsilon: 1e-9,
  visual: { hitTime: 0.16, maxFlashes: 20, slashTrails: 7, collapseTime: 0.42, graspPadding: 5 },
  legacy: { radius: 185, domainRadius: 220, domainMaxPulses: 10, halfAngle: degrees(35), waveCount: 4, flashTime: 0.18 },
} as const;
const C = SKILL_CONSTANTS;
const DOMAIN_INTERVAL = C.domain.duration / C.domain.maxPulses;
const DOMAIN_TARGET_BUDGET = C.domain.maxPulses * (C.domain.damage + C.domain.maxBonus);
// #endregion

// #region HELPERS
function adaptiveDamage(target: CharacterState, hpBase: number, perHp: number, limit: number) {
  return Math.min(limit, Math.max(0, (target.maxHp - hpBase) * perHp));
}

function slashRangeFactor(char: CharacterState) {
  return Math.min(1, C.slash.maxRangeScale / (char.combatScale ?? 1));
}

function canUseSlash(char: Seun) {
  return !char.technique && (char.skillGauge < 100 || char.readyShotDelay === 0);
}

function flashHit(char: Seun, target: CharacterState, ctx: CharacterBehaviorContext) {
  if (!ctx.captureVisuals) return;
  const flashes = char.slashFlashes ??= [];
  if (flashes.length >= C.visual.maxFlashes) flashes.shift();
  flashes.push({ x: target.x, y: target.y - (target.airborneHeight ?? 0), until: clock(ctx) + C.visual.hitTime });
}

function releaseGrasp(char: Seun, technique: Technique | undefined, ctx: CharacterBehaviorContext) {
  if (!technique || technique.phase === 'burnout' || !technique.grasp) return;
  const { target, vx, vy, startedAt } = technique.grasp;
  technique.grasp = undefined;
  char.totalCcDuration = (char.totalCcDuration ?? 0) + Math.max(0, clock(ctx) - startedAt);
  if (target.stunHeldBy !== char) return;
  target.stunHeldBy = undefined;
  target.isStunned = target.stunTimeLeft > 0;
  if (target.isDead || target.isStunned || target.restrainedBy) return;
  if (vx || vy) Object.assign(target, { vx, vy });
  else setHeading(target, direction(char, target), CRUISE_SPEED * target.speed);
}

function burnout(char: Seun, ctx: CharacterBehaviorContext, reason: Exclude<CloseReason, 'death' | 'battle-end'> | 'control') {
  const previous = char.technique;
  releaseGrasp(char, previous, ctx);
  const now = clock(ctx);
  char.technique = { phase: 'burnout', until: now + C.burnout };
  if (previous?.phase === 'active') {
    if (ctx.captureVisuals) char.collapse = { ...point(previous), radius: previous.radius,
      until: now + C.visual.collapseTime, broken: reason === 'damage' };
    if (reason !== 'control') ctx.observeSkill?.(char, { stage: 'closed', reason });
  } else if (reason === 'control') {
    ctx.observeSkill?.(char, { stage: 'interrupted', reason });
  }
}

function clearTechnique(char: Seun, ctx: CharacterBehaviorContext, reason: 'death' | 'battle-end') {
  const previous = char.technique;
  releaseGrasp(char, previous, ctx);
  char.technique = char.slashShots = char.slashFlashes = char.collapse = undefined;
  char.cleaveReadyAt = char.approachReadyAt = char.readyShotDelay = undefined;
  char.skillActive = false;
  if (previous?.phase === 'active') ctx.observeSkill?.(char, { stage: 'closed', reason });
  if (previous?.phase === 'casting') ctx.observeSkill?.(char, { stage: 'interrupted', reason });
}

function strikeDomain(char: Seun, field: Domain, ctx: CharacterBehaviorContext, now: number, pulse: boolean) {
  const requests: { target: CharacterState; amount: number; ticks: DomainTarget }[] = [];
  let wanted = 0;
  let enemies = 0;
  for (const target of ctx.characters) {
    if (!isEnemy(char, target)) continue;
    enemies++;
    if (distance(field, target) > field.radius) {
      if (field.targets[target.id]?.hits === 0) delete field.targets[target.id];
      continue;
    }
    if (target.isImmune) continue;
    const ticks = field.targets[target.id] ??= { nextAt: now, hits: 0, spent: 0 };
    if (ticks.hits >= C.domain.maxPulses || now + C.epsilon < ticks.nextAt) continue;
    const base = C.domain.damage + adaptiveDamage(target, C.domain.hpBase, C.domain.perHp, C.domain.maxBonus);
    const amount = Math.min(DOMAIN_TARGET_BUDGET - ticks.spent, base);
    if (amount <= C.epsilon) continue;
    requests.push({ target, amount, ticks });
    wanted += amount;
  }

  const share = wanted > field.remaining ? field.remaining / wanted : 1;
  const before = field.remaining;
  let allocated = 0;
  for (const { target, amount: request, ticks } of requests) {
    if (char.technique !== field || char.isDead || ctx.isGameOver) break;
    if (target.isDead) continue;
    const amount = Math.min(field.remaining, request * share);
    if (amount <= C.epsilon) continue;
    ticks.spent += amount;
    ticks.hits++;
    ticks.nextAt = now + DOMAIN_INTERVAL;
    field.remaining = Math.max(0, field.remaining - amount);
    allocated++;
    if (skillHit(ctx, char, target, amount, 'attrition') > 0 && !char.isDead) flashHit(char, target, ctx);
  }
  if (pulse || allocated) ctx.observeSkill?.(char, { stage: pulse ? 'pulse' : 'strike', enemies, allocated, rawDamage: before - field.remaining });
}

function drawGate(canvas: CanvasRenderingContext2D, origin: Point, radius: number, opacity = 1) {
  const unit = radius * 0.14;
  canvas.save();
  canvas.translate(origin.x, origin.y);
  canvas.scale(unit, unit);
  canvas.globalAlpha *= opacity;
  canvas.fillStyle = '#42121f';
  canvas.strokeStyle = '#f56d81';
  canvas.lineWidth = 0.045;
  canvas.lineJoin = 'round';
  canvas.beginPath();
  canvas.moveTo(-1, -0.25);
  canvas.lineTo(-0.52, -0.67);
  canvas.lineTo(0.52, -0.67);
  canvas.lineTo(1, -0.25);
  canvas.lineTo(0.71, -0.2);
  canvas.lineTo(0.56, 0.61);
  canvas.lineTo(0.17, 0.61);
  canvas.lineTo(0.17, 0.02);
  canvas.lineTo(-0.17, 0.02);
  canvas.lineTo(-0.17, 0.61);
  canvas.lineTo(-0.56, 0.61);
  canvas.lineTo(-0.71, -0.2);
  canvas.closePath();
  canvas.fill();
  canvas.stroke();
  path(canvas, [{ x: -0.48, y: -0.37 }, { x: 0.48, y: -0.37 }], '#ffb2ae', 0.05, 0.75);
  canvas.restore();
}

function drawLegacyCrosscut(char: Seun, field: LegacyCrosscut, canvas: CanvasRenderingContext2D, time: number) {
  const radius = scaleSkillDistance(char, C.legacy.radius);
  ring(canvas, field, radius, '#c14659');
  const sectors = (wave: number, color: string, opacity: number) => {
    const heading = field.heading + wave % 2 * Math.PI / 2;
    for (const axis of [heading, heading + Math.PI]) {
      const start = axis - C.legacy.halfAngle;
      const end = axis + C.legacy.halfAngle;
      canvas.save();
      canvas.globalAlpha *= opacity * 0.15;
      canvas.fillStyle = color;
      canvas.beginPath();
      canvas.moveTo(field.x, field.y);
      canvas.arc(field.x, field.y, radius, start, end);
      canvas.closePath();
      canvas.fill();
      canvas.restore();
      arc(canvas, field, radius, start, end - start, color, 2, opacity);
    }
  };
  if (field.fired < C.legacy.waveCount) sectors(field.fired, '#ff526a', 0.8);
  if (field.lastAt !== undefined && time - field.lastAt < C.legacy.flashTime) {
    sectors(field.fired - 1, '#fff0eb', unitProgress(1 - (time - field.lastAt) / C.legacy.flashTime));
  }
}
// #endregion

export const seunConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'seun',
  name: '세운',
  alias: '저주의 왕',
  color: '#ad364c',
  role: 'Nuker',
  ...C.stats,
  physics: C.physics,
  skillChargeRate: C.chargeRate,
  damageSources: [
    { label: C.slash.name, kind: 'projectile' },
    { label: C.cleave.name, kind: 'melee' },
    { label: '복마어주자', kind: 'attrition' },
  ],
  damageTakenPercent: C.damageTakenPercent,
  skillName: '영역전개 · 복마어주자',
  detailedDescription: '직선 참격과 접촉 참격을 섞어 싸우고, 열린 영역 안의 적을 지속적으로 벤다.',
  passiveDescription: `${C.slash.name}는 평타를 공격력 × ${C.slash.attackScale}의 직선 참격으로 바꾼다. 사거리 ${C.stats.baseAttackRange}px, 최대 비행 ${C.slash.reach}px, 속도 ${C.slash.speed}px/s, 판정 반경 ${C.slash.radius}px. 확장 전장의 사거리와 비행 거리는 최대 ${C.slash.maxRangeScale}배다. ${C.cleave.name}은 적과 실제 몸통 충격이 생기면 ${C.cleave.cooldown}초마다 공격력의 ${percent(C.cleave.attackScale)}%와 적 최대 HP(${C.cleave.hpBase} 초과분)의 ${percent(C.cleave.perHp)}%를 근접 피해로 준다. 추가분은 최대 ${C.cleave.maxBonus}다.`,
  skillDescription: `게이지가 가득 차면 가까운 적 쪽으로 방향을 틀고, 접촉을 기다리는 처음 ${C.cast.readyAttackDelay}초 동안 해를 쉰다. 적과 몸통이 부딪히면 발동해 접촉한 적 한 명을 영역 종료까지 최대 ${C.cast.time + C.domain.duration}초 기절시킨다. 제어 면역인 적은 기절 대상에서 제외된다. ${C.cast.time}초 준비 후 충돌 지점에 반경 ${C.domain.radius}px의 영역을 ${C.domain.duration}초간 펼친다. 새로 들어온 적은 즉시 참격에 맞고, 같은 적은 ${DOMAIN_INTERVAL}초 간격으로 최대 ${C.domain.maxPulses}회 맞는다. 기절한 적을 포함해 회당 기본 지속 피해 ${C.domain.damage}~${C.domain.damage + C.domain.maxBonus}를 적용한다. 대상당 ${DOMAIN_TARGET_BUDGET}, 전체 ${C.domain.budget}의 기본 피해 예산을 사용한다. 기절·구속은 준비를 끊으며, 활성 중 적에게 실제 HP 피해 ${C.domain.breakDamage}를 받으면 붕괴한다. 준비부터 종료·취소 후 ${C.burnout}초간의 술식 소진까지 공격과 게이지 충전이 멈춘다.`,
  profile: {
    archetype: '영역', secondary: '지속', trigger: 'gauge-contact',
    movement: '시전 중 감속하며 영역이 열린 뒤에는 자유롭게 움직인다.',
    strength: '충돌을 허용하거나 영역에 오래 남는 적',
    weakness: '접촉을 피하는 원거리 적, 시전 중 제어, 영역의 피해 누적 붕괴와 술식 소진',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill: () => false,
  onSkillTrigger(char: Seun, ctx, target) {
    const casting: Casting = { phase: 'casting', until: clock(ctx) + C.cast.time };
    char.technique = casting;
    char.approachReadyAt = char.readyShotDelay = undefined;
    if (!target) return;
    casting.origin = point(char);
    const grasp = { target, vx: target.vx, vy: target.vy, startedAt: clock(ctx) };
    if (ctx.applyStun(char, target, C.cast.time + C.domain.duration, false, 'held')) casting.grasp = grasp;
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Seun, dt, ctx) {
    const now = clock(ctx);
    if (char.slashFlashes) char.slashFlashes = char.slashFlashes.filter((flash) => flash.until > now);
    if (char.collapse && char.collapse.until <= now) char.collapse = undefined;
    if (char.slashShots?.length) {
      const remaining: SlashShot[] = [];
      for (const shot of char.slashShots) {
        const { target, ended } = advanceShot(char, shot, dt, ctx);
        if (target && !target.isImmune) {
          const damage = ctx.dealHpDamage(char, target, shot.damage, { kind: 'projectile', text: C.slash.name, critical: shot.critical });
          if (damage > 0 && !char.isDead) flashHit(char, target, ctx);
        }
        if (char.isDead || ctx.isGameOver) return;
        if (!ended) remaining.push(shot);
      }
      char.slashShots = remaining;
    }

    const technique = char.technique;
    if (!technique) {
      if (char.skillGauge < 100) {
        char.readyShotDelay = undefined;
        return;
      }
      const delay = (char.readyShotDelay ?? C.cast.readyAttackDelay) - dt;
      char.readyShotDelay = delay > C.epsilon ? delay : 0;
      if (!char.isTyping && !char.airborneHeight && !char.knockbackInertiaLeft && !isInterrupted(char) &&
          now + C.epsilon >= (char.approachReadyAt ?? 0)) {
        const target = findSkillEnemy(char, ctx, C.cast.approachRange);
        if (target) {
          aim(char, target, C.cast.approachTurn);
          char.approachReadyAt = now + C.cast.approachInterval;
        }
      }
      return;
    }
    const target = technique.phase === 'burnout' ? undefined : technique.grasp?.target;
    if (target && (target.isDead || target.stunHeldBy !== char || !ctx.characters.includes(target))) releaseGrasp(char, technique, ctx);
    if (technique.phase === 'casting') {
      if (char.isStunned || char.restrainedBy) {
        burnout(char, ctx, 'control');
      } else if (now + C.epsilon >= technique.until) {
        const field: Domain = { phase: 'active', ...(technique.origin ?? point(char)), startedAt: now,
          radius: scaleSkillDistance(char, C.domain.radius), pulses: 0, pulseLimit: C.domain.maxPulses, remaining: C.domain.budget, received: 0,
          targets: Object.create(null), grasp: technique.grasp };
        for (const enemy of ctx.characters) {
          if (isEnemy(char, enemy) && distance(field, enemy) <= field.radius) {
            field.targets[enemy.id] = { nextAt: now + DOMAIN_INTERVAL, hits: 0, spent: 0 };
          }
        }
        char.technique = field;
        ctx.observeSkill?.(char, { stage: 'opened' });
      }
      return;
    }
    if (technique.phase === 'burnout') {
      if (now + C.epsilon >= technique.until) {
        char.technique = undefined;
        char.skillActive = false;
      }
      return;
    }
  },
  onAfterPhysics(char: Seun, ctx) {
    const field = char.technique;
    if (field?.phase !== 'active') return;
    const now = clock(ctx);
    const pulse = now + C.epsilon >= field.startedAt + (field.pulses + 1) * DOMAIN_INTERVAL;
    if (pulse) field.pulses++;
    strikeDomain(char, field, ctx, now, pulse);
    if (char.technique !== field || char.isDead) return;
    if (field.remaining <= C.epsilon) burnout(char, ctx, 'budget');
    else if (now + C.epsilon >= field.startedAt + C.domain.duration) {
      burnout(char, ctx, 'completed');
    }
  },
  getMovementMultiplier(char: Seun, target) { return char === target && char.technique?.phase === 'casting' ? C.cast.speed : 1; },
  onCrowdControlApplied(char: Seun, type, ctx) {
    if ((type === 'stun' || type === 'restraint') && char.technique?.phase === 'casting') {
      burnout(char, ctx, 'control');
    }
  },
  // #endregion

  // #region BASIC_ATTACK
  canBasicAttack: canUseSlash,
  getBasicAttackRange(char: Seun) { return C.stats.baseAttackRange * slashRangeFactor(char); },
  replaceBasicAttack(char: Seun, target, ctx) {
    if (!canUseSlash(char)) return;
    const { damage, critical } = rollBasicAttack(getBasicAttackStats(char), ctx.random);
    (char.slashShots ??= []).push({ ...shoot(char, direction(char, target), C.slash.speed, C.slash.reach * slashRangeFactor(char), C.slash.radius,
      damage * C.slash.attackScale), critical });
  },
  // #endregion

  // #region COLLISION
  onBodyImpact(char: Seun, target, impact, ctx) {
    const now = clock(ctx);
    if (char.technique || char.isDead || ctx.isGameOver || !isEnemy(char, target) ||
        impact.closingSpeed <= 0 || impact.impulse <= 0) return;
    if (char.skillGauge >= 100 && !char.skillActive && !char.isTyping && !isInterrupted(char) &&
        !target.airborneHeight && !target.isCcImmune && !target.restrainedBy && !target.stunHeldBy) {
      ctx.triggerSkill(char, target);
      return;
    }
    if (target.isImmune || now + C.epsilon < (char.cleaveReadyAt ?? 0)) return;
    char.cleaveReadyAt = now + C.cleave.cooldown;
    const amount = getBasicAttackStats(char).attackPower * C.cleave.attackScale +
      adaptiveDamage(target, C.cleave.hpBase, C.cleave.perHp, C.cleave.maxBonus);
    if (ctx.dealHpDamage(char, target, amount, { kind: 'melee', text: C.cleave.name, knockback: false }) > 0 && !char.isDead) {
      flashHit(char, target, ctx);
    }
  },
  // #endregion

  // #region DAMAGE
  onHealthDamage(char: Seun, ctx, attacker, damage) {
    const technique = char.technique;
    if (technique?.phase !== 'active' || !isEnemy(attacker, char)) return;
    technique.received += damage;
    if (technique.received >= C.domain.breakDamage) burnout(char, ctx, 'damage');
  },
  // #endregion

  // #region DEATH
  onDeath(char: Seun, _killer, ctx) { clearTechnique(char, ctx, 'death'); },
  onBattleEnd(char: Seun, ctx) { clearTechnique(char, ctx, 'battle-end'); },
  // #endregion

  // #region RENDER
  onRenderBackground(char: Seun, canvas, _width, _height, frame) {
    if (char.crosscut) drawLegacyCrosscut(char, char.crosscut, canvas, frame.time);
    const technique = char.technique;
    const target = technique?.phase === 'burnout' ? undefined : technique?.grasp?.target;
    if (target && (target.stunHeldBy === char || target.restrainedBy === char)) ring(canvas, target, target.radius + C.visual.graspPadding, '#ffd381');
    if (technique?.phase === 'casting') {
      const radius = scaleSkillDistance(char, technique.origin ? C.domain.radius : C.legacy.domainRadius);
      const origin = technique.origin ?? char;
      ring(canvas, origin, radius, '#fc516d', true);
      for (let i = 0; i < C.visual.slashTrails; i++) {
        const angle = i * Math.PI * 2 / C.visual.slashTrails;
        const phase = frame.reducedMotion ? 0.55 : ((frame.time * 2 + i * 0.17) % 1);
        disc(canvas, polar(origin, angle, radius * (0.86 - phase * 0.55)), 2.2, '#ff91a0', 0.78);
      }
    }
    if (technique?.phase === 'active') {
      const { radius } = technique;
      disc(canvas, technique, radius, '#7b243c', 0.12);
      ring(canvas, technique, radius, '#ec5f77');
      drawGate(canvas, technique, radius);

      const interval = C.domain.duration / (technique.pulseLimit ?? C.legacy.domainMaxPulses);
      const age = frame.time - (technique.startedAt + technique.pulses * interval);
      if (technique.pulses > 0 && age < C.visual.hitTime) {
        const progress = unitProgress(age / C.visual.hitTime);
        arc(canvas, technique, radius * (frame.reducedMotion ? 0.96 : 0.82 + progress * 0.14),
          0, Math.PI * 2, '#f8496c', 2, 0.65 * (1 - progress));
        if (!frame.reducedMotion) {
          for (let i = 0; i < C.visual.slashTrails; i++) {
            const angle = i * Math.PI * 2 / C.visual.slashTrails + technique.pulses * 0.71;
            const start = polar(technique, angle, radius * 0.31);
            const end = polar(technique, angle + 0.35, radius * 0.88);
            path(canvas, [start, end], i % 2 ? '#ff8291' : '#fff2ec', 1.7, 0.76 * (1 - progress));
          }
        }
      }
    }
    if (char.collapse) {
      const { radius, until, broken } = char.collapse;
      const remaining = unitProgress((until - frame.time) / C.visual.collapseTime);
      if (remaining > 0) {
        const tint = broken ? '#ff5563' : '#bd8191';
        for (let i = 0; i < C.visual.slashTrails; i++) {
          const angle = i * Math.PI * 2 / C.visual.slashTrails;
          arc(canvas, char.collapse, radius, angle, 0.66, tint, broken ? 3 : 1.7, remaining);
          if (!frame.reducedMotion) {
            disc(canvas, polar(char.collapse, angle + 0.16, radius * (0.12 + (1 - remaining) * 0.52)),
              3.2 * remaining, tint, remaining);
          }
        }
        drawGate(canvas, char.collapse, radius, remaining * 0.68);
      }
    }
    for (const shot of char.slashShots ?? []) {
      const heading = Math.atan2(shot.vy, shot.vx);
      const tail = polar(shot, heading + Math.PI, scaleSkillDistance(char, 24));
      if (!frame.reducedMotion) path(canvas, [tail, shot], '#e64f6c', shot.radius, 0.42);
      path(canvas, [tail, shot], '#fff0ed', Math.max(1, shot.radius * 0.35));
      disc(canvas, shot, shot.radius * 0.45, '#fff5ef');
    }
    for (const flash of char.slashFlashes ?? []) {
      const remaining = unitProgress((flash.until - frame.time) / C.visual.hitTime);
      if (remaining <= 0) continue;
      const length = scaleSkillDistance(char, 13);
      for (const angle of [Math.PI / 4, -Math.PI / 4]) {
        path(canvas, [polar(flash, angle + Math.PI, length), polar(flash, angle, length)], '#fff0ec', 2.1, remaining);
      }
    }
  },
  onRenderExtra(char: Seun, canvas, radius, frame) {
    const phase = char.technique?.phase;
    const edge = phase === 'burnout' ? '#99939e' : char.skillGauge >= 100 ? '#ffd381' : '#ff7288';
    const offset = visualPhase(frame, 1.2);
    for (const angle of [-Math.PI / 2, Math.PI / 2]) {
      arc(canvas, char, radius + 3, angle - 0.48, 0.96, edge, phase === 'active' ? 3 : 1.7, 0.85);
      for (const side of [-1, 1]) {
        const crest = polar(char, angle + side * 0.28, radius * 0.83);
        path(canvas, [polar(crest, angle, radius * 0.09), crest, polar(crest, angle + side * 1.25, radius * 0.16)], edge, 1.65, 0.85);
      }
    }
    if (phase === 'active' || char.skillGauge >= 100) {
      arc(canvas, char, radius + 7, offset, Math.PI / 2, edge, 1.25, 0.67);
    }
  },
  onRenderOverlay(char: Seun, canvas, width, height) {
    if (char.technique?.phase !== 'casting') return;
    canvas.save();
    canvas.fillStyle = 'rgba(26, 4, 15, 0.20)';
    canvas.fillRect(0, 0, width, height);
    canvas.textAlign = 'center';
    canvas.textBaseline = 'middle';
    canvas.font = `750 ${Math.min(24, width / 27)}px "Noto Sans KR", sans-serif`;
    canvas.lineWidth = 4;
    canvas.strokeStyle = '#240914';
    canvas.fillStyle = '#ffe0df';
    canvas.strokeText(char.skillName, width / 2, height * 0.14);
    canvas.fillText(char.skillName, width / 2, height * 0.14);
    canvas.restore();
  },
  getStatusEffects(char: Seun, time = 0) {
    const technique = char.technique;
    if (technique?.phase === 'casting') return [status(char, '영역전개 준비', technique.until - time, C.cast.time)];
    if (technique?.phase === 'active') return [status(char, `복마어주자 · ${technique.pulses}/${technique.pulseLimit ?? C.legacy.domainMaxPulses}`,
      technique.startedAt + C.domain.duration - time, C.domain.duration)];
    if (technique?.phase === 'burnout') return [status(char, '술식 소진', technique.until - time, C.burnout, 'debuff')];
    if (char.crosscut) return [status(char, `교차 참격 · ${char.crosscut.fired}/${C.legacy.waveCount}`,
      char.crosscut.nextAt - time)];
    if (char.skillGauge >= 100 && char.readyShotDelay !== undefined) return [status(char, '영역전개 · 접촉 대기', 0, 0, 'buff')];
    return [];
  },
  getStatusEffectsOnTarget(char: Seun, target, time) {
    const field = char.technique;
    if (field?.phase !== 'burnout' && field?.grasp?.target === target && target.stunHeldBy === char) {
      const remaining = (field.phase === 'casting' ? field.until : field.startedAt) + C.domain.duration - time;
      return [status(char, '복마어주자 · 기절', remaining, C.cast.time + C.domain.duration, 'debuff')];
    }
    if (field?.phase !== 'burnout' && field?.grasp?.target === target && target.restrainedBy === char) {
      const interval = C.domain.duration / C.legacy.domainMaxPulses;
      const remaining = (field.phase === 'casting' ? field.until : field.startedAt) + interval - time;
      return [status(char, '복마어주자 · 첫 참격 구속', remaining, C.cast.time + interval, 'debuff')];
    }
    if (field?.phase !== 'active' || target.isImmune || distance(field, target) > field.radius) return [];
    const ticks = field.targets?.[target.id];
    const limit = field.pulseLimit ?? C.legacy.domainMaxPulses;
    const budget = limit * (C.domain.damage + C.domain.maxBonus);
    if ((ticks?.hits ?? 0) >= limit || (ticks?.spent ?? field.spent?.[target.id] ?? 0) >= budget - C.epsilon) return [];
    return [status(char, '복마어주자 · 영역 내부', field.startedAt + C.domain.duration - time, C.domain.duration, 'debuff')];
  },
  // #endregion
};
