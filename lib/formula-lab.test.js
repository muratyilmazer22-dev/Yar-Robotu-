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

test('runKey normalises the venue and rejects incomplete races', () => {
  assert.equal(lab.runKey('2026-12-12T09:00:00Z', ' Bursa ', 3), '2026-12-12|BURSA|3');
  assert.equal(lab.runKey('', 'Bursa', 3), '');
  assert.equal(lab.runKey('2026-12-12', 'Bursa', 0), '');
});

test('topPicks keeps the three highest Benter probabilities', () => {
  const picks = lab.topPicks([
    { number: 4, name: 'D', benter: 12 },
    { number: 1, name: 'A', benter: 40 },
    { number: 3, name: 'C', benter: 25 },
    { number: 2, name: 'B', benter: 30 }
  ]);
  assert.deepEqual(picks.map((pick) => pick.number), [1, 2, 3]);
  assert.deepEqual(picks.map((pick) => pick.benter), [40, 30, 25]);
  assert.equal(picks[0].name, 'A');
});

test('topPicks also sorts lab rows that only carry the blended probability', () => {
  const picks = lab.topPicks([
    { number: 3, name: 'C', blended: 30 },
    { number: 1, name: 'A', blended: 50 },
    { number: 2, name: 'B', blended: 20 }
  ]);
  assert.deepEqual(picks.map((pick) => pick.number), [1, 3, 2]);
  assert.deepEqual(picks.map((pick) => pick.benter), [50, 30, 20]);
});

test('evaluateRun scores the stored picks against the winner', () => {
  const run = { picks: [{ number: 7 }, { number: 2 }, { number: 5 }] };
  const top1 = lab.evaluateRun(run, 7, '2026-12-12T10:00:00.000Z');
  assert.equal(top1.top1Hit, true);
  assert.equal(top1.top3Hit, true);
  assert.equal(top1.evaluatedAt, '2026-12-12T10:00:00.000Z');
  const top3 = lab.evaluateRun(run, 5);
  assert.equal(top3.top1Hit, false);
  assert.equal(top3.top3Hit, true);
  assert.equal(lab.evaluateRun(run, 9).top3Hit, false);
  assert.equal(lab.evaluateRun(run, null), null);
  assert.equal(lab.evaluateRun({ picks: [] }, 7), null);
});

test('summarizeRuns counts only evaluated runs', () => {
  const summary = lab.summarizeRuns([
    { evaluated: true, top1Hit: true, top3Hit: true },
    { evaluated: true, top1Hit: false, top3Hit: true },
    { evaluated: true, top1Hit: false, top3Hit: false },
    { evaluated: false },
    { picks: [] }
  ]);
  assert.deepEqual(summary, { total: 5, evaluated: 3, top1Hits: 1, top3Hits: 2 });
});

test('Benter falls back to the model when the bulletin has no market reading', () => {
  const model = [0.5, 0.3, 0.2];
  const blended = lab.benter(model, [0, 0, 0], 0.9);
  assert.ok(Math.abs(blended.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
  assert.ok(Math.abs(blended[0] - 0.5) < 1e-12);
  assert.ok(Math.abs(blended[2] - 0.2) < 1e-12);
});

test('Benter defaults an invalid beta instead of returning zeros', () => {
  const blended = lab.benter([0.5, 0.3, 0.2], [0.2, 0.3, 0.5], undefined);
  assert.ok(blended.every((value) => value > 0));
  assert.ok(Math.abs(blended.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
});
