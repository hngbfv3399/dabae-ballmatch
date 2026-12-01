import assert from 'node:assert/strict';
import { createCharacterState } from '../src/characterManager.ts';
import type { CharacterConfig, CharacterState } from '../src/characters/character.interface.ts';
import { doyunConfig } from '../src/characters/doyun/normal.ts';
import { gaeunConfig } from '../src/characters/gaeun/normal.ts';
import { hyeonkunConfig } from '../src/characters/hyeonkun/normal.ts';
import { mongshilConfig } from '../src/characters/mongshil/normal.ts';
import { myeongseokConfig } from '../src/characters/myeongseok/normal.ts';
import { suConfig } from '../src/characters/su/normal.ts';
import { yunjiConfig } from '../src/characters/yunji/normal.ts';
import {
  CONSUMABLE_ITEMS, EQUIPMENT_ITEMS, ITEM_GRADES, equipStartingItems, equipmentBonus, getBasicAttackStats, getDefense, itemDamageMultiplier, itemMovementMultiplier,
  takeConsumableDrop,
  type BattleInventory,
} from '../src/maingame/battleItems.ts';
import { restoreDuelReferences, type DuelFrame } from '../src/maingame/duelPlayback.ts';
import { GameLounge } from '../src/maingame/gameLounge.ts';

const size = { width: 800, height: 600 };
const config: CharacterConfig = {
  id: 'fixture', name: 'Fixture', maxHp: 100, speed: 1, attackPower: 10, baseAttackRange: 0,
  skillName: '', skillDescription: '', color: '#fff', skillChargeRate: 0, role: 'Guardian', detailedDescription: '',
};

function fighter(id: string, index: number) {
  return createCharacterState({ ...config, id }, index, 2, size.width, size.height);
}

function makeArena(consumableDrops: boolean, characters = [fighter('first', 0), fighter('second', 1)]) {
  const arena = new GameLounge(size, () => {}, () => {}, () => {});
  arena.init(characters, 1, 'deathmatch', { startingEquipment: consumableDrops, consumableDrops });
  return arena;
}

function freeze(fighters: CharacterState[]) {
  for (const char of fighters) char.vx = char.vy = 0;
}

assert.equal(EQUIPMENT_ITEMS.length, 57);
assert.equal(Object.keys(CONSUMABLE_ITEMS).length, 8);
const allItems = [...EQUIPMENT_ITEMS, ...Object.values(CONSUMABLE_ITEMS)];
assert.equal(new Set(allItems.map((item) => item.name)).size, 65);
assert.ok(allItems.every((item) => Object.hasOwn(ITEM_GRADES, item.grade)));
assert.deepEqual(Object.keys(ITEM_GRADES).map((grade) => EQUIPMENT_ITEMS.slice(47).filter((item) => item.grade === grade).length), [2, 3, 2, 3]);

for (const [roll, grade] of [[0, 'common'], [0.5263, 'common'], [0.5264, 'uncommon'], [0.8421, 'uncommon'], [0.8422, 'rare'], [0.99, 'rare']] as const) {
  const graded = fighter('graded', 0);
  const rolls = [0.99, roll, 0, roll, 0];
  equipStartingItems(graded, () => rolls.shift()!);
  const equipment = graded.battleItems?.equipment ?? [];
  assert.deepEqual(equipment.map((item) => item.grade), ['heroic', grade, grade]);
  assert.equal(new Set(equipment.map((item) => item.name)).size, 3);
}

const heroicItems = EQUIPMENT_ITEMS.filter((item) => item.grade === 'heroic');
assert.equal(heroicItems.length, 5);
for (const [index, heroicItem] of heroicItems.entries()) {
  const heroic = fighter('heroic', 0);
  const rolls = [(index + 0.5) / heroicItems.length, 0, 0, 0, 0];
  equipStartingItems(heroic, () => rolls.shift()!);
  assert.equal(heroic.battleItems?.equipment[0], heroicItem);
}

const equipped = fighter('equipped', 0);
equipStartingItems(equipped, () => 0);
assert.deepEqual(equipped.battleItems?.equipment, [heroicItems[0], ...EQUIPMENT_ITEMS.slice(0, 2)]);
assert.equal(getDefense(equipped), 0);
equipped.hp = 50;
assert.equal(getDefense(equipped), 2);
assert.ok(Math.abs(itemMovementMultiplier(equipped) - 1.2) < 1e-8);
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
const startingEquipment = timedFighters.slice(0, 2).map((char) => [...(char.battleItems?.equipment ?? [])]);
for (const equipment of startingEquipment) {
  assert.equal(equipment.length, 3);
  assert.equal(equipment.filter((item) => item.grade === 'heroic').length, 1);
}
assert.ok(timedFighters.slice(2).every((char) => !char.battleItems));
assert.ok(timedFighters.slice(0, 2).every((char) => Object.keys(char.battleItems?.consumables ?? {}).length === 0));
timedFighters[2].y = 80;
timedArena['update'](3);
freeze(timedFighters);
assert.equal(timedArena['itemSupply']?.dropTimeLeft, 20);
timedArena['update'](19.9);
assert.deepEqual(timedFighters.slice(0, 2).map((char) => char.battleItems?.equipment), startingEquipment);
assert.equal(timedArena['itemSupply']?.drop, undefined);
assert.equal(timedArena.getDroppedConsumable(), undefined);

const savedRandom = Math.random;
const consumableNames = Object.keys(CONSUMABLE_ITEMS);
const dropRolls = [(consumableNames.indexOf('sprint') + 0.5) / consumableNames.length, 0.5, 0.5];
try {
  Math.random = () => dropRolls.shift() ?? 0.5;
  timedArena['update'](0.1);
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

timedArena['update'](65);
assert.deepEqual(timedFighters.slice(0, 2).map((char) => char.battleItems?.equipment), startingEquipment);
assert.ok(Math.abs((timedArena['itemSupply']?.dropTimeLeft ?? 0) - 15) < 1e-8);
assert.equal(timedArena['isGameOver'], false);
assert.ok(Math.abs(timedArena['roundTimer'] - 5) < 1e-8);
timedFighters[0].hp = 40;
timedFighters[1].hp = 80;
timedArena['update'](5);
assert.equal(timedArena['roundTimer'], 0);
assert.equal(timedArena['isRunning'], false);
assert.equal(timedArena['winnerCharacter'], timedFighters[1]);
assert.deepEqual(timedFighters.slice(0, 2).map(({ hp, rank }) => ({ hp, rank })), [{ hp: 40, rank: 2 }, { hp: 80, rank: 1 }]);
assert.equal(timedArena.getDroppedConsumable(), undefined);

timedArena.init([fighter('first', 0), fighter('second', 1)]);
assert.equal(timedArena['itemSupply'], undefined);
assert.ok(timedArena['characters'].every((char) => char.battleItems?.equipment.length === 3));
timedArena['update'](3);
freeze(timedArena['characters']);
timedArena['update'](91);
assert.equal(timedArena['isGameOver'], true);
assert.equal(timedArena['winnerCharacter'], null, 'Equal highest remaining HP is a draw');
assert.ok(timedArena['characters'].every(({ hp, maxHp }) => hp === maxHp));

const finalTickArena = makeArena(false);
const [finalAttacker, finalTarget] = finalTickArena['characters'];
finalTickArena['update'](3);
freeze(finalTickArena['characters']);
finalTickArena['update'](89.5);
finalAttacker.onUpdate = (char, dt, context) => {
  assert.equal(dt, 0.5, 'Only time left in the round can be simulated');
  context.dealDamage(char, finalTarget, 1);
};
finalTickArena['update'](1);
assert.equal(finalTickArena['winnerCharacter'], finalAttacker);
assert.equal(finalTarget.hp, 99, 'Final tick damage is included in the HP decision');

const red = Object.assign(fighter('red', 0), { teamId: 1 });
const blue = Object.assign(fighter('blue', 1), { teamId: 2 });
const teamArena = new GameLounge(size, () => {}, () => {}, () => {});
try {
  Math.random = () => 0;
  teamArena.init([red, blue]);
  const [redFighter, blueFighter] = teamArena['characters'];
  assert.equal(redFighter.battleItems?.equipment.length, 3);
  assert.equal(blueFighter.battleItems?.equipment.length, 3);
  assert.equal(itemMovementMultiplier(redFighter), 1.08);
  teamArena['getBehaviorContext']().dealDamage(redFighter, blueFighter, 10, { kind: 'melee' });
  assert.equal(blueFighter.hp, 89.4, 'Starting gear applies immediately in manually selected team deathmatch');
  takeConsumableDrop(redFighter, { consumable: 'pulse', x: 0, y: 0 });
  assert.equal(red.battleItems, undefined, 'Starting gear does not mutate pre-match fighters');

  Math.random = () => 0.99;
  teamArena.init([red, blue]);
  const [newRedFighter] = teamArena['characters'];
  assert.equal(newRedFighter.battleItems?.equipment[0].name, '돌격 군화');
  assert.deepEqual(newRedFighter.battleItems?.consumables, {});

  for (const mode of ['control', 'relic'] as const) {
    teamArena.init([red, blue], 1, mode);
    const [respawning, opponent] = teamArena['characters'];
    const equipment = respawning.battleItems?.equipment;
    assert.equal(equipment?.length, 3);
    assert.equal(opponent.battleItems?.equipment.length, 3);
    assert.equal(teamArena['itemSupply'], undefined);
    Object.assign(respawning, { isDead: true, hp: 0, respawnTimeLeft: 0 });
    teamArena['respawnObjectivePlayers'](0);
    assert.equal(respawning.hp, respawning.maxHp);
    assert.equal(respawning.battleItems?.equipment, equipment);
  }
} finally {
  Math.random = savedRandom;
}

const timeoutTeams = [
  Object.assign(fighter('red1', 0), { teamId: 1, hp: 80, x: 70, y: 70 }),
  Object.assign(fighter('red2', 0), { teamId: 1, hp: 5, x: 70, y: 530 }),
  Object.assign(fighter('blue1', 1), { teamId: 2, hp: 45, x: 730, y: 70 }),
  Object.assign(fighter('blue2', 1), { teamId: 2, hp: 45, x: 730, y: 530 }),
  Object.assign(fighter('eunsu_clone_2', 0), { teamId: 1, x: 400, y: 530 }),
];
for (const mode of ['deathmatch', 'control', 'relic'] as const) {
  teamArena.init(timeoutTeams, 1, mode, { startingEquipment: false });
  teamArena['update'](3);
  freeze(teamArena['characters']);
  teamArena['controlScores'].red = 50;
  teamArena['update'](90);
  assert.equal(teamArena['roundTimer'], 0, mode);
  assert.equal(teamArena['isRunning'], false, mode);
  assert.equal(teamArena['winnerCharacter']?.teamId, 2, `${mode} uses total living player HP (85 vs 90)`);
}

teamArena.init(timeoutTeams.map((char) => char.id === 'red2' ? { ...char, hp: 10 } : char), 1, 'deathmatch');
teamArena['update'](3);
freeze(teamArena['characters']);
teamArena['update'](90);
assert.equal(teamArena['winnerCharacter'], null, 'Equal team HP totals are a draw');

teamArena.init([red, blue], 1, 'control');
teamArena['update'](3);
const [capturing, distant] = teamArena['characters'];
Object.assign(capturing, teamArena['controlPoint']);
Object.assign(distant, { x: 730, y: 530 });
freeze(teamArena['characters']);
teamArena['controlScores'].red = 99;
teamArena['update'](0.2);
assert.equal(teamArena['winnerCharacter']?.teamId, 1, 'An objective win can end the match early');
assert.ok(teamArena['roundTimer'] > 0);

const practiceArena = new GameLounge(size, () => {}, () => {}, () => {});
practiceArena.init([fighter('first', 0), fighter('dummy', 1)]);
assert.equal(practiceArena['characters'][0].battleItems?.equipment.length, 3);
assert.equal(practiceArena['characters'][1].battleItems, undefined);
practiceArena['update'](3);
freeze(practiceArena['characters']);
practiceArena['update'](91);
assert.equal(practiceArena['isGameOver'], false);

const predictionArena = new GameLounge(size, () => {}, () => {}, () => {});
const duel = predictionArena.recordDuel([
  Object.assign(fighter('first', 0), { hp: 75, attackPower: 0 }),
  Object.assign(fighter('second', 1), { hp: 65, attackPower: 0 }),
]);
const firstFrame = restoreDuelReferences(JSON.parse(duel.frames[0]) as DuelFrame);
assert.equal(firstFrame.roundTimer, 90);
assert.equal(predictionArena['itemSupply'], undefined);
assert.equal(duel.winnerId, 'first');
const lastFrame = restoreDuelReferences(JSON.parse(duel.frames.at(-1)!) as DuelFrame);
assert.equal(lastFrame.roundTimer, 0);
assert.equal(lastFrame.isGameOver, true);
assert.deepEqual(lastFrame.characters.map(({ hp }) => hp), [75, 65]);
for (const [index, { battleItems }] of firstFrame.characters.entries()) {
  const equipment = battleItems?.equipment ?? [];
  assert.equal(equipment.length, 3);
  assert.equal(equipment.filter(({ grade }) => grade === 'heroic').length, 1);
  assert.deepEqual(equipment, duel.characters[index].battleItems?.equipment);
}

const arena = makeArena(false);
arena['update'](3);
const [attacker, target] = arena['characters'];
freeze(arena['characters']);
const inventory = (equipment: number[], consumables: BattleInventory['consumables'] = {}): BattleInventory => ({
  equipment: equipment.map((index) => EQUIPMENT_ITEMS[index]), consumables, sprintTimeLeft: 0,
});
function itemIndex(name: string) {
  const index = EQUIPMENT_ITEMS.findIndex((item) => item.name === name);
  assert.ok(index >= 0, name);
  return index;
}

const knuckle = itemIndex('연철 너클');
const hilt = itemIndex('결전 칼자루');
const armor = itemIndex('경량 흉갑');
const statsArena = makeArena(false);
const [statAttacker, armored] = statsArena['characters'];
statAttacker.battleItems = inventory([knuckle, hilt]);
armored.battleItems = inventory([armor]);
armored.damageTakenPercent = { melee: 110 };
assert.deepEqual(getBasicAttackStats(statAttacker), { attackPower: 14, criticalChance: 0.06, criticalMultiplier: 1.5 });
assert.equal(getDefense(armored), 2);
try {
  Math.random = () => 0.05;
  statsArena['performBasicAttack'](statAttacker, armored);
} finally {
  Math.random = savedRandom;
}
assert.ok(Math.abs(armored.hp - 78.9) < 1e-8, 'Critical damage precedes matchup and flat defense');
const statContext = statsArena['getBehaviorContext']();
statContext.dealDamage(statAttacker, armored, 2, { kind: 'melee' });
assert.ok(Math.abs(armored.hp - 77.9) < 1e-8, 'Flat defense leaves at least 1 damage');
statContext.dealDamage(statAttacker, armored, 0.5, { kind: 'melee' });
assert.ok(Math.abs(armored.hp - 77.35) < 1e-8, 'Existing damage below 1 is preserved');
statContext.dealDamage(statAttacker, armored, 4, { kind: 'fixedHp', fromSkill: true });
assert.ok(Math.abs(armored.hp - 73.35) < 1e-8, 'Flat defense does not reduce special damage');
statAttacker.battleItems = inventory([armor]);
assert.equal(statAttacker.attackPower, 10);
assert.equal(getBasicAttackStats(statAttacker).attackPower, 10);
assert.equal(getBasicAttackStats(statAttacker).criticalChance, 0);

const sniper = createCharacterState(suConfig, 0, 2, size.width, size.height);
sniper.battleItems = inventory([knuckle, hilt]);
assert.equal(getBasicAttackStats(sniper).attackPower, 0);
assert.equal(getBasicAttackStats(sniper).criticalChance, 0);
assert.equal(getBasicAttackStats(createCharacterState(mongshilConfig, 0, 2, size.width, size.height)).criticalChance, 0.1);

const projectileArena = makeArena(false, [createCharacterState(hyeonkunConfig, 0, 2, size.width, size.height), fighter('foe', 1)]);
const [thrower, projectileTarget] = projectileArena['characters'];
Object.assign(thrower, { x: 320, y: 300 });
Object.assign(projectileTarget, { x: 400, y: 300 });
thrower.battleItems = inventory([hilt]);
assert.equal(getBasicAttackStats(thrower).criticalChance, 0.21);
projectileArena['performBasicAttack'](thrower, projectileTarget);
thrower.battleItems = inventory([armor]);
try {
  Math.random = () => 0.2;
  thrower.onUpdate?.(thrower, 0.2, projectileArena['getBehaviorContext']());
} finally {
  Math.random = savedRandom;
}
assert.equal(projectileTarget.hp, 79, 'In-flight basic attacks retain the launch equipment stats');

const bowlingArena = makeArena(false, [createCharacterState(myeongseokConfig, 0, 2, size.width, size.height), fighter('foe', 1)]);
const [bowler, bowlingTarget] = bowlingArena['characters'];
Object.assign(bowler, { x: 320, y: 300 });
Object.assign(bowlingTarget, { x: 400, y: 300 });
bowler.battleItems = inventory([knuckle]);
bowlingArena['performBasicAttack'](bowler, bowlingTarget);
bowler.onUpdate?.(bowler, 0.2, bowlingArena['getBehaviorContext']());
assert.equal(bowlingTarget.hp, 84);

const dunkArena = makeArena(false, [createCharacterState(doyunConfig, 0, 2, size.width, size.height), fighter('foe', 1)]);
const [dunker, dunkTarget] = dunkArena['characters'];
Object.assign(dunker, { x: 320, y: 300 });
Object.assign(dunkTarget, { x: 400, y: 300 });
dunker.battleItems = inventory([knuckle]);
dunkArena['triggerSkill'](dunker);
dunker.onCollisionWithTarget?.(dunker, dunkTarget, dunkArena['getBehaviorContext']());
assert.equal(dunkTarget.hp, 72, 'Attack power also feeds skills that scale with attack power');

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

const leapArena = makeArena(false, [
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

const crescentArena = makeArena(false, [createCharacterState(yunjiConfig, 0, 2, size.width, size.height), fighter('foe', 1)]);
const [yunji, markedFighter] = crescentArena['characters'];
yunji.battleItems = inventory([knuckle, skillAmp], { rune: 1 });
const crescentContext = crescentArena['getBehaviorContext']();
crescentArena['triggerSkill'](yunji);
for (let bounce = 0; bounce < 3; bounce++) yunji.onWallCollision?.(yunji, crescentContext);
yunji.onCollisionWithTarget?.(yunji, markedFighter, crescentContext);
crescentArena['performBasicAttack'](yunji, markedFighter);
assert.equal(markedFighter.hp, 84, 'Wall charge leaves equipment-adjusted basic attack damage at 16');
assert.equal(yunji.battleItems.consumables.rune, 1);
yunji.battleItems = inventory([skillAmp], { rune: 1 });
yunji.onUpdate?.(yunji, yunji.skillDurationLeft, crescentContext);
assert.equal(yunji.skillActive, false);
assert.ok(Math.abs(markedFighter.hp - 25.7) < 1e-8, 'Detonation uses the stored attack power and current skill items');
assert.equal(yunji.battleItems.consumables.rune, undefined);

console.log('Battle items verified: 57 equipment, 8 consumables, heroic starting loadouts, drop timing, and combat stats.');
