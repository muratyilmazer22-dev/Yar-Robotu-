const test = require('node:test');
const assert = require('node:assert/strict');
const { inferPredictionContext } = require('./result-context');

function prediction(overrides = {}) {
  return {
    date: '2026-12-04',
    city: 'Adana',
    country: 'Türkiye',
    countryCode: 'TR',
    no: 1,
    predictionCreatedAt: '2026-12-04T08:00:00.000Z',
    horses: [{ number: 1, name: 'TÜRK ATI' }, { number: 2, name: 'İKİNCİ AT' }],
    ...overrides
  };
}

function resultRace(overrides = {}) {
  return {
    no: 1,
    city: 'Longchamp',
    country: 'Fransa',
    countryCode: 'FR',
    horses: [{ number: 1, name: 'CHEVAL FRANCAIS', place: 1 }, { number: 2, name: 'AUTRE CHEVAL', place: 2 }],
    ...overrides
  };
}

test('does not attach a foreign result to a Turkish context just because horse numbers match', () => {
  const inferred = inferPredictionContext([prediction()], [resultRace()]);

  assert.equal(inferred, null);
});

test('infers the context only when at least one winner name matches', () => {
  const inferred = inferPredictionContext(
    [prediction({ horses: [{ number: 1, name: 'CHEVAL FRANCAIS' }] })],
    [resultRace({ city: 'Adana', country: 'Türkiye', countryCode: 'TR' })]
  );

  assert.equal(inferred?.city, 'Adana');
  assert.equal(inferred?.nameMatches, 1);
});

test('rejects a context whose city conflicts with the result bulletin venue', () => {
  const inferred = inferPredictionContext(
    [prediction({ horses: [{ number: 1, name: 'CHEVAL FRANCAIS' }] })],
    [resultRace()]
  );

  assert.equal(inferred, null);
});

test('rejects a context whose country conflicts with the result bulletin country', () => {
  const inferred = inferPredictionContext(
    [prediction({ city: '', country: 'Türkiye', countryCode: 'TR', horses: [{ number: 1, name: 'CHEVAL FRANCAIS' }] })],
    [resultRace()]
  );

  assert.equal(inferred, null);
});

test('accepts a same-venue context even when the result omits a venue header', () => {
  const inferred = inferPredictionContext(
    [prediction({ horses: [{ number: 1, name: 'CHEVAL FRANCAIS' }] })],
    [resultRace({ city: '', country: '', countryCode: '' })]
  );

  assert.equal(inferred?.city, 'Adana');
});

test('returns null when two contexts tie on matches', () => {
  const inferred = inferPredictionContext(
    [
      prediction({ city: 'Adana', horses: [{ number: 1, name: 'CHEVAL FRANCAIS' }] }),
      prediction({ city: 'Bursa', horses: [{ number: 1, name: 'CHEVAL FRANCAIS' }] })
    ],
    [resultRace({ city: '', country: '', countryCode: '' })]
  );

  assert.equal(inferred, null);
});
