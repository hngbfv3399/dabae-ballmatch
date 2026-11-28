import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { availableCharacters, createCharacterState } from '../src/characterManager.ts';
import type { CharacterConfig } from '../src/characters/character.interface.ts';
import { DAMAGE_SOURCE_LABELS, getDamageTakenPercent, MATCHUP_DAMAGE_LABELS } from '../src/characters/damageMatchups.ts';
import type { MatchupDamageKind } from '../src/characters/damageMatchups.ts';
import { encodeDuelFrame, restoreDuelReferences } from '../src/maingame/duelPlayback.ts';
import type { DuelFrame } from '../src/maingame/duelPlayback.ts';
import { GameLounge } from '../src/maingame/gameLounge.ts';

const arenaSize = { width: 800, height: 600 };
const configs = new Map(availableCharacters.map((character) => [character.id, character]));
const kinds = Object.keys(MATCHUP_DAMAGE_LABELS) as MatchupDamageKind[];
const matchupGuide = readFileSync('docs/MATCHUPS.md', 'utf8');

function makeDuel(source: CharacterConfig, opponent: CharacterConfig) {
  const arena = new GameLounge(arenaSize, () => {}, () => {}, () => {});
  arena.init([source, opponent].map((config, index) =>
    createCharacterState(config, index, 2, arenaSize.width, arenaSize.height)));
  const [attacker, target] = arena['characters'];
  return { arena, attacker, target, dispatch: arena['getBehaviorContext']() };
}

function config(id: string) {
  const character = configs.get(id);
  assert.ok(character, id);
  return character;
}

for (const defender of availableCharacters) {
  assert.ok(defender.damageSources?.length, `${defender.name} damage source display`);
  assert.ok(defender.damageSources.every(({ label, kind }) => label && DAMAGE_SOURCE_LABELS[kind]), defender.name);
  assert.equal(createCharacterState(defender, 0, 2, arenaSize.width, arenaSize.height).damageSources, undefined);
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

const gossip = makeDuel(config('yoji'), config('jiho'));
gossip.dispatch.dealDamage(gossip.attacker, gossip.target, 12, { kind: 'gossip' });
assert.equal(gossip.target.hp, gossip.target.maxHp - 12);

const gossipAttempts = [
  { rolls: [0.9], ticks: 0 },
  { rolls: [0.1, 0.9], ticks: 1 },
  { rolls: [0.1, 0.1, 0.9], ticks: 2 },
  { rolls: [0.1, 0.1, 0.1], ticks: 3 },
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
    assert.equal(target.hp, target.maxHp - 12 * ticks);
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
landing.attacker.onUpdate?.(landing.attacker, 1.2, landing.dispatch);
assert.equal(landing.target.maxHp - landing.target.hp, 21);
assert.equal(nearby.maxHp - nearby.hp, 18);

const allies = makeDuel(config('yoji'), config('su'));
allies.attacker.teamId = allies.target.teamId = 1;
assert.equal(allies.dispatch.dealDamage(allies.attacker, allies.target, 20, { kind: 'melee' }), false);
assert.equal(allies.target.hp, allies.target.maxHp);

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
      const { arena, attacker, target } = makeDuel(first, second);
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
