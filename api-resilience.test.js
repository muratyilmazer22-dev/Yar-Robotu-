const test = require('node:test');
const assert = require('node:assert/strict');

function responseRecorder() {
  return {
    statusCode: null,
    body: null,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test('backtest identity handles archive no/number fields and normalizes fallback names', () => {
  const { identity } = require('./api/backtest');
  assert.equal(identity({ no: 5 }), 'number:5');
  assert.equal(identity({ horseNumber: null, no: 7 }), 'number:7');
  assert.equal(identity({ name: 'KIR AT' }), 'name:KIR AT');
  assert.equal(identity({ name: '  Vıctory—Gallop  ' }), 'name:VICTORY GALLOP');
});

test('backtest and race history serve the committed archive when Supabase is unreachable', async (t) => {
  const { clearArchiveCache } = require('./lib/archive-store');
  const names = ['SUPABASE_URL', 'SUPABASE_SECRET_KEY'];
  const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  const originalFetch = global.fetch;
  Object.assign(process.env, { SUPABASE_URL: 'https://kapali.example', SUPABASE_SECRET_KEY: 'sb_secret_test' });
  global.fetch = async () => { throw new Error('ağ kapalı'); };
  clearArchiveCache();
  t.after(() => {
    global.fetch = originalFetch;
    for (const name of names) if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name];
    clearArchiveCache();
  });

  const backtest = responseRecorder();
  await require('./api/backtest')({ method: 'GET', query: { limit: '60', scope: 'domestic' } }, backtest);
  assert.equal(backtest.statusCode, 200);
  assert.equal(backtest.body.archiveSource, 'file');
  assert.equal(backtest.body.sampleLimit, 60);
  assert.ok(backtest.body.evaluatedRaces >= 30, `dosyadan örnek gelmeli (${backtest.body.evaluatedRaces})`);
  assert.ok(backtest.body.analysisEligibleRaces >= 30);
  assert.match(backtest.body.archiveDataQuality.from, /^2026-/, 'tarih aralığı boş kalmaz');

  const history = responseRecorder();
  await require('./lib/serverless/race-history')({ method: 'GET', query: { limit: '5' } }, history);
  assert.equal(history.statusCode, 200);
  assert.equal(history.body.length, 5);
  assert.equal(history.headers['X-Archive-Cloud-Error'], 'cloud_unavailable');
});

test('firebase config route loads as CommonJS and returns the public web configuration', async () => {
  const saved = process.env.apiKey;
  process.env.apiKey = 'test-public-api-key';
  try {
    const handler = require('./lib/serverless/firebase-config');
    assert.equal(typeof handler, 'function');
    const response = responseRecorder();
    handler({ method: 'GET' }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.apiKey, 'test-public-api-key');
  } finally {
    if (saved === undefined) delete process.env.apiKey;
    else process.env.apiKey = saved;
  }
});
