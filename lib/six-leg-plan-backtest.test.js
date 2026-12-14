const test = require('node:test');
const assert = require('node:assert/strict');
const { groupPools, evaluateSixLegPlans } = require('./six-leg-plan-backtest');

function unit(number, share, couplingGroup = null) {
  return {
    number,
    name: `At ${number}`,
    modelShare: share,
    couplingGroup,
    members: [{ number, name: `At ${number}`, couplingGroup }]
  };
}

function race(date, city, no, shares, winner, winnerGroup = null) {
  return {
    date,
    city,
    no,
    ranked: shares.map((share, index) => unit(index + 1, share, winnerGroup && index + 1 === winner ? winnerGroup : null)),
    winner: { number: winner, name: `At ${winner}`, couplingGroup: winnerGroup },
    difficulty: { key: 'open', label: 'Açık' },
    marketFavorite: null,
    marketFavoriteIndex: -1,
    marketContender: null,
    marketContenderIndex: -1,
    marketContenderIndices: [],
    coverageCandidate: null,
    coverageCandidateIndex: -1,
    coverageBonus: 0,
    singleEligible: false
  };
}

function buildIndex() {
  const index = new Map();
  const add = (date, city, no, shares, winner, group = null) => {
    index.set(`${date}|${city}|${no}`, race(date, city, no, shares, winner, group));
  };
  for (let no = 1; no <= 6; no += 1) add('2026-12-01', 'İstanbul', no, [0.45, 0.25, 0.2, 0.1], 1);
  add('2026-12-02', 'İstanbul', 1, [0.6, 0.2, 0.1, 0.1], 1);
  add('2026-12-02', 'İstanbul', 2, [0.6, 0.2, 0.1, 0.1], 1);
  for (let no = 3; no <= 6; no += 1) add('2026-12-02', 'İstanbul', no, [0.28, 0.27, 0.25, 0.2], 4);
  for (let no = 1; no <= 5; no += 1) add('2026-12-03', 'İstanbul', no, [0.5, 0.3, 0.2], 1);
  return index;
}

test('six-leg plan backtest groups complete pools and skips incomplete groups', () => {
  const pools = groupPools(buildIndex());
  assert.equal(pools.length, 3);
  assert.equal(pools.filter((pool) => [1, 2, 3, 4, 5, 6].every((no) => pool.races.has(no))).length, 2);
});

test('six-leg plan backtest compares balanced and 6/6 hunter plans within budget', () => {
  const result = evaluateSixLegPlans(buildIndex(), { budgets: [80, 300, 1286.25] });
  const first = result.results.find((entry) => entry.key === 'first');

  assert.equal(first.pools, 2);
  assert.deepEqual(result.budgets, [80, 300, 1286.25]);
  assert.equal(first.oracle.pools, 2);
  assert.deepEqual(first.oracle.byBudget.map((row) => row.feasiblePools), [1, 1, 2]);
  const oracleByDate = Object.fromEntries(first.oracle.details.map((row) => [row.date, row]));
  assert.equal(oracleByDate['2026-12-01'].columns, 1);
  assert.equal(oracleByDate['2026-12-02'].columns, 256);
  for (const row of first.byBudget) {
    for (const summary of [row.guarded, row.balanced, row.sixHunter]) {
      assert.equal(summary.pools, 2);
      assert.equal(summary.sixOfSix + summary.fiveOfSix + summary.fourOfSix + summary.threeOrLess, summary.pools);
      assert.ok(summary.averageHits >= 0 && summary.averageHits <= 6);
      assert.ok(summary.averageCost <= row.budget);
      assert.ok(summary.budgetUsage <= 100);
    }
    assert.ok(row.sixHunter.averageHits >= row.balanced.averageHits);
  }
  assert.equal(first.byBudget.at(-1).balanced.sixOfSix, 2);
  assert.equal(first.byBudget.at(-1).sixHunter.sixOfSix, 2);
  // The guarded (live) plan spreads picks by AGF coverage; on this all-zero-AGF synthetic card it
  // is a mechanics check only, so it must produce a valid budgeted plan but need not 6/6 here.
  assert.equal(first.byBudget.at(-1).guarded.pools, 2);
  assert.ok(first.byBudget.at(-1).guarded.averageCost <= 1286.25);
});

test('six-leg plan backtest counts a coupled group as a covered winner', () => {
  const index = new Map();
  for (let no = 1; no <= 6; no += 1) {
    const entry = race('2026-12-04', 'İstanbul', no, [0.6, 0.2, 0.1, 0.1], 2, no === 3 ? 'EKURI' : null);
    if (no === 3) {
      entry.ranked[0].members = [
        { number: 1, name: 'At 1', couplingGroup: 'EKURI' },
        { number: 2, name: 'At 2', couplingGroup: 'EKURI' }
      ];
    }
    index.set(`2026-12-04|İstanbul|${no}`, entry);
  }
  const result = evaluateSixLegPlans(index, { budgets: [80] });
  assert.equal(result.results[0].byBudget[0].sixHunter.sixOfSix, 1);
  assert.equal(result.results[0].byBudget[0].sixHunter.averageHits, 6);
});
