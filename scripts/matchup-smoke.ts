import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { availableCharacters, createCharacterState } from '../src/characterManager';
import type { CharacterConfig, CharacterState } from '../src/characters/character.interface';
import { CHARACTER_PHYSICS_LIMITS, CHARACTER_STAT_LIMITS, getBaseCharacterPhysics, getBaseCharacterStats, SKILL_TRIGGER_LABELS } from '../src/characters/characterStats';
import { DAMAGE_SOURCE_LABELS, getDamageTakenPercent, MATCHUP_DAMAGE_LABELS, type MatchupDamageKind } from '../src/characters/damageMatchups';
import { summonOwnerId } from '../src/characters/targeting';
import { formatCombatNumber } from '../src/formatCombatNumber';
import { BATTLE_STEP, GameLounge } from '../src/maingame/gameLounge';
import { encodeDuelFrame, restoreDuelReferences, type DuelFrame } from '../src/maingame/duelPlayback';
import { checkWallCollision, isPositionLocked, resolveCollision } from '../src/maingame/physics';
import { getCharacterStatusEffects } from '../src/maingame/statusEffects';

const arena = { width: 800, height: 600 };
const roster = new Map(availableCharacters.map((config) => [config.id, config]));
const kinds = Object.keys(MATCHUP_DAMAGE_LABELS) as MatchupDamageKind[];
const matchupGuide = readFileSync('docs/MATCHUPS.md', 'utf8');
const impact = { normalX: 1, normalY: 0, closingSpeed: 6, impulse: 6 };
const dummy: CharacterConfig = { id: 'target', name: '표적', maxHp: 500, attackPower: 0, radius: 30, speed: 1,
  role: 'Guardian', color: '#fff', baseAttackRange: 0, skillName: '', skillDescription: '', skillChargeRate: 0, detailedDescription: '' };

function character(id: string) {
  const found = roster.get(id);
  assert.ok(found, id);
  return found;
}

function setup(config: CharacterConfig, others = [dummy]) {
  const game = new GameLounge(arena, () => {}, () => {}, () => {});
  game.init([config, ...others].map((entry, index) =>
    createCharacterState(entry, index, others.length + 1, arena.width, arena.height)), 1, 'deathmatch', { seed: 650, startingEquipment: false });
  const [actor, enemy, bystander] = game['characters'];
  Object.assign(actor, { x: 330, y: 300, vx: 4, vy: 0 });
  Object.assign(enemy, { x: 400, y: 300, vx: 0, vy: 0 });
  if (bystander) Object.assign(bystander, { x: 345, y: 320, vx: 0, vy: 0 });
  const ctx = game['getBehaviorContext']();
  function update(seconds: number) {
    const count = Math.ceil(seconds / BATTLE_STEP - 1e-9);
    for (let i = 0; i < count; i++) {
      ctx.time = (ctx.time ?? 0) + BATTLE_STEP;
      game["combatTime"] = ctx.time;
      if (!actor.isDead) actor.onUpdate?.(actor, BATTLE_STEP, ctx);
    }
  }
  const cast = () => game['triggerSkill'](actor);
  const canCast = () => actor.canStartSkill?.(actor, ctx) ?? true;
  const contact = () => actor.onBodyImpact?.(actor, enemy, impact, ctx);
  const attack = () => game['performBasicAttack'](actor, enemy);
  const strike = (damage: number, kind: MatchupDamageKind = 'melee') => ctx.dealHpDamage(enemy, actor, damage, { kind });
  return { game, actor, enemy, bystander, ctx, update, cast, canCast, contact, attack, strike };
}

function close(actual: number, expected: number) { assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`); }

assert.equal(formatCombatNumber(0.1 + 0.2), '0.3');
assert.equal(formatCombatNumber(6.399999999999999), '6.4');
assert.equal(formatCombatNumber(0.00000000009), '0');
assert.equal(roster.size, availableCharacters.length);
for (const defender of availableCharacters) {
  assert.ok(defender.damageSources.every(({ label, kind }) => label && DAMAGE_SOURCE_LABELS[kind]));
  assert.ok(defender.passiveDescription && defender.profile.strength && defender.profile.weakness);
  assert.ok(SKILL_TRIGGER_LABELS[defender.profile.trigger]);
  for (const [name, value] of Object.entries(getBaseCharacterStats(defender))) {
    const [min, max] = CHARACTER_STAT_LIMITS[name as keyof typeof CHARACTER_STAT_LIMITS];
    assert.ok(Number.isFinite(value) && value >= min && value <= max, `${defender.id} ${name}`);
  }
  for (const [name, value] of Object.entries(getBaseCharacterPhysics(defender))) {
    const [min, max] = CHARACTER_PHYSICS_LIMITS[name as keyof typeof CHARACTER_PHYSICS_LIMITS];
    assert.ok(Number.isFinite(value) && value >= min && value <= max, `${defender.id} ${name}`);
  }
  const values = kinds.map((kind) => defender.damageTakenPercent[kind]);
  assert.ok(values.every((value) => value >= 90 && value <= 110));
  assert.ok(matchupGuide.includes(`| ${defender.name} | ${values.map((value) => `${value}%`).join(' | ')} |`));
  for (const kind of kinds) {
    const duel = setup(defender);
    close(duel.strike(20, kind), 20 * getDamageTakenPercent(defender.damageTakenPercent, kind) / 100 - (defender.defense ?? 0));
  }
}
assert.equal(character('seyeon').damageTakenPercent.disruption > 0, true);
assert.ok(character('yoji').damageSources.every(({ kind }) => kind !== 'gossip'));

{
  const duel = setup(character('doyun'));
  assert.equal(duel.canCast(), false);
  duel.actor.stepTravel = 510;
  duel.actor.onAfterPhysics?.(duel.actor, duel.ctx);
  assert.equal(duel.canCast(), true);
  duel.cast();
  duel.update(0.38);
  const vx = duel.enemy.vx;
  duel.contact();
  close(duel.enemy.hp, 500 - (8 + 11 * 0.7 + 51 * 0.075));
  assert.ok(duel.enemy.vx > vx);
  const after = duel.enemy.hp;
  duel.contact();
  close(duel.enemy.hp, after);
  close(duel.strike(3), 0);
  duel.update(2.1);
  assert.equal(duel.actor.skillActive, false);
  close(duel.strike(3), 3);
}

{
  const duel = setup(character('jiho'));
  assert.equal(duel.canCast(), false);
  for (let i = 0; i < 4; i++) { duel.strike(8); duel.update(0.51); }
  assert.equal(duel.canCast(), true);
  duel.cast();
  duel.update(0.62);
  assert.equal(duel.actor.getStatusEffects?.(duel.actor)?.[0].label, 'Firewall');
  assert.ok(duel.strike(20) < 20);
  close(duel.strike(20, 'projectile'), 20);
  duel.update(5.1);
  assert.equal(duel.actor.skillActive, false);
}

{
  const duel = setup(character('su'));
  duel.enemy.x = 620;
  duel.cast();
  duel.update(0.4);
  close(duel.enemy.hp, 500);
  duel.update(0.62);
  close(duel.enemy.hp, 481);
  duel.update(0.5);
  duel.enemy.x = 400;
  duel.cast();
  duel.contact();
  assert.equal(duel.actor.skillGauge, 35);
  assert.equal(duel.canCast(), false);
}

{
  const duel = setup(character('chanik'), [dummy, { ...dummy, id: 'ally' }]);
  duel.actor.teamId = duel.bystander.teamId = 1;
  duel.enemy.teamId = 2;
  duel.bystander.x = duel.enemy.x;
  duel.bystander.y = duel.enemy.y;
  duel.enemy.vx = 8;
  duel.cast();
  close(duel.enemy.hp, 492);
  close(duel.bystander.hp, 500);
  close(duel.enemy.vx, 8);
  assert.ok(getCharacterStatusEffects(duel.enemy, 0, duel.ctx.characters)
    .some(({ label, category }) => label === '잔류 포격 지대' && category === 'debuff'));
  assert.deepEqual(getCharacterStatusEffects(duel.bystander, 0, duel.ctx.characters), []);
  duel.update(0.52);
  close(duel.enemy.hp, 492);
  duel.update(0.27);
  close(duel.enemy.hp, 482);
  duel.update(0.76);
  close(duel.enemy.hp, 473);
  assert.equal(duel.actor.skillActive, true);
  duel.update(2.7);
  close(duel.enemy.hp, 473);
  close(duel.bystander.hp, 500);
  assert.equal(duel.actor.skillActive, false);
}

{
  const duel = setup(character('seun'), [dummy, ...['west', 'north', 'safe', 'outside', 'ally', 'summon']
    .map((id) => ({ ...dummy, id }))]);
  const [caster, east, west, north, safe, outside, ally, summon] = duel.ctx.characters;
  Object.assign(caster, { teamId: 1 });
  Object.assign(east, { x: 400, y: 300, vx: 4 });
  Object.assign(west, { x: 230, y: 300 });
  Object.assign(north, { x: 330, y: 200 });
  Object.assign(safe, { x: 415, y: 385 });
  Object.assign(outside, { x: 516, y: 300 });
  Object.assign(ally, { x: 400, y: 320, teamId: 1 });
  Object.assign(summon, { x: 290, y: 300, ownerId: caster.id });

  assert.equal(duel.canCast(), false);
  east.vx = -4;
  assert.equal(duel.canCast(), true);
  duel.cast();
  assert.equal(isPositionLocked(caster), false);
  assert.equal(getCharacterStatusEffects(caster, 0, duel.ctx.characters)[0].label, '교차 참격 · 0/4');
  assert.equal(getCharacterStatusEffects(east, 0, duel.ctx.characters)[0].label, '참격 예고');
  assert.deepEqual(getCharacterStatusEffects(ally, 0, duel.ctx.characters), []);
  const checked = [east, west, north, safe, outside, ally, summon];
  const health = () => checked.map(({ hp }) => hp);

  caster.x += 150;
  duel.update(0.65 - BATTLE_STEP);
  assert.deepEqual(health(), [500, 500, 500, 500, 500, 500, 500]);
  duel.update(BATTLE_STEP);
  assert.deepEqual(health(), [494, 494, 500, 500, 500, 500, 500]);
  close(east.vx, -4);
  assert.equal(getCharacterStatusEffects(north, 0.65, duel.ctx.characters)[0].label, '참격 예고');

  Object.assign(east, { x: 330, y: 180 });
  duel.update(0.6);
  assert.deepEqual(health(), [488, 494, 494, 500, 500, 500, 500]);
  Object.assign(east, { x: 400, y: 300 });
  duel.update(0.6);
  assert.deepEqual(health(), [482, 488, 494, 500, 500, 500, 500]);
  Object.assign(east, { x: 330, y: 180 });
  duel.update(0.6);
  assert.deepEqual(health(), [482, 488, 488, 500, 500, 500, 500]);
  duel.update(0.18);
  assert.equal(caster.skillActive, false);
  assert.deepEqual(getCharacterStatusEffects(caster, 2.65, duel.ctx.characters), []);
}

{
  const duel = setup(character('seun'), [dummy, { ...dummy, id: 'opposite' }]);
  duel.enemy.x = duel.actor.x + 240;
  duel.bystander.x = duel.actor.x - 245;
  duel.bystander.y = duel.actor.y;
  assert.equal(duel.canCast(), false);
  duel.actor.combatScale = 1.5;
  assert.equal(duel.canCast(), true);
  duel.cast();
  duel.update(0.65);
  close(duel.enemy.hp, 494);
  close(duel.bystander.hp, 494);
  duel.strike(300);
  assert.equal(duel.actor.isDead, true);
  assert.deepEqual(duel.actor.getStatusEffects?.(duel.actor, 0.65), []);
}

{
  const duel = setup(character('seun'), [dummy, { ...dummy, id: 'opposite' }]);
  duel.bystander.x = 230;
  duel.bystander.y = 300;
  duel.actor.hp = 1;
  duel.enemy.onTakeDamage = (target, attacker, _damage, ctx) => {
    ctx.dealHpDamage(target, attacker, 1, { kind: 'reflection' });
    return { finalDamage: 0, blocked: true };
  };
  duel.cast();
  duel.update(0.65);
  assert.equal(duel.actor.isDead, true);
  close(duel.enemy.hp, 500);
  close(duel.bystander.hp, 500);
}

{
  const duel = setup(character('chanhwi'), [dummy, { ...dummy, id: 'middle' }, { ...dummy, id: 'far' }, { ...dummy, id: 'ally' }]);
  const [caster, near, middle, far, ally] = duel.ctx.characters;
  Object.assign(caster, { x: 100, y: 160, teamId: 1 });
  Object.assign(near, { x: 300, y: 160, teamId: 2 });
  Object.assign(middle, { x: 500, y: 160, teamId: 2 });
  Object.assign(far, { x: 720, y: 160, teamId: 2 });
  Object.assign(ally, { x: 190, y: 175, teamId: 1 });
  assert.equal(duel.canCast(), true);
  duel.cast();
  close(duel.strike(30), 1);
  assert.equal(isPositionLocked(caster), true);
  const overlappingEnemy = { ...near, x: caster.x + caster.radius, y: caster.y, vx: -6 };
  assert.ok(resolveCollision(caster, overlappingEnemy, 1, false, () => 0.5, arena, 0, 1));
  close(caster.x, 100);
  const [barrier] = getCharacterStatusEffects(caster, 0, duel.ctx.characters);
  assert.equal(barrier.category, 'buff');
  close(barrier.timeLeft, 5);
  assert.equal(caster.canBasicAttack?.(caster), false);
  duel.update(5 - BATTLE_STEP);
  assert.ok([near, middle, far, ally].every((target) => target.hp === 500));
  duel.update(BATTLE_STEP);
  assert.deepEqual([near, middle, far, ally].map((target) => target.hp), [15, 90, 190, 500]);
  assert.ok([near, middle, far].every((target) => target.isStunned && target.stunTimeLeft === 1.8));
  assert.ok(getCharacterStatusEffects(near, 5, duel.ctx.characters)
    .some(({ label, category }) => label === '기절' && category === 'debuff'));
  assert.equal(ally.isStunned, false);
  duel.update(0.45);
  assert.equal(caster.skillActive, false);
  close(duel.strike(10), 10);
}

{
  const duel = setup(character('dongjun'));
  for (let i = 0; i < 20; i++) duel.attack();
  assert.equal(duel.actor.getStatusEffects?.(duel.actor)[0].label, '병장');
  assert.equal(duel.actor.maxHp, character('dongjun').maxHp + 12);
  duel.cast();
  close(duel.strike(5), 0);
  duel.update(3.1);
  for (let i = 0; i < 7; i++) duel.attack();
  assert.equal(duel.actor.getStatusEffects?.(duel.actor)[0].label, '전역');
  duel.cast();
  const hp = duel.enemy.hp;
  duel.attack();
  assert.ok(hp - duel.enemy.hp >= duel.actor.attackPower + 9);
}

{
  const duel = setup(character('seyeon'));
  duel.cast();
  duel.update(1.9);
  assert.equal(duel.enemy.isCharmed, true);
  close(duel.enemy.hp, 480);
  duel.update(1.4);
  close(duel.enemy.hp, 475);
  assert.equal(duel.actor.skillActive, false);
}

{
  const duel = setup(character('eunsu'));
  duel.cast();
  const clone = duel.ctx.characters.find(summonOwnerId);
  assert.ok(clone && clone.ownerId === duel.actor.id && !clone.battleItems && !clone.onSkillTrigger);
  close(clone.maxHp, character('eunsu').maxHp * 0.3);
  clone.x = 460;
  clone.y = 300;
  duel.actor.onAfterPhysics?.(duel.actor, duel.ctx);
  close(duel.enemy.hp, 492);
  duel.actor.onAfterPhysics?.(duel.actor, duel.ctx);
  close(duel.enemy.hp, 492);
  const frame = restoreDuelReferences(JSON.parse(encodeDuelFrame({ characters: duel.ctx.characters, particles: [],
    floatingTexts: [], initialAngles: [], prepSeconds: 0, roundTimer: 80, isGameOver: false })) as DuelFrame);
  assert.equal((frame.characters[0] as CharacterState & { clone: CharacterState }).clone, frame.characters[2]);
  duel.update(7.1);
  assert.equal(clone.isDead, true);
  duel.game['isPrepared'] = true;
  duel.game.stepHeadless(BATTLE_STEP);
  assert.ok(!duel.ctx.characters.includes(clone));
}

{
  const duel = setup(character('myeongseok'));
  duel.attack();
  duel.update(0.3);
  close(duel.enemy.hp, 488);
  duel.cast();
  duel.update(0.25);
  close(duel.enemy.hp, 470);
  duel.update(3);
  assert.equal(duel.actor.skillActive, false);
}

{
  const duel = setup(character('juju'));
  duel.cast();
  duel.update(3.48);
  const hpBeforeCollapse = duel.enemy.hp;
  duel.update(0.12);
  close(hpBeforeCollapse - duel.enemy.hp, 12);
  duel.actor.hp = 36;
  const position = duel.actor.x;
  close(duel.strike(12), 6);
  assert.notEqual(duel.actor.x, position);
  close(duel.strike(12), 12);
}

{
  const duel = setup(character('mongshil'));
  duel.attack();
  duel.enemy.vx = duel.enemy.vy = 0;
  const hp = duel.enemy.hp;
  duel.cast();
  duel.update(0.55);
  close(duel.enemy.hp, hp - 6);
  duel.update(1.1);
  close(duel.enemy.hp, hp - 10);
  duel.update(3.1);
  assert.equal(duel.actor.skillActive, false);
}

{
  const duel = setup(character('jiwoo'));
  duel.strike(15);
  duel.cast();
  const hp = duel.enemy.hp;
  close(duel.strike(20), 13.72);
  close(duel.enemy.hp, hp);
  duel.update(3.1);
  assert.ok(duel.enemy.hp < hp);
  duel.update(0.5);
  assert.equal(duel.actor.skillActive, false);
}

{
  const duel = setup(character('junseok'));
  duel.enemy.vx = 2;
  const originalX = duel.enemy.x;
  duel.cast();
  duel.update(0.6);
  // The stationary lane is perpendicular to the predicted eastbound flight.
  duel.enemy.previousX = originalX;
  duel.enemy.previousY = duel.enemy.y;
  duel.enemy.x = originalX + 120;
  duel.actor.onAfterPhysics?.(duel.actor, duel.ctx);
  assert.ok(duel.enemy.hp < 500);
  const hp = duel.enemy.hp;
  duel.actor.onAfterPhysics?.(duel.actor, duel.ctx);
  close(duel.enemy.hp, hp);
}

{
  const duel = setup(character('gaeun'));
  duel.actor.stepTravel = 1200;
  duel.actor.onAfterPhysics?.(duel.actor, duel.ctx);
  duel.cast();
  duel.update(0.42);
  assert.ok(duel.actor.airborneHeight);
  duel.update(0.45);
  close(duel.enemy.hp, 482);
  assert.equal(duel.actor.airborneHeight, undefined);
  assert.ok(duel.strike(10) > 10);
  duel.update(0.7);
  assert.equal(duel.actor.skillActive, false);
}

{
  const duel = setup(character('yunji'));
  assert.equal(duel.canCast(), false);
  duel.actor.onWallCollision?.(duel.actor, duel.ctx);
  duel.contact();
  assert.equal(duel.canCast(), true);
  duel.cast();
  duel.actor.x = 385;
  duel.actor.onAfterPhysics?.(duel.actor, duel.ctx);
  close(duel.enemy.hp, 490);
  duel.actor.onAfterPhysics?.(duel.actor, duel.ctx);
  close(duel.enemy.hp, 490);
}

{
  const duel = setup(character('seunghwan'), [dummy, { ...dummy, id: 'intervening' }]);
  duel.cast();
  duel.contact();
  assert.equal(duel.enemy.restrainedBy, undefined);
  duel.update(0.7);
  assert.equal(duel.enemy.restrainedBy, duel.actor);
  close(duel.enemy.hp, 495);
  duel.ctx.dealHpDamage(duel.bystander, duel.actor, 35, { kind: 'melee' });
  assert.equal(duel.enemy.restrainedBy, undefined);
  duel.bystander.x = 700;
  duel.update(1.2);
  assert.equal(duel.canCast(), false);
  duel.update(2);
  assert.equal(duel.canCast(), true);
}

{
  const duel = setup(character('seunghwan'));
  duel.cast();
  duel.contact();
  duel.enemy.x += 180;
  duel.update(0.4);
  assert.equal(duel.enemy.restrainedBy, undefined, 'Leaving during the grab warning cancels capture');
  close(duel.enemy.hp, 500);
}

{
  const duel = setup(character('hyeonkun'));
  duel.cast();
  assert.equal(duel.actor.isTargetable?.(duel.actor), false);
  duel.attack();
  assert.equal(duel.actor.isTargetable?.(duel.actor), true);
  duel.update(0.2);
  close(duel.enemy.hp, 500 - duel.actor.attackPower - 5);
  duel.update(0.55);
  assert.equal(duel.actor.isTargetable?.(duel.actor), false);
  close(duel.strike(10, 'area'), 10.6);
  duel.update(3.5);
  assert.equal(duel.actor.isTargetable?.(duel.actor), true);
  assert.equal(duel.canCast(), false);
}

{
  const duel = setup(character('yoji'));
  duel.contact();
  duel.contact();
  duel.update(0.8);
  duel.contact();
  duel.update(0.8);
  duel.cast();
  duel.contact();
  close(duel.enemy.hp, 472);
  assert.equal(duel.enemy.isConfused, true);
  duel.update(1.1);
  duel.cast();
  duel.update(3.1);
  assert.equal(duel.actor.skillGauge, 30);
}

{
  const duel = setup(character('youngchan'));
  duel.actor.hp = 65;
  duel.cast();
  duel.update(3.05);
  close(duel.enemy.hp, 476);
  close(duel.actor.hp, 77);
  duel.actor.hp = 20;
  duel.update(0.8);
  close(duel.actor.hp, 5);
  close(duel.enemy.hp, 460.8);
  assert.equal(duel.actor.isDead, false);
}

{
  const duel = setup(character('doyun'), [dummy, { ...dummy, id: 'ally' }]);
  duel.actor.teamId = duel.bystander.teamId = 1;
  duel.enemy.teamId = 2;
  assert.equal(duel.ctx.applyStun(duel.actor, duel.bystander, 0.5), false);
  assert.equal(duel.ctx.applyRestraint(duel.actor, duel.bystander), false);
  duel.enemy.isCcImmune = true;
  assert.equal(duel.ctx.applyRestraint(duel.actor, duel.enemy), false);
  duel.enemy.isCcImmune = false;
  duel.enemy.onTakeDamage = () => ({ blocked: false, finalDamage: 0 });
  const vx = duel.enemy.vx;
  close(duel.ctx.dealHpDamage(duel.actor, duel.enemy, 20, { kind: 'impact' }), 0);
  close(duel.enemy.vx, vx);
  duel.game['isPrepared'] = true;
  duel.ctx.applyStun(duel.actor, duel.enemy, 0.5);
  duel.game.stepHeadless(0.49);
  assert.equal(duel.enemy.isStunned, true);
  duel.game.stepHeadless(0.03);
  assert.equal(duel.enemy.isStunned, false);
  Object.assign(duel.actor, { x: 220, y: 100, vx: 240, vy: 0, skillActive: true });
  Object.assign(duel.enemy, { x: 340, y: 100, vx: 0, vy: 0 });
  let count = 0;
  duel.actor.onBodyImpact = () => { count++; };
  duel.game.stepHeadless(BATTLE_STEP);
  assert.ok(count > 0, 'A fast body crossing cannot pass through an enemy');
  const wall = Object.assign(duel.actor, { x: 20, y: 20, vx: -4, vy: -4 });
  assert.ok(checkWallCollision(wall, arena.width, arena.height, 1, false, () => 0.5));
  assert.ok(wall.vx > 0 && wall.vy > 0);
  Object.assign(duel.actor, { x: 300, y: 300, vx: -4, vy: 0 });
  Object.assign(duel.enemy, { x: 340, y: 300, vx: 4, vy: 0 });
  assert.equal(resolveCollision(duel.actor, duel.enemy, 1, false), false, 'Separating overlap is not a hit');
}

function replayAt(hz: number) {
  const duel = setup(character('eunsu'), [character('chanik')]);
  const step = 1 / hz;
  const maxSteps = 94 * hz;
  for (let i = 0; i < maxSteps; i++) {
    const state = duel.game.stepHeadless(step);
    if (state.ended) return { winner: state.winnerId, remaining: state.remaining,
      fighters: duel.ctx.characters.filter((fighter) => !summonOwnerId(fighter)).map(({ id, hp }) => ({ id, hp })) };
  }
  throw new Error('No result');
}
assert.deepEqual(replayAt(30), replayAt(60));
assert.deepEqual(replayAt(120), replayAt(60));

const recording = new GameLounge(arena, () => {}, () => {}, () => {});
const input = [character('eunsu'), character('hyeonkun')].map((config, index) =>
  createCharacterState(config, index, 2, arena.width, arena.height)) as [CharacterState, CharacterState];
const first = recording.recordDuel(input, 20261207);
recording.setReducedEffects(true);
const second = recording.recordDuel(input, 20261207);
assert.equal(first.winnerId, second.winnerId);
assert.deepEqual(first.frames, second.frames);
assert.ok(first.frames.length > 90);
const frames = first.frames.map((frame) => JSON.parse(frame) as DuelFrame);
assert.ok(frames.some((frame) => frame.damageImpacts?.some((impact) => impact.life > 0)));
assert.ok(frames.every((frame) => !frame.floatingTexts.some((text) => /(?:^| )-\d+(?:\.\d+)?$/.test(text.text))));
console.log(`Verified ${roster.size} registered characters, damage matchups, team boundaries, collision, 30/60/120 Hz inputs and seeded replays.`);
