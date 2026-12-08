const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyParsedRaces, normalizeRace, REASONS } = require('./result-verification');

const race = (no, horses) => ({ no, horses: horses.map(([number, place, name]) => ({ number, place, name: name || `AT ${number}` })) });

test('keeps a plain result race with one winner', () => {
  const result = verifyParsedRaces([race(1, [[3, 1], [7, 2], [5, 3]])]);
  assert.equal(result.races.length, 1);
  assert.equal(result.horseCount, 3);
  assert.deepEqual(result.excluded, []);
  assert.match(result.summary, /1 koşu karşılaştırmaya alındı/);
});

test('a race without a finish order is excluded but the other races stay', () => {
  const result = verifyParsedRaces([race(1, [[3, 1], [7, 2]]), race(2, [[1, null], [2, null]])]);
  assert.equal(result.races.length, 1);
  assert.equal(result.races[0].no, 1);
  assert.deepEqual(result.excluded.map((entry) => entry.no), [2]);
  assert.ok(result.excluded[0].reasons.includes(REASONS.noWinner));
  assert.match(result.summary, /bitiriş sırası okunamadı/);
});

test('repeated race numbers keep the richest occurrence instead of dropping both', () => {
  const result = verifyParsedRaces([race(1, [[3, 1], [7, 2]]), race(1, [[4, 1], [9, 2], [2, 3]])]);
  assert.equal(result.races.length, 1);
  assert.equal(result.races[0].horses.length, 3);
  assert.ok(result.races[0].verification.reasons.includes(REASONS.duplicateRace));
  assert.match(result.summary, /aynı koşu numarası/);
});

test('a duplicated horse number keeps the better finish place', () => {
  const result = verifyParsedRaces([race(1, [[3, 4], [3, 1], [7, 2]])]);
  assert.equal(result.races.length, 1);
  const horses = result.races[0].horses;
  assert.equal(horses.length, 2);
  assert.equal(horses.find((horse) => horse.number === 3).place, 1);
  assert.ok(result.races[0].verification.reasons.includes(REASONS.duplicateNumber));
});

test('a dead heat keeps the first winner and reports it', () => {
  const result = verifyParsedRaces([race(1, [[3, 1], [7, 1], [5, 3]])]);
  assert.equal(result.races.length, 1);
  assert.equal(result.races[0].verification.deadHeat, true);
  assert.match(result.summary, /birden fazla at birinci/);
});

test('rows without a horse number are reported, the readable rows still count', () => {
  const result = verifyParsedRaces([race(1, [[null, 1], [7, 2], [4, 3]])]);
  assert.equal(result.races.length, 0);
  assert.ok(result.excluded[0].reasons.includes(REASONS.missingNumber));
  assert.ok(result.excluded[0].reasons.includes(REASONS.noWinner));
  assert.match(result.summary, /at numarası okunamayan satır atlandı/);
  const withWinner = verifyParsedRaces([race(1, [[null, 9], [7, 1], [4, 2]])]);
  assert.equal(withWinner.races.length, 1);
  assert.equal(withWinner.races[0].horses.length, 2);
});

test('normalizeRace reports the reason codes for a single race', () => {
  const empty = normalizeRace(race(1, []));
  assert.equal(empty.usable, false);
  assert.deepEqual(empty.reasons, [REASONS.noHorses]);
  const noPlace = normalizeRace(race(1, [[2, null]]));
  assert.equal(noPlace.usable, false);
  assert.deepEqual(noPlace.reasons, [REASONS.noWinner]);
});
