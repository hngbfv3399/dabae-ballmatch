import { isEnemy, nearestEnemy } from '../targeting';
import type { DamageSource } from '../damageMatchups';
import type { PlayableCharacterConfig, CharacterState, CharacterBehaviorContext } from '../character.interface';

// ═══════════════════════════════════════════
// #region TYPES
// ═══════════════════════════════════════════
interface SwapPortalEffect {
  x: number;
  y: number;
  life: number; // 1.0 -> 0.0
}

interface JujuState extends CharacterState {
  swapPortals?: SwapPortalEffect[];
  hasEmergencySwapped?: boolean;
  blackHoleX?: number;
  blackHoleY?: number;
}
// #endregion TYPES

// ═══════════════════════════════════════════
// #region CONSTANTS
// ═══════════════════════════════════════════
const DAMAGE_SOURCES = {
  collapse: { label: '블랙홀 붕괴', kind: 'area' },
} as const satisfies Record<string, DamageSource>;

const SKILL_CONSTANTS = {
  MAX_HP: 157,
  BASE_SPEED: 1.28,
  BASE_ATTACK_POWER: 15,
  BASE_ATTACK_RANGE: 45,
  CHARGE_PER_SECOND: 16.0,
  PHYSICS: { mass: 1.04, rebound: 0.93, recovery: 0.89, maxSpeedRatio: 3.0 },
  BODY_RADIUS: 35,
  DAMAGE_TAKEN_PERCENT: { melee: 105, projectile: 100, precision: 110, impact: 95, area: 90, disruption: 90, attrition: 110 },
  BLACK_HOLE_DURATION: 2.25,
  COLLAPSE_RADIUS: 167,
  CORE_SLOW_RADIUS: 55,
  CORE_MOVEMENT_MULTIPLIER: 0.5,
  AIM_OFFSET: 115,
  CORE_STUN: 0.45,
  ACTIVE_DAMAGE_FACTOR: 0.74,
  SPIN_FRACTION: 0.38,
  BLACK_HOLE_RADIUS: 217,
  BLACK_HOLE_PULL_SPEED: 23,
  BLACK_HOLE_COLLAPSE_DAMAGE: 31,
  BLACK_HOLE_KNOCKBACK_SPEED: 10,
  EMERGENCY_HP_RATIO: 0.10,
  EMERGENCY_IMMUNITY_DURATION: 0.3,
  EMERGENCY_SAFE_MARGIN: 72,
} as const;
// #endregion CONSTANTS

// ═══════════════════════════════════════════
// #region HELPERS
// ═══════════════════════════════════════════
function findSafestEscapePoint(target: CharacterState, enemies: CharacterState[], ctx: CharacterBehaviorContext) {
  const margin = Math.max(target.radius + SKILL_CONSTANTS.EMERGENCY_SAFE_MARGIN, SKILL_CONSTANTS.EMERGENCY_SAFE_MARGIN);
  const candidates = [
    { x: margin, y: margin },
    { x: ctx.arenaWidth - margin, y: margin },
    { x: margin, y: ctx.arenaHeight - margin },
    { x: ctx.arenaWidth - margin, y: ctx.arenaHeight - margin },
  ];

  return candidates.reduce((safest, candidate) => {
    const candidateDistance = Math.min(...enemies.map((enemy) => Math.hypot(candidate.x - enemy.x, candidate.y - enemy.y)));
    const safestDistance = Math.min(...enemies.map((enemy) => Math.hypot(safest.x - enemy.x, safest.y - enemy.y)));
    return candidateDistance > safestDistance ? candidate : safest;
  });
}
// #endregion HELPERS

// ═══════════════════════════════════════════
// #region CONFIG — character stats & metadata
// ═══════════════════════════════════════════
export const jujuConfig: PlayableCharacterConfig = {
  id: 'juju',
  profile: {
    archetype: '영역', secondary: '반격', trigger: 'gauge',
    movement: '나선 흡입 뒤 중심부에서 이동 감속',
    strength: '중심부에 도달한 적이 붕괴 범위를 벗어나기 어려움',
    weakness: '특이점 외곽 또는 감면 중 원거리 압박',
  },
  physics: SKILL_CONSTANTS.PHYSICS,
  radius: SKILL_CONSTANTS.BODY_RADIUS,
  damageSources: Object.values(DAMAGE_SOURCES),
  damageTakenPercent: SKILL_CONSTANTS.DAMAGE_TAKEN_PERCENT,
  name: '주주',
  maxHp: SKILL_CONSTANTS.MAX_HP,
  speed: SKILL_CONSTANTS.BASE_SPEED,
  attackPower: SKILL_CONSTANTS.BASE_ATTACK_POWER,
  baseAttackRange: SKILL_CONSTANTS.BASE_ATTACK_RANGE,
  skillName: '나선 특이점',
  skillDescription: `적 방향에 ${SKILL_CONSTANTS.BLACK_HOLE_DURATION}초 동안 반경 ${SKILL_CONSTANTS.BLACK_HOLE_RADIUS}px의 특이점을 만듭니다. 적을 나선으로 끌어당기고 중심 ${SKILL_CONSTANTS.CORE_SLOW_RADIUS}px 안에 들어온 적의 이동속도를 ${Math.round((1 - SKILL_CONSTANTS.CORE_MOVEMENT_MULTIPLIER) * 100)}% 낮춥니다. 붕괴 순간 반경 ${SKILL_CONSTANTS.COLLAPSE_RADIUS}px 안에 ${SKILL_CONSTANTS.BLACK_HOLE_COLLAPSE_DAMAGE} 피해와 짧은 기절을 줍니다. 활성 중 피해가 26% 감소하고, 빈사 시 한 번 안전 지점으로 이탈합니다.`,
  color: '#00bfff', // 홀로그램 하늘색
  skillChargeRate: SKILL_CONSTANTS.CHARGE_PER_SECOND,
  tier: 'S',
  role: 'Disabler',
  detailedDescription: '주주는 적을 나선으로 끌어들입니다. 중심부에서 이동이 느려지며, 중심부를 벗어나거나 특이점이 붕괴하면 감속이 풀립니다.',
// #endregion CONFIG

  // ═══════════════════════════════════════════
  // #region SKILL_TRIGGER — spawn the black hole
  // ═══════════════════════════════════════════
  onSkillTrigger(char: CharacterState, ctx) {
    char.skillActive = true;
    char.skillDurationLeft = SKILL_CONSTANTS.BLACK_HOLE_DURATION;

    const js = char as JujuState;
    const target = nearestEnemy(char, ctx.characters);
    const dx = (target?.x ?? char.x) - char.x;
    const dy = (target?.y ?? char.y) - char.y;
    const rate = Math.min(1, SKILL_CONSTANTS.AIM_OFFSET / (Math.hypot(dx, dy) || 1));
    js.blackHoleX = char.x + dx * rate;
    js.blackHoleY = char.y + dy * rate;
    
    ctx.addFloatingText(char.x, char.y - char.radius, '나선 특이점', char.color);
    ctx.createExplosion(char.x, char.y, '#00bfff', 15);
  },
  // #endregion SKILL_TRIGGER

  // ═══════════════════════════════════════════
  // #region UPDATE — suction, core slow, and collapse
  // ═══════════════════════════════════════════
  onUpdate(char: CharacterState, dt: number, ctx) {
    const js = char as JujuState;
    if (js.swapPortals === undefined) js.swapPortals = [];

    // 1. Decay portal effects
    js.swapPortals.forEach((p) => {
      p.life -= dt * 1.8;
    });
    js.swapPortals = js.swapPortals.filter((p) => p.life > 0);

    // 2. Active: suction and collapse of black hole
    if (js.skillActive) {
      js.skillDurationLeft -= dt;

      if (js.blackHoleX !== undefined && js.blackHoleY !== undefined) {
        const bX = js.blackHoleX;
        const bY = js.blackHoleY;

        for (const enemy of ctx.characters) {
          if (!isEnemy(char, enemy) || enemy.airborneHeight || enemy.restrainedBy) continue;
          const dx = bX - enemy.x;
          const dy = bY - enemy.y;
          const distance = Math.hypot(dx, dy);
          if (distance <= 0 || distance > SKILL_CONSTANTS.BLACK_HOLE_RADIUS) continue;
          const pull = SKILL_CONSTANTS.BLACK_HOLE_PULL_SPEED * dt * (1 - distance / SKILL_CONSTANTS.BLACK_HOLE_RADIUS);
          enemy.vx += (dx - dy * SKILL_CONSTANTS.SPIN_FRACTION) / distance * pull;
          enemy.vy += (dy + dx * SKILL_CONSTANTS.SPIN_FRACTION) / distance * pull;
        }

        // Suction particle trail effects
        if (Math.random() < 0.7) {
          const randAngle = Math.random() * Math.PI * 2;
          const startDist = 120 + Math.random() * 120;
          const px = bX + Math.cos(randAngle) * startDist;
          const py = bY + Math.sin(randAngle) * startDist;
          ctx.createParticle(px, py, '#00bfff', 2.2, 25);
        }
      }

      // Black hole collapse and knockback
      if (js.skillDurationLeft <= 0) {
        js.skillActive = false;
        js.skillDurationLeft = 0;

        if (js.blackHoleX !== undefined && js.blackHoleY !== undefined) {
          const bX = js.blackHoleX;
          const bY = js.blackHoleY;

          ctx.createExplosion(bX, bY, '#1c0d24', 45); // Dark core explosion
          ctx.createExplosion(bX, bY, '#00bfff', 35);
          ctx.addFloatingText(bX, bY - 20, '💥 블랙홀 붕괴!', '#ff007f', 2.2);

          // Apply damage and knockback
          ctx.characters.forEach((enemy: CharacterState) => {
            if (!isEnemy(char, enemy) || enemy.airborneHeight) return;
            
            const dx = enemy.x - bX;
            const dy = enemy.y - bY;
            const dist = Math.hypot(dx, dy);

            if (dist <= SKILL_CONSTANTS.COLLAPSE_RADIUS &&
                ctx.dealDamage(js, enemy, SKILL_CONSTANTS.BLACK_HOLE_COLLAPSE_DAMAGE, { kind: DAMAGE_SOURCES.collapse.kind, fromSkill: true, text: '특이점 붕괴' })) {
              ctx.applyStun(char, enemy, SKILL_CONSTANTS.CORE_STUN);
              
              // Knock back from the center.
              const angle = Math.atan2(dy, dx);
              enemy.vx = Math.cos(angle) * SKILL_CONSTANTS.BLACK_HOLE_KNOCKBACK_SPEED;
              enemy.vy = Math.sin(angle) * SKILL_CONSTANTS.BLACK_HOLE_KNOCKBACK_SPEED;
            }
          });

          ctx.logMessage?.(`💥 [블랙홀 붕괴] 주주 ➡️ 주변 적에게 기본 광역 피해 ${SKILL_CONSTANTS.BLACK_HOLE_COLLAPSE_DAMAGE} 및 넉백`, 'skill');
        }
      }
    }

    // 3. Decrement immunity barrier duration
    if (js.isImmune && js.immuneTimeLeft !== undefined) {
      js.immuneTimeLeft -= dt;
      if (js.immuneTimeLeft <= 0) {
        js.isImmune = false;
        js.immuneTimeLeft = 0;
        ctx.addFloatingText(js.x, js.y - 45, '🛡️ 보호막 만료', '#888888', 1.0);
      }
    }

    // Grid particles decoration
    if (Math.random() < 0.08) {
      ctx.createParticle(js.x, js.y, '#00bfff', 2, 8);
    }
  },
  getMovementMultiplier(source: JujuState, target) {
    if (!source.skillActive || source.isDead || source.blackHoleX === undefined || source.blackHoleY === undefined ||
        !isEnemy(source, target) || target.airborneHeight || target.isCcImmune) return 1;

    return Math.hypot(target.x - source.blackHoleX, target.y - source.blackHoleY) <= SKILL_CONSTANTS.CORE_SLOW_RADIUS
      ? SKILL_CONSTANTS.CORE_MOVEMENT_MULTIPLIER : 1;
  },
  // #endregion UPDATE

  // ═══════════════════════════════════════════
  // #region DAMAGE — damage immunity & emergency black-hole escape
  // ═══════════════════════════════════════════
  onTakeDamage(target: CharacterState, _attacker: CharacterState, damage: number, ctx: CharacterBehaviorContext) {
    // 1. Damage immunity (Black hole active state etc.)
    if (target.isImmune) {
      console.log(`🛡️ [피해 무적] ${target.name}이 무적 상태이므로 피해를 받지 않습니다.`);
      return { finalDamage: 0, blocked: true };
    }

    if (target.skillActive) damage *= SKILL_CONSTANTS.ACTIVE_DAMAGE_FACTOR;

    // 2. Emergency Black-Hole Escape Passive (triggers once when HP drops to 10% or below)
    const js = target as JujuState;
    if (!js.hasEmergencySwapped) {
      const nextHp = target.hp - damage;
      if (nextHp <= target.maxHp * SKILL_CONSTANTS.EMERGENCY_HP_RATIO) {
        js.hasEmergencySwapped = true;
        const origin = { x: target.x, y: target.y };
        const enemies = ctx.characters.filter((enemy) => !enemy.isDead && enemy.id !== target.id && isEnemy(target, enemy));

        const escapePoint = enemies.length > 0 ? findSafestEscapePoint(target, enemies, ctx) : origin;

        target.x = escapePoint.x;
        target.y = escapePoint.y;
        target.isImmune = true;
        target.immuneTimeLeft = SKILL_CONSTANTS.EMERGENCY_IMMUNITY_DURATION;

        if (!js.swapPortals) js.swapPortals = [];
        js.swapPortals.push({ x: origin.x, y: origin.y, life: 0.8 });
        js.swapPortals.push({ x: escapePoint.x, y: escapePoint.y, life: 0.8 });
        ctx.createExplosion(origin.x, origin.y, '#1c0d24', 28);
        ctx.createExplosion(origin.x, origin.y, '#00bfff', 22);
        ctx.createExplosion(escapePoint.x, escapePoint.y, '#00bfff', 18);
        ctx.addFloatingText(origin.x, origin.y - 65, '비상 전이', '#00bfff', 1.8);
        ctx.addFloatingText(target.x, target.y - 70, '안전 지대 이탈', '#00bfff', 2.0);
        ctx.logMessage?.(`🌀 [비상 블랙홀 탈출] 주주 ➡️ 체력 10% 이하에서 안전 지대로 이탈!`, 'skill');
        return { finalDamage: 0, blocked: true };
      }
    }

    return { finalDamage: damage, blocked: false };
  },
  // #endregion DAMAGE

  // ═══════════════════════════════════════════
  // #region RENDER — portal effects, black hole visual, barrier drawing
  // ═══════════════════════════════════════════
  onRenderExtra(char: CharacterState, canvasCtx: CanvasRenderingContext2D, currentRadius: number) {
    const js = char as JujuState;
    const swapPortals = js.swapPortals || [];

    // 1. Swap portals visual effect
    swapPortals.forEach((p) => {
      canvasCtx.save();
      canvasCtx.strokeStyle = `rgba(0, 191, 255, ${p.life})`;
      canvasCtx.lineWidth = 4;
      canvasCtx.shadowBlur = 12;
      canvasCtx.shadowColor = '#00bfff';
      
      const radius = (0.8 - p.life) * 110 + 10;
      canvasCtx.beginPath();
      canvasCtx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      canvasCtx.stroke();
      canvasCtx.restore();
    });

    // 2. Black hole rendering
    if (js.blackHoleX !== undefined && js.blackHoleY !== undefined && (js.skillActive || js.skillDurationLeft > 0)) {
      canvasCtx.save();
      const bX = js.blackHoleX;
      const bY = js.blackHoleY;
      
      // Black core
      canvasCtx.fillStyle = 'rgba(10, 5, 20, 0.85)';
      canvasCtx.beginPath();
      canvasCtx.arc(bX, bY, 45, 0, Math.PI * 2);
      canvasCtx.fill();

      // Rotating gravity ring
      canvasCtx.strokeStyle = '#00bfff';
      canvasCtx.lineWidth = 4;
      canvasCtx.shadowBlur = 25;
      canvasCtx.shadowColor = '#00bfff';
      
      const rotAngle = (Date.now() / 150) % (Math.PI * 2);
      canvasCtx.beginPath();
      canvasCtx.arc(bX, bY, SKILL_CONSTANTS.CORE_SLOW_RADIUS, rotAngle, rotAngle + Math.PI * 0.7);
      canvasCtx.stroke();

      canvasCtx.beginPath();
      canvasCtx.arc(bX, bY, SKILL_CONSTANTS.CORE_SLOW_RADIUS, rotAngle + Math.PI, rotAngle + Math.PI * 1.7);
      canvasCtx.stroke();
      
      canvasCtx.restore();
    }

    // 3. Immunity barrier dome drawing
    if (js.isImmune) {
      canvasCtx.save();
      canvasCtx.strokeStyle = 'rgba(0, 191, 255, 0.8)';
      canvasCtx.lineWidth = 3.5;
      canvasCtx.shadowBlur = 15;
      canvasCtx.shadowColor = '#00bfff';
      
      const pulse = Math.sin(Date.now() / 50) * 1.5;
      canvasCtx.beginPath();
      canvasCtx.arc(char.x, char.y, currentRadius + 5 + pulse, 0, Math.PI * 2);
      canvasCtx.stroke();
      
      canvasCtx.restore();
    }

    // 4. Base hologram grid circle decoration
    canvasCtx.save();
    canvasCtx.strokeStyle = 'rgba(0, 191, 255, 0.4)';
    canvasCtx.lineWidth = 1.2;
    const rot = (Date.now() / 500) % (Math.PI * 2);
    canvasCtx.beginPath();
    canvasCtx.arc(char.x, char.y, currentRadius + 4, rot, rot + Math.PI * 0.5);
    canvasCtx.stroke();
    canvasCtx.beginPath();
    canvasCtx.arc(char.x, char.y, currentRadius + 4, rot + Math.PI, rot + Math.PI * 1.5);
    canvasCtx.stroke();
    canvasCtx.restore();
  }
  // #endregion RENDER
};
