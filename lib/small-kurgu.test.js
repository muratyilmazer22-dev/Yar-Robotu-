const test = require('node:test');
const assert = require('node:assert/strict');
const { OPTIONS, legCoverage, options, planOption, recommended } = require('./small-kurgu');

function pick(no, agfs) {
  return {
    no,
    ranked: agfs.map((agf, index) => ({ number: index + 1, name: `H${no}-${index + 1}`, agf }))
  };
}

const picks = [
  pick(1, [30, 25, 10]),
  pick(2, [10, 8, 5]),
  pick(3, [45, 20, 10]),
  pick(4, [22, 18, 12]),
  pick(5, [12, 10, 8]),
  pick(6, [35, 15, 10])
];

test('small kurgu covers every leg count and pick count option', () => {
  const plans = options(picks, 1.25, 100);
  assert.equal(plans.length, OPTIONS.length);
  assert.deepEqual(plans.map((plan) => plan.key), OPTIONS.map((option) => option.key));
});

test('three-leg three-pick chooses the three safest legs and costs 27 columns', () => {
  const plan = planOption(picks, OPTIONS.find((option) => option.key === '3x3'), 1.25);
  assert.deepEqual(plan.legs.map((leg) => leg.no), [1, 3, 6]);
  assert.deepEqual(plan.counts, [3, 3, 3]);
  assert.equal(plan.columns, 27);
  assert.equal(plan.total, 33.75);
});

test('coverage uses the best two AGF values of a leg', () => {
  assert.equal(legCoverage(pick(1, [30, 25, 10]), 2), 55);
  assert.equal(legCoverage(pick(1, [30, 25, 10]), 3), 65);
});

test('three-leg three-pick with a banko reduces the strongest AGF leg to one', () => {
  const plan = planOption(picks, OPTIONS.find((option) => option.key === '3x3b'), 1.25);
  assert.equal(plan.bankoNo, 3);
  assert.equal(plan.counts[plan.legs.findIndex((leg) => leg.no === 3)], 1);
  assert.equal(plan.columns, 9);
});

test('banko is not applied when the strongest favorite is below 35 AGF', () => {
  const weak = [pick(1, [20, 18, 5]), pick(2, [15, 12, 4]), pick(3, [10, 8, 3])];
  const plan = planOption(weak, OPTIONS.find((option) => option.key === '3x3b'), 1.25);
  assert.equal(plan.bankoNo, null);
  assert.equal(plan.columns, 27);
});

test('recommended picks the highest full-hit rate that fits the budget', () => {
  const plans = options(picks, 1.25, 12);
  const best = recommended(plans);
  assert.equal(best.key, '2x3');
  assert.equal(best.affordable, true);
});

test('plans above the budget are marked unaffordable', () => {
  const plans = options(picks, 1.25, 20);
  const fourByThree = plans.find((plan) => plan.key === '4x3');
  assert.equal(fourByThree.affordable, false);
});

test('legs are shown in race order even when coverage order differs', () => {
  const plan = planOption(picks, OPTIONS.find((option) => option.key === '4x2'), 1.25);
  assert.deepEqual(plan.legs.map((leg) => leg.no), [1, 3, 4, 6]);
});
