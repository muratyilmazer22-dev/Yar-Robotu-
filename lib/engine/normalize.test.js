const test = require('node:test');
const assert = require('node:assert/strict');
const normalize = require('./normalize');

test('missing data stays null and is never turned into zero', () => {
  const horse = normalize.normalizeHorse({ number: 4, name: 'MAIDEN', weight: 56 });
  assert.equal(horse.handicapPoints, null, 'missing HP must stay null');
  assert.equal(horse.agf, null, 'missing AGF must stay null');
  assert.equal(horse.odds, null);
  assert.equal(horse.form, null);
  assert.equal(horse.bestTime, null);
  assert.equal(horse.maiden, true);
  assert.equal(horse.hasHistory, false);
  assert.deepEqual(horse.missingFields.sort(), ['agf', 'bestTime', 'form', 'handicapPoints', 'odds'].sort());
});

test('a real zero is preserved and distinguished from missing', () => {
  const horse = normalize.normalizeHorse({ number: 2, name: 'ZERO', handicapPoints: 0, weight: 0, form: '0' });
  assert.equal(horse.handicapPoints, 0, 'HP 0 is a real value');
  assert.equal(horse.form, '0');
  assert.equal(horse.maiden, false, 'a form of 0 means the horse ran');
});

test('invalid numbers become null, not zero', () => {
  const horse = normalize.normalizeHorse({ number: 1, name: 'BAD', handicapPoints: NaN, agf: Infinity, odds: 'abc', weight: NaN });
  assert.equal(horse.handicapPoints, null);
  assert.equal(horse.agf, null);
  assert.equal(horse.odds, null);
  assert.equal(horse.weight, null);
});

test('surface letters in the form are kept while the start count uses digits', () => {
  const horse = normalize.normalizeHorse({ number: 3, name: 'FORM', form: 'Ç6K6K1' });
  assert.equal(horse.form, 'Ç6K6K1');
  assert.equal(horse.careerStarts, 3, 'Ç6K6K1 has three starts');
  assert.equal(horse.maiden, false);
  const six = normalize.normalizeHorse({ number: 4, name: 'SIX', form: '123456' });
  assert.equal(six.careerStarts, 6, 'six digits means 6+ starts');
});

test('race normalization reports duplicates and maiden counts', () => {
  const race = normalize.normalizeRace({ no: 1, distance: 1400, horses: [{ number: 1, name: 'A' }, { number: 1, name: 'B' }] });
  assert.equal(race.no, 1);
  assert.equal(race.horses.length, 2);
  assert.ok(race.diagnostics.includes('duplicate_horse_number'));
  assert.equal(race.maidenCount, 2);
  const summary = normalize.coverageOf([race]);
  assert.equal(summary.horses, 2);
  assert.equal(summary.maiden, 2);
  assert.equal(summary.missing.agf, 2);
});
