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
  const handler = createHistoryHandler({ archiveFile: false, database: { select() { throw Object.assign(new Error('quota'), { code: '53000' }); } } });
  const response = createResponse();
  await handler({ method: 'GET' }, response);
  assert.equal(response.statusCode, 503);
  assert.equal(response.body.code, 'neon_quota_exceeded');
});

test('the history endpoint reports a plain outage as neon_unavailable', async () => {
  const handler = createHistoryHandler({ archiveFile: false, database: { select() { throw new Error('ECONNREFUSED'); } } });
  const response = createResponse();
  await handler({ method: 'GET' }, response);
  assert.equal(response.statusCode, 503);
  assert.equal(response.body.code, 'neon_unavailable');
});

test('the history endpoint falls back to the committed snapshot when Neon is down', async () => {
  const handler = createHistoryHandler({ database: { select() { throw new Error('ECONNREFUSED'); } } });
  const response = createResponse();
  await handler({ method: 'GET' }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['X-Archive-Source'], 'file');
  // v253: numaralandırma onarımından sonra dosya tam (eligible 1.341).
  assert.equal(response.headers['X-Archive-File-Quality'], 'complete');
  assert.equal(response.body.source, 'file');
  assert.ok(response.body.raceCount >= 1000);
  assert.equal(response.body.scopeCounts.domestic, response.body.raceCount);
  assert.equal(response.body.scopeCounts.foreign, 0);
  assert.ok(response.body.qualitySummary.analysisEligible > 0);
});
