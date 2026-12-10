const test = require('node:test');
const assert = require('node:assert');
const cal = require('./probability-calibration');

test('the calibration exponent is pinned and preserves the ranking', () => {
  assert.equal(cal.CALIBRATION_EXPONENT, 1.3);
  const input = [0.30, 0.25, 0.20, 0.15, 0.10];
  const out = cal.calibrate(input);
  assert.equal(out.length, input.length);
  const sum = out.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, 'olasiliklar toplami 1 olmali');
  const order = (xs) => xs.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
  assert.deepEqual(order(out), order(input), 'siralama degismemeli');
});

test('sharpening moves the top probability up and the tail down', () => {
  const input = [0.20, 0.20, 0.20, 0.20, 0.20];
  const out = cal.calibrate(input);
  out.forEach((value) => assert.ok(Math.abs(value - 0.2) < 1e-9, 'esit dagilim degismemeli'));
  const skewed = cal.calibrate([0.40, 0.30, 0.30]);
  assert.ok(skewed[0] > 0.40, 'keskinlestirme favoriyi yukseltmeli');
  assert.ok(skewed[2] < 0.30, 'keskinlestirme kuyrugu dusurmeli');
});

test('invalid input returns nulls instead of inventing probabilities', () => {
  assert.deepEqual(cal.calibrate([0.5, 0, 0.5]), [null, null, null]);
  assert.deepEqual(cal.calibrate([]), []);
  assert.deepEqual(cal.calibrate([0.5, NaN]), [null, null]);
  assert.deepEqual(cal.calibrate([0.5, 0.5], 0), [null, null]);
});
