const test = require('node:test');
const assert = require('node:assert/strict');
const schema = require('./state-schema');

const BASE = {
  version: 3,
  predictions: [],
  outcomes: [],
  coupons: [],
  bulletins: [],
  memoryNotes: [],
  modelWeights: { rating: 22, form: 19 },
  lastGoodModelWeights: { rating: 22, form: 19 },
  modelWeightVersions: [],
  contextWeights: {}
};

test('a missing or non-object state resets to safe defaults instead of throwing', () => {
  for (const raw of [null, undefined, 'garbage', 42, []]) {
    const result = schema.repairState(raw, BASE);
    assert.equal(result.state.version, schema.STATE_SCHEMA_VERSION);
    assert.deepEqual(result.state.predictions, []);
    assert.deepEqual(result.state.modelWeights, BASE.modelWeights);
  }
  assert.equal(schema.repairState('garbage', BASE).reset, true);
});

test('a future schema version is reset, never half-read', () => {
  const result = schema.repairState({ version: 99, predictions: [{ a: 1 }] }, BASE);
  assert.equal(result.reset, true);
  assert.deepEqual(result.state.predictions, []);
  assert.match(result.reasons.join(','), /future_schema_99/);
});

test('corrupt entries are dropped and the healthy ones are kept', () => {
  const result = schema.repairState({
    version: 3,
    predictions: [null, { id: 'ok' }, 'x'],
    outcomes: 'not-an-array',
    modelWeights: { rating: NaN, form: 19, unknown: 5 },
    contextWeights: { jockeyFit: 'abc', distanceFit: 3 }
  }, BASE);
  assert.deepEqual(result.state.predictions, [{ id: 'ok' }]);
  assert.deepEqual(result.state.outcomes, []);
  assert.equal(result.state.modelWeights.rating, 22, 'invalid weight falls back to the default');
  assert.equal(result.state.modelWeights.form, 19, 'valid weight is kept');
  assert.equal(result.state.modelWeights.unknown, undefined, 'unknown feature is not injected');
  assert.deepEqual(result.state.contextWeights, { distanceFit: 3 });
  assert.equal(result.repaired, true);
});

test('collections are trimmed to their limit instead of growing without bound', () => {
  const many = Array.from({ length: schema.COLLECTION_LIMITS.predictions + 5 }, (_, index) => ({ id: index }));
  const result = schema.repairState({ version: 3, predictions: many }, BASE);
  assert.equal(result.state.predictions.length, schema.COLLECTION_LIMITS.predictions);
  assert.equal(result.state.predictions.at(-1).id, many.at(-1).id, 'the newest entries are kept');
});

test('a healthy state is returned unchanged and marked clean', () => {
  const healthy = { ...BASE, version: schema.STATE_SCHEMA_VERSION, predictions: [{ id: 1 }] };
  const result = schema.repairState(healthy, BASE);
  assert.equal(result.reset, false);
  assert.equal(result.repaired, false);
  assert.deepEqual(result.state.predictions, [{ id: 1 }]);
});
