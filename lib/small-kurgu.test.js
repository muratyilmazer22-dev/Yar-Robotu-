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

const widePicks = [
  pick(1, [30, 25, 10, 8, 6, 4]),
  pick(2, [10, 8, 5, 4, 3, 2]),
  pick(3, [45, 20, 10, 8, 5, 3]),
  pick(4, [22, 18, 12, 9, 6, 4]),
  pick(5, [12, 10, 8, 6, 4, 3]),
  pick(6, [35, 15, 10, 7, 5, 3])
];

test('small kurgu covers every leg count and pick count option', () => {
  const plans = options(widePicks, 1.25, 1000);
  assert.equal(plans.length, OPTIONS.length);
  assert.deepEqual(plans.map((plan) => plan.key), OPTIONS.map((option) => option.key));
});

test('a shape is not offered when a chosen leg has fewer horses than it needs', () => {
  const plans = options(picks, 1.25, 1000);
  assert.ok(!plans.some((plan) => plan.key === '2x6'), '3 horse legs cannot fill a six-pick leg');
  assert.ok(plans.some((plan) => plan.key === '2x3'));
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

test('the two-leg pick ladder runs from 2 to 6 horses and the hit rate rises with every pick', () => {
  const ladder = ['2x2', '2x3', '2x4', '2x5', '2x6'].map((key) => OPTIONS.find((option) => option.key === key));
  assert.ok(ladder.every(Boolean), '2x4, 2x5 and 2x6 must exist: they were missing and the menu jumped from 9 to 27 columns');
  assert.deepEqual(ladder.map((option) => option.picksPerLeg), [2, 3, 4, 5, 6]);
  for (let index = 1; index < ladder.length; index += 1) {
    assert.ok(ladder[index].archive.first > ladder[index - 1].archive.first, `${ladder[index].key} must beat ${ladder[index - 1].key} on the measured full-hit rate`);
    assert.ok(ladder[index].archive.second > ladder[index - 1].archive.second);
  }
  const plan = planOption(widePicks, OPTIONS.find((option) => option.key === '2x4'), 1.25);
  assert.equal(plan.columns, 16);
  assert.equal(plan.total, 20);
  assert.deepEqual(plan.counts, [4, 4]);
});

test('recommended moves up the ladder as the budget grows', () => {
  assert.equal(recommended(options(widePicks, 1.25, 12)).key, '2x3');
  assert.equal(recommended(options(widePicks, 1.25, 20)).key, '2x4');
  assert.equal(recommended(options(widePicks, 1.25, 32)).key, '2x5');
  assert.equal(recommended(options(widePicks, 1.25, 45)).key, '2x6');
});

test('two legs with four picks beat three legs with three picks at a similar price', () => {
  const twoLeg = OPTIONS.find((option) => option.key === '2x4');
  const threeLeg = OPTIONS.find((option) => option.key === '3x3');
  assert.ok(twoLeg.archive.first > threeLeg.archive.first + 20, 'measured: 72.9 vs 37.4 on the first pool');
  assert.equal(twoLeg.picksPerLeg * twoLeg.legCount, 8);
});
