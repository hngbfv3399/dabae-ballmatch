import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { availableCharacters, createCharacterState } from '../src/characterManager';
import type { CharacterState } from '../src/characters/character.interface';
import { defaultArena } from '../src/maps';
import { deriveBattleSeed } from '../src/maingame/battleRandom';
import { BATTLE_STEP, GameLounge } from '../src/maingame/gameLounge';

const { values } = parseArgs({ options: {
  seed: { type: 'string' }, rounds: { type: 'string' }, output: { type: 'string' },
} });
const seed = Number(values.seed ?? 20261207);
const rounds = Number(values.rounds ?? 8);
if (!Number.isInteger(seed) || !Number.isInteger(rounds) || rounds <= 0 || rounds % 2 !== 0) {
  throw new Error('Use an integer seed and a positive even number of rounds');
}

// Intentionally read the character-specific states only in diagnostics. The arena
// uses the character hooks and does not need to know the resource representation.
type ResourceProbe = { label: string; read: (fighter: CharacterState) => number };
function resource(label: string, state: string): ResourceProbe {
  return { label, read: (fighter) => Number(Reflect.get(fighter, state) ?? 0) };
}
function marks(label: string, state: string): ResourceProbe {
  return { label, read: (fighter) => {
    const marks = Reflect.get(fighter, state) as Record<string, { count: number }> | undefined;
    return Object.values(marks ?? {}).reduce((total, mark) => total + mark.count, 0);
  } };
}
const resources = new Map([
  ['doyun', resource('관성', 'momentum')],
  ['jiho', resource('분석', 'analysis')],
  ['chanhwi', resource('압력', 'pressure')],
  ['dongjun', resource('공적', 'merit')],
  ['seyeon', marks('리듬 표식', 'marks')],
  ['mongshil', marks('촉매 표식', 'marks')],
  ['jiwoo', { label: '저장 파편', read: (fighter: CharacterState) => {
    const shards = Reflect.get(fighter, 'shards') as { amount: number }[] | undefined;
    return (shards ?? []).reduce((sum, shard) => sum + shard.amount, 0);
  } }],
  ['junseok', resource('전술 자료', 'intel')],
  ['gaeun', resource('활공', 'airflow')],
  ['yunji', resource('월광', 'moonlight')],
  ['yoji', marks('귓속말 표식', 'whispers')],
  ['youngchan', resource('종이컵', 'cup')],
]);

const trackedFailures = new Set(['doyun', 'su', 'seunghwan', 'yoji']);

function skillOutcome(fighter: CharacterState, before: string | undefined, after: string | undefined) {
  switch (fighter.id) {
    case 'doyun':
      if (before === 'dash' && after === 'recover') return (Reflect.get(fighter, 'shield') ?? 0) > 0;
      break;
    case 'su':
      if (before === 'aim' && after !== 'aim') return after === 'escape';
      break;
    case 'seunghwan':
      if (before === 'grab' && after === 'combo') return true;
      if ((before === 'charge' || before === 'grab') && after === 'recover') return false;
      break;
    case 'yoji':
      if (before === 'ready' && after === 'recover') return Reflect.get(fighter, 'success') === true;
      break;
  }
}

const totals = new Map(availableCharacters.map(({ id, name }) => [id, {
  id, name, resource: resources.get(id)?.label, games: 0, gained: 0, decreased: 0, lostOnDefeat: 0,
  resolvedPreparation: 0, failedPreparation: 0,
  casts: 0, castsWithHpDamage: 0, skillHits: 0, skillHpDamage: 0, noHpDamageBeforeNextCast: 0,
}]));
const { width, height } = defaultArena;
let fighters: CharacterState[] = [];
const battle = new GameLounge({ width, height }, (states) => { fighters = states; }, () => {}, () => {}, undefined, undefined, (event) => {
  if (event.type === 'skill') {
    const totalsForFighter = totals.get(event.fighter.id);
    const track = active.get(event.fighter.id);
    if (!track || !totalsForFighter) return;
    if (track.cast === 'empty') totalsForFighter.noHpDamageBeforeNextCast++;
    track.cast = 'empty';
    totalsForFighter.casts++;
  } else if (event.type === 'damage' && event.fromSkill && event.applied > 0) {
    const totalsForFighter = totals.get(event.source.id);
    const track = active.get(event.source.id);
    if (!track || !totalsForFighter) return;
    totalsForFighter.skillHits++;
    totalsForFighter.skillHpDamage += event.applied;
    if (track.cast === 'empty') {
      track.cast = 'hit';
      totalsForFighter.castsWithHpDamage++;
    }
  }
});
type Track = { cast?: 'empty' | 'hit'; resource: number; phase?: string };
let active = new Map<string, Track>();
let games = 0;
for (const [index, left] of availableCharacters.entries()) {
  for (const right of availableCharacters.slice(index + 1)) {
    for (let round = 0; round < rounds; round++) {
      const entries = round % 2 === 0 ? [left, right] : [right, left];
      const matchSeed = deriveBattleSeed(seed, left.id + ':' + right.id, Math.floor(round / 2));
      const input = entries.map((entry, seat) => createCharacterState(entry, seat, 2, width, height));
      active = new Map(entries.map((entry) => [entry.id, { resource: 0 }]));
      battle.init(input, 1, 'deathmatch', { seed: matchSeed });
      let result = battle.stepHeadless(BATTLE_STEP);
      for (let step = 0; !result.ended && step < 94 / BATTLE_STEP; step++) {
        result = battle.stepHeadless(BATTLE_STEP);
        for (const fighter of fighters) {
          const totalsForFighter = totals.get(fighter.id);
          const track = active.get(fighter.id);
          const probe = resources.get(fighter.id);
          if (!totalsForFighter || !track) continue;
          if (trackedFailures.has(fighter.id)) {
            const phase = Reflect.get(fighter, 'phase') as string | undefined;
            const outcome = skillOutcome(fighter, track.phase, phase);
            if (outcome !== undefined) {
              totalsForFighter.resolvedPreparation++;
              if (!outcome) totalsForFighter.failedPreparation++;
            }
            track.phase = phase;
          }
          if (!probe) continue;
          const amount = probe.read(fighter);
          const change = amount - track.resource;
          if (change > 0) totalsForFighter.gained += change;
          else if (fighter.isDead) totalsForFighter.lostOnDefeat -= change;
          else totalsForFighter.decreased -= change;
          track.resource = amount;
        }
      }
      battle.stop();
      if (!result.ended) throw new Error("A diagnostic battle exceeded the round limit");
      for (const [id, track] of active) {
        const totalsForFighter = totals.get(id)!;
        totalsForFighter.games++;
        if (track.cast === 'empty') totalsForFighter.noHpDamageBeforeNextCast++;
      }
      games++;
    }
  }
}
const output = JSON.stringify({ seed, rounds, games, results: [...totals.values()] }, null, 2) + '\n';
if (values.output) writeFileSync(values.output, output);
else process.stdout.write(output);
