const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveActiveModel } = require('./model-selection');
const { BASE_WEIGHTS } = require('../scoring');

const personalWeights = { ...BASE_WEIGHTS };
const sharedWeights = Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, BASE_WEIGHTS[key] * 2]));
const sharedModel = {
  model: 'current-model',
  weights: sharedWeights,
  contextWeights: { 'Turf|HANDICAP|orta': sharedWeights },
  lastAcceptedValidation: { from: '2026-11-01', to: '2026-11-20', validationBrier: 0.82 }
};

function select(model = sharedModel, version = 'current-model') {
  return resolveActiveModel({
    sharedModel: model,
    expectedVersion: version,
    personalWeights,
    personalContextWeights: {},
    featureKeys: Object.keys(BASE_WEIGHTS)
  });
}

test('uses shared weights and context weights only after current-version forward validation', () => {
  const active = select();

  assert.equal(active.source, 'shared-validated');
  assert.equal(active.modelWeights, sharedWeights);
  assert.deepEqual(active.contextWeights, sharedModel.contextWeights);
  assert.equal(active.validatedFrom, '2026-11-01');
});

test('falls back to personal weights when there is no accepted shared validation', () => {
  const active = select({ ...sharedModel, lastAcceptedValidation: null });

  assert.equal(active.source, 'personal-fallback');
  assert.equal(active.modelWeights, personalWeights);
});

test('falls back when the shared model version does not match the serving model', () => {
  const active = select(sharedModel, 'next-model');

  assert.equal(active.source, 'personal-fallback');
});

test('ignores incomplete context models even when the global model is accepted', () => {
  const active = select({
    ...sharedModel,
    contextWeights: {
      'Turf|HANDICAP|orta': sharedWeights,
      'Kum|HANDICAP|kisa': { ...sharedWeights, rating: undefined }
    }
  });

  assert.deepEqual(active.contextWeights, { 'Turf|HANDICAP|orta': sharedWeights });
});

test('rejects incomplete, negative, or non-finite shared weights', () => {
  const incomplete = { ...sharedModel, weights: { ...sharedWeights, rating: undefined } };
  const invalid = { ...sharedModel, weights: { ...sharedWeights, rating: -1 } };
  const allZero = { ...sharedModel, weights: Object.fromEntries(Object.keys(sharedWeights).map((key) => [key, 0])) };

  assert.equal(select(incomplete).source, 'personal-fallback');
  assert.equal(select(invalid).source, 'personal-fallback');
  assert.equal(select(allZero).source, 'personal-fallback');
});
