const test = require('node:test');
const assert = require('node:assert/strict');
const { tempoProxy, DIFFUSE, EVEN } = require('./tempo-proxy');

const horse = (timePace) => ({ timePace });

test('needs at least three timed runners', () => {
  assert.equal(tempoProxy([horse(60), horse(61)]), null);
  assert.equal(tempoProxy([]), null);
  assert.equal(tempoProxy(null), null);
});

test('flags a wide spread as dağınık', () => {
  const proxy = tempoProxy([horse(60), horse(62), horse(70)]);
  assert.equal(proxy.label, 'dağınık');
  assert.ok(proxy.dispersion >= DIFFUSE);
  assert.equal(proxy.runners, 3);
});

test('flags a tight spread as tek düze', () => {
  const proxy = tempoProxy([horse(60), horse(60.5), horse(61)]);
  assert.equal(proxy.label, 'tek düze');
  assert.ok(proxy.dispersion <= EVEN);
});

test('keeps the middle band as normal', () => {
  const proxy = tempoProxy([horse(60), horse(61), horse(64)]);
  assert.equal(proxy.label, 'normal');
});

test('ignores missing or non-positive pace values', () => {
  const proxy = tempoProxy([horse(60), horse(null), horse(''), horse(0), horse(62), horse(70)]);
  assert.equal(proxy.runners, 3);
  assert.equal(proxy.label, 'dağınık');
});
