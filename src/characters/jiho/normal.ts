import type { CharacterBehaviorContext, CharacterState, PlayableCharacterConfig } from '../character.interface';

import { absorb, clock, CRUISE_SPEED, isInterrupted, isOrdinary, label, meter, setHeading, status } from '../combatActions';
import type { MatchupDamageKind } from '../damageMatchups';
import { arc, arcs, aura, diamond, path, polar, visualPhase } from '../combatVisuals';

// #region TYPES
type Program = 'Firewall' | 'Optimizer' | 'Debugger' | 'Safe Mode';
type Jiho = CharacterState & {
  analysis?: number; sources?: Record<string, number>; attacks?: number;
  hits?: { kind: MatchupDamageKind; damage: number; expires: number }[];
  ccExposure?: number; phase?: 'compile' | 'running' | 'debug'; program?: Program;
  firewallKind?: MatchupDamageKind; budget?: number; ccGuard?: boolean;
};
// #endregion

// #region CONSTANTS
const SKILL_CONSTANTS = {
  stats: { maxHp: 147, attackPower: 13, defense: 0, criticalChance: 0, baseAttackRange: 49, radius: 34, speed: 1.36 },
  chargeSeconds: 6.5,
  physics: { mass: 0.98, rebound: 0.97, recovery: 1.00, maxSpeedRatio: 3.20 },
  damageTakenPercent: { melee: 100, projectile: 100, precision: 100, impact: 100, area: 102, disruption: 96, attrition: 102 },
  cap: 100, hit: 10, attack: 8, sourceInterval: 0.5, minimum: 40, history: 6,
  compile: 0.6, compileSpeed: 0.5, duration: 4, debug: 1, firewallThreshold: 25,
  firewallReduction: 0.22, firewallBudget: 15, optimizer: 0.16, ccThreshold: 0.5, debuggerReduction: 0.4, shield: 6,
} as const;
const C = SKILL_CONSTANTS;
// #endregion

// #region HELPERS
function analyze(char: Jiho, source: string, amount: number, ctx: CharacterBehaviorContext) {
  char.sources ??= {};
  const now = clock(ctx);
  if ((char.sources[source] ?? 0) > now) return false;
  char.sources[source] = now + C.sourceInterval;
  char.analysis = Math.min(C.cap, (char.analysis ?? 0) + amount);
  return true;
}
// #endregion

export const jihoConfig: PlayableCharacterConfig = {
  // #region CONFIG
  id: 'jiho',
  name: '지호',
  color: '#00ffcc',
  role: 'Specialist',
  ...SKILL_CONSTANTS.stats,
  physics: SKILL_CONSTANTS.physics,
  skillChargeRate: 100 / SKILL_CONSTANTS.chargeSeconds,
  damageSources: [{ label: '어댑티브 컴파일러', kind: 'melee' }],
  damageTakenPercent: SKILL_CONSTANTS.damageTakenPercent,
  skillName: '어댑티브 컴파일러',
  detailedDescription: '실제 피격과 평타 기록이 다음 프로그램을 결정한다.',
  passiveDescription: `적 HP 피격으로 분석 ${C.hit}, 유효 평타로 ${C.attack}. 같은 출처는 ${C.sourceInterval}초 간격, 최대 ${C.cap}.`,
  skillDescription: `분석 ${C.minimum}을 넘으면 전량 소모해 ${C.compile}초 컴파일한다. 최근 제어 ${C.ccThreshold}초는 Debugger, 일반 피해 ${C.firewallThreshold}는 Firewall, 평타 성공 우세는 Optimizer, 그 외 Safe Mode. ${C.duration}초 실행 뒤 ${C.debug}초간 자연 충전이 멈춘다. Debugger는 현재 제어를 하나 해제하고 다음 지속시간을 ${Math.round(C.debuggerReduction * 100)}% 줄인다. Firewall은 가장 많이 받은 유형을 ${Math.round(C.firewallReduction * 100)}%, 최대 ${C.firewallBudget}HP 감면한다. Optimizer는 이동과 평타 피해 +${Math.round(C.optimizer * 100)}%, Safe Mode는 ${C.shield}HP 보호막을 제공한다.`,
  profile: {
    archetype: '상태 전환', secondary: '방어', trigger: 'gauge',
    movement: '실제 피격과 평타 기록이 다음 프로그램을 결정한다.', strength: '한 가지 피해나 제어가 반복되는 교전에 적응', weakness: '여러 유형의 피해와 컴파일 중 집중 공격',
  },
  // #endregion

  // #region SKILL_TRIGGER
  canStartSkill(char: Jiho) { return (char.analysis ?? 0) >= C.minimum; },
  onSkillTrigger(char: Jiho) {
    char.analysis = 0;
    char.phase = 'compile';
    char.skillDurationLeft = C.compile;
  },
  // #endregion

  // #region UPDATE
  onUpdate(char: Jiho, dt, ctx) {
    char.hits = char.hits?.filter((hit) => hit.expires > clock(ctx));
    char.ccExposure = Math.max(0, (char.ccExposure ?? 0) +
      (isInterrupted(char) || char.isCharmed ? dt : -dt / C.history));
    if (!char.phase) return;
    char.skillDurationLeft -= dt;
    if (char.skillDurationLeft > 0) return;
    if (char.phase === 'compile') {
      const totals = new Map<MatchupDamageKind, number>();
      let total = 0;
      for (const hit of char.hits ?? []) {
        totals.set(hit.kind, (totals.get(hit.kind) ?? 0) + hit.damage);
        total += hit.damage;
      }
      char.program = (char.ccExposure ?? 0) >= C.ccThreshold ? 'Debugger'
        : total >= C.firewallThreshold ? 'Firewall' : (char.attacks ?? 0) > (char.hits?.length ?? 0) ? 'Optimizer' : 'Safe Mode';
      char.firewallKind = [...totals].sort((a, b) => b[1] - a[1])[0]?.[0];
      char.budget = char.program === 'Firewall' ? C.firewallBudget : C.shield;
      if (char.program === 'Debugger') {
        if (char.isStunned) { char.isStunned = !!char.stunHeldBy; char.stunTimeLeft = 0; }
        else if (char.isConfused) { char.isConfused = false; char.confusedTimeLeft = 0; }
        else if (char.isCharmed) { char.isCharmed = false; char.charmTimeLeft = 0; char.charmedById = undefined; }
        char.ccGuard = true;
        if (!char.vx && !char.vy) setHeading(char, (ctx.random?.() ?? 0) * 2 * Math.PI, CRUISE_SPEED * char.speed);
      }
      char.ccExposure = char.attacks = 0;
      char.hits = [];
      char.phase = 'running';
      char.skillDurationLeft = C.duration;
    } else if (char.phase === 'running') {
      char.program = undefined;
      char.ccGuard = false;
      char.phase = 'debug';
      char.skillDurationLeft = C.debug;
    } else {
      char.phase = undefined;
      char.skillActive = false;
    }
  },
  getMovementMultiplier(source: Jiho, target) {
    if (source !== target) return 1;
    if (source.phase === 'compile') return C.compileSpeed;
    return source.program === 'Optimizer' ? 1 + C.optimizer : 1;
  },
  // #endregion

  // #region BASIC_ATTACK
  onBasicAttack(char: Jiho, target, ctx, hit) {
    if (hit && analyze(char, 'out:' + target.id, C.attack, ctx)) char.attacks = (char.attacks ?? 0) + 1;
  },
  // #endregion

  // #region DAMAGE
  onHealthDamage(char: Jiho, ctx, source, damage, event) {
    if (source === char || !isOrdinary(event.kind)) return;
    analyze(char, 'in:' + source.id, C.hit, ctx);
    (char.hits ??= []).push({ kind: event.kind, damage, expires: clock(ctx) + C.history });
  },
  onDealDamage(char: Jiho, _target, damage, _ctx, event) {
    return char.program === 'Optimizer' && !event.fromSkill && event.kind === 'melee' ? damage * (1 + C.optimizer) : damage;
  },
  onTakeDamage(char: Jiho, source, damage, _ctx, event) {
    if (source === char || !isOrdinary(event.kind) ||
        !(char.program === 'Safe Mode' || char.program === 'Firewall' && event.kind === char.firewallKind)) {
      return { finalDamage: damage, blocked: false };
    }
    const result = absorb(damage, char.budget ?? 0, char.program === 'Firewall' ? C.firewallReduction : 1);
    char.budget = (char.budget ?? 0) - result.absorbed;
    return result;
  },
  modifyCrowdControlDuration(char: Jiho, duration) {
    if (!char.ccGuard) return duration;
    char.ccGuard = false;
    return duration * (1 - C.debuggerReduction);
  },
  // #endregion

  // #region DEATH
  onDeath(char: Jiho) {
    char.analysis = char.ccExposure = char.attacks = 0;
    char.sources = char.phase = char.program = char.hits = undefined;
    char.ccGuard = false;
  },
  // #endregion

  // #region RENDER
  onRenderExtra(char: Jiho, canvas, radius, frame) {
    const amount = (char.analysis ?? 0) / C.cap;
    if (amount > 0) {
      const nodes = Math.ceil(amount * 8);
      for (let i = 0; i < nodes; i++) {
        const angle = -Math.PI / 2 + i * Math.PI / 4;
        const a = polar(char, angle, radius + 5);
        const b = polar(char, angle, radius + 13);
        path(canvas, [a, b], '#4bfed0', 1.5, 0.65);
        diamond(canvas, b, 3, '#9affed', Math.PI / 4);
      }
      meter(canvas, char, char.analysis ?? 0, C.cap, '분석');
    }
    if (!char.phase) return;
    const color = char.program === 'Firewall' ? '#fdad58' : char.program === 'Debugger' ? '#aebcff' : '#4bfed0';
    aura(canvas, char, radius * 1.55, color, 0.26);
    if (char.phase === 'compile') {
      const progress = 1 - char.skillDurationLeft / C.compile;
      const y = char.y - radius + 2 * radius * progress;
      path(canvas, [{ x: char.x - radius, y }, { x: char.x + radius, y }], '#aeffe8', 2.4);
    } else {
      arcs(canvas, char, radius + 10, color, 4, visualPhase(frame, 1.1), char.program === 'Firewall' ? 0.88 : 0.5, 3);
      if (char.program === 'Safe Mode') arc(canvas, char, radius + 5, 0, Math.PI * 2, '#e2fff6', 1, 0.7);
    }
    label(canvas, { x: char.x, y: char.y - radius - 16 }, char.program ?? (char.phase === 'compile' ? '컴파일' : '디버깅'), color);
  },
  getStatusEffects(char: Jiho) {
    if (!char.phase) return [];
    const label = char.program ?? (char.phase === 'compile' ? '컴파일' : '디버깅');
    return [status(char, label, char.skillDurationLeft, undefined, char.program ? 'buff' : 'effect')];
  },
  // #endregion
};
