const test = require('node:test');
const assert = require('node:assert/strict');
const { createModelMemoryHandler } = require('./model-memory');

function response() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test('model memory falls back to the committed snapshot instead of a 503', async () => {
  const handler = createModelMemoryHandler({
    database: { select() { throw new Error('relation "robot_memory" does not exist'); } }
  });
  const res = response();
  await handler({ method: 'GET' }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.source, 'file');
  assert.equal(res.body.model, 'monte-carlo-analysis-v13-independent-group-fit');
  assert.ok(res.body.raceCount > 0);
  assert.ok(res.body.analysisEligibleRaces >= 0);
  assert.match(res.body.note, /yerleşik arşiv/i);
});
