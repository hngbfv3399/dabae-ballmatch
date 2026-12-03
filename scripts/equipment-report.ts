import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { availableCharacters } from "../src/characterManager";
import { runBalanceSimulation } from "../src/balance/simulator";
import { getEquipmentAllocationOdds, isLegalLoadout, supportsEquipment } from "../src/maingame/battleItems";
import { describeEquipment, EQUIPMENT_CATEGORIES, EQUIPMENT_ITEMS, ITEM_GRADES } from "../src/maingame/equipmentCatalog";
import { CHARACTER_EQUIPMENT_FIT } from "../src/maingame/equipmentFit";

const { values } = parseArgs({
  options: { catalog: { type: "boolean" }, matrix: { type: "boolean" }, fighter: { type: "string" }, rounds: { type: "string" }, seed: { type: "string" }, output: { type: "string" } },
});
const odds = availableCharacters.map((character) => getEquipmentAllocationOdds(character));
function table(rows: string[][]) {
  return rows.map((row) => `| ${row.join(" | ")} |`).join("\n");
}
function emit(document: string) {
  if (values.output) writeFileSync(values.output, document + "\n");
  else console.log(document);
}

if (values.catalog) {
  const rows = EQUIPMENT_ITEMS.map((item) => {
    const rates = odds.map((byItem) => byItem.get(item.id) ?? 0);
    const average = rates.reduce((sum, probability) => sum + probability, 0) / rates.length;
    return [
      item.name, item.id, EQUIPMENT_CATEGORIES[item.category], ITEM_GRADES[item.grade].label,
      describeEquipment(item), String(item.powerBudget), String(item.weight), String(rates.filter(Boolean).length),
      `${(average * 100).toFixed(2)}%`,
    ];
  });
  emit([
    "# 장착형 장비 목록",
    "",
    `기준 스탯과 효과는 코드의 장비 카탈로그에서 읽는다. 평균 선택률은 캐릭터 ${availableCharacters.length}명을 같은 비율로 고른 뒤 추첨했을 때의 슬롯 포함 확률이다. 기재된 확률은 가중치와 유효한 조합을 전부 열거한 값이다.`,
    "",
    table([["이름", "ID", "유형", "등급", "효과", "예산", "가중치", "대상 인원", "평균 선택률"], Array(9).fill("---"), ...rows]),
    "",
    "[추첨과 제한](ITEM_RANDOMIZATION.md) · [캐릭터 장비 궁합](CHARACTER_ITEM_MATRIX.md) · [이전 장비 결정 내역](ITEM_CHANGELOG.md)",
  ].join("\n"));
  process.exit(0);
}
if (values.matrix) {
  const matrix = availableCharacters.map((character, index) => {
    const fit = CHARACTER_EQUIPMENT_FIT[character.id];
    return [character.name, ...EQUIPMENT_ITEMS.map((item) => {
      const probability = odds[index].get(item.id);
      if (!probability) return "제외";
      const rating = fit.featured.includes(item.id) ? "높음" : fit.limited.includes(item.id) ? "제한" : "일반";
      return `${rating} ${(probability * 100).toFixed(1)}%`;
    })];
  });
  emit([
    "# 캐릭터 × 장비 매트릭스",
    "",
    `${availableCharacters.length}명 × ${EQUIPMENT_ITEMS.length}종. 높음은 스킬·기동·약점 보완 관점의 설계상 후보, 제한은 발동 창이나 피해 유형 때문에 효과 일부를 활용하기 어려운 장비, 일반은 공통으로 활용 가능한 장비다. 제외는 자동 추첨에서 발동 경로가 없는 경우다. 각 칸의 %는 실측 승률이 아닌 해당 캐릭터의 정확한 장착 포함 확률이다.`,
    "",
    table([["캐릭터", ...EQUIPMENT_ITEMS.map(({ name }) => name)], Array(EQUIPMENT_ITEMS.length + 1).fill("---"), ...matrix]),
    "",
    "## 스킬과 장비의 상호작용",
    "",
    ...availableCharacters.map(({ id, name }) => `- **${name}** ${CHARACTER_EQUIPMENT_FIT[id].note}`),
    "",
    "[단독 장비 승률 변화 및 표본 범위](ITEM_BALANCE_TESTING.md) · [조합 시너지와 배타 관계](ITEM_SYNERGY_MATRIX.md)",
  ].join("\n"));
  process.exit(0);
}

const seed = Number(values.seed ?? "20261201");
const rounds = Number(values.rounds ?? "8");
assert.ok(Number.isInteger(rounds) && rounds > 0 && rounds % 2 === 0, "Use a positive even number of rounds per opponent");

const riskLoadoutIds = [
  ["comeback-ember", "arc-amplifier", "close-ring", "barrier-crest", "anchor-boots", "breathing-loop"],
  ["barrier-crest", "breathing-loop", "anchor-boots", "iron-knuckle", "reactor-heart", "twin-bracer"],
  ["ricochet-engine", "arc-amplifier", "close-ring", "comeback-ember", "impact-pad", "breathing-loop"],
  ["pressure-seal", "duel-hilt", "impact-pad", "reactor-heart", "anchor-boots", "breathing-loop"],
  ["reactor-heart", "impact-pad", "breathing-loop", "comeback-ember", "anchor-boots", "close-ring"],
  ["emergency-core", "shrouding-coat", "charge-coil", "pressure-seal", "duel-hilt", "anchor-boots"],
];
const entriesById = new Map(EQUIPMENT_ITEMS.map((item) => [item.id, item]));
const riskLoadouts = riskLoadoutIds.map((ids) => ids.map((id) => entriesById.get(id)!));
assert.ok(riskLoadouts.every(isLegalLoadout));
let games = 0;

const fighters = values.fighter ? availableCharacters.filter(({ id }) => id === values.fighter) : availableCharacters;
assert.ok(fighters.length > 0, "--fighter must name a registered character ID");
const results = fighters.map((fighter) => {
  const index = availableCharacters.indexOf(fighter);
  const opponents = [1, 5, 9, 13].map((offset) => availableCharacters[(index + offset) % availableCharacters.length]);
  const roster = [fighter, ...opponents];
  const options = { seed, roundsPerPair: rounds, onlyPairsWith: fighter.id };
  const baseline = runBalanceSimulation(roster, { ...options, startingEquipment: false });
  games += baseline.games;
  const metrics = baseline.results[0];

  function runAssessment(items: typeof EQUIPMENT_ITEMS) {
    const run = runBalanceSimulation(roster, {
      ...options,
      equipmentAssignments: new Map([[fighter.id, items]]),
    });
    games += run.games;
    const result = run.results[0];
    assert.ok(result.id === fighter.id && result.games === metrics.games);
    return {
      games: result.games, wins: result.wins, draws: result.draws, winRate: result.winRate, winVariance: result.winVariance,
      winRateDelta: result.winRate - metrics.winRate,
      meanSecondsDelta: result.meanSeconds - metrics.meanSeconds,
      contactsPerSecondDelta: (result.bodyContactsPerSecond ?? 0) - (metrics.bodyContactsPerSecond ?? 0),
      dpsDelta: (result.dps ?? 0) - (metrics.dps ?? 0),
      equipment: run.equipment,
    };
  }

  return {
    id: fighter.id, name: fighter.name, opponents: opponents.map(({ id }) => id),
    baseline: {
      games: metrics.games, wins: metrics.wins, draws: metrics.draws, meanSeconds: metrics.meanSeconds,
      bodyContactsPerSecond: metrics.bodyContactsPerSecond, dps: metrics.dps,
    },
    singles: EQUIPMENT_ITEMS.map((item) => ({
      id: item.id, result: supportsEquipment(fighter, item) ? runAssessment([item]) : null,
    })),
    combinations: riskLoadouts.flatMap((items) => items.every((item) => supportsEquipment(fighter, item))
      ? [{ ids: items.map(({ id }) => id), result: runAssessment(items) }] : []),
  };
});

const report = { seed, roundsPerOpponent: rounds, games, riskLoadoutIds, results };
if (values.output) writeFileSync(values.output, JSON.stringify(report) + "\n");
console.log(`${games} real engine matches · ${rounds} matches per selected opponent · seed ${seed}`);
console.log(`${results.flatMap(({ singles }) => singles).filter(({ result }) => result).length} playable fighter/item cells · ${results.flatMap(({ combinations }) => combinations).length} fighter/combination cells`);
