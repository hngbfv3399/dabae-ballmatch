import assert from 'node:assert/strict';
import { availableCharacters, createCharacterState } from '../src/characterManager';
import type { CharacterConfig, CharacterState } from '../src/characters/character.interface';
import { doyunConfig } from '../src/characters/doyun/normal';
import { hyeonkunConfig } from '../src/characters/hyeonkun/normal';
import { mongshilConfig } from '../src/characters/mongshil/normal';
import { suConfig } from '../src/characters/su/normal';
import { yunjiConfig } from '../src/characters/yunji/normal';
import { createSeededRandom } from '../src/balance/simulator';
import {
  advanceBattleItems, drawStartingEquipment, EQUIPMENT_SLOT_COUNT, HEROIC_SLOT_COUNT, getBasicAttackStats, getEquipmentAllocationOdds, getDefense, getItemAttackInterval, isLegalLoadout,
  itemKnockbackMultiplier, itemMovementMultiplier, onEquipmentContact, onEquipmentWall, setEquipment, supportsEquipment,
} from '../src/maingame/battleItems';
import {
  describeEquipment, describeRecordedEquipment, EQUIPMENT_CATEGORIES, EQUIPMENT_ITEMS, type EquipmentItem,
} from '../src/maingame/equipmentCatalog';
import { CHARACTER_EQUIPMENT_FIT } from '../src/maingame/equipmentFit';
import { restoreDuelReferences, type DuelFrame } from '../src/maingame/duelPlayback';
import { GameLounge } from '../src/maingame/gameLounge';

const size = { width: 800, height: 600 };
const config: CharacterConfig = {
  id: 'fixture', name: 'Fixture', maxHp: 100, speed: 1, attackPower: 10, baseAttackRange: 0,
  skillName: '', skillDescription: '', color: '#fff', skillChargeRate: 0, role: 'Guardian', detailedDescription: '',
};
const noFeedback = () => {};
const savedRandom = Math.random;
const item = (id: string) => {
  const found = EQUIPMENT_ITEMS.find((equipment) => equipment.id === id);
  assert.ok(found, id);
  return found;
};
function equip(fighter: CharacterState, ...ids: string[]) {
  setEquipment(fighter, ids.map(item));
}
function close(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} !== ${expected}`);
}
function fighter(id: string, index: number) {
  return createCharacterState({ ...config, id }, index, 2, size.width, size.height);
}
function makeArena(startingEquipment = false, characters = [fighter('first', 0), fighter('second', 1)]) {
  const arena = new GameLounge(size, () => {}, () => {}, () => {});
  arena.init(characters, 1, 'deathmatch', { startingEquipment });
  return arena;
}
function freeze(fighters: CharacterState[]) {
  for (const char of fighters) char.vx = char.vy = 0;
}

assert.equal(new Set(EQUIPMENT_ITEMS.map(({ id }) => id)).size, EQUIPMENT_ITEMS.length);
assert.equal(new Set(EQUIPMENT_ITEMS.map(({ name }) => name)).size, EQUIPMENT_ITEMS.length);
assert.equal(EQUIPMENT_ITEMS.filter(({ grade }) => grade === 'heroic').length, 6);
assert.equal(EQUIPMENT_ITEMS.length, 24);
for (const entry of EQUIPMENT_ITEMS) {
  assert.ok(describeEquipment(entry).length > 0);
  assert.ok(entry.weight > 0 && Number.isInteger(entry.powerBudget));
  assert.ok(Object.hasOwn(EQUIPMENT_CATEGORIES, entry.category));
  if (entry.effect) {
    assert.ok(entry.effect.activationLimit > 0 && entry.effect.cooldown >= 0);
  }
}
assert.equal(describeRecordedEquipment({ name: '경량 흉갑', grade: 'common', description: '방어력 +2' }), '방어력 +2');
assert.deepEqual(Object.keys(CHARACTER_EQUIPMENT_FIT).sort(), availableCharacters.map(({ id }) => id).sort());
const seen = new Set<EquipmentItem>();
for (const character of availableCharacters) {
  const fit = CHARACTER_EQUIPMENT_FIT[character.id];
  const odds = getEquipmentAllocationOdds(character);
  const runtime = createCharacterState(character, 0, 2, size.width, size.height);
  assert.equal(runtime.damageSources, undefined);
  assert.deepEqual(getEquipmentAllocationOdds(runtime), odds);
  close([...odds.values()].reduce((sum, probability) => sum + probability, 0), EQUIPMENT_SLOT_COUNT);
  const heroicOdds = EQUIPMENT_ITEMS.filter(({ grade }) => grade === 'heroic').map(({ id }) => odds.get(id) ?? 0);
  assert.ok(heroicOdds.every((probability) => probability > 0));
  close(heroicOdds.reduce((sum, probability) => sum + probability, 0), HEROIC_SLOT_COUNT);
  for (const id of [...fit.featured, ...fit.limited]) assert.ok(supportsEquipment(character, item(id)), `${character.id}: ${id}`);
  const random = createSeededRandom(81);
  const secondRandom = createSeededRandom(81);
  const eligibleDraws = new Set<string>();
  const heroicPositions = new Set<number>();
  for (let draw = 0; draw < 300; draw++) {
    const gear = drawStartingEquipment(character, random);
    assert.deepEqual(gear, drawStartingEquipment(character, secondRandom));
    assert.equal(gear.length, 6);
    assert.equal(new Set(gear.map(({ id }) => id)).size, 6);
    assert.equal(gear.filter(({ grade }) => grade === 'heroic').length, 2);
    gear.forEach(({ grade }, index) => { if (grade === 'heroic') heroicPositions.add(index); });
    assert.ok(isLegalLoadout(gear));
    assert.ok(gear.every((entry) => supportsEquipment(character, entry)));
    for (const entry of gear) {
      seen.add(entry);
      eligibleDraws.add(entry.id);
    }
  }
  assert.equal(heroicPositions.size, EQUIPMENT_SLOT_COUNT, character.id);
  assert.equal(eligibleDraws.size, EQUIPMENT_ITEMS.filter((entry) => supportsEquipment(character, entry)).length, character.id);
}
assert.equal(seen.size, EQUIPMENT_ITEMS.length);
const fullLoadout = ['comeback-ember', 'barrier-crest', 'anchor-boots', 'arc-amplifier', 'breathing-loop', 'close-ring'];
assert.ok(isLegalLoadout(fullLoadout.map(item)));
assert.ok(!isLegalLoadout([...fullLoadout.slice(0, -2), 'emergency-lining', 'close-ring'].map(item)), 'Mitigation family is exclusive');
assert.ok(!isLegalLoadout(['ricochet-engine', 'comeback-ember', 'wall-generator', 'ballistic-plate', 'breathing-loop', 'close-ring'].map(item)), 'Wall family is exclusive');
assert.ok(!isLegalLoadout([...fullLoadout.slice(0, -1), 'duel-hilt'].map(item)), 'Categories cannot repeat');
assert.ok(!isLegalLoadout(['comeback-ember', 'impact-pad', ...fullLoadout.slice(2)].map(item)), 'Exactly two heroic slots are required');
assert.ok(!isLegalLoadout(['comeback-ember', 'barrier-crest', 'ricochet-engine', ...fullLoadout.slice(3)].map(item)), 'A third heroic item is invalid');
assert.ok(!isLegalLoadout(['comeback-ember', 'ricochet-engine', 'impact-pad', 'charge-coil', 'field-dressing', 'close-ring'].map(item)), 'Minimum budget is enforced');
assert.throws(() => equip(fighter('duplicate', 0), 'field-dressing', 'field-dressing'), /distinct/);
assert.equal(supportsEquipment(suConfig, item('iron-knuckle')), false);
assert.equal(supportsEquipment(suConfig, item('duel-hilt')), false);
assert.equal(supportsEquipment(suConfig, item('precision-sight')), true);
assert.equal(supportsEquipment(doyunConfig, item('precision-sight')), false);
const precisionArena = makeArena();
const [sharpshooter, precisionTarget] = precisionArena['characters'];
equip(sharpshooter, 'precision-sight');
const shot = precisionArena['getBehaviorContext']();
shot.dealDamage(sharpshooter, precisionTarget, 20, { kind: 'precision' });
shot.dealDamage(sharpshooter, precisionTarget, 4, { kind: 'fixedHp' });
close(precisionTarget.hp, 74.4);

const eliminated = Object.assign(fighter('eliminated', 1), { hp: 0, isDead: true });
const timedArena = makeArena(true, [fighter('first', 0), fighter('second', 1), fighter('eunsu_clone_1', 0), eliminated]);
const timedFighters = timedArena['characters'];
const startingEquipment = timedFighters.slice(0, 2).map((char) => char.battleItems!.equipment);
assert.ok(startingEquipment.every(isLegalLoadout));
assert.ok(timedFighters.slice(2).every((char) => !char.battleItems));
timedArena['update'](3);
freeze(timedFighters);
timedArena['update'](20);
assert.equal(timedArena['roundTimer'], 70);
timedArena['update'](65);
assert.deepEqual(timedFighters.slice(0, 2).map((char) => char.battleItems?.equipment), startingEquipment);
assert.equal(timedArena['isGameOver'], false);
assert.equal(timedArena['roundTimer'], 5);
timedFighters[0].hp = 40;
timedFighters[0].maxHp = 50;
timedFighters[0].totalDamageDealt = 1000;
timedFighters[1].hp = 80.4;
timedFighters[1].maxHp = 200;
timedArena['update'](5);
assert.equal(timedArena['roundTimer'], 0);
assert.equal(timedArena['isRunning'], false);
assert.equal(timedArena['winnerCharacter'], timedFighters[1], 'Higher absolute HP wins even with a lower HP ratio and MVP score');
assert.equal(timedFighters[0].isMvp, true);
assert.deepEqual(timedFighters.slice(0, 2).map(({ rank }) => rank), [2, 1]);

timedArena.init([fighter('first', 0), fighter('second', 1)]);
timedArena['update'](3);
freeze(timedArena['characters']);
timedArena['update'](91);
assert.equal(timedArena['winnerCharacter'], null, 'Equal highest remaining HP is a draw');

const red = Object.assign(fighter('red', 0), { teamId: 1 });
const blue = Object.assign(fighter('blue', 1), { teamId: 2 });
let lastTeamResultWasTimed = false;
const teamArena = new GameLounge(size, () => {}, (_winner, _characters, timed) => { lastTeamResultWasTimed = timed; }, () => {});
teamArena.init([red, blue]);
assert.ok(teamArena['characters'].every((char) => isLegalLoadout(char.battleItems!.equipment)));
assert.equal(red.battleItems, undefined, 'Starting gear does not mutate pre-match fighters');
for (const mode of ['control', 'relic'] as const) {
  teamArena.init([red, blue], 1, mode);
  const [respawning, opponent] = teamArena['characters'];
  assert.ok(isLegalLoadout(respawning.battleItems!.equipment) && isLegalLoadout(opponent.battleItems!.equipment));
  equip(respawning, 'emergency-core', 'pressure-seal');
  respawning.hp = 35;
  advanceBattleItems(respawning, 1, noFeedback);
  const inventory = respawning.battleItems!;
  inventory.effects['pressure-seal'].contacts = 2;
  teamArena['getBehaviorContext']().dealDamage(opponent, respawning, 200, { kind: 'fixedHp' });
  assert.equal(inventory.effects['pressure-seal'].contacts, 0);
  assert.equal(inventory.effects['emergency-core'].activations, 1);
  advanceBattleItems(respawning, 90, noFeedback);
  assert.equal(respawning.hp, 0);
  teamArena['respawnObjectivePlayers'](3);
  assert.equal(respawning.hp, respawning.maxHp);
  assert.equal(respawning.battleItems, inventory);
  respawning.hp = 35;
  advanceBattleItems(respawning, 1, noFeedback);
  assert.equal(respawning.hp, 35, 'Respawning does not refill per-match activations');
}
const finalTickArena = makeArena(false);
const [finalAttacker, finalTarget] = finalTickArena['characters'];
finalTickArena['update'](3);
freeze(finalTickArena['characters']);
finalTickArena['update'](89.5);
finalAttacker.onUpdate = (char, dt, context) => {
  assert.equal(dt, 0.5, 'Only time left in the round can be simulated');
  context.dealDamage(char, finalTarget, 1, { kind: 'melee' });
};
finalTickArena['update'](1);
assert.equal(finalTickArena['winnerCharacter'], finalAttacker);
assert.equal(finalTarget.hp, 99, 'Final tick damage is included in the HP decision');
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

teamArena.init(timeoutTeams.map((char) => char.id === 'red2' ? { ...char, hp: 10 } : char), 1, 'deathmatch', { startingEquipment: false });
teamArena['update'](3);
freeze(teamArena['characters']);
teamArena['update'](90);
const tiedTeamResult = teamArena['winnerCharacter'];
assert.equal(tiedTeamResult, null, 'Equal team HP totals are a draw');

for (const mode of ['control', 'relic'] as const) {
  teamArena.init([{ ...red, hp: 30 }, { ...blue, hp: 70 }], 1, mode, { startingEquipment: false });
  teamArena['update'](3);
  const [redPlayer, bluePlayer] = teamArena['characters'];
  freeze(teamArena['characters']);
  if (mode === 'control') {
    Object.assign(redPlayer, teamArena['controlPoint']);
    Object.assign(bluePlayer, { x: 50, y: 50 });
    teamArena['controlScores'].red = teamArena.getTeamObjectiveState().scoreToWin - 5;
  } else {
    redPlayer.relicGems = teamArena.getTeamObjectiveState().relicGoal;
    teamArena['relicWinningTeam'] = 1;
    teamArena['relicWinCountdown'] = 0.5;
  }
  lastTeamResultWasTimed = false;
  teamArena['roundTimer'] = 0.5;
  teamArena['update'](1);
  assert.equal(teamArena['winnerCharacter'], bluePlayer, `${mode} uses HP if the goal and time limit end on the same tick`);
  assert.equal(lastTeamResultWasTimed, true);
}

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
assert.equal(practiceArena['characters'][0].battleItems?.equipment.length, EQUIPMENT_SLOT_COUNT);
assert.equal(practiceArena['characters'][1].battleItems, undefined);
practiceArena['update'](3);
freeze(practiceArena['characters']);
practiceArena['update'](91);
assert.equal(practiceArena['isGameOver'], false);


const predictionArena = new GameLounge(size, () => {}, () => {}, () => {});
const duel = predictionArena.recordDuel([
  Object.assign(fighter('first', 0), { hp: 90, attackPower: 0 }),
  Object.assign(fighter('second', 1), { hp: 85, attackPower: 0 }),
]);
const firstFrame = restoreDuelReferences(JSON.parse(duel.frames[0]) as DuelFrame);
const lastFrame = restoreDuelReferences(JSON.parse(duel.frames.at(-1)!) as DuelFrame);
assert.equal(firstFrame.roundTimer, 90);
assert.equal(lastFrame.roundTimer, 0);
assert.equal(lastFrame.isGameOver, true);
assert.equal(duel.winnerId, 'first');
assert.deepEqual(lastFrame.characters.map(({ hp }) => hp), [90, 85]);
for (const [index, { battleItems }] of firstFrame.characters.entries()) {
  assert.ok(isLegalLoadout(battleItems!.equipment));
  assert.deepEqual(battleItems!.equipment, duel.characters[index].battleItems?.equipment);
}

const statsArena = makeArena();
const [statAttacker, armored] = statsArena['characters'];
equip(statAttacker, 'iron-knuckle', 'duel-hilt');
equip(armored, 'emergency-lining');
armored.hp = 50;
armored.damageTakenPercent = { melee: 110 };
assert.deepEqual(getBasicAttackStats(statAttacker), { attackPower: 11, criticalChance: 0.07, criticalMultiplier: 1.5 });
assert.equal(getDefense(armored), 1);
assert.equal(getItemAttackInterval(statAttacker), 1.14);
try {
  Math.random = () => 0.05;
  statsArena['performBasicAttack'](statAttacker, armored);
} finally {
  Math.random = savedRandom;
}
close(armored.hp, 32.3);
const statContext = statsArena['getBehaviorContext']();
statContext.dealDamage(statAttacker, armored, 1.2, { kind: 'melee' });
close(armored.hp, 31.3);
statContext.dealDamage(statAttacker, armored, 0.5, { kind: 'melee' });
close(armored.hp, 30.75);
statContext.dealDamage(statAttacker, armored, 4, { kind: 'fixedHp', fromSkill: true });
close(armored.hp, 26.75);
close(armored.battleItems!.effects['emergency-lining'].mitigated, 1.32);
assert.equal(statAttacker.attackPower, 10);

const sniper = createCharacterState(suConfig, 0, 2, size.width, size.height);
equip(sniper, 'iron-knuckle', 'duel-hilt');
assert.equal(getBasicAttackStats(sniper).attackPower, 0);
assert.equal(getBasicAttackStats(sniper).criticalChance, 0);
assert.equal(getBasicAttackStats(createCharacterState(mongshilConfig, 0, 2, size.width, size.height)).criticalChance, 0.1);

const projectileArena = makeArena(false, [createCharacterState(hyeonkunConfig, 0, 2, size.width, size.height), fighter('foe', 1)]);
const [thrower, projectileTarget] = projectileArena['characters'];
Object.assign(thrower, { x: 320, y: 300 });
Object.assign(projectileTarget, { x: 400, y: 300 });
equip(thrower, 'duel-hilt', 'iron-knuckle');
const launch = getBasicAttackStats(thrower);
projectileArena['performBasicAttack'](thrower, projectileTarget);
equip(thrower, 'emergency-lining');
try {
  Math.random = () => (thrower.criticalChance! + launch.criticalChance) / 2;
  thrower.onUpdate?.(thrower, 0.2, projectileArena['getBehaviorContext']());
} finally {
  Math.random = savedRandom;
}
assert.equal(projectileTarget.hp, 100 - Math.round(launch.attackPower * launch.criticalMultiplier));

const dunkArena = makeArena(false, [createCharacterState(doyunConfig, 0, 2, size.width, size.height), fighter('foe', 1)]);
const [dunker, dunkTarget] = dunkArena['characters'];
Object.assign(dunker, { x: 320, y: 300 });
Object.assign(dunkTarget, { x: 400, y: 300 });
equip(dunker, 'iron-knuckle');
dunkArena['triggerSkill'](dunker);
dunker.onCollisionWithTarget?.(dunker, dunkTarget, dunkArena['getBehaviorContext']());
assert.equal(dunkTarget.hp, 79, 'Attack-scaled skills use the equipment bonus on an in-range collision');

const crescentArena = makeArena(false, [createCharacterState(yunjiConfig, 0, 2, size.width, size.height), fighter('foe', 1)]);
const [yunji, marked] = crescentArena['characters'];
equip(yunji, 'iron-knuckle');
const crescent = crescentArena['getBehaviorContext']();
crescentArena['triggerSkill'](yunji);
for (let bounce = 0; bounce < 3; bounce++) yunji.onWallCollision?.(yunji, crescent);
yunji.onCollisionWithTarget?.(yunji, marked, crescent);
equip(yunji, 'arc-amplifier');
yunji.onUpdate?.(yunji, yunji.skillDurationLeft, crescent);
close(marked.hp, 100 - 45 * 1.08);

const cappedArena = makeArena();
const [cappedAttacker, cappedTarget] = cappedArena['characters'];
const cappedCombat = cappedArena['getBehaviorContext']();
Object.assign(cappedAttacker, { x: 320, y: 300, hp: 50 });
Object.assign(cappedTarget, { x: 365, y: 300 });
equip(cappedAttacker, 'comeback-ember', 'arc-amplifier', 'close-ring');
cappedCombat.dealDamage(cappedAttacker, cappedTarget, 20, { kind: 'melee', fromSkill: true });
close(cappedTarget.hp, 76);
equip(cappedTarget, 'impact-pad', 'spell-coat', 'twin-bracer');
cappedCombat.dealDamage(cappedAttacker, cappedTarget, 20, { kind: 'melee', fromSkill: true });
close(cappedTarget.hp, 58);

const guardedArena = makeArena();
const [striker, guarded] = guardedArena['characters'];
const combat = guardedArena['getBehaviorContext']();
equip(guarded, 'barrier-crest', 'reactor-heart');
guarded.skillChargeRate = 8;
guarded.skillGauge = 95;
combat.dealDamage(striker, guarded, 12, { kind: 'melee' });
assert.equal(guarded.hp, 93);
assert.equal(guarded.skillGauge, 100);
assert.equal(guarded.battleItems!.effects['barrier-crest'].absorbed, 5);
assert.equal(guarded.battleItems!.effects['reactor-heart'].gauge, 5);
combat.dealDamage(striker, guarded, 12, { kind: 'melee' });
assert.equal(guarded.hp, 81);
advanceBattleItems(guarded, 10, noFeedback);
guarded.skillGauge = 0;
combat.dealDamage(striker, guarded, 12, { kind: 'fixedHp', fromSkill: true });
assert.equal(guarded.skillGauge, 0);
assert.equal(guarded.battleItems!.effects['barrier-crest'].activations, 1);
guarded.onTakeDamage = (_target, _source, damage) => ({ blocked: true, finalDamage: damage });
assert.equal(combat.dealDamage(striker, guarded, 12, { kind: 'melee' }), false);
assert.equal(guarded.battleItems!.effects['barrier-crest'].activations, 1);
guarded.onTakeDamage = undefined;
combat.dealDamage(striker, guarded, 12, { kind: 'melee' });
advanceBattleItems(guarded, 10, noFeedback);
combat.dealDamage(striker, guarded, 12, { kind: 'melee' });
assert.equal(guarded.battleItems!.effects['barrier-crest'].activations, 2, 'Shield has a match limit');

equip(striker, 'pressure-seal');
onEquipmentContact(striker, noFeedback);
assert.equal(striker.battleItems!.effects['pressure-seal'].contacts, 1);
onEquipmentContact(striker, noFeedback);
assert.equal(striker.battleItems!.effects['pressure-seal'].remaining, 4);
guarded.onTakeDamage = (_target, _source, amount, _context, event) => {
  if (event.kind === 'reflection') return { blocked: false, finalDamage: amount };
  combat.dealDamage(guarded, striker, 1, { kind: 'reflection', fromSkill: true });
  return { blocked: true, finalDamage: amount };
};
combat.dealDamage(striker, guarded, 2, { kind: 'melee' });
assert.equal(striker.battleItems!.effects['pressure-seal'].remaining, 4);
assert.equal(striker.hp, 99);
guarded.onTakeDamage = undefined;
combat.dealDamage(striker, guarded, 2, { kind: 'fixedHp' });
assert.equal(striker.battleItems!.effects['pressure-seal'].remaining, 4);
const hpBeforePress = guarded.hp;
combat.dealDamage(striker, guarded, 2, { kind: 'melee' });
assert.equal(guarded.hp, hpBeforePress - 5);
assert.equal(striker.battleItems!.effects['pressure-seal'].remaining, 0);
assert.equal(striker.battleItems!.effects['pressure-seal'].bonusDamage, 3);
for (let contact = 0; contact < 3; contact++) onEquipmentContact(striker, noFeedback);
assert.equal(striker.battleItems!.effects['pressure-seal'].activations, 1);

equip(guarded, 'breathing-loop');
guarded.hp = 50;
advanceBattleItems(guarded, 6.5, noFeedback);
combat.dealDamage(striker, guarded, 1, { kind: 'fixedHp' });
advanceBattleItems(guarded, 6.5, noFeedback);
assert.equal(guarded.hp, 49, 'Any actual HP damage resets the quiet window');
advanceBattleItems(guarded, 0.5, noFeedback);
assert.equal(guarded.hp, 53);
advanceBattleItems(guarded, 12, noFeedback);
advanceBattleItems(guarded, 20, noFeedback);
assert.equal(guarded.hp, 57, 'Quiet regeneration is finite');

const wallArena = makeArena();
const [runner] = wallArena['characters'];
runner.skillChargeRate = 8;
equip(runner, 'ricochet-engine', 'wall-generator', 'light-shoes');
wallArena['update'](3);
Object.assign(runner, { x: runner.radius + 1, vx: -5, vy: 0 });
wallArena['update'](1 / 60);
assert.equal(itemMovementMultiplier(runner), 1.18, 'Even an experimental excess combination hits the motion cap');
assert.equal(runner.battleItems!.effects['wall-generator'].gauge, 3);
onEquipmentWall(runner, noFeedback);
assert.equal(runner.battleItems!.effects['wall-generator'].activations, 1);
advanceBattleItems(runner, 2.2, noFeedback);
assert.equal(itemMovementMultiplier(runner), 1.08);
equip(runner, 'anchor-boots');
assert.equal(itemKnockbackMultiplier(runner), 0.78);
assert.equal(itemMovementMultiplier(runner), 0.97);

const ally = Object.assign(fighter('ally', 0), { teamId: 1, x: 330, y: 300 });
const allyTwo = Object.assign(fighter('ally-two', 1), { teamId: 1, x: 370, y: 300 });
const foe = Object.assign(fighter('foe', 1), { teamId: 2, x: 700, y: 300 });
const contactArena = makeArena(false, [ally, allyTwo, foe]);
const [left, right, far] = contactArena['characters'];
equip(left, 'pressure-seal');
contactArena['update'](3);
Object.assign(left, { vx: 4, vy: 0 });
Object.assign(right, { vx: -4, vy: 0 });
freeze([far]);
contactArena['update'](1 / 60);
assert.equal(left.battleItems!.effects['pressure-seal'].contacts, 0, 'Friendly physical contacts cannot charge equipment');
Object.assign(left, { x: 630, y: 300, vx: 4, vy: 0 });
Object.assign(far, { x: 675, y: 300, vx: -4, vy: 0 });
contactArena['update'](1 / 60);
assert.equal(left.battleItems!.effects['pressure-seal'].contacts, 1, 'Enemy bounces charge equipment in the actual engine');

console.log(`Equipment verified: full catalog, ${availableCharacters.length * 300} reproducible loadouts, slot and affinity limits, procs, prediction, and match lifecycle.`);
