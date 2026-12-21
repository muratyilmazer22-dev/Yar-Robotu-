// v326.0 — İstatistiksel öğrenme motoru testleri.
// Kapsam: bağlam anahtarı, ±%15 adım, 3 örneklem eşiği, robot karnesi, orkestratör
// sapması, kök neden, mükerrer sonuç koruması ve walk-forward iyileşme ölçümü.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const engine = require('../lib/learning-engine.js');
const scoring = require('../scoring.js');
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const FEATURES = (market, extra = {}) => ({
  market, rating: 50, form: 50, timeFit: 50, workoutFit: 50, pedigree: 50, classHistory: 50,
  groupFit: 50, venueFit: 50, trackFit: 50, distanceFit: 50, jockeyFit: 50, weightFit: 50,
  restFit: 50, tackFit: 50, rivalFit: 50, weatherFit: 50, drawFit: 50, ...extra
});

function prediction(no, { winnerMarket = 90, winnerScore = 40, winnerWeight = 55, winnerExtra = {} } = {}) {
  return {
    date: '2026-12-01', city: 'İzmir', no, type: 'Maiden', surface: 'Kum', countryCode: 'TR', runId: `run-${no}`,
    horses: [
      { number: 1, name: 'KAZANAN', score: winnerScore, marketScore: winnerMarket, weight: winnerWeight, features: FEATURES(winnerMarket, winnerExtra) },
      { number: 2, name: 'IKINCI', score: 60, marketScore: 40, weight: 54, features: FEATURES(40) },
      { number: 3, name: 'UCUNCU', score: 55, marketScore: 35, weight: 53, features: FEATURES(35) },
      { number: 4, name: 'DORDUNCU', score: 50, marketScore: 30, weight: 52, features: FEATURES(30) }
    ]
  };
}

function outcome(no, winner = 1) {
  return { date: '2026-12-01', city: 'İzmir', raceNo: no, winner, sourceKey: `2026-12-01:İZMİR:${no}` };
}

test('v326.0 bağlam anahtarı hipodrom, pist, sınıf ve yerli/yabancı ayrımını taşır', () => {
  assert.equal(engine.contextOf({ city: 'İzmir', surface: 'Kum', type: 'Maiden' }), 'izmir|kum|maiden|yerli');
  assert.equal(engine.contextOf({ city: 'Gulfstream Park', surface: 'Çim', type: 'Handikap', countryCode: 'US' }), 'gulfstream-park|cim|handikap|yabanci');
});

test('v326.0 katsayı adımı ±%15 ve 3 örneklem eşiği korunur', () => {
  assert.equal(engine.stepFactor(1, 2), 1.15);
  assert.equal(engine.stepFactor(1, 0), 0.85);
  assert.equal(engine.stepFactor(1.4, 2), 1.5);
  let bucket = { samples: 0, hits: 0, top3: 0, factor: 1 };
  bucket = engine.updateBucket(bucket, { hit: true, top3: true, prior: 0.5, now: '2026-01-01' });
  bucket = engine.updateBucket(bucket, { hit: true, top3: true, prior: 0.5, now: '2026-01-02' });
  assert.equal(bucket.samples, 2);
  assert.equal(bucket.factor, 1);
  bucket = engine.updateBucket(bucket, { hit: true, top3: true, prior: 0.5, now: '2026-01-03' });
  assert.equal(bucket.samples, 3);
  assert.equal(bucket.factor > 1, true);
  assert.equal(bucket.factor <= 1.15, true);
});

test('v326.0 arşivden öğrenme robot karnesi ve orkestratör isabeti üretir', () => {
  const predictions = [1, 2, 3, 4, 5, 6].map((no) => prediction(no));
  const outcomes = [1, 2, 3, 4, 5, 6].map((no) => outcome(no));
  const result = engine.learnFromArchive({ predictions, outcomes, now: '2026-12-02T00:00:00.000Z' });
  assert.equal(result.ok, true);
  assert.equal(result.report.processed, 6);
  assert.equal(result.state.orchestrator.overall.samples, 6);
  assert.equal(result.state.orchestrator.overall.hits, 0);
  assert.equal(Object.keys(result.state.robotScorecards).length > 0, true);
  const marketBot = result.state.robotScorecards['value-hunter'];
  assert.equal(marketBot.overall.samples, 6);
  assert.equal(marketBot.overall.hits, 6);
  assert.equal(marketBot.overall.factor > 1, true);
  assert.equal(result.report.drift.excludedWinners > 0, true);
  assert.equal(result.report.rootCauses.length > 0, true);
});

test('v326.0 aynı sonuç ikinci kez öğrenmeye sayılmaz (mükerrer kayıt koruması)', () => {
  const predictions = [1, 2, 3].map((no) => prediction(no));
  const outcomes = [1, 2, 3].map((no) => outcome(no));
  const first = engine.learnFromArchive({ predictions, outcomes, now: '2026-12-02T00:00:00.000Z' });
  const factor = first.state.robotScorecards['value-hunter'].overall.factor;
  const second = engine.learnFromArchive({ predictions, outcomes, previousState: first.state, now: '2026-12-03T00:00:00.000Z' });
  assert.equal(second.report.processed, 0);
  assert.equal(second.state.robotScorecards['value-hunter'].overall.samples, 3);
  assert.equal(second.state.robotScorecards['value-hunter'].overall.factor, factor);
});

test('v326.0 kök neden gerçek alanlardan üretilir (ağır sıklet, uzun ara, takı)', () => {
  const loss = engine.rootCauseOfLoss({
    prediction: prediction(1, { winnerMarket: 20, winnerExtra: { restFit: 20, tackFit: 20 } }),
    winnerNumber: 1,
    winnerRank: 4,
    context: 'izmir|kum|maiden|yerli'
  });
  assert.equal(loss.reasons.includes('ağır sıklet'), true);
  assert.equal(loss.reasons.includes('uzun ara / hazırlıksız'), true);
  assert.equal(loss.reasons.includes('takı değişikliği'), true);
  assert.equal(loss.reasons.includes('model sıralaması geride'), true);
});

test('v326.0 walk-forward ham çekirdeği öğrenen motorla kıyaslar ve iyileşmeyi ölçer', () => {
  const predictions = Array.from({ length: 12 }, (_, index) => prediction(index + 1));
  const outcomes = Array.from({ length: 12 }, (_, index) => outcome(index + 1));
  const result = engine.walkForward({
    predictions,
    outcomes,
    baseWeights: scoring.BASE_WEIGHTS,
    splitRatio: 0.7,
    now: '2026-12-02T00:00:00.000Z'
  });
  assert.equal(result.ok, true);
  assert.equal(result.trainRaces, 8);
  assert.equal(result.testRaces, 4);
  assert.equal(result.raw.top1, 0);
  assert.equal(result.learned.top1, 1);
  assert.equal(result.improvement.top1, 1);
  assert.equal(result.improvement.top3 >= 0, true);
  assert.equal(Array.isArray(result.robots), true);
  assert.equal(result.robots.length > 0, true);
});

test('v326.0 yetersiz örneklemde walk-forward dürüstçe reddeder', () => {
  const result = engine.walkForward({ predictions: [prediction(1)], outcomes: [outcome(1)] });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'yetersiz_orneklem');
});

test('v326.0 katsayı uygulaması sıfır ağırlığı sıfır tutar, girdiyi değiştirmez', () => {
  const base = { market: 0.2, rating: 0.1, pedigree: 0 };
  const snapshot = JSON.stringify(base);
  const adjusted = engine.applyFactorsToWeights(base, { market: 1.1, rating: 0.9, pedigree: 1.5 });
  assert.equal(adjusted.pedigree, 0);
  assert.equal(adjusted.market > 0.2, true);
  assert.equal(JSON.stringify(base), snapshot);
});

test('v326.0 öğrenme motoru kaynağı puanlama dosyasını yazmaz; yalnız okur', () => {
  const source = read('lib/learning-engine.js');
  assert.doesNotMatch(source, /require\(['"]\.\.\/scoring/);
  assert.doesNotMatch(source, /writeFile|fs\.write/);
  assert.match(source, /MIN_SAMPLES/);
  assert.match(source, /MAX_STEP/);
  assert.match(source, /learnFromTelemetry/);
});
