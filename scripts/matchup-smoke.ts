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
import { checkWallCollision, resolveCollision } from '../src/maingame/physics';
import { getCharacterStatusEffects } from '../src/maingame/statusEffects';
import { onEquipmentContact, onEquipmentWall, setEquipment } from '../src/maingame/battleItems';
import { EQUIPMENT_ITEMS } from '../src/maingame/equipmentCatalog';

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
      if (!actor.isDead && !ctx.isGameOver) actor.onAfterPhysics?.(actor, ctx);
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

for (const scale of [1, 53 / 35]) {
  const duel = setup(character('chanik'), [dummy, { ...dummy, id: 'ally' }, { ...dummy, id: 'edge' }, { ...dummy, id: 'outside' }]);
  const [caster, enemy, ally, edge, outside] = duel.ctx.characters;
  Object.assign(caster, { teamId: 1, combatScale: scale });
  Object.assign(enemy, { teamId: 2, vx: 8 });
  Object.assign(ally, { teamId: 1, x: enemy.x, y: enemy.y });
  Object.assign(edge, { teamId: 2, x: enemy.x + 192 * scale - 0.01, y: enemy.y });
  Object.assign(outside, { teamId: 2, x: enemy.x + 192 * scale + 0.01, y: enemy.y });
  duel.cast();
  close(enemy.hp, 484);
  close(edge.hp, 484);
  close(outside.hp, 500);
  close(ally.hp, 500);
  close(enemy.vx, 8);
  assert.ok(getCharacterStatusEffects(edge, 0, duel.ctx.characters)
    .some(({ label, category }) => label === '잔류 포격 지대' && category === 'debuff'));
  assert.deepEqual(getCharacterStatusEffects(ally, 0, duel.ctx.characters), []);
  enemy.y += 192 * scale + 0.01;
  duel.update(0.52);
  close(edge.hp, 484);
  duel.update(0.27);
  close(edge.hp, 481);
  duel.update(0.76);
  close(edge.hp, 478);
  close(enemy.hp, 484);
  close(outside.hp, 500);
  assert.equal(caster.skillActive, true);
  duel.update(0.4);
  assert.equal(caster.getStatusEffects?.(caster, duel.ctx.time)?.[0]?.label, '재장전');
  duel.update(2.4);
  close(edge.hp, 478);
  close(ally.hp, 500);
  assert.equal(caster.skillActive, false);
}

{
  const duel = setup(character('chanik'), [dummy, { ...dummy, id: 'other' }]);
  Object.assign(duel.bystander, { x: 445, y: 300 });
  duel.actor.hp = 1;
  duel.enemy.onTakeDamage = (target, attacker, _damage, ctx) => {
    ctx.dealHpDamage(target, attacker, 1, { kind: 'reflection' });
    return { finalDamage: 0, blocked: true };
  };
  duel.cast();
  assert.equal(duel.actor.isDead, true);
  assert.deepEqual(duel.actor.getStatusEffects?.(duel.actor), []);
  duel.update(4.3);
  close(duel.bystander.hp, 500);
}

function giveItems(fighter: CharacterState, ...ids: string[]) {
  setEquipment(fighter, ids.map((id) => {
    const item = EQUIPMENT_ITEMS.find((entry) => entry.id === id);
    assert.ok(item, id);
    return item;
  }));
}

{
  const duel = setup(character('seun'), [dummy, { ...dummy, id: 'interceptor' }]);
  Object.assign(duel.enemy, { x: 505, y: 300 });
  Object.assign(duel.bystander, { x: 425, y: 300 });
  giveItems(duel.actor, 'precision-sight', 'iron-knuckle', 'duel-hilt');
  duel.actor.criticalChance = 1;
  duel.attack();
  close(duel.actor.baseAttackCooldown, 1.2 * 0.96);
  close(duel.enemy.hp, 500);
  close(duel.bystander.hp, 500);
  duel.update(0.2);
  close(duel.bystander.hp, 500 - Math.round(13 * 1.5) * 1.06);
  close(duel.enemy.hp, 500);

  Object.assign(duel.enemy, { x: 600, y: 300, maxHp: 190 });
  duel.bystander.y = 440;
  duel.attack();
  duel.update(0.4);
  close(duel.enemy.hp, 500);
  duel.actor.onBodyImpact?.(duel.actor, duel.enemy, { ...impact, closingSpeed: 0 }, duel.ctx);
  close(duel.enemy.hp, 500);
  duel.contact();
  close(duel.enemy.hp, 500 - (13 * 0.65 + 2));
  close(duel.enemy.vx, 0);
  duel.contact();
  close(duel.enemy.hp, 500 - (13 * 0.65 + 2));
  duel.update(3);
  duel.contact();
  close(duel.enemy.hp, 500 - 2 * (13 * 0.65 + 2));
}

{
  const duel = setup(character('seun'));
  duel.actor.combatScale = 1.5;
  close((duel.actor.getBasicAttackRange?.(duel.actor) ?? 0) * 1.5, 172.8);
  duel.enemy.x = duel.actor.x + 260;
  duel.attack();
  duel.update(0.4);
  close(duel.enemy.hp, 500);
}

{
  const duel = setup(character('seun'));
  const { actor, enemy, game } = duel;
  game['isPrepared'] = true;
  actor.skillGauge = 100;
  game.stepHeadless(BATTLE_STEP);
  assert.equal(actor.skillActive, false, 'A nearby enemy alone does not open the domain');
  Object.assign(actor, { x: enemy.x - actor.radius - enemy.radius - 1, y: enemy.y, vx: 6, vy: 0 });
  game.stepHeadless(BATTLE_STEP);
  assert.equal(actor.skillActive, true);
  assert.equal(enemy.stunHeldBy, actor);
  assert.equal(enemy.isStunned, true);
  close(actor.skillGauge, 0);
  close(enemy.vx, 0);
  close(enemy.vy, 0);
  const position = { x: enemy.x, y: enemy.y };
  game.stepHeadless(0.6);
  assert.equal(enemy.stunHeldBy, actor);
  close(enemy.x, position.x);
  close(enemy.y, position.y);
  assert.ok(getCharacterStatusEffects(enemy, duel.ctx.time ?? 0, duel.ctx.characters)
    .some((effect) => effect.label === '복마어주자 · 기절'));
  actor.x = 100;
  duel.update(0.75 - BATTLE_STEP);
  close(enemy.hp, 500);
  assert.equal(enemy.stunHeldBy, actor);
  duel.update(BATTLE_STEP);
  close(enemy.hp, 496);
  assert.equal(enemy.stunHeldBy, actor);
  assert.equal(enemy.isStunned, true);
  game.stepHeadless(0.75);
  close(enemy.hp, 492);
  close(enemy.x, position.x);
  close(enemy.y, position.y);
  duel.update(0.75 * 4 - BATTLE_STEP);
  close(enemy.hp, 480);
  assert.equal(enemy.isStunned, true);
  duel.update(BATTLE_STEP);
  close(enemy.hp, 476);
  assert.equal(enemy.stunHeldBy, undefined);
  assert.equal(enemy.isStunned, false);
  assert.ok(Math.hypot(enemy.vx, enemy.vy) > 0);
  close(actor.totalCcDuration ?? 0, 5.1);
  duel.update(0.75);
  close(enemy.hp, 476);
}

{
  const duel = setup(character('seun'), [dummy, { ...dummy, id: 'other-enemy' }]);
  const { actor, enemy, bystander } = duel;
  for (const target of [enemy, bystander]) Object.assign(target, { maxHp: 130, hp: 130 });
  actor.skillGauge = 100;
  enemy.isCcImmune = true;
  enemy.isImmune = true;
  duel.contact();
  assert.equal(enemy.stunHeldBy, undefined);
  assert.equal(actor.skillActive, false);
  close(actor.skillGauge, 100);
  enemy.isCcImmune = false;
  duel.contact();
  actor.onBodyImpact?.(actor, bystander, impact, duel.ctx);
  assert.equal(enemy.stunHeldBy, actor);
  assert.equal(bystander.stunHeldBy, undefined);
  duel.update(1.35);
  close(enemy.hp, 130);
  close(bystander.hp, 127);
  enemy.isImmune = false;
  duel.update(0.75);
  close(enemy.hp, 127);
  close(bystander.hp, 124);
  assert.equal(enemy.stunHeldBy, actor);
}

{
  const duel = setup(character('seun'));
  duel.actor.skillGauge = 100;
  duel.update(6 - BATTLE_STEP);
  assert.equal(duel.actor.canBasicAttack?.(duel.actor), false);
  duel.update(BATTLE_STEP);
  assert.equal(duel.actor.canBasicAttack?.(duel.actor), true);
  close(duel.actor.skillGauge, 100);
  duel.contact();
  assert.equal(duel.enemy.stunHeldBy, duel.actor);
}

for (const reason of ['control', 'collapse', 'death', 'stop'] as const) {
  const duel = setup(character('seun'));
  const { actor, enemy, game } = duel;
  actor.skillGauge = 100;
  enemy.vx = 5;
  duel.contact();
  assert.equal(enemy.stunHeldBy, actor);
  if (reason === 'control') duel.ctx.applyStun(enemy, actor, 0.3);
  else if (reason === 'collapse') {
    duel.update(0.6);
    duel.strike(25, 'area');
  } else if (reason === 'death') duel.strike(500);
  else game.stop();
  assert.equal(enemy.stunHeldBy, undefined);
  assert.equal(enemy.isStunned, false);
  close(enemy.vx, 5);
  duel.update(1.05);
  close(enemy.hp, 500);
}

{
  const duel = setup(character('seun'), [dummy, { ...dummy, id: 'other-stun' }]);
  const { actor, enemy, bystander } = duel;
  actor.skillGauge = 100;
  duel.contact();
  duel.update(0.6);
  assert.equal(duel.ctx.applyStun(bystander, enemy, 0.3), true);
  duel.strike(25, 'area');
  assert.equal(enemy.stunHeldBy, undefined);
  assert.equal(enemy.isStunned, true);
  close(enemy.stunTimeLeft, 0.3);
}

{
  const duel = setup(character('seun'), [dummy, ...['outside', 'ally', 'summon', 'immune']
    .map((id) => ({ ...dummy, id }))]);
  const [caster, target, outside, ally, summon, immune] = duel.ctx.characters;
  caster.teamId = ally.teamId = 1;
  Object.assign(summon, { x: 405, y: 315, ownerId: caster.id });
  Object.assign(immune, { x: 600, y: 300, isImmune: true });
  Object.assign(ally, { x: 405, y: 300 });
  Object.assign(outside, { x: 616, y: 300 });
  target.x = 531;
  assert.equal(duel.canCast(), false);
  target.x = 500;
  assert.equal(duel.canCast(), false);
  giveItems(caster, 'wall-generator', 'reactor-heart', 'charge-coil');
  caster.skillGauge = 100;
  duel.cast();
  close(caster.skillGauge, 0);
  onEquipmentWall(caster, () => {});
  duel.strike(6, 'impact');
  close(caster.skillGauge, 0);
  close(caster.getMovementMultiplier?.(caster, caster) ?? 1, 0.4);
  assert.equal(caster.canBasicAttack?.(caster), false);
  duel.update(0.6 - BATTLE_STEP);
  assert.equal(caster.getStatusEffects?.(caster, 0)?.[0].label, '영역전개 준비');
  caster.x = 380;
  duel.update(BATTLE_STEP);
  close(caster.getMovementMultiplier?.(caster, caster) ?? 0, 1);
  onEquipmentWall(caster, () => {});
  duel.strike(6, 'impact');
  close(caster.skillGauge, 0);
  target.x = 615;
  target.airborneHeight = 15;
  target.isTargetable = () => false;
  caster.x = 90;
  duel.update(0.75 - BATTLE_STEP);
  close(target.hp, 500);
  duel.update(BATTLE_STEP);
  close(target.hp, 496);
  close(target.vx, 0);
  assert.ok(getCharacterStatusEffects(target, 1.35, duel.ctx.characters).some((effect) => effect.label === '복마어주자 · 영역 내부'));
  duel.update(0.75 * 4);
  close(target.hp, 480);
  duel.update(0.75);
  close(target.hp, 476);
  for (const fighter of [outside, ally, summon, immune]) close(fighter.hp, 500);
  assert.equal(caster.getStatusEffects?.(caster, 5.1)?.[0].label, '술식 소진');
  assert.equal(caster.canBasicAttack?.(caster), false);
  assert.equal(duel.canCast(), false);

  onEquipmentWall(caster, () => {});
  duel.strike(6, 'impact');
  duel.attack();
  duel.contact();
  close(caster.skillGauge, 0);
  duel.update(2 - BATTLE_STEP);
  assert.equal(caster.canBasicAttack?.(caster), false);
  duel.update(BATTLE_STEP);
  assert.equal(caster.canBasicAttack?.(caster), true);
  assert.equal(caster.skillActive, false);
  onEquipmentWall(caster, () => {});
  close(caster.skillGauge, 3);
}

for (const reversed of [false, true]) {
  const four = ['one', 'two', 'three', 'four'];
  const duel = setup(character('seun'), (reversed ? four.reverse() : four).map((id) => ({ ...dummy, id })));
  duel.ctx.characters.slice(1).forEach((target, index) => Object.assign(target, { x: 395, y: 280 + index * 15 }));
  duel.cast();
  duel.update(0.6 + 0.75 * 6);
  const applied = duel.ctx.characters.slice(1).map((target) => 500 - target.hp);
  for (const amount of applied) close(amount, 22.5);
  close(applied.reduce((sum, amount) => sum + amount, 0), 90);
  assert.equal(duel.actor.getStatusEffects?.(duel.actor, 5.1)?.[0].label, '술식 소진');
}

for (const control of ['stun', 'restraint'] as const) {
  const duel = setup(character('seun'));
  duel.cast();
  duel.update(0.3);
  if (control === 'stun') assert.equal(duel.ctx.applyStun(duel.enemy, duel.actor, 0.05), true);
  else assert.equal(duel.ctx.applyRestraint(duel.enemy, duel.actor), true);
  assert.equal(duel.actor.getStatusEffects?.(duel.actor, 0.3)?.[0].label, '술식 소진');
  duel.update(0.75);
  close(duel.enemy.hp, 500);
}

{
  const duel = setup(character('seun'), [dummy, { ...dummy, id: 'ally' }]);
  duel.actor.teamId = duel.bystander.teamId = 1;
  giveItems(duel.actor, 'barrier-crest');
  duel.cast();
  duel.update(0.6);
  close(duel.strike(12, 'impact'), 6);
  close(duel.strike(15, 'impact'), 15);
  close(duel.ctx.dealHpDamage(duel.bystander, duel.actor, 100, { kind: 'impact' }), 0);
  close(duel.ctx.dealHpDamage(duel.actor, duel.actor, 4, { kind: 'self' }), 4);
  assert.ok(duel.actor.getStatusEffects?.(duel.actor)?.[0].label.startsWith('복마어주자'));
  close(duel.strike(1, 'impact'), 1);
  assert.equal(duel.actor.getStatusEffects?.(duel.actor, 0.6)?.[0].label, '술식 소진');
  duel.update(0.45);
  close(duel.enemy.hp, 500);
  duel.game.stop();
  assert.deepEqual(duel.actor.getStatusEffects?.(duel.actor), []);
}

{
  const duel = setup(character('seun'), [dummy, { ...dummy, id: 'opposite' }]);
  duel.actor.combatScale = 1.5;
  Object.assign(duel.enemy, { x: 600, y: 300 });
  Object.assign(duel.bystander, { x: 630, y: 300 });
  assert.equal(duel.canCast(), false);
  duel.actor.hp = 1;
  duel.enemy.onTakeDamage = (target, attacker, _damage, ctx) => {
    ctx.dealHpDamage(target, attacker, 1, { kind: 'reflection' });
    return { finalDamage: 0, blocked: true };
  };
  duel.actor.teamId = 1;
  duel.enemy.teamId = duel.bystander.teamId = 2;
  duel.game['teamGameType'] = 'control';
  duel.cast();
  duel.update(0.6 + 0.75);
  assert.equal(duel.actor.isDead, true);
  assert.deepEqual(duel.actor.getStatusEffects?.(duel.actor), []);
  close(duel.enemy.hp, 500);
  close(duel.bystander.hp, 500);
  duel.game['respawnObjectivePlayers'](30);
  assert.equal(duel.actor.isDead, false);
  assert.equal(duel.actor.skillActive, false);
  assert.equal(duel.actor.canBasicAttack?.(duel.actor), true);
  close(duel.actor.skillGauge, 0);
}

{
  const duel = setup(character('seun'));
  const [caster, target] = duel.ctx.characters;
  duel.cast();
  duel.update(0.6 + 0.75);
  close(target.hp, 496);
  target.x = caster.x + 236;
  duel.update(0.75);
  close(target.hp, 496);
  target.x = caster.x + 234;
  duel.update(BATTLE_STEP);
  close(target.hp, 492);
  target.x = caster.x + 236;
  duel.update(BATTLE_STEP);
  target.x = caster.x + 235;
  duel.update(BATTLE_STEP);
  close(target.hp, 492);
  duel.update(0.75 - 2 * BATTLE_STEP);
  close(target.hp, 488);
}

{
  const duel = setup(character('seun'));
  const { actor, enemy, game } = duel;
  const edge = actor.x + 235;
  duel.cast();
  duel.update(0.6);
  actor.x = 90;
  enemy.x = edge + 1;
  duel.update(BATTLE_STEP);
  close(enemy.hp, 500);
  Object.assign(enemy, { vx: -4, vy: 0, isTargetable: () => false });
  game['isPrepared'] = true;
  game.stepHeadless(BATTLE_STEP);
  assert.ok(enemy.x < edge, 'The enemy crosses the edge during this physics step');
  close(enemy.hp, 496);
}

{
  const duel = setup(character('chanhwi'), [dummy, { ...dummy, id: 'edge' }, { ...dummy, id: 'far' }, { ...dummy, id: 'ally' }]);
  const [caster, core, edge, far, ally] = duel.ctx.characters;
  Object.assign(caster, { x: 100, y: 160, teamId: 1 });
  Object.assign(core, { x: 198, y: 160, teamId: 2 });
  Object.assign(edge, { x: 260, y: 160, teamId: 2 });
  Object.assign(far, { x: 261, y: 160, teamId: 2 });
  Object.assign(ally, { x: 165, y: 160, teamId: 1 });
  assert.equal(duel.canCast(), false);
  for (let i = 0; i < 8; i++) duel.contact();
  assert.equal(getCharacterStatusEffects(caster, 0, duel.ctx.characters)[0].label, '압력 100/100');
  assert.equal(duel.canCast(), true);
  duel.cast();
  const [warning] = getCharacterStatusEffects(caster, 0, duel.ctx.characters);
  assert.equal(warning.label, '압력 방출 예고');
  close(warning.timeLeft, 0.55);
  close(caster.getMovementMultiplier!(caster, caster), 0.5);
  close(duel.strike(20, 'area'), 19);
  caster.x = 105;
  duel.update(0.55 - BATTLE_STEP);
  assert.ok([core, edge, far, ally].every((target) => target.hp === 500));
  duel.update(BATTLE_STEP);
  assert.deepEqual([core, edge, far, ally].map((target) => target.hp), [466, 479.6, 500, 500]);
  assert.ok([core, edge, far, ally].every((target) => !target.isStunned));
  close(core.vx, 5);
  close(edge.vx, 5);
  const [exposure] = getCharacterStatusEffects(caster, 0.55, duel.ctx.characters);
  assert.equal(exposure.label, '방출 후 취약');
  assert.equal(exposure.category, 'debuff');
  close(duel.strike(20, 'area'), 20.9);
  close(duel.ctx.dealHpDamage(core, caster, 4, { kind: 'reflection' }), 4);
  duel.update(1.5);
  assert.equal(caster.skillActive, false);
  close(duel.strike(10, 'area'), 9);
}

{
  const duel = setup(character('chanhwi'));
  duel.actor.combatScale = 1.5;
  duel.enemy.x = duel.actor.x + 233;
  close(duel.strike(68.5, 'area'), 67.5);
  close(duel.strike(11, 'area'), 10);
  assert.equal(getCharacterStatusEffects(duel.actor, 0, duel.ctx.characters)[0].label, '압력 27/100');
  assert.equal(duel.canCast(), false);
  duel.enemy.x = duel.actor.x + 232.5;
  assert.equal(duel.canCast(), true);
  duel.cast();
  duel.enemy.x = duel.actor.x + 168;
  duel.update(0.55);
  close(duel.enemy.hp, 500 - (17 + 27 * 0.17) * 0.6);
  const storedCast = { ...duel.actor, shinra: { origin: { x: 100, y: 160 }, released: false, castDuration: 5 }, skillDurationLeft: 5.4 };
  const [legacyBarrier] = getCharacterStatusEffects(storedCast, 0, []);
  assert.equal(legacyBarrier.label, '척력 장벽');
  close(legacyBarrier.timeLeft, 5);
}

{
  const duel = setup(character('chanhwi'));
  giveItems(duel.actor, 'arc-amplifier', 'pressure-seal');
  duel.enemy.x = duel.actor.x + 60;
  for (let i = 0; i < 2; i++) {
    duel.contact();
    onEquipmentContact(duel.actor, () => {});
  }
  duel.cast();
  duel.update(0.55);
  close(duel.enemy.hp, 500 - (17 + 28 * 0.17 + 3) * 1.07);
}

{
  const duel = setup(character('chanhwi'), [dummy, { ...dummy, id: 'ally' }, { ...dummy, id: 'enemy' }]);
  const [caster, reflector, ally, enemy] = duel.ctx.characters;
  Object.assign(caster, { hp: 1, teamId: 1 });
  Object.assign(reflector, { teamId: 2, onTakeDamage: (_target: CharacterState, _attacker: CharacterState) => {
    duel.ctx.dealHpDamage(reflector, caster, 2, { kind: 'reflection' });
    return { finalDamage: 0, blocked: true };
  } });
  ally.teamId = 1;
  Object.assign(enemy, { teamId: 2, x: caster.x + 70, y: caster.y });
  duel.game['teamGameType'] = 'control';
  duel.contact();
  duel.contact();
  duel.cast();
  duel.update(0.55);
  assert.equal(caster.isDead, true);
  close(ally.hp, 500);
  close(enemy.hp, 500);
  close(reflector.vx, 0);
  duel.game['respawnObjectivePlayers'](30);
  assert.equal(caster.isDead, false);
  assert.equal(caster.skillActive, false);
  assert.equal(duel.canCast(), false);
  assert.deepEqual(getCharacterStatusEffects(caster, 0.55, duel.ctx.characters), []);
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
  duel.update(0.2);
  close(duel.enemy.hp, 495);
  duel.update(0.95);
  close(duel.enemy.hp, 495);
  duel.update(0.05);
  close(duel.enemy.hp, 490);
  duel.update(0.95);
  close(duel.enemy.hp, 490);
  assert.ok(!duel.enemy.isCharmed);
  duel.update(0.05);
  assert.equal(duel.enemy.isCharmed, true);
  close(duel.enemy.hp, 480);
  duel.update(0.95);
  close(duel.enemy.hp, 480);
  duel.update(0.05);
  close(duel.enemy.hp, 475);
  duel.update(0.5);
  assert.equal(duel.actor.skillActive, true);
  duel.update(0.15);
  assert.equal(duel.actor.skillActive, false);
}

for (const scale of [1, 53 / 35]) {
  const duel = setup(character('seyeon'), [dummy, { ...dummy, id: 'outside' }]);
  duel.actor.combatScale = scale;
  Object.assign(duel.enemy, { x: duel.actor.x + 195 * scale - 0.01 });
  Object.assign(duel.bystander, { x: duel.actor.x + 195 * scale + 0.01, y: duel.actor.y });
  duel.cast();
  duel.update(2.2);
  close(duel.enemy.hp, 480);
  close(duel.bystander.hp, 500);
  assert.equal(duel.enemy.isCharmed, true);
  assert.ok(!duel.bystander.isCharmed);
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
  duel.update(2.5 - BATTLE_STEP);
  close(duel.enemy.hp, hp);
  duel.update(BATTLE_STEP);
  close(duel.enemy.hp, hp - 26);
  duel.update(0.8);
  assert.equal(duel.actor.skillActive, false);
}

for (const scale of [1, 1.51]) {
  const duel = setup(character('jiwoo'), [dummy, ...['rear', 'outside', 'ally', 'summon', 'immune', 'dead']
    .map((id) => ({ ...dummy, id }))]);
  const { actor, ctx } = duel;
  const [front, rear, outside, ally, summon, immune, dead] = ctx.characters.slice(1);
  Object.assign(actor, { combatScale: scale, teamId: 1 });
  Object.assign(front, { x: actor.x + 120, y: actor.y });
  Object.assign(rear, { x: actor.x - 225 * scale, y: actor.y, isTargetable: () => false, airborneHeight: 20 });
  Object.assign(outside, { x: actor.x - 225 * scale - 1, y: actor.y });
  Object.assign(ally, { teamId: 1 });
  Object.assign(summon, { ownerId: actor.id });
  Object.assign(immune, { isImmune: true });
  Object.assign(dead, { isDead: true, hp: 0 });
  duel.strike(20);
  duel.cast();
  duel.update(2.5);
  close(front.hp, 490.12);
  close(rear.hp, 490.12);
  for (const excluded of [outside, ally, summon, immune]) close(excluded.hp, 500);
  close(dead.hp, 0);
  duel.update(0.8);
  close(rear.hp, 490.12);
  duel.cast();
  duel.update(2.5);
  close(rear.hp, 490.12);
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
  giveItems(duel.actor, 'barrier-crest');
  duel.cast();
  const [immunity] = getCharacterStatusEffects(duel.actor, 0, duel.ctx.characters);
  assert.equal(immunity.label, '월영참 · 피해 면역');
  assert.equal(immunity.category, 'buff');
  close(immunity.timeLeft, 1.8);
  const legacyReplayActor = { ...duel.actor, slashDamageImmune: undefined };
  assert.equal(duel.actor.getStatusEffects?.(legacyReplayActor)[0].label, '월영참');
  const hp = duel.actor.hp;
  for (const kind of kinds) close(duel.strike(20, kind), 0);
  for (const kind of ['fixedHp', 'reflection', 'gossip'] as const) {
    close(duel.ctx.dealHpDamage(duel.enemy, duel.actor, 10, { kind }), 0);
  }
  close(duel.ctx.dealHpDamage(duel.actor, duel.actor, 10, { kind: 'self' }), 0);
  close(duel.actor.hp, hp);
  assert.equal(duel.actor.battleItems?.effects['barrier-crest'].activations, 0);
  duel.actor.x = 385;
  duel.actor.onAfterPhysics?.(duel.actor, duel.ctx);
  close(duel.enemy.hp, 490);
  duel.actor.onAfterPhysics?.(duel.actor, duel.ctx);
  close(duel.enemy.hp, 490);
  duel.update(1.8 - BATTLE_STEP);
  close(duel.strike(10), 0);
  duel.update(BATTLE_STEP);
  assert.equal(duel.actor.skillActive, true);
  assert.equal(duel.actor.getStatusEffects?.(duel.actor)[0].label, '재정비');
  close(duel.strike(20), 14);
  close(duel.strike(10), 10);
  duel.update(0.65);
  assert.equal(duel.actor.skillActive, false);
}

{
  const duel = setup(character('yunji'));
  duel.cast();
  duel.contact();
  duel.contact();
  close(duel.strike(10), 0);
  duel.contact();
  close(duel.strike(10), 10);

  duel.update(0.65);
  duel.cast();
  duel.ctx.applyStun(duel.enemy, duel.actor, 1);
  assert.equal(duel.actor.isStunned, true);
  duel.update(BATTLE_STEP);
  close(duel.strike(10), 10);
}

{
  const duel = setup(character('yunji'));
  duel.actor.teamId = 1;
  duel.enemy.teamId = 2;
  duel.game['teamGameType'] = 'control';
  duel.cast();
  duel.game['finishDefeat'](duel.actor, duel.enemy, duel.ctx);
  assert.deepEqual(getCharacterStatusEffects(duel.actor, 0, duel.ctx.characters), []);
  duel.game['respawnObjectivePlayers'](30);
  assert.equal(duel.actor.isDead, false);
  assert.equal(duel.actor.skillActive, false);
  close(duel.strike(10), 10);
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

const seunDuel = [createCharacterState(character('seun'), 0, 2, arena.width, arena.height),
  createCharacterState({ ...dummy, isPhysicsAnchored: () => true }, 1, 2, arena.width, arena.height)] as const;
Object.assign(seunDuel[0], { x: 315, y: 300 });
Object.assign(seunDuel[1], { x: 435, y: 300 });
const seunFrames = recording.recordDuel([...seunDuel], 20261207).frames;
const phaseLabels = new Set<string>();
let recordedGrasp = false;
for (const snapshot of seunFrames) {
  const frame = restoreDuelReferences(JSON.parse(snapshot) as DuelFrame);
  const activeSeun = frame.characters.find((fighter) => fighter.id === 'seun');
  if (!activeSeun) continue;
  const target = frame.characters.find((fighter) => fighter.stunHeldBy === activeSeun);
  if (target) {
    recordedGrasp ||= character('seun').getStatusEffectsOnTarget?.(activeSeun, target, 90 - frame.roundTimer)
      .some((effect) => effect.label === '복마어주자 · 기절') ?? false;
  }
  for (const entry of character('seun').getStatusEffects?.(activeSeun, 90 - frame.roundTimer) ?? []) {
    phaseLabels.add(entry.label);
  }
}
assert.ok(phaseLabels.has('영역전개 준비') && phaseLabels.has('술식 소진'));
assert.ok(recordedGrasp);
assert.ok([...phaseLabels].some((label) => /^복마어주자 · [1-5]\/6$/.test(label)));
const legacyDomainSeun = Object.assign({ ...seunDuel[0] }, { technique: { phase: 'active', startedAt: 0, pulses: 8 } });
assert.equal(character('seun').getStatusEffects?.(legacyDomainSeun, 3.6)?.[0].label, '복마어주자 · 8/10');
const legacySeun = Object.assign({ ...seunDuel[0] }, { crosscut: { x: 300, y: 300, heading: 0, fired: 2, nextAt: 2.5 } });
assert.equal(character('seun').getStatusEffects?.(legacySeun, 2)?.[0].label, '교차 참격 · 2/4');
console.log(`Verified ${roster.size} registered characters, damage matchups, team boundaries, collision, 30/60/120 Hz inputs and seeded replays.`);
