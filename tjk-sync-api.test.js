const test = require('node:test');
const assert = require('node:assert/strict');
const { createTjkSyncHandler } = require('./api/tjk-sync');

function response() {
  return {
    statusCode: null,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test('scheduled TJK sync imports the last three days without retraining inline', async () => {
  let captured = null;
  let closed = false;
  const handler = createTjkSyncHandler({
    sync: async (options) => { captured = options; return { insertedRaces: 4, fetchedCompleteRaces: 4 }; },
    getSecret: () => 'test-secret',
    now: () => new Date('2026-12-04T12:00:00Z'),
    close: async () => { closed = true; }
  });
  const res = response();
  await handler({ method: 'GET', headers: { authorization: 'Bearer test-secret' } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(captured, { startDate: '2026-12-01', endDate: '2026-12-04', refreshModel: false });
  assert.equal(res.body.ok, true);
  assert.equal(res.body.insertedRaces, 4);
  assert.equal(closed, true);
});

test('scheduled TJK sync rejects missing or invalid cron credentials', async () => {
  const handler = createTjkSyncHandler({
    sync: async () => ({ insertedRaces: 1 }),
    getSecret: () => 'test-secret',
    close: async () => {}
  });
  const unauthorized = response();
  await handler({ method: 'GET', headers: {} }, unauthorized);
  assert.equal(unauthorized.statusCode, 401);

  const unconfigured = response();
  await createTjkSyncHandler({ sync: async () => ({}), getSecret: () => '' })({ method: 'GET', headers: {} }, unconfigured);
  assert.equal(unconfigured.statusCode, 503);
});
