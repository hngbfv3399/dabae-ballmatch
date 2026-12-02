import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { availableCharacters, createCharacterState } from '../src/characterManager.ts';
import type { CharacterConfig, CharacterState } from '../src/characters/character.interface.ts';
import { CHARACTER_PHYSICS_LIMITS, CHARACTER_STAT_LIMITS, getBaseCharacterPhysics, getBaseCharacterStats, SKILL_TRIGGER_LABELS } from '../src/characters/characterStats.ts';
import { summonOwnerId } from '../src/characters/targeting.ts';
import { DAMAGE_SOURCE_LABELS, getDamageTakenPercent, MATCHUP_DAMAGE_LABELS } from '../src/characters/damageMatchups.ts';
import type { MatchupDamageKind } from '../src/characters/damageMatchups.ts';
import { formatCombatNumber } from '../src/formatCombatNumber.ts';
import { encodeDuelFrame, restoreDuelReferences } from '../src/maingame/duelPlayback.ts';
import type { DuelFrame } from '../src/maingame/duelPlayback.ts';
import { GameLounge } from '../src/maingame/gameLounge.ts';
import { setEquipment } from '../src/maingame/battleItems.ts';
import { EQUIPMENT_ITEMS } from '../src/maingame/equipmentCatalog.ts';
import { checkWallCollision, recoverFlightSpeed, resolveCollision } from '../src/maingame/physics.ts';

const arenaSize = { width: 800, height: 600 };
const configs = new Map(availableCharacters.map((character) => [character.id, character]));
const kinds = Object.keys(MATCHUP_DAMAGE_LABELS) as MatchupDamageKind[];
const matchupGuide = readFileSync('docs/MATCHUPS.md', 'utf8');

function makeDuel(source: CharacterConfig, opponent: CharacterConfig, startingEquipment = false) {
  const arena = new GameLounge(arenaSize, () => {}, () => {}, () => {});
  const fighters = [source, opponent].map((config, index) =>
    createCharacterState(config, index, 2, arenaSize.width, arenaSize.height));
  arena.init(fighters, 1, 'deathmatch', { startingEquipment });
  const [attacker, target] = arena['characters'];
  return { arena, attacker, target, dispatch: arena['getBehaviorContext']() };
}

function config(id: string) {
  const character = configs.get(id);
  assert.ok(character, id);
  return character;
}

assert.equal(formatCombatNumber(0.00000000009), '0');
assert.equal(formatCombatNumber(-0.00000000009), '0');
assert.equal(formatCombatNumber(0.1 + 0.2), '0.3');
assert.equal(formatCombatNumber(6.399999999999999), '6.4');
assert.equal(formatCombatNumber(42.12888), '42.13');

const preciseHit = makeDuel(config('yoji'), config('jiho'));
const hitLogs: string[] = [];
preciseHit.arena['onLogMessage'] = (message) => hitLogs.push(message);
const unroundedDamage = 0.1 + 0.2;
preciseHit.dispatch.dealDamage(preciseHit.attacker, preciseHit.target, unroundedDamage, { kind: 'gossip' });
assert.equal(preciseHit.attacker.totalDamageDealt, unroundedDamage);
assert.ok(hitLogs[0].includes('0.3 피해'));
assert.equal(preciseHit.arena['floatingTexts'][0].text, '-0.3');
preciseHit.dispatch.dealDamage(preciseHit.attacker, preciseHit.target, 0.00000000009, { kind: 'gossip' });
assert.equal(preciseHit.arena['floatingTexts'][1].text, '0');

const dance = makeDuel(config('seyeon'), config('jiho'));
dance.attacker.x = 320;
dance.target.x = 400;
dance.arena['triggerSkill'](dance.attacker);
dance.attacker.onUpdate?.(dance.attacker, 0.5, dance.dispatch);
assert.ok(Math.abs(dance.target.maxHp - dance.target.hp - 9.5) < 1e-8, 'One pulse applies the attrition matchup');
assert.equal(dance.target.isStunned, false, 'A pulse leaves movement available between beats');
dance.attacker.onUpdate?.(dance.attacker, 0.1, dance.dispatch);
assert.ok(Math.abs(dance.target.maxHp - dance.target.hp - 9.5) < 1e-8);

for (const [index, defender] of availableCharacters.entries()) {
  assert.ok(defender.damageSources?.length, `${defender.name} damage source display`);
  assert.ok(defender.damageSources.every(({ label, kind }) => label && DAMAGE_SOURCE_LABELS[kind]), defender.name);
  const state = createCharacterState(defender, index, availableCharacters.length, arenaSize.width, arenaSize.height);
  assert.equal(state.damageSources, undefined);
  assert.equal(state.profile, undefined);
  assert.ok(defender.profile.strength && defender.profile.weakness && defender.profile.movement);
  assert.ok(SKILL_TRIGGER_LABELS[defender.profile.trigger]);
  for (const [stat, value] of Object.entries(getBaseCharacterStats(defender))) {
    const [min, max] = CHARACTER_STAT_LIMITS[stat as keyof typeof CHARACTER_STAT_LIMITS];
    assert.ok(Number.isFinite(value) && value >= min && value <= max, `${defender.id} ${stat}`);
  }
  for (const [stat, value] of Object.entries(getBaseCharacterPhysics(defender))) {
    const [min, max] = CHARACTER_PHYSICS_LIMITS[stat as keyof typeof CHARACTER_PHYSICS_LIMITS];
    assert.ok(Number.isFinite(value) && value >= min && value <= max, `${defender.id} ${stat}`);
  }
  assert.equal(state.defense, 0, `${defender.name} base defense`);
  const percentages = kinds.map((kind) => defender.damageTakenPercent?.[kind]);
  assert.ok(percentages.every((percent) => typeof percent === 'number' && percent >= 90 && percent <= 110), defender.name);
  assert.ok(matchupGuide.includes(`| ${defender.name} | ${percentages.map((percent) => `${percent}%`).join(' | ')} |`));

  for (const kind of kinds) {
    const source = defender.id === 'yoji' ? config('junseok') : config('yoji');
    const { dispatch, attacker, target } = makeDuel(source, defender);
    const percent = getDamageTakenPercent(defender.damageTakenPercent, kind);
    assert.equal(dispatch.dealDamage(attacker, target, 20, { kind }), true);
    assert.ok(Math.abs(target.hp - (target.maxHp - percent / 5)) < 1e-8, `${defender.name} ${kind}`);
  }
}

const shield = makeDuel(config('yoji'), config('doyun'));
shield.target.doyunShield = 6;
shield.dispatch.dealDamage(shield.attacker, shield.target, 20, { kind: 'melee' });
assert.equal(shield.target.hp, shield.target.maxHp - 12);
assert.equal(shield.target.doyunShield, 0);

const reflection = makeDuel(config('hyeonkun'), config('jiwoo'));
reflection.target.skillActive = true;
assert.equal(reflection.dispatch.dealDamage(reflection.attacker, reflection.target, 20, { kind: 'projectile' }), false);
assert.equal(reflection.target.hp, reflection.target.maxHp);
assert.ok(Math.abs(reflection.attacker.hp - (reflection.attacker.maxHp - 13.3)) < 1e-8);
assert.ok(Math.abs(reflection.target.reflectedDamage! - 13.3) < 1e-8);
assert.equal(reflection.dispatch.dealDamage(reflection.attacker, reflection.target, 40, { kind: 'projectile' }), true, 'The guard budget can run out');

const fixed = makeDuel(config('su'), config('gaeun'));
fixed.dispatch.dealDamage(fixed.attacker, fixed.target, 20, { kind: 'fixedHp' });
assert.equal(fixed.target.hp, fixed.target.maxHp - 20);

const mirrorReflection = makeDuel({ ...config('jiwoo'), id: 'mirror-left' }, { ...config('jiwoo'), id: 'mirror-right' });
mirrorReflection.attacker.skillActive = mirrorReflection.target.skillActive = true;
assert.equal(mirrorReflection.dispatch.dealDamage(mirrorReflection.attacker, mirrorReflection.target, 20, { kind: 'melee' }), false);
assert.equal(mirrorReflection.attacker.hp, mirrorReflection.attacker.maxHp);
assert.equal(mirrorReflection.target.hp, mirrorReflection.target.maxHp);
const fractureVictim = createCharacterState(config('doyun'), 0, 1, arenaSize.width, arenaSize.height);
const fractureContext = { ...mirrorReflection.dispatch, characters: [fractureVictim, mirrorReflection.attacker, mirrorReflection.target] };
mirrorReflection.attacker.onBasicAttack?.(mirrorReflection.attacker, fractureVictim, fractureContext, true);
mirrorReflection.target.onBasicAttack?.(mirrorReflection.target, fractureVictim, fractureContext, true);
assert.equal(fractureVictim.statusIndicators?.length, 2, 'Two casters can show separate fracture stacks');
mirrorReflection.attacker.onDeath?.(mirrorReflection.attacker, fractureVictim, fractureContext);
assert.deepEqual(fractureVictim.statusIndicators?.map(({ sourceId }) => sourceId), [mirrorReflection.target.id]);

const cloneArena = new GameLounge(arenaSize, () => {}, () => {}, () => {});
const mirrorOwners = ['left', 'right'].map((id, index) => {
  const fighter = createCharacterState(config('eunsu'), index, 2, arenaSize.width, arenaSize.height, id);
  fighter.teamId = index + 1;
  return fighter;
});
cloneArena.init(mirrorOwners, 1, 'deathmatch', { startingEquipment: false });
const [leftOwner, rightOwner] = cloneArena['characters'];
const savedCloneRandom = Math.random;
try {
  Math.random = () => 0.5;
  cloneArena['triggerSkill'](leftOwner);
  cloneArena['triggerSkill'](rightOwner);
} finally {
  Math.random = savedCloneRandom;
}
const [, , leftClone, rightClone] = cloneArena['characters'];
assert.notEqual(leftClone.id, rightClone.id);
assert.equal(summonOwnerId(leftClone), leftOwner.id);
assert.equal(leftClone.teamId, leftOwner.teamId);
const cloneCombat = cloneArena['getBehaviorContext']();
assert.equal(cloneCombat.dealDamage(leftClone, leftOwner, 10, { kind: 'melee' }), false);
assert.equal(cloneCombat.dealDamage(leftClone, rightOwner, 10, { kind: 'melee' }), true);
assert.ok(leftOwner.totalDamageDealt! > 0);
cloneCombat.dealDamage(rightOwner, leftOwner, 1000, { kind: 'melee' });
assert.equal(leftClone.isDead, true);
assert.equal(rightClone.isDead, false);

const gossip = makeDuel(config('yoji'), config('jiho'));
gossip.dispatch.dealDamage(gossip.attacker, gossip.target, 18, { kind: 'gossip' });
assert.equal(gossip.target.hp, gossip.target.maxHp - 18);

const gossipAttempts = [
  { rolls: [0.65], ticks: 1 },
  { rolls: [0.64, 0.65], ticks: 2 },
  { rolls: [0.64, 0.64], ticks: 3 },
];
for (const { rolls, ticks } of gossipAttempts) {
  const { attacker, target, dispatch } = makeDuel(config('yoji'), config('jiho'));
  const originalRandom = Math.random;
  let rollsUsed = 0;
  dispatch.dealDamage = (_attacker, defender, damage) => {
    defender.hp -= damage;
    return true;
  };
  try {
    Math.random = () => {
      const roll = rolls[rollsUsed++];
      assert.notEqual(roll, undefined, 'Extra Yoji capture roll');
      return roll;
    };
    attacker.skillGauge = 100;
    attacker.onCollisionWithTarget?.(attacker, target, dispatch);
    assert.equal(attacker.skillGauge, 0);
    assert.equal(target.restrainedBy, attacker);

    attacker.onCollisionWithTarget?.(attacker, target, dispatch);
    assert.equal(rollsUsed, 0, 'First valid contact takes no random roll');
    attacker.onUpdate?.(attacker, 0.49, dispatch);
    assert.equal(target.hp, target.maxHp, 'Damage starts at the first interval boundary');
    attacker.onUpdate?.(attacker, 1.01, dispatch);
    assert.equal(target.hp, target.maxHp - 22.5 * ticks);
    assert.equal(attacker.totalCcDuration, 0.5 * ticks);
    assert.equal(target.restrainedBy, undefined);
    assert.equal(rollsUsed, rolls.length);
  } finally {
    Math.random = originalRandom;
  }
}

const self = makeDuel(config('jiho'), config('seyeon'));
self.dispatch.dealDamage(self.attacker, self.attacker, 10, { kind: 'self' });
assert.equal(self.attacker.hp, self.attacker.maxHp - 10);

const immune = makeDuel(config('chanik'), config('su'));
immune.target.isSuInvisible = true;
assert.equal(immune.dispatch.dealDamage(immune.attacker, immune.target, 20, { kind: 'area' }), false);
assert.equal(immune.target.hp, immune.target.maxHp);

const bowling = makeDuel(config('myeongseok'), config('gaeun'));
bowling.attacker.x = 320;
bowling.target.x = 390;
bowling.arena['performBasicAttack'](bowling.attacker, bowling.target);
bowling.attacker.onUpdate?.(bowling.attacker, 1, bowling.dispatch);
assert.ok(Math.abs(bowling.target.maxHp - bowling.target.hp - 9.9) < 1e-8);

const landing = makeDuel(config('gaeun'), config('jiho'));
landing.attacker.x = 320;
landing.target.x = 400;
const nearby = createCharacterState(config('myeongseok'), 2, 3, arenaSize.width, arenaSize.height);
nearby.x = 420;
nearby.y = landing.target.y + 15;
landing.dispatch.characters.push(nearby);
landing.arena['triggerSkill'](landing.attacker);
assert.equal(landing.dispatch.dealDamage(landing.target, landing.attacker, 20, { kind: 'area' }), false);
landing.attacker.onUpdate?.(landing.attacker, 0.6, landing.dispatch);
assert.equal(landing.dispatch.dealDamage(landing.target, landing.attacker, 20, { kind: 'area' }), false);
landing.attacker.onUpdate?.(landing.attacker, 0.6, landing.dispatch);
assert.ok(Math.abs(landing.target.maxHp - landing.target.hp - 19.95) < 1e-8);
assert.ok(Math.abs(nearby.maxHp - nearby.hp - 17.1) < 1e-8);
assert.equal(landing.attacker.hp, landing.attacker.maxHp);
assert.equal(landing.attacker.airborneHeight, 0);
assert.equal(landing.dispatch.dealDamage(landing.target, landing.attacker, 20, { kind: 'area' }), true);
assert.equal(landing.attacker.maxHp - landing.attacker.hp, 21);

const reflectedLanding = makeDuel(config('gaeun'), config('jiwoo'));
reflectedLanding.attacker.x = 320;
reflectedLanding.target.x = 400;
reflectedLanding.target.skillActive = true;
reflectedLanding.arena['triggerSkill'](reflectedLanding.attacker);
reflectedLanding.attacker.onUpdate?.(reflectedLanding.attacker, 1.2, reflectedLanding.dispatch);
assert.equal(reflectedLanding.attacker.hp, reflectedLanding.attacker.maxHp);
assert.equal(reflectedLanding.target.hp, reflectedLanding.target.maxHp);
assert.equal(reflectedLanding.dispatch.dealDamage(reflectedLanding.target, reflectedLanding.attacker, 20, { kind: 'reflection' }), true);

function startCage() {
  const duel = makeDuel(config('seunghwan'), config('jiho'));
  duel.attacker.x = 320;
  duel.target.x = 400;
  duel.arena['triggerSkill'](duel.attacker);
  assert.equal(duel.target.restrainedBy, undefined, 'The warning gives a chance to move');
  duel.attacker.onUpdate?.(duel.attacker, 0.3, duel.dispatch);
  assert.equal(duel.target.restrainedBy, duel.attacker);
  return duel;
}

for (const effect of ['stun', 'confusion', 'charm', 'restraint', 'death'] as const) {
  const { attacker, target, dispatch } = startCage();
  const source = createCharacterState(config('yoji'), 2, 3, arenaSize.width, arenaSize.height);
  dispatch.characters.push(source);
  attacker.onUpdate?.(attacker, 1, dispatch);
  const hpAfterFirstHit = target.hp;
  assert.ok(Math.abs(target.maxHp - hpAfterFirstHit - 6.3) < 1e-8);
  switch (effect) {
    case 'stun': dispatch.applyStun(source, attacker, 1); break;
    case 'confusion': dispatch.applyConfusion(source, attacker, 1, 0.2); break;
    case 'charm': dispatch.applyCharm(source, attacker, 1); break;
    case 'restraint': {
      source.skillGauge = 100;
      const savedRandom = Math.random;
      try {
        Math.random = () => 0.1;
        source.onCollisionWithTarget?.(source, attacker, dispatch);
        assert.equal(attacker.restrainedBy, source);
      } finally {
        Math.random = savedRandom;
      }
      break;
    }
    case 'death': dispatch.dealDamage(source, attacker, 1000, { kind: 'projectile' }); break;
  }
  assert.equal(target.restrainedBy, undefined, effect);
  assert.equal(attacker.skillActive, false, effect);
  assert.equal(attacker.skillDurationLeft, 0, effect);
  attacker.onUpdate?.(attacker, 1, dispatch);
  assert.equal(target.hp, hpAfterFirstHit, effect);
}

const blockedCageInterrupt = startCage();
blockedCageInterrupt.attacker.isCcImmune = true;
assert.equal(blockedCageInterrupt.dispatch.applyStun(blockedCageInterrupt.target, blockedCageInterrupt.attacker, 1), false);
assert.equal(blockedCageInterrupt.target.restrainedBy, blockedCageInterrupt.attacker);

const yunji = makeDuel(config('yunji'), { ...config('jiho'), maxHp: 1000, damageTakenPercent: undefined });
const { arena: yunjiArena, attacker: swordswoman, target: markedOpponent } = yunji;
yunjiArena['isPrepared'] = true;
swordswoman.baseAttackCooldown = markedOpponent.baseAttackCooldown = 100;
yunjiArena['triggerSkill'](swordswoman);

function collideYunjiWithOpponent() {
  Object.assign(swordswoman, { x: 320, y: 300, vx: 5, vy: 0 });
  Object.assign(markedOpponent, { x: 380, y: 300, vx: 0, vy: 0 });
  yunjiArena['update'](1 / 60);
}

function bounceYunjiOffWall() {
  Object.assign(swordswoman, { x: swordswoman.radius + 1, y: 300, vx: -5, vy: 0 });
  yunjiArena['update'](1 / 60);
  assert.ok(swordswoman.vx > 0);
}

collideYunjiWithOpponent();
assert.equal(swordswoman.getMovementMultiplier?.(swordswoman, swordswoman), 1, 'Enemy contact cannot charge Yunji');
for (let bounce = 0; bounce < 3; bounce++) bounceYunjiOffWall();
assert.equal(swordswoman.getMovementMultiplier?.(swordswoman, swordswoman), 1.15);
collideYunjiWithOpponent();
collideYunjiWithOpponent(); // A repeat before the per-target interval cannot add damage.
Object.assign(swordswoman, { x: 320, y: 300, vx: 0, vy: 0 });
Object.assign(markedOpponent, { x: 620, y: 300, vx: 0, vy: 0 });
yunjiArena['update'](0.35);
collideYunjiWithOpponent();
assert.equal(markedOpponent.hp, markedOpponent.maxHp, 'Marks deal damage at detonation');
assert.equal(swordswoman.getMovementMultiplier?.(swordswoman, swordswoman), 1.15);

for (let bounce = 0; bounce < 5; bounce++) bounceYunjiOffWall();
assert.equal(swordswoman.getMovementMultiplier?.(swordswoman, swordswoman), 1.4);
for (let bounce = 0; bounce < 30; bounce++) swordswoman.onWallCollision?.(swordswoman, yunji.dispatch);
assert.equal(swordswoman.getMovementMultiplier?.(swordswoman, swordswoman), 2, 'Wall charge stops at 20 stacks');
yunjiArena['performBasicAttack'](swordswoman, markedOpponent);
assert.equal(markedOpponent.maxHp - markedOpponent.hp, 14, 'Wall charge is stored in marks');

const hpBeforeDetonation = markedOpponent.hp;
swordswoman.onUpdate?.(swordswoman, swordswoman.skillDurationLeft, yunji.dispatch);
assert.equal(hpBeforeDetonation - markedOpponent.hp, 84, 'Two contacts at three wall charges store 42 damage each');
assert.equal(swordswoman.skillActive, false);
assert.equal(swordswoman.getMovementMultiplier?.(swordswoman, swordswoman), 1);
const hpAfterDetonation = markedOpponent.hp;
yunjiArena['performBasicAttack'](swordswoman, markedOpponent);
assert.equal(hpAfterDetonation - markedOpponent.hp, 14);

const blockade = makeDuel(config('junseok'), config('jiho'));
const originalSpeed = blockade.target.speed;
Object.assign(blockade.target, { x: 745, y: 300, vx: 10, vy: 0 });
blockade.arena['triggerSkill'](blockade.attacker);
// At x = 765 the right wall reflects the remaining 280px of travel.
blockade.target.x = 485;
blockade.attacker.onUpdate?.(blockade.attacker, 0.5, blockade.dispatch);
assert.ok(blockade.target.hp < blockade.target.maxHp, 'Blockade follows a target that reflects off the wall');
assert.equal(blockade.target.speed, originalSpeed);
assert.deepEqual([blockade.target.vx, blockade.target.vy], [10, 0], 'The blockade hit adds no impulse');
assert.equal(blockade.attacker.getMovementMultiplier?.(blockade.attacker, blockade.target), 0.82);
blockade.dispatch.dealDamage(blockade.target, blockade.attacker, 1000, { kind: 'melee' });
assert.equal(blockade.attacker.getMovementMultiplier?.(blockade.attacker, blockade.target), 1);

const bug = makeDuel(config('jiho'), config('junseok'));
const savedBugRandom = Math.random;
try {
  Math.random = () => 0.1;
  bug.attacker.onBasicAttack?.(bug.attacker, bug.target, bug.dispatch, false);
  assert.equal(bug.attacker.getMovementMultiplier?.(bug.attacker, bug.target), 1);
  bug.attacker.onBasicAttack?.(bug.attacker, bug.target, bug.dispatch, true);
} finally {
  Math.random = savedBugRandom;
}
assert.equal(bug.target.speed, config('junseok').speed);
assert.ok(Math.abs((bug.attacker.getMovementMultiplier?.(bug.attacker, bug.target) ?? 0) - 0.82) < 1e-8);
bug.attacker.onUpdate?.(bug.attacker, 4, bug.dispatch);
assert.equal(bug.attacker.getMovementMultiplier?.(bug.attacker, bug.target), 1);
bug.attacker.onBasicAttack?.(bug.attacker, bug.target, bug.dispatch, true);
assert.equal(bug.target.hp, bug.target.maxHp);
bug.attacker.onBasicAttack?.(bug.attacker, bug.target, bug.dispatch, true);
assert.equal(bug.target.maxHp - bug.target.hp, 9);
assert.equal(bug.target.isStunned, true);

const barrage = makeDuel(config('chanik'), config('jiho'));
barrage.arena['triggerSkill'](barrage.attacker);
assert.equal(barrage.attacker.getMovementMultiplier?.(barrage.attacker, barrage.target), 0.8);
barrage.attacker.teamId = barrage.target.teamId = 1;
assert.equal(barrage.attacker.getMovementMultiplier?.(barrage.attacker, barrage.target), 1);

const mixedMarks = makeDuel(config('yunji'), { ...config('jiho'), maxHp: 1000 });
const mixedYunji = mixedMarks.attacker;
mixedMarks.arena['triggerSkill'](mixedYunji);
mixedYunji.onWallCollision?.(mixedYunji, mixedMarks.dispatch);
mixedYunji.onCollisionWithTarget?.(mixedYunji, mixedMarks.target, mixedMarks.dispatch);
mixedYunji.onUpdate?.(mixedYunji, 0.35, mixedMarks.dispatch);
mixedYunji.onWallCollision?.(mixedYunji, mixedMarks.dispatch);
mixedYunji.onCollisionWithTarget?.(mixedYunji, mixedMarks.target, mixedMarks.dispatch);
mixedYunji.onUpdate?.(mixedYunji, mixedYunji.skillDurationLeft, mixedMarks.dispatch);
assert.ok(Math.abs(mixedMarks.target.maxHp - mixedMarks.target.hp - 46.2) < 1e-8, '14 + 28 stored damage takes the 110% melee matchup once');

const allies = makeDuel(config('yoji'), config('su'));
allies.attacker.teamId = allies.target.teamId = 1;
assert.equal(allies.dispatch.dealDamage(allies.attacker, allies.target, 20, { kind: 'melee' }), false);
assert.equal(allies.target.hp, allies.target.maxHp);
assert.equal(allies.dispatch.dealDamage(allies.attacker, allies.attacker, 10, { kind: 'self' }), true);

const playback = restoreDuelReferences(JSON.parse(encodeDuelFrame({
  characters: [self.attacker, self.target], particles: [], floatingTexts: [], initialAngles: [],
  prepSeconds: 0, roundTimer: 90, isGameOver: false,
})) as DuelFrame);
assert.equal(playback.characters[1].hp, self.target.hp);
assert.equal(playback.characters[1].damageTakenPercent, undefined);

const approach = makeDuel(config('doyun'), config('gaeun'));
Object.assign(approach.attacker, { x: 200, y: 300 });
Object.assign(approach.target, { x: 600, y: 300 });
approach.arena['triggerSkill'](approach.attacker);
approach.attacker.onUpdate?.(approach.attacker, 0.42, approach.dispatch);
const lockedVx = approach.attacker.vx;
const lockedVy = approach.attacker.vy;
approach.target.y = 100;
approach.attacker.onUpdate?.(approach.attacker, 0.16, approach.dispatch);
assert.equal(approach.attacker.vx, lockedVx, 'The final dunk trajectory cannot steer');
assert.equal(approach.attacker.vy, lockedVy);
approach.attacker.onUpdate?.(approach.attacker, 0.2, approach.dispatch);
assert.equal(approach.target.hp, approach.target.maxHp, 'Dunk timeout hits only at the caster');

const rangeShot = (distance: number) => {
  const shot = makeDuel(config('su'), config('jiho'));
  Object.assign(shot.attacker, { x: 300, y: 300 });
  Object.assign(shot.target, { x: 300 + distance, y: 300 });
  shot.arena['triggerSkill'](shot.attacker);
  assert.ok(shot.attacker.vx < 0);
  return shot.target.maxHp - shot.target.hp;
};
assert.ok(rangeShot(240) > rangeShot(80), 'Distance, not a random roll, determines precision damage');

const artillery = makeDuel(config('chanik'), config('jiho'));
Object.assign(artillery.target, { x: 400, y: 300, vx: 4, vy: 0 });
artillery.arena['triggerSkill'](artillery.attacker);
const chanik = artillery.attacker as CharacterState & { activeStrikes: { points: { x: number; y: number }[] }[] };
const points = chanik.activeStrikes[0].points;
assert.equal(points.length, 5);
assert.ok(points[0].x > artillery.target.x);
assert.ok(new Set(points.map(({ x }) => x)).size > 1, 'Artillery is a predicted path');
assert.ok(points.every(({ x, y }) => x >= 0 && x <= arenaSize.width && y >= 0 && y <= arenaSize.height));
Object.assign(artillery.target, { x: points[0].x, y: points[0].y, vx: 4, vy: -2 });
artillery.attacker.onUpdate?.(artillery.attacker, 0.75, artillery.dispatch);
artillery.attacker.onUpdate?.(artillery.attacker, 0.25, artillery.dispatch);
assert.ok(Math.abs(artillery.target.maxHp - artillery.target.hp - 7.8) < 1e-8);
assert.deepEqual([artillery.target.vx, artillery.target.vy], [4, -2], 'A shell adds no impulse');

const encirclement = makeDuel(config('junseok'), config('jiho'));
Object.assign(encirclement.target, { x: 400, y: 300, vx: 4, vy: 0 });
for (let i = 0; i < 3; i++) {
  encirclement.attacker.onBasicAttack?.(encirclement.attacker, encirclement.target, encirclement.dispatch, true);
}
encirclement.arena['triggerSkill'](encirclement.attacker);
Object.assign(encirclement.target, { x: 722, y: 300, vx: -4, vy: 2 });
encirclement.attacker.onUpdate?.(encirclement.attacker, 1.35, encirclement.dispatch);
assert.equal(encirclement.target.maxHp - encirclement.target.hp, 19);
assert.deepEqual([encirclement.target.vx, encirclement.target.vy], [-4, 2], 'The reinforced blast adds no impulse');

const blast = makeDuel(config('chanhwi'), config('jiho'));
const edge = createCharacterState({ ...config('jiho'), id: 'edge' }, 2, 3, 800, 600);
Object.assign(blast.target, { x: 420, y: 300 });
Object.assign(edge, { x: 735, y: 530 });
blast.dispatch.characters.push(edge);
blast.arena['triggerSkill'](blast.attacker);
blast.attacker.onUpdate?.(blast.attacker, 2.85, blast.dispatch);
assert.ok(blast.target.hp < blast.target.maxHp);
assert.equal(edge.hp, edge.maxHp, 'The blast leaves the outside of its telegraph safe');

const merit = makeDuel(config('dongjun'), config('jiho'));
merit.arena['triggerSkill'](merit.attacker);
assert.equal(merit.attacker.attackPower, config('dongjun').attackPower, 'A cast without merit does not promote');
merit.attacker.onUpdate?.(merit.attacker, 3, merit.dispatch);
merit.attacker.onWallCollision?.(merit.attacker, merit.dispatch);
merit.arena['triggerSkill'](merit.attacker);
assert.ok(merit.attacker.attackPower > config('dongjun').attackPower);

const relay = makeDuel(config('eunsu'), config('jiho'));
relay.arena['triggerSkill'](relay.attacker);
relay.arena['triggerSkill'](relay.attacker);
const relayClone = relay.dispatch.characters[2];
assert.equal(relay.dispatch.characters.length, 3);
Object.assign(relayClone, { x: relay.target.x, y: relay.target.y + 55 });
relay.attacker.onCollisionWithTarget?.(relay.attacker, relay.target, relay.dispatch);
assert.ok(relay.target.hp < relay.target.maxHp && relay.target.isStunned);
const relayedHp = relay.target.hp;
relay.attacker.onCollisionWithTarget?.(relay.attacker, relay.target, relay.dispatch);
assert.equal(relay.target.hp, relayedHp, 'The same rebound cannot relay again during recovery');

const bank = makeDuel(config('myeongseok'), config('jiho'));
Object.assign(bank.attacker, { x: 740, y: 300 });
Object.assign(bank.target, { x: 770, y: 300 });
bank.arena['triggerSkill'](bank.attacker);
bank.target.x = 500;
bank.target.y = 390;
bank.attacker.onUpdate?.(bank.attacker, 0.1, bank.dispatch);
const banked = (bank.attacker as CharacterState & { bowlingBalls: { banked: boolean }[] }).bowlingBalls[0];
assert.equal(banked.banked, true);

const vortex = makeDuel(config('juju'), config('jiho'));
Object.assign(vortex.attacker, { x: 320, y: 300 });
Object.assign(vortex.target, { x: 460, y: 300, vx: 4, vy: 0 });
vortex.arena['triggerSkill'](vortex.attacker);
vortex.attacker.onUpdate?.(vortex.attacker, 0.3, vortex.dispatch);
assert.ok(vortex.target.vx < -1.5, 'The vortex pulls an escaping target back toward the center');
assert.equal(vortex.target.isStunned, false);
assert.notEqual(vortex.target.vy, 0, 'The vortex curves velocity instead of refreshing stun');
assert.equal(vortex.dispatch.dealDamage(vortex.target, vortex.attacker, 20, { kind: 'projectile' }), true);

const vortexCore = makeDuel(config('juju'), config('jiho'));
vortexCore.arena['update'](3);
Object.assign(vortexCore.attacker, { x: 320, y: 300, vx: 0, vy: 0, teamId: 1 });
Object.assign(vortexCore.target, { x: 460, y: 300, vx: 12, vy: 0, teamId: 2 });
vortexCore.arena['triggerSkill'](vortexCore.attacker);
const coreX = 435;
vortexCore.target.x = coreX;
const coreMovement = () => vortexCore.attacker.getMovementMultiplier?.(vortexCore.attacker, vortexCore.target);
assert.equal(coreMovement(), 0.5);
vortexCore.arena['update'](1 / 60);
assert.ok(vortexCore.target.x > coreX + 4 && vortexCore.target.x < coreX + 7, 'The core slows actual travel without stunning');
assert.equal(vortexCore.target.isStunned, false);
vortexCore.target.x = coreX + 56;
assert.equal(coreMovement(), 1, 'Leaving the inner ring releases the slow');
Object.assign(vortexCore.target, { x: coreX, teamId: 1 });
assert.equal(coreMovement(), 1, 'Allies are unaffected');
Object.assign(vortexCore.target, { teamId: 2, airborneHeight: 10 });
assert.equal(coreMovement(), 1, 'Airborne enemies are unaffected');
Object.assign(vortexCore.target, { airborneHeight: 0, isCcImmune: true });
assert.equal(coreMovement(), 1, 'Crowd-control immunity prevents the slow');
vortexCore.target.isCcImmune = false;
vortexCore.attacker.skillDurationLeft = 0.1;
const beforeCollapseHp = vortexCore.target.hp;
vortexCore.attacker.onUpdate?.(vortexCore.attacker, 0.1, vortexCore.dispatch);
assert.ok(vortexCore.target.hp < beforeCollapseHp, 'An enemy still in the core takes collapse damage');
assert.equal(coreMovement(), 1, 'The slow ends when the black hole collapses');

const catalyst = makeDuel(config('mongshil'), config('jiho'));
Object.assign(catalyst.attacker, { x: 350, y: 300 });
Object.assign(catalyst.target, { x: 400, y: 300 });
const residue = { x: 401, y: 300, timeLeft: 4, affectedIds: [] };
Object.assign(catalyst.attacker, { magicResidues: [residue] });
catalyst.arena['performBasicAttack'](catalyst.attacker, catalyst.target);
assert.equal(residue.timeLeft, 0, 'A landed cut spends one overlapping residue');

const echo = makeDuel(config('jiwoo'), config('jiho'));
Object.assign(echo.attacker, { x: 320, y: 300 });
Object.assign(echo.target, { x: 385, y: 300 });
echo.arena['triggerSkill'](echo.attacker);
echo.dispatch.dealDamage(echo.target, echo.attacker, 12, { kind: 'melee' });
echo.attacker.x = 700;
const beforeEcho = echo.target.hp;
echo.attacker.onUpdate?.(echo.attacker, 4, echo.dispatch);
assert.equal(echo.attacker.x, 320);
assert.ok(echo.target.hp < beforeEcho, 'Stored guard energy is delivered at the original location');

const roadblock = makeDuel(config('junseok'), config('jiho'));
Object.assign(roadblock.target, { x: 300, y: 300, vx: 4, vy: 0 });
roadblock.arena['triggerSkill'](roadblock.attacker);
roadblock.target.x = 450;
assert.equal(roadblock.attacker.getMovementMultiplier?.(roadblock.attacker, roadblock.target), 0.84);
roadblock.target.y = 400;
assert.equal(roadblock.attacker.getMovementMultiplier?.(roadblock.attacker, roadblock.target), 1);

const route = makeDuel(config('gaeun'), config('jiho'));
Object.assign(route.attacker, { x: 310, y: 300 });
Object.assign(route.target, { x: 450, y: 300 });
route.arena['triggerSkill'](route.attacker);
route.target.y = 410;
route.attacker.onUpdate?.(route.attacker, 1, route.dispatch);
assert.equal(route.attacker.y, 300, 'The marked landing point does not follow the target');
assert.equal(route.target.hp, route.target.maxHp);

const guidance = makeDuel(config('yunji'), config('jiho'));
Object.assign(guidance.attacker, { x: 300, y: 300, vx: 4, vy: 0 });
Object.assign(guidance.target, { x: 305, y: 405 });
guidance.arena['triggerSkill'](guidance.attacker);
for (let bounce = 0; bounce < 2; bounce++) guidance.attacker.onWallCollision?.(guidance.attacker, guidance.dispatch);
assert.equal(guidance.attacker.vy, 0);
guidance.attacker.onWallCollision?.(guidance.attacker, guidance.dispatch);
assert.ok(guidance.attacker.vy > 0, 'The third wall rebound changes the approach angle');

const dodge = makeDuel(config('seunghwan'), config('jiho'));
Object.assign(dodge.attacker, { x: 310, y: 300 });
Object.assign(dodge.target, { x: 410, y: 300 });
dodge.arena['triggerSkill'](dodge.attacker);
dodge.target.y = 420;
dodge.attacker.onUpdate?.(dodge.attacker, 0.3, dodge.dispatch);
assert.equal(dodge.target.restrainedBy, undefined);
assert.equal(dodge.attacker.skillActive, false);

function smokeLift(cast: boolean) {
  const thrower = makeDuel(config('hyeonkun'), config('jiho'));
  Object.assign(thrower.attacker, { x: 250, y: 300 });
  Object.assign(thrower.target, { x: 480, y: 300 });
  if (cast) thrower.arena['triggerSkill'](thrower.attacker);
  thrower.arena['performBasicAttack'](thrower.attacker, thrower.target);
  thrower.target.y = 370;
  thrower.attacker.onUpdate?.(thrower.attacker, 0.05, thrower.dispatch);
  return (thrower.attacker as CharacterState & { ashtrays: { y: number }[] }).ashtrays[0].y;
}
assert.equal(smokeLift(false), 300);
assert.ok(smokeLift(true) > 300);

const refocus = makeDuel(config('yoji'), config('jiho'));
Object.assign(refocus.attacker, { x: 130, y: 280, vx: 5, vy: 0, skillGauge: 100 });
Object.assign(refocus.target, { x: 135, y: 400 });
refocus.attacker.onWallCollision?.(refocus.attacker, refocus.dispatch);
assert.ok(refocus.attacker.vy > 0, 'A charged wall rebound can seek contact');

const collision = makeDuel(config('doyun'), config('su'));
Object.assign(collision.attacker, { x: 300, y: 300, vx: 8, vy: 0 });
Object.assign(collision.target, { x: 350, y: 300, vx: -6, vy: 0 });
const impact = resolveCollision(collision.attacker, collision.target, 1, false);
assert.ok(impact && impact.closingSpeed === 14 && impact.impulse > 0 && impact.normalX === 1);
assert.ok(300 - collision.attacker.x < collision.target.x - 350, 'The heavier ball is separated less');
const geometry = collision.attacker;
Object.assign(geometry, { x: geometry.radius - 2, vx: 5, vy: 0 });
assert.equal(checkWallCollision(geometry, 800, 600, 1, false), false, 'An already inward velocity is not reflected again');
assert.equal(geometry.x, geometry.radius);
geometry.vx = 9;
recoverFlightSpeed(geometry, 1);
assert.ok(geometry.vx > geometry.speed * 3.5 && geometry.vx < 9);

function youngchanDuel(opponent = config('su')) {
  const duel = makeDuel(config('youngchan'), opponent);
  Object.assign(duel.attacker, { x: 300, y: 300, hp: 100 });
  Object.assign(duel.target, { x: 400, y: 300 });
  return duel;
}

{
  const { arena, attacker, target, dispatch } = youngchanDuel();
  Object.assign(target, { x: 458.01, vx: -4, vy: 1 });
  assert.equal(attacker.canStartSkill?.(attacker, dispatch), false);
  target.x = 458;
  assert.equal(attacker.canStartSkill?.(attacker, dispatch), true);
  arena['triggerSkill'](attacker);
  const snapshot = restoreDuelReferences(JSON.parse(encodeDuelFrame({
    characters: dispatch.characters, particles: [], floatingTexts: [], initialAngles: [],
    prepSeconds: 0, roundTimer: 90, isGameOver: false,
  })) as DuelFrame);
  const recordedAttacker = snapshot.characters[0] as CharacterState & { bloodDrain?: { target: CharacterState } };
  assert.equal(recordedAttacker.bloodDrain?.target, snapshot.characters[1], 'The replay tether follows the recorded target');
  attacker.onUpdate?.(attacker, 0.27, dispatch);
  assert.equal(attacker.hp, 100);
  attacker.onUpdate?.(attacker, 0.01, dispatch);
  assert.ok(Math.abs(attacker.hp - 106.7) < 1e-8);
  assert.deepEqual([target.vx, target.vy], [-4, 1], 'Drain adds no impulse to the tethered fighter');
  attacker.onUpdate?.(attacker, 2, dispatch);
  assert.ok(Math.abs(attacker.hp - 120.1) < 1e-8);
  assert.ok(Math.abs(target.hp - (target.maxHp - 20.1)) < 1e-8);
  assert.equal(attacker.skillActive, false);
}

for (const interruption of ['distance', 'stun', 'restraint', 'hidden target', 'round over'] as const) {
  const { arena, attacker, target, dispatch } = youngchanDuel();
  arena['triggerSkill'](attacker);
  if (interruption === 'distance') target.x = 459;
  if (interruption === 'stun') dispatch.applyStun(target, attacker, 0.05);
  if (interruption === 'restraint') dispatch.applyRestraint(target, attacker);
  if (interruption === 'hidden target') target.isSuInvisible = true;
  if (interruption === 'round over') arena['isGameOver'] = true;
  attacker.onUpdate?.(attacker, 1, arena['getBehaviorContext']());
  assert.equal(target.hp, target.maxHp, interruption);
  assert.equal(attacker.hp, 100, interruption);
  assert.equal(attacker.skillActive, false, interruption);
}

{
  const { arena, attacker, target, dispatch } = youngchanDuel(config('doyun'));
  Object.assign(target, { doyunShield: 3, doyunShieldTimeLeft: 1 });
  arena['triggerSkill'](attacker);
  attacker.onUpdate?.(attacker, 0.28, dispatch);
  assert.ok(Math.abs(attacker.hp - 104.37) < 1e-8);
  assert.ok(Math.abs(target.hp - (target.maxHp - 4.37)) < 1e-8);
  attacker.hp = attacker.maxHp - 1;
  target.hp = 0.5;
  attacker.onUpdate?.(attacker, 0.27, dispatch);
  assert.equal(attacker.hp, attacker.maxHp - 0.5, 'Overkill cannot heal more than the target had');
  assert.equal(attacker.skillActive, false);
}

{
  const { arena, attacker, target, dispatch } = youngchanDuel(config('jiwoo'));
  attacker.hp = 12;
  arena['triggerSkill'](target);
  arena['triggerSkill'](attacker);
  attacker.onUpdate?.(attacker, 0.28, dispatch);
  assert.ok(Math.abs(attacker.hp - 6.841) < 1e-8);
  assert.equal(attacker.skillActive, false);
  assert.equal(target.hp, target.maxHp);
  Object.assign(target, { guardBudget: 13 });
  attacker.onUpdate?.(attacker, 0.7, dispatch);
  assert.equal(attacker.isDead, true);
  assert.equal(target.hp, target.maxHp - 8, 'Partial guard can reflect the blast without duplicating it');
  assert.equal(target.kills, 1, 'A lethal reflection keeps the defender’s kill credit');
  assert.equal(attacker.kills, 0);
}

{
  const { arena, attacker, target, dispatch } = youngchanDuel();
  attacker.hp = 25;
  const barrier = EQUIPMENT_ITEMS.find(({ id }) => id === 'barrier-crest');
  assert.ok(barrier);
  setEquipment(attacker, [barrier]);
  dispatch.dealDamage(target, attacker, 18, { kind: 'attrition' });
  assert.equal(attacker.hp, 12);
  attacker.onUpdate?.(attacker, 1, dispatch);
  assert.equal(attacker.isDead, false, 'Shield absorption can keep HP above the trigger');
  arena['triggerSkill'](attacker);
  dispatch.dealDamage(target, attacker, 2, { kind: 'attrition' });
  assert.equal(attacker.hp, 10);
  assert.equal(attacker.skillActive, false, 'The threshold ends an active tether');
  attacker.onUpdate?.(attacker, 0.69, dispatch);
  assert.equal(attacker.isDead, false);
  target.hp = 22;
  attacker.onUpdate?.(attacker, 0.01, dispatch);
  assert.equal(attacker.isDead, true);
  assert.equal(target.isDead, true);
  assert.equal(attacker.kills, 1);
  assert.equal(attacker.totalDamageDealt, 22, 'Self defeat contributes no outgoing damage');
  arena['prepTimer'] = 0;
  arena['isPrepared'] = true;
  arena['update'](1 / 60);
  assert.equal(arena['winnerCharacter'], null);
  assert.equal(arena['isGameOver'], true);
}

for (const fatalHit of [100, 95]) {
  const { attacker, target, dispatch } = youngchanDuel();
  dispatch.dealDamage(target, attacker, fatalHit, { kind: 'attrition' });
  if (fatalHit < 100) dispatch.dealDamage(target, attacker, 5, { kind: 'attrition' });
  attacker.onUpdate?.(attacker, 0.7, dispatch);
  assert.equal(target.hp, target.maxHp, 'A lethal hit before the blast cancels it');
}

{
  const { arena, attacker, target, dispatch } = youngchanDuel();
  arena['teamGameType'] = 'relic';
  attacker.teamId = 1;
  target.teamId = 2;
  const ally = createCharacterState(config('eunsu'), 1, 4, 800, 600, 'friendly-summon');
  Object.assign(ally, { teamId: 1, ownerId: 'friendly-owner', x: 340, y: 300 });
  const enemy = createCharacterState(config('eunsu'), 2, 4, 800, 600, 'enemy-summon');
  Object.assign(enemy, { teamId: 2, ownerId: target.id, x: 415, y: 300 });
  dispatch.characters.push(ally, enemy);
  dispatch.dealDamage(target, attacker, 94, { kind: 'attrition' });
  attacker.x = 305;
  target.x = 415.01;
  attacker.onUpdate?.(attacker, 0.7, dispatch);
  assert.equal(ally.hp, ally.maxHp);
  assert.equal(enemy.hp, enemy.maxHp - 22);
  assert.equal(target.hp, target.maxHp, 'The blast uses the moving center and exact radius');
  assert.equal(attacker.isDead, true);
  arena['respawnObjectivePlayers'](4);
  assert.equal(attacker.hp, attacker.maxHp);
  dispatch.dealDamage(target, attacker, attacker.maxHp - 7, { kind: 'attrition' });
  attacker.onUpdate?.(attacker, 0.7, dispatch);
  assert.equal(attacker.hp, 7, 'The once-per-match flag persists after respawn');
}

let duels = 0;
let seed = 20261128;
const savedRandom = Math.random;
const savedLog = console.log;
const savedNow = Date.now;
try {
  Math.random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  console.log = () => {};
  for (const [index, first] of availableCharacters.entries()) {
    for (const second of availableCharacters.slice(index + 1)) {
      const { arena, attacker, target } = makeDuel(first, second, true);
      let tick = 0;
      Date.now = () => 1700000000000 + Math.floor(tick * 1000 / 60);
      while (arena['isRunning'] && tick < 6000) {
        tick++;
        arena['update'](1 / 60);
      }
      assert.equal(arena['isRunning'], false, `${first.name} vs ${second.name} did not end`);
      for (const fighter of [attacker, target]) {
        assert.ok(Number.isFinite(fighter.hp) && fighter.hp >= 0, fighter.name);
      }
      duels++;
    }
  }
} finally {
  Math.random = savedRandom;
  console.log = savedLog;
  Date.now = savedNow;
}
console.log(`Matchups verified: ${availableCharacters.length * kinds.length} defender/type checks and ${duels} completed duels.`);
