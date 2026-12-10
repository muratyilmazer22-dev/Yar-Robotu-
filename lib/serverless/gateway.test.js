const test = require('node:test');
const assert = require('node:assert/strict');
const gateway = require('./gateway');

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

test('the gateway route table lists every consolidated route exactly once', () => {
  assert.deepEqual([...gateway.GATEWAY_ROUTES].sort(), [
    'bulletin',
    'firebase-config',
    'history',
    'model-memory',
    'race-history',
    'shadow-signals',
    'workouts'
  ]);
});

test('the route is resolved from the rewrite query or from the request path', () => {
  assert.equal(gateway.routeName({ query: { route: 'history' } }), 'history');
  assert.equal(gateway.routeName({ url: '/api/gateway?route=workouts' }), 'workouts');
  assert.equal(gateway.routeName({ url: '/api/gateway/model-memory/' }), 'model-memory');
  assert.equal(gateway.routeName({ query: { route: 'backtest' }, url: '/api/gateway/backtest' }), '');
  assert.equal(gateway.routeName({}), '');
});

test('unknown paths return 404 instead of falling through to another handler', async () => {
  const response = responseRecorder();
  await gateway({ method: 'GET', url: '/api/gateway/backtest', query: {} }, response);
  assert.equal(response.statusCode, 404);
  assert.equal(response.headers['Cache-Control'], 'no-store');
});

test('each consolidated route still reaches its own handler', async () => {
  const saved = {
    DATABASE_URL: process.env.DATABASE_URL,
    SUPABASE_POSTGRES_URL: process.env.SUPABASE_POSTGRES_URL,
    SUPABASE_POSTGRES_URL_NON_POOLING: process.env.SUPABASE_POSTGRES_URL_NON_POOLING,
    apiKey: process.env.apiKey
  };
  delete process.env.DATABASE_URL;
  delete process.env.SUPABASE_POSTGRES_URL;
  delete process.env.SUPABASE_POSTGRES_URL_NON_POOLING;
  delete process.env.apiKey;
  try {
    const unconfigured = [
      ['history', { method: 'GET', query: { route: 'history' } }, 503],
      ['model-memory', { method: 'GET', query: { route: 'model-memory' } }, 503],
      ['race-history', { method: 'GET', query: { route: 'race-history' } }, 503],
      ['firebase-config', { method: 'GET', query: { route: 'firebase-config' } }, 503],
      ['workouts', { method: 'GET', query: { route: 'workouts' } }, 400],
      ['bulletin', { method: 'GET', query: { route: 'bulletin' } }, 400],
      ['shadow-signals', { method: 'POST', query: { route: 'shadow-signals' }, headers: {}, body: { records: [] } }, 401]
    ];
    for (const [name, request, expected] of unconfigured) {
      const response = responseRecorder();
      await gateway(request, response);
      assert.equal(response.statusCode, expected, `${name} must answer ${expected}`);
    }

    process.env.apiKey = 'test-public-api-key';
    const configured = responseRecorder();
    await gateway({ method: 'GET', query: { route: 'firebase-config' } }, configured);
    assert.equal(configured.statusCode, 200);
    assert.equal(configured.body.apiKey, 'test-public-api-key');
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('the rewritten query string reaches the handler', async () => {
  const response = responseRecorder();
  await gateway({ method: 'GET', query: { route: 'workouts', date: '2026-12-06', city: 'Atlantis' } }, response);
  assert.equal(response.statusCode, 400);
  assert.match(response.body.error, /Unsupported race city/);
});
