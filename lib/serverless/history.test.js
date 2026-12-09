const test = require('node:test');
const assert = require('node:assert/strict');
const { createHistoryHandler } = require('./history');

function createResponse() {
  return {
    headers: {},
    statusCode: 200,
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test('the history endpoint reports a Neon quota error as neon_quota_exceeded', async () => {
  const handler = createHistoryHandler({ database: { select() { throw Object.assign(new Error('quota'), { code: '53000' }); } } });
  const response = createResponse();
  await handler({ method: 'GET' }, response);
  assert.equal(response.statusCode, 503);
  assert.equal(response.body.code, 'neon_quota_exceeded');
});

test('the history endpoint reports a plain outage as neon_unavailable', async () => {
  const handler = createHistoryHandler({ database: { select() { throw new Error('ECONNREFUSED'); } } });
  const response = createResponse();
  await handler({ method: 'GET' }, response);
  assert.equal(response.statusCode, 503);
  assert.equal(response.body.code, 'neon_unavailable');
});
