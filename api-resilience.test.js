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

test('backtest classifies a wrapped connection failure as unavailable and never echoes the SQL', () => {
  const { classifyBacktestError } = require('./api/backtest');
  const wrapped = Object.assign(new Error('Failed query: select "race_date" from "race_history"'), {
    cause: Object.assign(new Error('Connection terminated due to connection timeout'), { code: 'ETIMEDOUT' })
  });
  const unavailable = classifyBacktestError(wrapped);
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.body.code, 'neon_unavailable');
  assert.doesNotMatch(JSON.stringify(unavailable.body), /select|race_history|Failed query/i);
  const generic = classifyBacktestError(new Error('Failed query: select "race_date" from "race_history"'));
  assert.equal(generic.status, 500);
  assert.equal(generic.body.error, 'Backtest failed.');
  assert.doesNotMatch(JSON.stringify(generic.body), /select|race_history/i);
  assert.equal(classifyBacktestError(Object.assign(new Error('quota exceeded'), { code: '53000' })).status, 503);
});

test('backtest serves the committed archive file when the database is not configured', async () => {
  const saved = {
    DATABASE_URL: process.env.DATABASE_URL,
    SUPABASE_POSTGRES_URL: process.env.SUPABASE_POSTGRES_URL,
    SUPABASE_POSTGRES_URL_NON_POOLING: process.env.SUPABASE_POSTGRES_URL_NON_POOLING
  };
  delete process.env.DATABASE_URL;
  delete process.env.SUPABASE_POSTGRES_URL;
  delete process.env.SUPABASE_POSTGRES_URL_NON_POOLING;
  try {
    const handler = require('./api/backtest');
    const response = responseRecorder();
    // v253: onarılmış export tam olduğu için veritabanı olmadan da dosyadan çalışır.
    // Örnek küçük tutulur (limit 60) ki test yavaşlamasın; tam koşu ayrı doğrulanır.
    await handler({ method: 'GET', query: { limit: '60' } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.archiveSource, 'file');
    assert.ok(response.body.evaluatedRaces >= 30, `dosyadan örnek gelmeli (${response.body.evaluatedRaces})`);
    assert.equal(response.body.sampleLimit, 60);
    assert.ok(response.body.analysisEligibleRaces >= 30);
    assert.ok(response.body.qualityExcludedRaces >= 0);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('race history reports an unavailable archive instead of throwing on an invalid database URL', async () => {
  const saved = {
    DATABASE_URL: process.env.DATABASE_URL,
    SUPABASE_POSTGRES_URL: process.env.SUPABASE_POSTGRES_URL,
    SUPABASE_POSTGRES_URL_NON_POOLING: process.env.SUPABASE_POSTGRES_URL_NON_POOLING
  };
  process.env.DATABASE_URL = 'not-a-postgres-url';
  delete process.env.SUPABASE_POSTGRES_URL;
  delete process.env.SUPABASE_POSTGRES_URL_NON_POOLING;
  try {
    const handler = require('./lib/serverless/race-history');
    const response = responseRecorder();
    await handler({ method: 'GET', query: {} }, response);
    assert.equal(response.statusCode, 503);
    assert.match(response.body.error, /temporarily unavailable/i);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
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

test('an unreachable database falls back to the committed file instead of failing the backtest', async () => {
  // v253b: classifyBacktestError nesne döndürüyor; string karşılaştırması yüzünden dosya yedeği
  // hiç çalışmıyordu ve canlıda DATABASE_URL varken backtest 503 veriyordu.
  const saved = { DATABASE_URL: process.env.DATABASE_URL, SUPABASE_POSTGRES_URL: process.env.SUPABASE_POSTGRES_URL, SUPABASE_POSTGRES_URL_NON_POOLING: process.env.SUPABASE_POSTGRES_URL_NON_POOLING };
  process.env.DATABASE_URL = 'postgres://u:p@127.0.0.1:1/none';
  delete process.env.SUPABASE_POSTGRES_URL;
  delete process.env.SUPABASE_POSTGRES_URL_NON_POOLING;
  try {
    delete require.cache[require.resolve('./api/backtest')];
    const handler = require('./api/backtest');
    const response = responseRecorder();
    await handler({ method: 'GET', query: { limit: '40', scope: 'domestic' } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.archiveSource, 'file');
    assert.ok(response.body.evaluatedRaces >= 20);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    delete require.cache[require.resolve('./api/backtest')];
  }
});
