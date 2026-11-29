import assert from 'node:assert/strict';
import { createCharacterState } from '../src/characterManager.ts';
import type { CharacterConfig, CharacterState } from '../src/characters/character.interface.ts';
import { gaeunConfig } from '../src/characters/gaeun/normal.ts';
import { yunjiConfig } from '../src/characters/yunji/normal.ts';
import {
  CONSUMABLE_ITEMS, EQUIPMENT_ITEMS, equipmentBonus, grantEquipment, itemDamageMultiplier, itemMovementMultiplier,
  takeConsumableDrop,
  type BattleInventory,
} from '../src/maingame/battleItems.ts';
import { GameLounge } from '../src/maingame/gameLounge.ts';

const size = { width: 800, height: 600 };
const config: CharacterConfig = {
  id: 'fixture', name: 'Fixture', maxHp: 100, speed: 1, attackPower: 10, baseAttackRange: 0,
  skillName: '', skillDescription: '', color: '#fff', skillChargeRate: 0, role: 'Guardian', detailedDescription: '',
};

function fighter(id: string, index: number) {
  return createCharacterState({ ...config, id }, index, 2, size.width, size.height);
}

function makeArena(battleItems: boolean, characters = [fighter('first', 0), fighter('second', 1)]) {
  const arena = new GameLounge(size, () => {}, () => {}, () => {});
  arena.init(characters, 1, 'deathmatch', { battleItems });
  return arena;
}

function freeze(fighters: CharacterState[]) {
  for (const char of fighters) char.vx = char.vy = 0;
}

assert.equal(EQUIPMENT_ITEMS.length, 22);
assert.equal(Object.keys(CONSUMABLE_ITEMS).length, 8);
assert.equal(new Set([...EQUIPMENT_ITEMS, ...Object.values(CONSUMABLE_ITEMS)].map((item) => item.name)).size, 30);

const equipped = fighter('equipped', 0);
assert.equal(grantEquipment(equipped, () => 0).name, EQUIPMENT_ITEMS[0].name);
assert.equal(grantEquipment(equipped, () => 0).name, EQUIPMENT_ITEMS[1].name);
assert.equal(grantEquipment(equipped, () => 0).replaced, EQUIPMENT_ITEMS[0].name);
assert.deepEqual(equipped.battleItems?.equipment, EQUIPMENT_ITEMS.slice(1, 3));
for (let draw = 0; draw < 2; draw++) {
  assert.equal(takeConsumableDrop(equipped, { consumable: 'pulse', x: 0, y: 0 }), CONSUMABLE_ITEMS.pulse.name);
}
assert.equal(equipped.battleItems?.consumables.pulse, 2);

const clone = fighter('eunsu_clone_1', 0);
const eliminated = fighter('eliminated', 1);
eliminated.hp = 0;
eliminated.isDead = true;
const timedArena = makeArena(true, [fighter('first', 0), fighter('second', 1), clone, eliminated]);
const timedFighters = timedArena['characters'];
timedFighters[2].y = 80;
timedArena['update'](3);
freeze(timedFighters);
timedArena['update'](14.9);
assert.ok(timedFighters.every((char) => !char.battleItems));
timedArena['update'](0.1);
assert.ok(timedFighters.slice(0, 2).every((char) => char.battleItems));
assert.ok(timedFighters.slice(2).every((char) => !char.battleItems));
assert.ok(timedFighters.slice(0, 2).every((char) => char.battleItems?.equipment.length === 1));
assert.ok(timedFighters.slice(0, 2).every((char) => Object.keys(char.battleItems?.consumables ?? {}).length === 0));
assert.equal(timedArena['itemSupply']?.drop, undefined);
assert.equal(timedArena.getDroppedConsumable(), undefined);
assert.equal(timedArena['itemSupply']?.equipmentTimeLeft, 15);

const savedRandom = Math.random;
const consumableNames = Object.keys(CONSUMABLE_ITEMS);
const dropRolls = [(consumableNames.indexOf('sprint') + 0.5) / consumableNames.length, 0.5, 0.5];
try {
  Math.random = () => dropRolls.shift() ?? 0.5;
  timedArena['update'](5);
} finally {
  Math.random = savedRandom;
}
const supplyDrop = timedArena['itemSupply']?.drop;
assert.deepEqual(supplyDrop, { consumable: 'sprint', x: 400, y: 300 });
assert.equal(timedArena.getDroppedConsumable()?.description, CONSUMABLE_ITEMS.sprint.description);
Object.assign(timedFighters[2], { x: 400, y: 300 });
timedArena['update'](0);
assert.equal(timedArena['itemSupply']?.drop, supplyDrop, 'A clone cannot collect drops');
Object.assign(timedFighters[2], { x: 610, y: 80 });
Object.assign(timedFighters[0], { x: 440, y: 300, airborneHeight: 1 });
timedArena['update'](0);
assert.equal(timedArena['itemSupply']?.drop, supplyDrop, 'An airborne fighter cannot collect drops');
Object.assign(timedFighters[0], { airborneHeight: 0 });
Object.assign(timedFighters[1], { x: 355, y: 300 });
timedArena['update'](0);
assert.equal(timedArena['itemSupply']?.drop, undefined);
assert.equal(timedArena.getDroppedConsumable(), undefined);
assert.equal(timedFighters[0].battleItems?.consumables.sprint, 1);
assert.equal(timedFighters[1].battleItems?.consumables.sprint, undefined);

timedArena['update'](72);
assert.equal(timedArena['itemSupply']?.equipmentTimeLeft, 13);
assert.equal(timedArena['itemSupply']?.dropTimeLeft, 8);
assert.equal(timedArena['isGameOver'], false);
assert.equal(timedArena['roundTimer'], 90);

timedArena.init([fighter('first', 0), fighter('second', 1)]);
timedArena['update'](3);
freeze(timedArena['characters']);
timedArena['update'](91);
assert.equal(timedArena['itemSupply'], undefined);
assert.ok(timedArena['characters'].every((char) => !char.battleItems));
assert.equal(timedArena['isGameOver'], true);

const arena = makeArena(true);
arena['update'](3);
const [attacker, target] = arena['characters'];
freeze(arena['characters']);
const inventory = (equipment: number[], consumables: BattleInventory['consumables'] = {}): BattleInventory => ({
  equipment: equipment.map((index) => EQUIPMENT_ITEMS[index]), consumables, sprintTimeLeft: 0,
});
attacker.battleItems = inventory([4, 6], { oil: 1, coolant: 1, pulse: 1 });
target.battleItems = inventory([2, 7], { ward: 1 });
const dispatch = arena['getBehaviorContext']();
assert.equal(dispatch.dealDamage(attacker, target, 1, { kind: 'fixedHp' }), true);
assert.ok(attacker.battleItems.consumables.oil && target.battleItems.consumables.ward);
arena['performBasicAttack'](attacker, target);
assert.ok(Math.abs(attacker.baseAttackCooldown - 0.73) < 1e-8);
assert.ok(Math.abs(attacker.skillGauge - 23.5) < 1e-8);
assert.ok(Math.abs(target.hp - (99 - (14 * 0.84 - 8))) < 1e-8);
assert.deepEqual(attacker.battleItems.consumables, {});
assert.deepEqual(target.battleItems.consumables, {});

attacker.battleItems = inventory([0, 3], { battery: 1, medkit: 1, sprint: 1 });
attacker.hp = 30;
attacker.skillGauge = 50;
attacker.x = attacker.radius + 1;
attacker.vx = -5;
arena['update'](1 / 60);
assert.equal(attacker.hp, 42);
assert.equal(attacker.skillGauge, 71.5);
assert.equal(attacker.battleItems.sprintTimeLeft, 4);
assert.equal(itemMovementMultiplier(attacker), 1.23);
freeze(arena['characters']);
arena['update'](4);
assert.equal(itemMovementMultiplier(attacker), 1.08);

attacker.battleItems = inventory([16, 19]);
assert.equal(itemDamageMultiplier(target, attacker, 'melee'), 0.9);
assert.equal(equipmentBonus(attacker, 'knockoutCharge'), 15);
dispatch.dealDamage(attacker, target, 200, { kind: 'projectile' });
assert.equal(attacker.skillGauge, 86.5);

const skillAmp = EQUIPMENT_ITEMS.findIndex((item) => item.stats?.skillDamage);
const skillGuard = EQUIPMENT_ITEMS.findIndex((item) => item.stats?.skillGuard);
assert.ok(skillAmp >= 0 && skillGuard >= 0);

const leapArena = makeArena(true, [
  createCharacterState(gaeunConfig, 0, 2, size.width, size.height),
  createCharacterState({ ...config, damageTakenPercent: { impact: 105 } }, 1, 2, size.width, size.height),
]);
const [leaper, landingTarget] = leapArena['characters'];
leaper.battleItems = inventory([skillAmp], { rune: 1 });
landingTarget.battleItems = inventory([skillGuard]);
Object.assign(leaper, { x: 320, y: 300 });
Object.assign(landingTarget, { x: 400, y: 300 });
const leapContext = leapArena['getBehaviorContext']();
leapArena['performBasicAttack'](leaper, landingTarget);
assert.equal(landingTarget.hp, 87);
leapContext.dealDamage(leaper, landingTarget, 1, { kind: 'fixedHp', fromSkill: true });
assert.equal(landingTarget.hp, 86);
assert.equal(leaper.battleItems.consumables.rune, 1);
landingTarget.onTakeDamage = (_target, _attacker, damage) => ({ finalDamage: damage, blocked: true });
leapArena['triggerSkill'](leaper);
leaper.onUpdate?.(leaper, 1.2, leapContext);
assert.equal(landingTarget.hp, 86);
assert.equal(leaper.battleItems.consumables.rune, 1);
landingTarget.onTakeDamage = undefined;
leapArena['triggerSkill'](leaper);
leaper.onUpdate?.(leaper, 1.2, leapContext);
assert.ok(Math.abs(landingTarget.hp - 60.01) < 1e-8);
assert.equal(leaper.battleItems.consumables.rune, undefined);

const crescentArena = makeArena(true, [createCharacterState(yunjiConfig, 0, 2, size.width, size.height), fighter('foe', 1)]);
const [yunji, markedFighter] = crescentArena['characters'];
yunji.battleItems = inventory([skillAmp], { rune: 1 });
const crescentContext = crescentArena['getBehaviorContext']();
crescentArena['triggerSkill'](yunji);
yunji.onCollisionWithTarget?.(yunji, markedFighter, crescentContext);
crescentArena['performBasicAttack'](yunji, markedFighter);
assert.equal(markedFighter.hp, 84, 'A buffed basic attack is still a basic attack');
assert.equal(yunji.battleItems.consumables.rune, 1);
yunji.onUpdate?.(yunji, yunji.skillDurationLeft, crescentContext);
assert.equal(yunji.skillActive, false);
assert.ok(Math.abs(markedFighter.hp - 63.1) < 1e-8, 'Delayed skill damage still benefits from skill items');
assert.equal(yunji.battleItems.consumables.rune, undefined);

console.log('Battle items verified: 22 equipment, 8 consumables, supply, and skill damage interactions.');
