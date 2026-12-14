const test = require("node:test");
const assert = require("node:assert/strict");
const poolValue = require("./pool-value");
const couponOptimizer = require("./coupon-optimizer");
const scoring = require("../scoring");

const { computePoolValue, legSharesFromCoupon } = poolValue;

// Published figures from the 09.12.2026 Istanbul 1st Altili: the winners' AGF were
// 27/79/25/6/7/16, the distributed amount was 15,399,948 TL and the payout was 16,576 TL.
const PUBLISHED = {
  legShares: [[0.27], [0.79], [0.25], [0.06], [0.07], [0.16]],
  unit: 1.25,
  pool: 15399948
};

test("the takeout constant matches the coupon card", () => {
  assert.equal(poolValue.STAKE_TAKEOUT, couponOptimizer.STAKE_TAKEOUT);
  assert.equal(poolValue.MARKET_CALIBRATION, 0.75);
});

test("reproduces the published 16,576 TL payout on a real pool", () => {
  const result = computePoolValue(PUBLISHED);
  assert.equal(result.ok, true);
  assert.equal(result.columns, 1);
  assert.ok(Math.abs(result.payoutPerWinner - 16576) / 16576 < 0.01,
    `expected payout near 16,576 TL, got ${result.payoutPerWinner}`);
  // A normal (non-carryover) pool returns exactly the takeout fraction of the stake.
  assert.ok(Math.abs(result.ratio - 0.475) < 1e-9, `expected ratio 0.475, got ${result.ratio}`);
  assert.ok(result.expectedValue < 0);
});

test("a crowded pool returns (1 - takeout) x cost whatever the picks", () => {
  const legShares = [[0.5, 0.3, 0.2], [0.6, 0.4], [0.45, 0.35, 0.2], [0.55, 0.45], [0.7, 0.3], [0.4, 0.35, 0.25]];
  const result = computePoolValue({ legShares, unit: 1.25, pool: 5e9 });
  assert.equal(result.ok, true);
  assert.equal(result.columns, 3 * 2 * 3 * 2 * 2 * 3);
  assert.ok(Math.abs(result.ratio - 0.475) < 1e-6, `expected ratio 0.475, got ${result.ratio}`);
  assert.ok(Math.abs(result.expectedReturn - result.cost * 0.475) < 1e-6);
});

test("a carryover pool can turn the same coupon positive", () => {
  const plain = computePoolValue(PUBLISHED);
  const carried = computePoolValue({ ...PUBLISHED, carryover: 15000000 });
  assert.equal(carried.ok, true);
  assert.ok(carried.expectedWinners < plain.expectedWinners);
  assert.ok(carried.payoutPerWinner > plain.payoutPerWinner);
  assert.ok(carried.expectedValue > 0, `carryover should be +EV, got ${carried.expectedValue}`);
  assert.ok(carried.ratio > 1, `carryover should return more than cost, got ${carried.ratio}`);
});

test("the carryover upside is discounted but the takeout baseline is not", () => {
  // Same pool, one column with probability p; a full carryover pays the whole pool.
  const result = computePoolValue({ legShares: [[0.01]], unit: 1, pool: 100000, carryover: 100000 });
  assert.equal(result.ok, true);
  const baseline = result.cost * (1 - poolValue.STAKE_TAKEOUT);
  assert.ok(Math.abs(result.expectedReturn - (baseline + 0.75 * (0.01 * 100000 - baseline))) < 1e-9);
  assert.equal(result.tickets, 0);
});

test("refuses to guess when the market is incomplete", () => {
  assert.equal(computePoolValue({ legShares: null, unit: 1.25, pool: 1e6 }).code, "no-market");
  assert.equal(computePoolValue({ legShares: [[0.5], []], unit: 1.25, pool: 1e6 }).code, "no-market");
  assert.equal(computePoolValue({ ...PUBLISHED, pool: 0 }).code, "no-pool");
  assert.equal(computePoolValue({ ...PUBLISHED, unit: 0 }).code, "no-unit");
});

test("refuses a coupon too large to enumerate instead of freezing", () => {
  const legShares = Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => 0.1));
  const result = computePoolValue({ legShares, unit: 1.25, pool: 1e6 });
  assert.equal(result.ok, false);
  assert.equal(result.code, "too-many-columns");
  assert.equal(result.columns, 1e10);
});

test("a carryover larger than the pool is clamped to the pool", () => {
  const result = computePoolValue({ ...PUBLISHED, carryover: 99999999 });
  assert.equal(result.ok, true);
  assert.equal(result.fresh, 0);
  assert.equal(result.expectedWinners, 0);
  assert.equal(result.payoutPerWinner, 15399948);
});

test("leg shares come from the coupon picks and normalise per leg", () => {
  const coupon = {
    picks: [
      { count: 2, ranked: [{ agf: 40 }, { agf: 20 }, { agf: 10 }] },
      { count: 1, ranked: [{ agf: 50 }, { agf: 25 }] }
    ]
  };
  const shares = legSharesFromCoupon(coupon);
  assert.deepEqual(shares.map((leg) => leg.length), [2, 1]);
  assert.ok(Math.abs(shares[0][0] - 40 / 70) < 1e-12);
  assert.ok(Math.abs(shares[0][1] - 20 / 70) < 1e-12);
  assert.ok(Math.abs(shares[1][0] - 50 / 75) < 1e-12);
});

test("leg shares sum ekuri members and reject a leg without AGF", () => {
  const ekuri = { picks: [{ count: 1, ranked: [{ members: [{ agf: 30 }, { agf: 10 }] }, { agf: 60 }] }] };
  assert.deepEqual(legSharesFromCoupon(ekuri), [[0.4]]);
  assert.equal(legSharesFromCoupon({ picks: [{ count: 1, ranked: [{ agf: 0 }] }] }), null);
  assert.equal(legSharesFromCoupon({ picks: [] }), null);
  assert.equal(legSharesFromCoupon(null), null);
});

test("a coupon with no picks is refused", () => {
  assert.equal(computePoolValue({ legShares: [[]], unit: 1.25, pool: 1e6 }).code, "no-market");
});

// pool-value.js re-declares the takeout and the market calibration locally so it can stay a
// standalone UMD module. These are the same numbers the frozen coupon core and the model shrink
// use; if any of them drifts the payout / expected-return figures would silently lie, so pin them.
test("the pool-value takeout and calibration match the frozen core and the model shrink", () => {
  assert.equal(poolValue.STAKE_TAKEOUT, couponOptimizer.STAKE_TAKEOUT);
  assert.equal(poolValue.MARKET_CALIBRATION, scoring.PROBABILITY_SHRINK);
});
