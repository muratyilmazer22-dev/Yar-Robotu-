const test = require('node:test');
const assert = require('node:assert');
const harville = require('./harville');

test('second place follows P(2.|1.=i)=P_j/(1-P_i)', () => {
  const p = [0.5, 0.25, 0.25];
  const second = harville.secondPlace(p);
  // p2_0 = 0.25*(0.5/0.75) + 0.25*(0.5/0.75) = 1/3 (three-horse symmetry)
  assert.ok(Math.abs(second[0] - 1 / 3) < 1e-9);
  assert.ok(Math.abs(second.reduce((a, b) => a + b, 0) - 1) < 1e-9, 'ikincilik olasiliklari toplami 1 olmali');
  const skewed = harville.secondPlace([0.5, 0.3, 0.2]);
  assert.ok(skewed[0] > skewed[2], 'favori, zayif attan daha yatkin ikinci olmaya');
});

test('top-three probability is first plus second plus third', () => {
  const p = [0.4, 0.25, 0.15, 0.12, 0.08];
  const top3 = harville.topThree(p);
  const second = harville.secondPlace(p);
  top3.forEach((value, i) => assert.ok(value >= p[i] + second[i] - 1e-9));
  assert.ok(top3.every((value) => value <= 1 + 1e-9), 'olasilik 1 gecmemeli');
  assert.ok(top3[0] > top3[4], 'siralama korunmali');
  const sum = top3.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 3) < 1e-6, 'ilk-3 olasiliklari toplami 3 olmali');
});

test('input is normalised and invalid input is refused', () => {
  const second = harville.secondPlace([2, 1, 1]);
  assert.equal(second.length, 3);
  assert.ok(Math.abs(second.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.deepEqual(harville.secondPlace([1]), []);
  assert.deepEqual(harville.secondPlace(null), []);
  assert.deepEqual(harville.topThree([NaN, 1]), []);
  assert.deepEqual(harville.secondPlace([0, 0]), []);
});
