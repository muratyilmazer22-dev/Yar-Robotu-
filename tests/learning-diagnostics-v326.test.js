// v326.0 — Öğrenme teşhis motoru testleri.
// Kapsam: hafıza WRITE/READ/VERIFY/PERSIST/CLEANUP raporu, yetersiz örneklem,
// walk-forward doğruluk raporu ve metin biçimlendirme.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const diagnostics = require('../lib/learning-diagnostics.js');
const storage = require('../lib/learning-storage.js');
const scoring = require('../scoring.js');
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const FEATURES = (market) => ({
  market, rating: 50, form: 50, timeFit: 50, workoutFit: 50, pedigree: 50, classHistory: 50,
  groupFit: 50, venueFit: 50, trackFit: 50, distanceFit: 50, jockeyFit: 50, weightFit: 50,
  restFit: 50, tackFit: 50, rivalFit: 50, weatherFit: 50, drawFit: 50
});

function prediction(no) {
  return {
    date: '2026-12-01', city: 'İzmir', no, type: 'Maiden', surface: 'Kum', countryCode: 'TR', runId: `run-${no}`,
    horses: [
      { number: 1, name: 'KAZANAN', score: 40, marketScore: 90, features: FEATURES(90) },
      { number: 2, name: 'IKINCI', score: 60, marketScore: 40, features: FEATURES(40) },
      { number: 3, name: 'UCUNCU', score: 55, marketScore: 35, features: FEATURES(35) },
      { number: 4, name: 'DORDUNCU', score: 50, marketScore: 30, features: FEATURES(30) }
    ]
  };
}

test('v326.0 hafıza testi WRITE/READ/VERIFY/PERSIST/CLEANUP adımlarını raporlar', async () => {
  const store = storage.createHybridStore({
    local: storage.createMemoryAdapter(),
    cloud: storage.createCloudAdapter({ fetchImpl: null }),
    clock: () => 1766000000000
  });
  await store.save({ samples: { races: 9, outcomes: 5, bots: 2 }, robotScorecards: { maiden: { overall: { samples: 4, hits: 3, factor: 1.04 } } } });
  const report = await diagnostics.memoryProbe({ store, now: 1766000000000 });
  assert.equal(report.ok, true);
  assert.equal(report.active, 'Yerel IndexedDB/Depolama Aktif');
  assert.deepEqual(report.steps.map((step) => step.step), ['WRITE', 'READ', 'VERIFY', 'PERSIST', 'CLEANUP']);
  assert.equal(report.recordCount.races, 9);
  assert.equal(report.recordCount.robots, 1);
  assert.equal(typeof report.latencyMs, 'number');
});

test('v326.0 hafıza testi bağlı depolama yokken dürüstçe başarısız döner', async () => {
  const report = await diagnostics.memoryProbe({ store: null });
  assert.equal(report.ok, false);
  assert.equal(report.active, 'Depolama Yok');
  assert.match(report.error, /bağlı değil/);
});

test('v326.0 doğruluk testi yetersiz örneklemde açık mesaj verir', () => {
  const report = diagnostics.accuracyAudit({ predictions: [prediction(1)], outcomes: [{ date: '2026-12-01', city: 'İzmir', raceNo: 1, winner: 1 }] });
  assert.equal(report.ok, false);
  assert.equal(report.reason, 'yetersiz_orneklem');
  assert.match(report.message, /En az/);
});

test('v326.0 doğruluk testi ham ve öğrenen motoru yan yana raporlar', () => {
  const predictions = Array.from({ length: 12 }, (_, index) => prediction(index + 1));
  const outcomes = Array.from({ length: 12 }, (_, index) => ({ date: '2026-12-01', city: 'İzmir', raceNo: index + 1, winner: 1, sourceKey: `2026-12-01:İZMİR:${index + 1}` }));
  const report = diagnostics.accuracyAudit({ predictions, outcomes, baseWeights: scoring.BASE_WEIGHTS, now: '2026-12-02T00:00:00.000Z' });
  assert.equal(report.ok, true);
  assert.equal(report.trainRaces, 8);
  assert.equal(report.testRaces, 4);
  assert.equal(report.raw.top1, 0);
  assert.equal(report.learned.top1, 1);
  assert.equal(report.raw.singleHit, report.raw.top1);
  assert.equal(report.learned.couponEfficiency, report.learned.top2);
  assert.equal(report.improvement.singleHit, 1);
  assert.equal(report.robots.length > 0, true);
  assert.equal(report.drift.excludedWinners > 0, true);
});

test('v326.0 runAll iki motoru tek raporda birleştirir ve metin üretir', async () => {
  const store = storage.createHybridStore({
    local: storage.createMemoryAdapter(),
    cloud: storage.createCloudAdapter({ fetchImpl: null }),
    clock: () => 1766000000000
  });
  const predictions = Array.from({ length: 12 }, (_, index) => prediction(index + 1));
  const outcomes = Array.from({ length: 12 }, (_, index) => ({ date: '2026-12-01', city: 'İzmir', raceNo: index + 1, winner: 1 }));
  const report = await diagnostics.runAll({ store, predictions, outcomes, baseWeights: scoring.BASE_WEIGHTS, now: 1766000000000 });
  assert.equal(report.ok, true);
  assert.equal(report.memory.ok, true);
  assert.equal(report.accuracy.ok, true);
  assert.match(diagnostics.formatMemoryReport(report.memory).join('\n'), /WRITE/);
  assert.match(diagnostics.formatAccuracyReport(report.accuracy).join('\n'), /Öğrenen motor/);
});

test('v326.0 teşhis modülü yalnız okur; puanlama/kupon dosyalarını değiştirmez', () => {
  const source = read('lib/learning-diagnostics.js');
  assert.doesNotMatch(source, /writeFile|fs\.write/);
  assert.doesNotMatch(source, /document\./);
  assert.match(source, /memoryProbe/);
  assert.match(source, /accuracyAudit/);
});
