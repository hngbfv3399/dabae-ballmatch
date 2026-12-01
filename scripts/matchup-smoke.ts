import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { availableCharacters, createCharacterState } from '../src/characterManager.ts';
import type { CharacterConfig } from '../src/characters/character.interface.ts';
import { CHARACTER_STAT_LIMITS, getBaseCharacterStats, SKILL_TRIGGER_LABELS } from '../src/characters/characterStats.ts';
import { summonOwnerId } from '../src/characters/targeting.ts';
import { DAMAGE_SOURCE_LABELS, getDamageTakenPercent, MATCHUP_DAMAGE_LABELS } from '../src/characters/damageMatchups.ts';
import type { MatchupDamageKind } from '../src/characters/damageMatchups.ts';
import { formatCombatNumber } from '../src/formatCombatNumber.ts';
import { encodeDuelFrame, restoreDuelReferences } from '../src/maingame/duelPlayback.ts';
import type { DuelFrame } from '../src/maingame/duelPlayback.ts';
import { GameLounge } from '../src/maingame/gameLounge.ts';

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
dance.attacker.onUpdate?.(dance.attacker, 1, dance.dispatch);
assert.ok(Math.abs(dance.target.maxHp - dance.target.hp - 5.7) < 1e-8, 'Dance applies 6 base damage with 95% attrition matchup');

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
  assert.equal(state.defense, 0, `${defender.name} base defense`);
  const percentages = kinds.map((kind) => defender.damageTakenPercent?.[kind]);
  assert.ok(percentages.every((percent) => typeof percent === 'number' && percent >= 85 && percent <= 115), defender.name);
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
assert.equal(reflection.attacker.hp, reflection.attacker.maxHp - 19);
assert.equal(reflection.target.reflectedDamage, 19);

const fixed = makeDuel(config('su'), config('gaeun'));
fixed.dispatch.dealDamage(fixed.attacker, fixed.target, 20, { kind: 'fixedHp' });
assert.equal(fixed.target.hp, fixed.target.maxHp - 20);

const mirrorReflection = makeDuel({ ...config('jiwoo'), id: 'mirror-left' }, { ...config('jiwoo'), id: 'mirror-right' });
mirrorReflection.attacker.skillActive = mirrorReflection.target.skillActive = true;
assert.equal(mirrorReflection.dispatch.dealDamage(mirrorReflection.attacker, mirrorReflection.target, 20, { kind: 'melee' }), false);
assert.equal(mirrorReflection.attacker.hp, mirrorReflection.attacker.maxHp);
assert.equal(mirrorReflection.target.hp, mirrorReflection.target.maxHp);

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
  { rolls: [0.8], ticks: 0 },
  { rolls: [0.79, 0.65], ticks: 1 },
  { rolls: [0.79, 0.64, 0.65], ticks: 2 },
  { rolls: [0.79, 0.64, 0.64], ticks: 3 },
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
    assert.equal(target.restrainedBy, ticks > 0 ? attacker : undefined);

    attacker.onCollisionWithTarget?.(attacker, target, dispatch);
    assert.equal(rollsUsed, 1, 'Cooldown blocks another capture attempt');
    attacker.onUpdate?.(attacker, 0.49, dispatch);
    assert.equal(target.hp, target.maxHp, 'Damage starts at the first interval boundary');
    attacker.onUpdate?.(attacker, 1.01, dispatch);
    assert.equal(target.hp, target.maxHp - 18 * ticks);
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
assert.ok(Math.abs(bowling.target.maxHp - bowling.target.hp - 11.9) < 1e-8);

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
assert.equal(landing.target.maxHp - landing.target.hp, 21);
assert.equal(nearby.maxHp - nearby.hp, 18);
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
assert.equal(blockade.attacker.getMovementMultiplier?.(blockade.attacker, blockade.target), 0.65);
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
assert.equal(bug.attacker.getMovementMultiplier?.(bug.attacker, bug.target), 0.7);
bug.attacker.onUpdate?.(bug.attacker, 3, bug.dispatch);
assert.equal(bug.attacker.getMovementMultiplier?.(bug.attacker, bug.target), 1);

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
