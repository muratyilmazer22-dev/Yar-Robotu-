const test = require('node:test');
const assert = require('node:assert/strict');
const { refreshAutomaticModel, sharedKey, MODEL_KEY, MODEL_VERSION } = require('./lib/automatic-learning');
const { fakeSupabase } = require('./tests/helpers/fake-supabase');

const now = new Date('2026-11-29T04:00:00.000Z');

test('the daily refresh stores its report and never activates weights by itself', async () => {
  const cloud = fakeSupabase();
  const archive = async () => ({ rows: [] });
  const result = await refreshAutomaticModel({ store: cloud.store, archive, now });
  assert.equal(result.runId, 1);
  assert.equal(result.model, MODEL_VERSION);
  assert.match(result.report.reason, /ayrı yarış günü/);

  await refreshAutomaticModel({ store: cloud.store, archive, now });
  const stored = cloud.value(sharedKey(MODEL_KEY));
  assert.deepEqual(stored.runs.map((run) => run.id), [2, 1]);
  assert.equal(stored.activation, 'blind-gate-required');
  assert.equal(stored.report.updated, false);
  assert.equal(stored.weights, undefined, 'aday ağırlık canlı alanına yazılmaz');
});

test('the refresh reports a missing Supabase configuration instead of pretending to save', async () => {
  await assert.rejects(refreshAutomaticModel({ store: null, now }), (error) => error.code === 'cloud_not_configured');
});
