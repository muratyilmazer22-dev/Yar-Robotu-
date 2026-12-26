// v311 — Modül 2: alt analiz & puanlama yerel kalkanı. Kasıtlı hatalı senaryolar:
// NaN/negatif/sonsuz skor, modelShare toplamı != 1, eksik veri N/A, maiden yıpranması,
// KGS 191 dar/uzun ara tavanı, handikap form trendi.
const test = require('node:test');
const assert = require('node:assert/strict');
const guard = require('./analysis-guard.js');

function unit(number, score, extra = {}) {
  return {
    number,
    name: `AT${number}`,
    score,
    adjustedScore: score,
    modelShare: 0.5,
    coverage: 50,
    features: { rating: score, market: score },
    ...extra
  };
}

test('dynamic weights redistribute over active criteria and always total 100%', () => {
  const weights = guard.dynamicWeights([{ horses: [{ features: { rating: 80, market: 60, form: 50 } }] }]);
  assert.equal(weights.ok, true);
  assert.equal(weights.total, 1);
  assert.ok(weights.active.includes('rating'));
  assert.ok(weights.active.includes('market'));
  assert.ok(weights.active.includes('form'));
  assert.ok(weights.inactive.includes('jockeyFit'));
  const sum = Object.values(weights.normalized).reduce((total, value) => total + value, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
});

test('missing data is marked N/A, never scored as zero', () => {
  const missing = guard.missingData({ number: 1, name: 'A', hp: 0, form: '', bestTime: '', sire: '', dam: '' });
  assert.ok(missing.includes('HP'));
  assert.ok(missing.includes('İdman'));
  assert.ok(missing.includes('Son 6 Yarış'));
  assert.ok(missing.includes('Derece'));
  assert.ok(missing.includes('Pedigri'));
});

test('NaN / negative / over-100 scores are repaired and modelShare is normalized to 1', () => {
  const ranked = [
    unit(1, NaN, { modelShare: 2 }),
    unit(2, -5, { modelShare: 2 }),
    unit(3, 150, { modelShare: 0 })
  ];
  const result = guard.guardRanking({ no: 1, type: 'Handikap' }, ranked, { annotate: false });
  assert.equal(result.report.ok, true);
  assert.equal(result.report.signal, 'LOCAL_GUARD_PASS');
  const scores = result.ranked.map((horse) => horse.score);
  assert.deepEqual(scores.sort((a, b) => a - b), [0, 50, 100]);
  const shareSum = result.ranked.reduce((sum, horse) => sum + horse.modelShare, 0);
  assert.ok(Math.abs(shareSum - 1) < 1e-9);
  assert.ok(result.report.repairs.some((repair) => /geçersiz skor/.test(repair)));
});

test('maiden attrition penalty is bounded to -3 for 6+ starts / 0 wins / high AGF', () => {
  const ranked = [
    unit(1, 80, { agf: 40, form: '000000', startStarts: 7 }),
    unit(2, 50, { agf: 20, form: '222222', startStarts: 5 })
  ];
  const result = guard.protectRanking({ no: 1, type: 'Maiden' }, ranked, { annotate: false });
  assert.equal(result.changes.length, 1);
  assert.equal(result.changes[0].number, 1);
  assert.equal(result.changes[0].delta, -3);
  assert.ok(result.labels.includes('Maiden yıpranma cezası'));
});

test('KGS > 60 is one bounded stepped penalty; a fresh workout cancels it', () => {
  const run = (extra) => guard.protectRanking({ no: 1, type: 'Handikap' }, [unit(1, 90, { agf: 20, ...extra }), unit(2, 40, { agf: 30 })], { annotate: false });
  const deltaOf = (result) => result.changes.find((change) => change.number === 1)?.delta ?? 0;
  assert.deepEqual([60, 70, 100, 191].map((days) => deltaOf(run({ daysSinceLastRace: days }))), [0, -1, -2, -3]);
  const long = run({ daysSinceLastRace: 191 });
  assert.equal(long.ranked.find((horse) => horse.number === 1).score, 87, 'ayrı bir puan tavanı yok; toplam etki sınırı canlı zincirde');
  assert.ok(long.labels.includes('Uzun Ara Riskli'));
  assert.equal(deltaOf(run({ daysSinceLastRace: 191, workoutFit: 70, workoutRecencyDays: 6 })), 0, 'taze galop cezayı siler');
});

test('handicap improving form is preferred over declining form', () => {
  // v346 — YÖN: sağdaki hane en son koşu. '654321' → en son 2,1 (iyileşiyor),
  // '123456' → en son 5,6 (kötüleşiyor). Eski test sol haneyi "en yeni" sanıyordu.
  const ranked = [
    unit(1, 60, { form: '654321' }),
    unit(2, 60, { form: '123456' })
  ];
  const result = guard.protectRanking({ no: 1, type: 'Handikap' }, ranked, { annotate: false });
  const first = result.changes.find((change) => change.number === 1);
  const second = result.changes.find((change) => change.number === 2);
  assert.equal(first.delta, 1.5);
  assert.equal(second.delta, -1.5);
});

test('no rule trigger returns the exact same ranking (byte-equal path)', () => {
  const ranked = [unit(1, 70, { agf: 30, form: '', daysSinceLastRace: null })];
  const result = guard.protectRanking({ no: 1, type: 'Handikap' }, ranked, { annotate: false });
  assert.equal(result.ranked, ranked);
  assert.equal(result.changes.length, 0);
});
