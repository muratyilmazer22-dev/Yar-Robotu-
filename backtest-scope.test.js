const test = require('node:test');
const assert = require('node:assert/strict');
const { parseBacktestQuery } = require('./api/backtest');

test('backtest defaults to the domestic archive and bounds the sample', () => {
  assert.deepEqual(parseBacktestQuery({}, '2026-12-08'), {
    from: '1900-01-01',
    to: '2026-12-08',
    scope: 'domestic',
    limit: 2000
  });
  assert.equal(parseBacktestQuery({ scope: 'foreign' }, '2026-12-08').scope, 'foreign');
  assert.equal(parseBacktestQuery({ scope: 'all' }, '2026-12-08').scope, 'all');
  assert.equal(parseBacktestQuery({ scope: 'mars' }, '2026-12-08').scope, 'domestic');
  assert.equal(parseBacktestQuery({ limit: '99999' }, '2026-12-08').limit, 5000);
  assert.equal(parseBacktestQuery({ limit: '0' }, '2026-12-08').limit, 2000);
});
