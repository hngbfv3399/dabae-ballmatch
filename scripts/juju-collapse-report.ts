import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { availableCharacters, createCharacterState } from '../src/characterManager';
import type { CharacterState } from '../src/characters/character.interface';
import { defaultArena } from '../src/maps';
import { soloLargeArena } from '../src/maps/soloLargeArena';
import { BATTLE_STEP, GameLounge } from '../src/maingame/gameLounge';

const { values } = parseArgs({ options: {
  seed: { type: 'string' }, rounds: { type: 'string' }, large: { type: 'boolean' },
  'no-gear': { type: 'boolean' }, output: { type: 'string' },
} });
const seed = Number(values.seed ?? 20261207);
const rounds = Number(values.rounds ?? 20);
if (!Number.isInteger(seed) || !Number.isInteger(rounds) || rounds <= 0 || rounds % 2 !== 0) {
  throw new Error('Use an integer seed and a positive even number of rounds');
}

type GravityState = CharacterState & { well?: object };
const arena = values.large ? soloLargeArena : defaultArena;
const juju = availableCharacters.find(({ id }) => id === 'juju')!;
const startingEquipment = !values['no-gear'];
const opponents = availableCharacters.filter(({ id }) => id !== juju.id);
const results = opponents.map((opponent) => {
  let caster: GravityState | undefined;
  let appliedDamage = false;
  const row = { opponent: opponent.id, casts: 0, collapses: 0, hits: 0 };
  const match = new GameLounge(arena, (fighters) => { caster = fighters.find(({ id }) => id === juju.id); },
    () => {}, () => {}, undefined, undefined, (event) => {
      if (event.type === 'skill' && event.fighter.id === juju.id) row.casts++;
      if (event.type === 'damage' && event.source.id === juju.id && event.fromSkill && event.applied > 0) appliedDamage = true;
    });
  for (let round = 0; round < rounds; round++) {
    const entries = round % 2 ? [opponent, juju] : [juju, opponent];
    match.init(entries.map((entry, index) => createCharacterState(entry, index, 2, arena.width, arena.height)),
      1, 'deathmatch', { seed: seed + Math.floor(round / 2), combatScale: arena.combatScale, startingEquipment });
    let resolved = false;
    for (let step = 0; step < 95 / BATTLE_STEP; step++) {
      appliedDamage = false;
      const previousWell = caster?.well;
      const state = match.stepHeadless(BATTLE_STEP);
      // The collapse tick replaces the live well with the afterimage and does not process lingering damage.
      if (previousWell && caster && !caster.well && !caster.isDead) {
        row.collapses++;
        if (appliedDamage) row.hits++;
      }
      if (state.ended) { resolved = true; break; }
    }
    match.stop();
    if (!resolved) throw new Error(`Juju versus ${opponent.id} did not resolve`);
  }
  return row;
});
const total = results.reduce((sum, row) => ({
  casts: sum.casts + row.casts, collapses: sum.collapses + row.collapses, hits: sum.hits + row.hits,
}), { casts: 0, collapses: 0, hits: 0 });
const json = JSON.stringify({ seed, rounds, games: rounds * opponents.length, startingEquipment,
  arena: { width: arena.width, height: arena.height }, total, results }, null, 2) + '\n';
if (values.output) writeFileSync(values.output, json);
else process.stdout.write(json);
