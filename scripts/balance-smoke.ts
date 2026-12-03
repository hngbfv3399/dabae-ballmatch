import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { availableCharacters } from "../src/characterManager";
import { getBaseCharacterPhysics, getBaseCharacterStats } from "../src/characters/characterStats";
import { BALANCE_ARENAS, runBalanceSimulation, type Scenario } from "../src/balance/simulator";
import { collectSeunMetrics } from "./seun-metrics";

const { values } = parseArgs({
  options: {
    rounds: { type: "string" }, seed: { type: "string" }, output: { type: "string" },
    scenario: { type: "string" }, arena: { type: "string" }, "no-gear": { type: "boolean" }, "legacy-gear": { type: "boolean" }, smoke: { type: "boolean" },
    fighters: { type: "string" }, unconstrained: { type: "boolean" }, roster: { type: "boolean" }, hz: { type: "string" },
    "only-pairs-with": { type: "string" }, players: { type: "string" },
    compare: { type: "string" }, matrix: { type: "string" },
    "seun-metrics": { type: "boolean" },
  },
});
if (values.roster) {
  const roster = availableCharacters.map((config) => ({
    id: config.id, name: config.name, role: config.role, image: config.image, color: config.color, profile: config.profile,
    skillName: config.skillName, skillDescription: config.skillDescription, detailedDescription: config.detailedDescription,
    ...getBaseCharacterStats(config), physics: getBaseCharacterPhysics(config),
  }));
  const json = JSON.stringify(roster, null, 2) + "\n";
  if (values.output) writeFileSync(values.output, json);
  else process.stdout.write(json);
  process.exit(0);
}
const scenarios: readonly Scenario[] = ["duel", "mirror", "teams", "team-3v3", "control", "relic", "ffa"];
const scenario = scenarios.find((entry) => entry === (values.scenario ?? "duel"));
assert.ok(scenario, "Unknown scenario");
assert.ok(!values.players || scenario === "ffa", "--players requires --scenario ffa");
const arena = values.arena ? BALANCE_ARENAS[values.arena as keyof typeof BALANCE_ARENAS] : undefined;
assert.ok(!values.arena || arena, "Use --arena standard, large, or team");
assert.ok([values["no-gear"], values["legacy-gear"], values.unconstrained].filter(Boolean).length <= 1, "Choose one alternative equipment rule");
const options = {
  roundsPerPair: Number(values.rounds ?? (values.smoke ? "2" : "100")),
  seed: Number(values.seed ?? "20261201"),
  scenario, arena, stepHz: Number(values.hz ?? "60"), startingEquipment: !values["no-gear"], equipmentRule: values["legacy-gear"] ? "legacy-three" : values.unconstrained ? "unconstrained" : "constrained",
  onlyPairsWith: values["only-pairs-with"],
  playerCount: values.players === undefined ? undefined : Number(values.players),
} as const;
assert.ok(!options.onlyPairsWith || (!values.smoke && !values.matrix), "Focused pairs cannot produce the full matrix or smoke report");
const requestedIds = values.fighters?.split(",");
const roster = requestedIds ? availableCharacters.filter(({ id }) => requestedIds.includes(id)) : availableCharacters;
assert.ok(!requestedIds || roster.length === requestedIds.length, "Use distinct roster IDs in --fighters");
const diagnostics = values["seun-metrics"] ? collectSeunMetrics() : undefined;
const report = runBalanceSimulation(roster, { ...options, observe: diagnostics?.observe });
if (values.smoke) {
  assert.deepEqual(report, runBalanceSimulation(availableCharacters, options), "Seed and inputs must reproduce the full report");
  const expected = availableCharacters.length * (availableCharacters.length - 1) / 2 * options.roundsPerPair;
  assert.equal(report.games, expected);
  assert.equal(report.results.length, availableCharacters.length);
  assert.ok(report.pairs.every((pair) => pair.leftWins + pair.rightWins + pair.draws === options.roundsPerPair));
}
if (values.output) writeFileSync(values.output, JSON.stringify({ ...report,
  ...(diagnostics ? { seun: diagnostics.summarize(report.results.find(({ id }) => id === "seun")?.games ?? 0) } : {}),
}, null, 2) + "\n");
if (values.matrix) {
  assert.equal(scenario, "duel", "A matchup matrix requires the duel scenario");
  const wins = new Map<string, number>();
  for (const pair of report.pairs) {
    wins.set(`${pair.left}:${pair.right}`, pair.leftWins);
    wins.set(`${pair.right}:${pair.left}`, pair.rightWins);
  }
  const percentage = new Intl.NumberFormat("ko-KR", { style: "percent", maximumFractionDigits: 2 });
  const rows = [
    ["캐릭터", ...roster.map(({ name }) => name)],
    ["---", ...roster.map(() => "---:")],
    ...roster.map((row) => [row.name, ...roster.map((column) => row.id === column.id
      ? "—" : percentage.format(wins.get(`${row.id}:${column.id}`)! / report.roundsPerPair))]),
  ];
  writeFileSync(values.matrix, rows.map((row) => `| ${row.join(" | ")} |`).join("\n") + "\n");
}
if (values.compare) {
  const previous = JSON.parse(readFileSync(values.compare, "utf8")) as typeof report & { consumableDrops?: boolean };
  assert.ok(!previous.consumableDrops, "A historical baseline with drops is a different arena rule");
  for (const field of ["seed", "scenario", "roundsPerPair", "stepHz", "arena", "startingEquipment"] as const) {
    assert.deepEqual(previous[field], report[field], `Comparison requires identical ${field}`);
  }
  const baseline = new Map(previous.results.map((result) => [result.id, result.winRate]));
  assert.deepEqual([...baseline.keys()].sort(), report.results.map(({ id }) => id).sort());
  console.table(report.results.map(({ id, name, winRate }) => {
    const before = baseline.get(id)!;
    return { name, before: (before * 100).toFixed(1), after: (winRate * 100).toFixed(1), deltaPp: ((winRate - before) * 100).toFixed(1) };
  }));
}
console.log(`${report.scenario} · ${report.games} battles · ${report.timeouts} timeouts · seed ${report.seed}`);
console.table(report.results.map(({ name, games, winRate, meanSeconds, dps }) => ({
  name, games, winRate: (winRate * 100).toFixed(1) + "%", meanSeconds: meanSeconds.toFixed(1), dps: dps?.toFixed(2),
})));
