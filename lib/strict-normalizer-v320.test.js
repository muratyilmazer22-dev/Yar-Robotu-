// v320.0 — STRICT PARSER & NORMALIZER SÖZLEŞME TESTLERİ.
// Tek giriş katmanı (lib/parser-guard.js) kirli veriyi puanlama/kupon çekirdeğine geçirmeden
// normalize eder. Bu dosya imzaları ve davranışı pinler; çekirdek dosyalar ayrıca donduruludur.
const test = require('node:test');
const assert = require('node:assert/strict');

const guard = require('./parser-guard.js');
const master = require('./master-audit-gate.js');
const auditReport = require('./audit-report.js');
const foreign = require('./intelligence/foreignRaceAnalyzer.js');
const ekuri = require('./ekuri.js');

const PASS = { signal: 'LOCAL_GUARD_PASS' };
const unit = { price: 1, foreign: true };

function race(no, horses) {
  return { no, horses };
}

function horse(number, extra = {}) {
  return { no: number, horseNumber: number, number, name: `AT${number}`, ...extra };
}

test('contract: guard(input, options) returns races, report.stats and LOCAL_GUARD_PASS/FAIL signals', () => {
  assert.equal(typeof guard.guard, 'function');
  assert.equal(typeof guard.guardWithRetry, 'function');
  const result = guard.guard({ races: [race(1, [horse(1, { odds: 2.5, agf: 30 })])] }, { unitPrice: unit, foreign: true });
  assert.equal(result.ok, true);
  assert.equal(result.signal, guard.SIGNAL_PASS);
  assert.equal(Array.isArray(result.races), true);
  for (const key of ['races', 'activeHorses', 'scratchedRemoved', 'scratchedByOdds', 'invalidOdds', 'ekuriGroups']) {
    assert.ok(key in result.report.stats, `report.stats.${key} sözleşmede olmalı`);
  }
});

test('999.99 / 0 / "-" odds become null; a real odds value is preserved', () => {
  const result = guard.guard({
    races: [race(1, [
      horse(1, { odds: 999.99, oddsRaw: '999.99', agf: 30 }),
      horse(2, { odds: 0, oddsRaw: '0', agf: 20 }),
      horse(3, { odds: 2.5, oddsRaw: '2,50', agf: 10 })
    ])]
  }, { unitPrice: unit, foreign: true });
  const byNo = new Map(result.races[0].horses.map((entry) => [Number(entry.number), entry]));
  assert.equal(byNo.get(1).odds, null);
  assert.equal(byNo.get(2).odds, null);
  assert.equal(byNo.get(3).odds, 2.5);
});

test('invalid HP / s20 / workout are null (0 is not a value), valid ones survive', () => {
  const result = guard.guard({
    races: [race(1, [
      horse(1, { handicapPoints: 0, s20: 0, workoutTime: '-', odds: 2, agf: 20 }),
      horse(2, { handicapPoints: 72, s20: 16, workoutTime: '1.02.15', odds: 3, agf: 10 })
    ])]
  }, { unitPrice: unit, foreign: true });
  const byNo = new Map(result.races[0].horses.map((entry) => [Number(entry.number), entry]));
  assert.equal(byNo.get(1).handicapPoints, null);
  assert.equal(byNo.get(1).s20, null);
  assert.equal(byNo.get(1).workoutTime, '');
  assert.equal(byNo.get(2).handicapPoints, 72);
  assert.equal(byNo.get(2).s20, 16);
  assert.equal(byNo.get(2).workoutTime, '1.02.15');
});

test('an odds "-" runner is scratched only when the race carries at least one priced runner', () => {
  const priced = guard.guard({
    races: [race(1, [
      horse(1, { odds: 2.5, oddsRaw: '2,50', agf: 30 }),
      horse(2, { odds: null, oddsRaw: '-', agf: 0 })
    ])]
  }, { unitPrice: unit, foreign: true });
  assert.equal(priced.races[0].horses.length, 1);
  assert.equal(priced.report.stats.scratchedByOdds, 1);

  // Henüz oran yayınlanmamış kart: tüm saha "-" ise kimse koşmaz sayılmaz.
  const unpriced = guard.guard({
    races: [race(1, [horse(1, { odds: null, oddsRaw: '-', agf: 0 }), horse(2, { odds: null, oddsRaw: '-', agf: 0 })])]
  }, { unitPrice: unit, foreign: true });
  assert.equal(unpriced.races[0].horses.length, 2);
  assert.equal(unpriced.report.stats.scratchedByOdds, 0);
});

test('ekuri isolation: a scratched partner leaves the survivor as a normal single horse', () => {
  const result = guard.guard({
    races: [race(1, [
      horse(1, { couplingGroup: 'EKURI-1', odds: 2, agf: 30 }),
      horse(2, { couplingGroup: 'EKURI-1', odds: null, oddsRaw: '-', agf: 0 })
    ])]
  }, { unitPrice: unit, foreign: true });
  const horses = result.races[0].horses;
  assert.equal(horses.length, 1);
  assert.equal(horses[0].couplingGroup, '');
  const units = ekuri.selectionUnits(horses.map((entry) => ({ ...entry, score: 60 })));
  assert.equal(units.length, 1);
  assert.equal(units[0].isCoupled, false);
});

test('double AGF: pool 1 reads the upper row, pool 2 reads the lower row (stacked values)', () => {
  const stacked = { countryCode: 'US', horses: [
    { number: 1, agf: 10, agfValues: [30, 10] },
    { number: 2, agf: 20, agfValues: [20, 20] }
  ] };
  const first = JSON.parse(JSON.stringify(stacked));
  const second = JSON.parse(JSON.stringify(stacked));
  assert.equal(foreign.applyPoolAgf([first], 1), 1);
  assert.equal(foreign.applyPoolAgf([second], 2), 0);
  assert.equal(first.horses[0].agf, 30);
  assert.equal(second.horses[0].agf, 10);
  assert.equal(first.horses[1].agf, 20);
  assert.equal(second.horses[1].agf, 20);
});

test('contract: master gate never collapses the plan to one horse per leg on failed repairs', () => {
  const picks = [{ no: 1, raceType: 'Handikap', ranked: [
    { number: 1, name: 'A', score: 70, agf: 30 },
    { number: 2, name: 'B', score: 65, agf: 20 },
    { number: 3, name: 'C', score: 60, agf: 15 }
  ] }];
  const original = { counts: [3], columns: 3, total: 3 };
  const result = master.run({
    picks,
    plan: original,
    budget: 0,
    unit: 1,
    guards: { parser: PASS, analysis: { signal: 'LOCAL_GUARD_FAIL', errors: ['x'] }, coupon: PASS },
    repair: () => ({ picks, plan: { counts: [1], columns: 1, total: 1 } }),
    maxAttempts: 3
  });
  assert.equal(result.safeFallback, false);
  assert.equal(result.degraded, true);
  assert.deepEqual(result.plan.counts, [3]);
  const report = auditReport.build({ parser: PASS, analysis: { signal: 'LOCAL_GUARD_FAIL' }, coupon: PASS, master: result });
  assert.equal(report.badge.key, 'warn');
  assert.equal(report.safeFallback, false);
});
