const test = require('node:test');
const assert = require('node:assert/strict');
const { createModelMemoryHandler } = require('./model-memory');
const { MODEL_KEY, MODEL_VERSION, sharedKey } = require('../automatic-learning');
const { fakeSupabase, response, race } = require('../../tests/helpers/fake-supabase');

const rows = [race('2026-12-02', 'Adana', 1), race('2026-12-01', 'Adana', 1)].map((row) => ({ ...row, race_date: row.raceDate, race_no: row.raceNo }));
const archive = async () => ({ rows, source: 'file', cloud: { ok: true } });

test('model memory returns the archive counts and the stored model report, without writing', async () => {
  const cloud = fakeSupabase({ [sharedKey(MODEL_KEY)]: { model: MODEL_VERSION, activation: 'blind-gate-required', runs: [{ id: 3 }] } });
  const res = response();
  await createModelMemoryHandler({ archive, store: () => cloud.store })({ method: 'GET' }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.equal(res.body.raceCount, 2);
  assert.equal(res.body.completedRaceCount, 2);
  assert.equal(res.body.analysisEligibleRaces, 2);
  assert.equal(res.body.distinctRaceDays, 2);
  assert.equal(res.body.lastDate, '2026-12-02');
  assert.equal(res.body.automaticModel.activation, 'blind-gate-required');
  assert.deepEqual(res.body.recentTrainingRuns, [{ id: 3 }]);
  assert.ok(cloud.requests.every((request) => request.method === 'GET'));
});

test('model memory still answers from the archive when Supabase is down or not configured', async () => {
  const cloud = fakeSupabase();
  cloud.fail(new Error('ağ'));
  for (const store of [() => cloud.store, () => null]) {
    const res = response();
    await createModelMemoryHandler({ archive, store })({ method: 'GET' }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.model, MODEL_VERSION);
    assert.equal(res.body.automaticModel, null);
    assert.equal(res.body.raceCount, 2);
  }
});
