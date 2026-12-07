const test = require("node:test");
const assert = require("node:assert/strict");
const consensus = require("./consensus");

function unit(number, name, { modelRank, marketRank, form, classHistory, agf, probability }) {
  return {
    number,
    name,
    marketRank,
    agf,
    theoreticalProbability: probability,
    features: { form, classHistory },
    reasoning: { withoutMarketRank: modelRank }
  };
}

test("ranks horses by a feature and breaks ties by number", () => {
  const ranks = consensus.rankByFeature([
    unit(3, "C", { form: 80 }),
    unit(1, "A", { form: 90 }),
    unit(2, "B", { form: 80 })
  ], "form");
  assert.equal(ranks.get("n:1"), 1);
  assert.equal(ranks.get("n:2"), 2);
  assert.equal(ranks.get("n:3"), 3);
});

test("consensus averages available model, market, form and class ranks", () => {
  const rows = consensus.consensusRanks([
    unit(4, "MODEL ONLY", { modelRank: 1, marketRank: 4, form: 90, classHistory: 80, agf: 4, probability: 0.22 }),
    unit(2, "MARKET", { modelRank: 6, marketRank: 1, form: 50, classHistory: 55, agf: 30, probability: 0.18 }),
    unit(7, "BALANCED", { modelRank: 2, marketRank: 2, form: 70, classHistory: 70, agf: 18, probability: 0.2 })
  ]);
  assert.equal(rows[0].unit.number, 4);
  assert.equal(rows[0].consensus, 1.75);
  assert.equal(rows[0].surpriseCandidate, true);
  assert.equal(rows[1].unit.number, 7);
  assert.equal(rows[2].unit.number, 2);
  assert.equal(rows[2].marketOnly, true);
});

test("consensus is null when fewer than two ranks are available", () => {
  const rows = consensus.consensusRanks([unit(1, "ONE", { modelRank: 1 })]);
  assert.equal(rows[0].consensus, null);
  assert.equal(rows[0].surpriseCandidate, false);
});
