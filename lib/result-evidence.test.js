const test = require("node:test");
const assert = require("node:assert/strict");
const { hasFinishOrder, comparePredictionFeatures } = require("./result-evidence");

test("accepts an explicit result table header", () => {
  assert.equal(hasFinishOrder("At No\tAt Adı\tSıra\n1\tÖrnek At\t1"), true);
});

test("accepts Turkish program-number headers when the finish order is explicit", () => {
  assert.equal(hasFinishOrder("N\tAt İsmi\tSıra\n1\tÖrnek At\t1"), true);
});

test("accepts English result headers", () => {
  assert.equal(hasFinishOrder("Horse No | Horse Name | Position\n1 | Example | 1"), true);
});

test("rejects a normal race bulletin without finish-order columns", () => {
  assert.equal(hasFinishOrder("At No\tAt İsmi\tJokey\tSiklet\tHP\n1\tÖrnek At\tJokey Adı\t58\t72"), false);
});

test("does not accept a result word in prose as a table header", () => {
  assert.equal(hasFinishOrder("Sonuçlar ve tahminler\n1. Koşu 14:00\nAt No\tAt Adı\tJokey"), false);
});

test("compares the model top pick with the winner and names the stronger signals", () => {
  const top = {
    name: "MODEL TOP",
    agf: 15,
    features: { rating: 82, form: 70, jockeyFit: 40, jockeyVenueFit: 38, market: 45 }
  };
  const winner = {
    name: "WINNER",
    agf: 21,
    features: { rating: 65, form: 62, jockeyFit: 58, jockeyVenueFit: 61, market: 55 }
  };
  const comparison = comparePredictionFeatures(top, winner);

  assert.ok(comparison.winnerAdvantages.some((item) => item.key === "jockeyVenueFit" && item.delta === 23));
  assert.ok(comparison.winnerAdvantages.some((item) => item.key === "jockeyFit" && item.delta === 18));
  assert.ok(comparison.topAdvantages.some((item) => item.key === "rating" && item.delta === -17));
  assert.equal(comparison.market.winnerHigher, true);
  assert.match(comparison.summary, /Kazananın öne çıktığı sinyaller/);
  assert.match(comparison.summary, /Piyasa kazananı destekliyordu/);
});

test("feature comparison ignores missing values instead of treating them as zero", () => {
  const comparison = comparePredictionFeatures(
    { features: { rating: null, jockeyVenueFit: undefined, market: 50 } },
    { features: { rating: 90, jockeyVenueFit: 70, market: 50 } }
  );

  assert.deepEqual(comparison.winnerAdvantages, []);
  assert.deepEqual(comparison.topAdvantages, []);
  assert.match(comparison.summary, /yeterli sinyal yok/);
});
