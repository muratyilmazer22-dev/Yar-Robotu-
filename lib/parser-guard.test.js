// v311 — Modül 1: bülten ayrıştırıcı yerel kalkanı. Kasıtlı hatalı senaryolar:
// koşmaz sızması, eksik/tekrarlı koşu, birim fiyat atanmaması, tek üyeli eküri.
const test = require('node:test');
const assert = require('node:assert/strict');
const guard = require('./parser-guard.js');

function race(no, horses) {
  return { no, horses };
}

function horse(number, name, extra = {}) {
  return { number, name, ...extra };
}

test('removes (Koşmaz) horses, normalizes single-member ekuri and passes the domestic price lock', () => {
  const input = {
    races: [race(1, [
      horse(1, 'ALFA', { scratched: true }),
      horse(2, 'BETA', { couplingGroup: 'G1' }),
      horse(3, 'GAMA', { couplingGroup: 'G1' }),
      horse(4, 'DELTA', { couplingGroup: 'SOLO' })
    ])],
    warnings: [],
    blockingWarnings: []
  };
  const snapshot = JSON.stringify(input);
  const result = guard.guard(input, { unitPrice: 1.25, foreign: false });
  assert.equal(result.ok, true);
  assert.equal(result.signal, 'LOCAL_GUARD_PASS');
  assert.equal(result.races[0].horses.length, 3);
  assert.equal(result.races[0].horses[0].name, 'BETA');
  assert.equal(result.races[0].horses[2].couplingGroup, '', 'single-member ekuri is not an ekuri');
  assert.equal(result.report.stats.scratchedRemoved, 1);
  assert.equal(result.report.stats.ekuriGroups, 1);
  assert.equal(result.unitPrice.price, 1.25);
  assert.equal(JSON.stringify(input), snapshot, 'input must not be mutated');
});

test('fails when every horse in a race is scratched', () => {
  const result = guard.guard({ races: [race(1, [horse(1, 'A', { isScratched: true })])] }, { unitPrice: 1.25, foreign: false });
  assert.equal(result.ok, false);
  assert.equal(result.signal, 'LOCAL_GUARD_FAIL');
  assert.match(result.errors.join(' '), /yalnızca \(Koşmaz\)/);
});

test('fails when the unit price is missing or not the locked 1.25 / 1.00 TL', () => {
  const races = [race(1, [horse(1, 'A')])];
  const missing = guard.guard({ races }, {});
  assert.equal(missing.ok, false);
  assert.match(missing.errors.join(' '), /Birim fiyat atanmadı/);

  const domesticWrong = guard.guard({ races }, { unitPrice: 1.0, foreign: false });
  assert.equal(domesticWrong.ok, false);
  assert.match(domesticWrong.errors.join(' '), /1\.25 TL olmalı/);

  const foreignWrong = guard.guard({ races }, { unitPrice: 1.25, foreign: true });
  assert.equal(foreignWrong.ok, false);
  assert.match(foreignWrong.errors.join(' '), /1\.00 TL olmalı/);

  const foreignOk = guard.guard({ races }, { unitPrice: 1.0, foreign: true });
  assert.equal(foreignOk.ok, true);
  assert.equal(foreignOk.unitPrice.foreign, true);
});

test('fails on duplicate race numbers and on an expected race-count mismatch', () => {
  const duplicate = guard.guard({
    races: [race(1, [horse(1, 'A')]), race(1, [horse(2, 'B')])]
  }, { unitPrice: 1.25, foreign: false });
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.errors.join(' '), /tekrarlı/);

  const mismatch = guard.guard({ races: [race(1, [horse(1, 'A')])] }, { unitPrice: 1.25, foreign: false, expectedRaces: 6 });
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.errors.join(' '), /Beklenen koşu sayısı 6/);
});

test('guardWithRetry re-parses and passes on a later attempt', () => {
  let calls = 0;
  const result = guard.guardWithRetry({
    parse: () => {
      calls += 1;
      // İlk denemede boş çıktı, ikinci denemede temiz çıktı.
      if (calls === 1) return { races: [] };
      return { races: [race(1, [horse(1, 'A'), horse(2, 'B')])] };
    },
    options: { unitPrice: 1.25, foreign: false },
    maxAttempts: 3
  });
  assert.equal(calls, 2);
  assert.equal(result.ok, true);
  assert.equal(result.attempts, 2);
});

test('guardWithRetry stops after three failed attempts', () => {
  let calls = 0;
  const result = guard.guardWithRetry({
    parse: () => { calls += 1; return { races: [] }; },
    options: { unitPrice: 1.25, foreign: false },
    maxAttempts: 3
  });
  assert.equal(calls, 3);
  assert.equal(result.ok, false);
  assert.equal(result.attempts, 3);
});
