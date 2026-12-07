const test = require('node:test');
const assert = require('node:assert/strict');
const stage = require('./top-five-stage');

function unit(number, { agf = 10, modelShare = 0.2, form = 50, classHistory = 50, rating = 50, timeFit = 50, rivalFit = 50, jockeyFit = 50, couplingGroup = '' } = {}) {
  return {
    number,
    name: `AT ${number}`,
    agf,
    odds: 100 / Math.max(agf, 1),
    modelShare,
    couplingGroup,
    features: { form, classHistory, rating, timeFit, rivalFit, jockeyFit }
  };
}

function record(raceNo, ranked, winner) {
  return { date: '2026-12-07', city: 'İstanbul', raceNo, ranked, winner };
}

function sixLegRecords(winnerIndex) {
  return Array.from({ length: 6 }, (_, index) => {
    const ranked = [1, 2, 3, 4, 5, 6].map((number) => unit(number, { agf: 30 - number * 2, modelShare: 0.3 - number * 0.02 }));
    return record(index + 1, ranked, { number: winnerIndex, couplingGroup: '' });
  });
}

test('selectTopPool keeps the model order and caps the pool at five', () => {
  const ranked = [1, 2, 3, 4, 5, 6, 7].map((number) => unit(number));
  const pool = stage.selectTopPool(ranked);
  assert.deepEqual(pool.map((entry) => entry.number), [1, 2, 3, 4, 5]);
  assert.deepEqual(pool.map((entry) => entry.stageRank), [1, 2, 3, 4, 5]);
});

test('the model variant preserves the first-stage order', () => {
  const pool = stage.selectTopPool([1, 2, 3, 4, 5].map((number) => unit(number, { agf: number * 5 })));
  assert.deepEqual(stage.rankPool(pool, 'model').map((entry) => entry.number), [1, 2, 3, 4, 5]);
});

test('the market variant reorders the pool by AGF', () => {
  const pool = stage.selectTopPool([
    unit(1, { agf: 5 }),
    unit(2, { agf: 30 }),
    unit(3, { agf: 20 }),
    unit(4, { agf: 10 }),
    unit(5, { agf: 2 })
  ]);
  assert.deepEqual(stage.rankPool(pool, 'market').map((entry) => entry.number), [2, 3, 4, 1, 5]);
});

test('the consensus variant prefers a balanced profile over a one-signal leader', () => {
  const balanced = unit(2, { form: 60, classHistory: 60 });
  const modelOnly = unit(1, { form: 20, classHistory: 20 });
  const pool = stage.selectTopPool([modelOnly, balanced, unit(3), unit(4), unit(5)]);
  const ordered = stage.rankPool(pool, 'consensus');
  assert.equal(ordered[0].number, 2);
});

test('ranking is deterministic and ties break by first-stage rank then number', () => {
  const pool = stage.selectTopPool([3, 1, 2, 4, 5].map((number) => unit(number, { agf: 10 })));
  const first = stage.rankPool(pool, 'market');
  const second = stage.rankPool(pool, 'market');
  assert.deepEqual(first.map((entry) => entry.number), second.map((entry) => entry.number));
  assert.deepEqual(first.map((entry) => entry.number), [3, 1, 2, 4, 5]);
});

test('winner rank distribution reports cumulative coverage and outside-pool misses', () => {
  const summary = stage.summarizeWinnerRanks([
    record(1, [1, 2, 3, 4, 5, 6].map((number) => unit(number)), { number: 1 }),
    record(2, [1, 2, 3, 4, 5, 6].map((number) => unit(number)), { number: 3 }),
    record(3, [1, 2, 3, 4, 5, 6].map((number) => unit(number)), { number: 6 })
  ]);
  assert.equal(summary.races, 3);
  assert.equal(summary.insidePool, 2);
  assert.equal(summary.insidePoolRate, 66.7);
  assert.equal(summary.cumulative[1].count, 1);
  assert.equal(summary.cumulative[3].count, 2);
  assert.equal(summary.cumulative[5].count, 2);
  assert.equal(summary.exact.outside, 1);
});

test('stage evaluation reports the second-stage top-1 rate within the pool', () => {
  const records = [
    record(1, [unit(1, { agf: 30 }), unit(2, { agf: 10 }), unit(3), unit(4), unit(5)], { number: 1 }),
    record(2, [unit(1, { agf: 10 }), unit(2, { agf: 30 }), unit(3), unit(4), unit(5)], { number: 2 })
  ];
  const evaluation = stage.evaluateStage(records, { variants: ['model', 'market'] });
  const model = evaluation.variants.find((variant) => variant.key === 'model');
  const market = evaluation.variants.find((variant) => variant.key === 'market');
  assert.equal(model.top1, 1);
  assert.equal(market.top1, 2);
  assert.equal(market.top1WithinPool, 100);
});

test('coupon evaluation counts six of six when every winner is the first pick', () => {
  const evaluation = stage.evaluateCoupons(sixLegRecords(1), { variants: ['model'], pickCounts: [1, 2], budgets: [300] });
  const first = evaluation.variants[0].fixed.first;
  assert.equal(first['1'].six, 1);
  assert.equal(first['1'].sixRate, 100);
  assert.equal(evaluation.pools.first.pools, 1);
});

test('coupon evaluation needs the second pick when the winner is second in the model order', () => {
  const evaluation = stage.evaluateCoupons(sixLegRecords(2), { variants: ['model'], pickCounts: [1, 2], budgets: [300] });
  const first = evaluation.variants[0].fixed.first;
  assert.equal(first['1'].six, 0);
  assert.equal(first['1'].fourOrBetterRate, 0);
  assert.equal(first['2'].six, 1);
});
