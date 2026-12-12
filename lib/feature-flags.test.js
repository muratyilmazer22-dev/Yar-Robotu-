const test = require('node:test');
const assert = require('node:assert/strict');
const flags = require('./feature-flags');

test('feature flags have safe defaults and can be overridden per call', () => {
  const defaults = flags.resolve();
  assert.equal(defaults.liveDosageMerge, true);
  assert.equal(defaults.marketMovement, false);
  assert.equal(flags.isEnabled('liveDosageMerge'), true);
  assert.equal(flags.isEnabled('marketMovement'), false);
  assert.equal(flags.isEnabled('liveDosageMerge', { liveDosageMerge: false }), false);
});

test('feature flags reject invalid override objects without throwing', () => {
  assert.equal(flags.resolve(null).liveDosageMerge, true);
  assert.equal(flags.resolve('bad').tempoProxy, true);
  assert.equal(flags.resolve([1, 2]).pedigreeChef, true);
});
