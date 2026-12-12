const test = require('node:test');
const assert = require('node:assert/strict');
const { guard, guardAsync } = require('./error-boundary');

test('guard returns the value and never throws on a broken optional feature', () => {
  assert.equal(guard('ok', () => 42), 42);
  assert.equal(guard('broken', () => { throw new Error('boom'); }, 7), 7);
  assert.equal(guard('missing', undefined, 'fallback'), 'fallback');
  assert.equal(guard('undefined-value', () => undefined, 'fallback'), 'fallback');
});

test('guardAsync applies the same safe fallback for async features', async () => {
  assert.equal(await guardAsync('ok', async () => 9), 9);
  assert.equal(await guardAsync('broken', async () => { throw new Error('boom'); }, 3), 3);
});
