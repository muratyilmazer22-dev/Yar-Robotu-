const test = require('node:test');
const assert = require('node:assert/strict');
const lab = require('./formula-lab');

test('deVig removes the overround and sums to one', () => {
  const probabilities = lab.deVig([3.5, 4.5, 6]);
  assert.ok(Math.abs(probabilities.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
  assert.ok(probabilities[0] > probabilities[1] && probabilities[1] > probabilities[2]);
});

test('AGF is normalised to its own mass', () => {
  const probabilities = lab.agfProbabilities([24.5, 20, 15, 10]);
  assert.ok(Math.abs(probabilities.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
  assert.ok(Math.abs(probabilities[0] - 24.5 / 69.5) < 1e-12);
});

test('Benter beta=1 returns the market and beta=0 returns the model', () => {
  const model = [0.5, 0.3, 0.2];
  const market = [0.2, 0.3, 0.5];
  assert.deepEqual(lab.benter(model, market, 1).map((value) => Math.round(value * 1000) / 1000), market);
  assert.deepEqual(lab.benter(model, market, 0).map((value) => Math.round(value * 1000) / 1000), model);
});

test('fractional Kelly reproduces the documented example', () => {
  const value = lab.kelly(0.28, 4.5, 0.25);
  assert.ok(Math.abs(value - 0.01857142857142857) < 1e-12);
});

test('Beyer speed uses the weight carried and the par time', () => {
  assert.equal(lab.beyer(86.4, 55, 1400, 86.4, 0.18), 100);
  const heavier = lab.beyer(86.4, 58, 1400, 86.4, 0.18);
  assert.ok(heavier > 100, 'a heavier horse at the same time is a better performance');
});

test('parseTime handles TJK and decimal times', () => {
  assert.equal(lab.parseTime('1.30.45'), 90.45);
  assert.equal(lab.parseTime('86,4'), 86.4);
  assert.equal(lab.parseTime(''), null);
});

test('softmax turns custom scores into probabilities without changing their order', () => {
  const probabilities = lab.softmax([90, 70, 60], 10);
  assert.ok(Math.abs(probabilities.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
  assert.ok(probabilities[0] > probabilities[1] && probabilities[1] > probabilities[2]);
});
