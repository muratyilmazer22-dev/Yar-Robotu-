// v311 — Modül 4: Baş Orkestratör birleşik hata koruma kalkanı. Kasıtlı hatalı senaryolar:
// yerel kalkan FAIL sinyali, KGS 191 dar ayak, maiden tek, zayıf ilk-ayak tek, kaos < 3,
// bütçe aşımı/alt kullanımı, 3 denemede geçilemeyen onarım ve güvenli yedek mod.
const test = require('node:test');
const assert = require('node:assert/strict');
const gate = require('./master-audit-gate.js');

function unit(number, score, extra = {}) {
  return { number, name: `AT${number}`, score, agf: 30, form: '123456', features: { jockeyFit: 60, form: 60 }, ...extra };
}

function leg(ranked, extra = {}) {
  return { no: 1, raceType: 'Handikap', ranked, ...extra };
}

function plan(counts) {
  const columns = counts.reduce((product, count) => product * count, 1);
  return { counts, columns, total: Math.round(columns * 1.25 * 100) / 100 };
}

const PASS_GUARDS = {
  parser: { signal: 'LOCAL_GUARD_PASS' },
  analysis: { signal: 'LOCAL_GUARD_PASS' },
  coupon: { signal: 'LOCAL_GUARD_PASS' }
};

function sixLegs() {
  return Array.from({ length: 6 }, (_, index) => leg([
    unit(1, 80, { agf: 50 }), unit(2, 70, { agf: 30 }), unit(3, 60, { agf: 20 })
  ], { no: index + 1 }));
}

test('rejects when any local guard has not returned LOCAL_GUARD_PASS', () => {
  const picks = sixLegs();
  const result = gate.evaluate({
    picks,
    plan: plan([2, 2, 2, 2, 2, 2]),
    budget: 0,
    unit: 1.25,
    guards: { ...PASS_GUARDS, parser: { signal: 'LOCAL_GUARD_FAIL', errors: ['koşmaz sızdı'] } }
  });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((failure) => failure.code === 'GUARD_NOT_PASS'));
});

test('narrow-leg lock rejects KGS >= 120 / AGF < 25', () => {
  const picks = [leg([unit(1, 80, { agf: 20, daysSinceLastRace: 191 }), unit(2, 70, { agf: 30 })])];
  const result = gate.evaluate({ picks, plan: plan([2]), budget: 0, unit: 1.25, guards: PASS_GUARDS });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((failure) => failure.code === 'NARROW_KGS_RISK'));
});

test('narrow-leg lock rejects a weak 2nd horse (outside AGF top-4 and model top-3)', () => {
  const a = unit(1, 80, { agf: 40 });
  const f = unit(6, 30, { agf: 15 }); // model rank 6, AGF rank 6
  const picks = [{
    no: 1,
    raceType: 'Handikap',
    ranked: [a, unit(2, 70, { agf: 30 }), unit(3, 60, { agf: 25 }), unit(4, 50, { agf: 20 }), unit(5, 40, { agf: 10 }), f],
    // Slot tabanlı seçimde 2. at zayıf: AGF ilk-4 ve model ilk-3 dışında.
    selectedUnits: [a, f]
  }];
  const result = gate.evaluate({ picks, plan: plan([2]), budget: 0, unit: 1.25, guards: PASS_GUARDS });
  assert.ok(result.failures.some((failure) => failure.code === 'NARROW_SECOND_WEAK'));
});

test('maiden banko protection rejects a 6+ start / 0 win single', () => {
  const picks = [leg([
    unit(1, 80, { agf: 50, form: '000000', startStarts: 7 }),
    unit(2, 10, { agf: 10 })
  ], { raceType: 'Maiden' })];
  const result = gate.evaluate({ picks, plan: plan([1]), budget: 0, unit: 1.25, guards: PASS_GUARDS });
  assert.ok(result.failures.some((failure) => failure.code === 'MAIDEN_SINGLE'));
});

test('the position of a leg does not ban a single (v350)', () => {
  const picks = [leg([unit(1, 60, { agf: 30 }), unit(2, 55, { agf: 20 })])];
  const result = gate.evaluate({ picks, plan: plan([1]), budget: 0, unit: 1.25, guards: PASS_GUARDS });
  assert.equal(result.failures.length, 0);
});

test('chaos leg with fewer than 3 horses is rejected', () => {
  const picks = [leg([
    unit(1, 70, { agf: 20 }), unit(2, 68, { agf: 20 }), unit(3, 66, { agf: 20 }), unit(4, 64, { agf: 20 })
  ], { difficulty: { key: 'chaos', label: 'Kaos ayak' } })];
  const result = gate.evaluate({ picks, plan: plan([2]), budget: 0, unit: 1.25, guards: PASS_GUARDS });
  assert.ok(result.failures.some((failure) => failure.code === 'CHAOS_TOO_NARROW'));
});

test('budget lock rejects over-budget plans; under-70% use is only a warning', () => {
  const picks = sixLegs();
  const over = gate.evaluate({ picks, plan: plan([2, 2, 2, 2, 2, 2]), budget: 60, unit: 1.25, guards: PASS_GUARDS });
  assert.ok(over.failures.some((failure) => failure.code === 'BUDGET_OVER'));

  // v320.0: bütçe alt kullanımı veri bütünlüğü hatası değildir; kuponu düşürmez.
  const under = gate.evaluate({ picks, plan: plan([2, 2, 2, 2, 2, 2]), budget: 300, unit: 1.25, guards: PASS_GUARDS });
  assert.equal(under.ok, true);
  assert.ok(!under.failures.some((failure) => failure.code === 'BUDGET_UNDER'));
  assert.ok(under.warnings.some((warning) => /bütçenin/.test(warning)));
});

test('self-healing loop repairs on the second attempt and reports DOUBLE_LAYER_PASS', () => {
  const picks = [leg([unit(1, 80, { agf: 50, form: '000000', startStarts: 7 }), unit(2, 10, { agf: 45 })], { raceType: 'Maiden' })];
  const result = gate.run({
    picks,
    plan: plan([1]),
    budget: 0,
    unit: 1.25,
    guards: PASS_GUARDS,
    repair: (failures, attempt, state) => {
      const counts = state.plan.counts.slice();
      for (const failure of failures) {
        if (failure.code === 'MAIDEN_SINGLE' && Number.isSafeInteger(failure.legIndex)) counts[failure.legIndex] = 2;
      }
      return { picks: state.picks, plan: plan(counts) };
    },
    maxAttempts: 3
  });
  assert.equal(result.ok, true);
  assert.equal(result.attempts, 2);
  assert.equal(result.badge.key, 'pass');
});

test('three failed repairs never collapse the coupon to one horse per leg', () => {
  // v320.0: 1 at/ayak "Güvenli Yedek Mod" kaldırıldı. Onarım tutmazsa plan AGF sırasına
  // göre KORUNUR; yalnız UYARI rozeti üretilir.
  const picks = [leg([unit(1, 60, { agf: 30 }), unit(2, 55, { agf: 20 }), unit(3, 50, { agf: 10 })])];
  const original = plan([3]);
  const result = gate.run({
    picks,
    plan: original,
    budget: 0,
    unit: 1.25,
    guards: { ...PASS_GUARDS, analysis: { signal: 'LOCAL_GUARD_FAIL', errors: ['x'] } },
    repair: () => ({ picks, plan: plan([1]) }),
    maxAttempts: 3
  });
  assert.equal(result.ok, false);
  assert.equal(result.safeFallback, false);
  assert.equal(result.degraded, true);
  assert.equal(result.attempts, 3);
  assert.equal(result.badge.key, 'warn');
  assert.deepEqual(result.plan.counts, original.counts, 'the original AGF-ordered slot distribution must be kept');
  assert.equal(result.plan.counts.every((count) => count >= 2), true);
});
