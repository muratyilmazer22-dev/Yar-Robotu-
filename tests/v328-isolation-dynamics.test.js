// v328.0 — Yerli/yabancı izolasyon, yabancı eksik veri kompanzasyonu,
// 6/6 kapsama önerisi ve yarış dinamiği testleri.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const engine = require('../lib/learning-engine.js');
const storage = require('../lib/learning-storage.js');
const six = require('../lib/six-of-six-optimizer.js');
const dynamics = require('../lib/race-dynamics-engine.js');
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const FEATURES = (market, extra = {}) => ({
  market, rating: 50, form: 50, timeFit: 50, workoutFit: 50, pedigree: 50, classHistory: 50,
  groupFit: 50, venueFit: 50, trackFit: 50, distanceFit: 50, jockeyFit: 50, weightFit: 50,
  restFit: 50, tackFit: 50, rivalFit: 50, weatherFit: 50, drawFit: 50, ...extra
});

function prediction(no, { city = 'İzmir', countryCode = 'TR', winner = 1, extra = {} } = {}) {
  return {
    date: '2026-12-01', city, no, type: 'Maiden', surface: 'Kum', countryCode, runId: `run-${city}-${no}`,
    horses: [
      { number: 1, name: 'KAZANAN', score: 80, marketScore: 90, weight: 54, timePace: 60, startStall: 3, features: FEATURES(90, extra) },
      { number: 2, name: 'IKINCI', score: 60, marketScore: 40, weight: 55, timePace: 62, startStall: 5, features: FEATURES(40) },
      { number: 3, name: 'UCUNCU', score: 55, marketScore: 35, weight: 56, timePace: 65, startStall: 7, features: FEATURES(35) }
    ]
  };
}

function outcome(no, { city = 'İzmir', countryCode = 'TR', winner = 1 } = {}) {
  return { date: '2026-12-01', city, raceNo: no, winner, countryCode, sourceKey: `${city}:${no}` };
}

test('v328.0 yerli ve yabancı öğrenme havuzları ayrı karneler üretir', () => {
  const predictions = [
    prediction(1), prediction(2), prediction(3),
    prediction(1, { city: 'Gulfstream Park', countryCode: 'US' }),
    prediction(2, { city: 'Gulfstream Park', countryCode: 'US' }),
    prediction(3, { city: 'Gulfstream Park', countryCode: 'US' })
  ];
  const outcomes = [
    outcome(1), outcome(2), outcome(3),
    outcome(1, { city: 'Gulfstream Park', countryCode: 'US', winner: 2 }),
    outcome(2, { city: 'Gulfstream Park', countryCode: 'US', winner: 2 }),
    outcome(3, { city: 'Gulfstream Park', countryCode: 'US', winner: 2 })
  ];
  const result = engine.learnFromArchive({ predictions, outcomes, now: '2026-12-02T00:00:00.000Z' });
  assert.equal(result.ok, true);
  const summary = engine.summarizeState(result.state);
  assert.ok(summary.pools.domestic);
  assert.ok(summary.pools.foreign);
  assert.ok(summary.pools.domestic.samples.outcomes >= 3);
  assert.ok(summary.pools.foreign.samples.outcomes >= 3);
  assert.notEqual(summary.pools.domestic.orchestrator.top1Rate, null);
  assert.notEqual(summary.pools.foreign.orchestrator.top1Rate, null);
  assert.equal(engine.contextOf({ city: 'İzmir', surface: 'Kum', type: 'Maiden' }).endsWith('|yerli'), true);
  assert.equal(engine.contextOf({ city: 'Gulfstream Park', surface: 'Kum', type: 'Maiden', countryCode: 'US' }).endsWith('|yabanci'), true);
});

test('v328.0 öğrenme depolama katmanı havuzları normalize eder ve birleştirir', () => {
  const base = storage.normalizeLearningState({
    pools: { domestic: { samples: { races: 2, outcomes: 2, bots: 1 }, robotScorecards: {}, riskThresholds: { 'maiden|kum|izmir': { minPicks: 3, samples: 4, losses: 3 } } } }
  });
  const incoming = storage.normalizeLearningState({
    pools: { foreign: { samples: { races: 5, outcomes: 5, bots: 2 }, robotScorecards: {}, riskThresholds: { 'maiden|cim|gulfstream-park': { minPicks: 4, samples: 5, losses: 4 } } } }
  });
  assert.equal(base.pools.domestic.samples.outcomes, 2);
  const merged = storage.mergeLearningStates(base, incoming);
  assert.equal(merged.pools.domestic.samples.outcomes, 2);
  assert.equal(merged.pools.foreign.samples.outcomes, 5);
  assert.equal(merged.pools.domestic.riskThresholds['maiden|kum|izmir'].minPicks, 3);
  assert.equal(merged.pools.foreign.riskThresholds['maiden|cim|gulfstream-park'].minPicks, 4);
});

test('v328.0 yabancı kartta eksik HP/İdman ağırlığı gerçek piyasa/form/jokey/KGS/kulvar verisine devredilir', () => {
  const foreignPrediction = prediction(1, { city: 'Gulfstream Park', countryCode: 'US' });
  foreignPrediction.horses.forEach((horse) => { horse.features.rating = null; horse.features.workoutFit = null; });
  const compensation = engine.compensationFor(foreignPrediction, foreignPrediction.horses);
  assert.equal(compensation.foreign, true);
  assert.deepEqual(compensation.missing.sort(), ['rating', 'workoutFit']);
  const baseWeights = { rating: 20, workoutFit: 10, market: 20, form: 20, jockeyFit: 10, restFit: 10, drawFit: 10 };
  const compensated = engine.compensateWeights(baseWeights, compensation);
  assert.equal(compensated.rating, 0);
  assert.equal(compensated.workoutFit, 0);
  assert.ok(compensated.market > 20);
  assert.ok(compensated.form > 20);
  const domestic = engine.compensationFor(prediction(1), prediction(1).horses);
  assert.equal(domestic.foreign, false);
  assert.equal(domestic.missing.length, 0);
  assert.deepEqual(engine.compensateWeights(baseWeights, domestic), baseWeights);
});

test('v328.0 yabancı/Maiden riskli ayakta tek at engeli ve 4-6 kapsama hedefi', () => {
  const race = { no: 1, city: 'Gulfstream Park', countryCode: 'US', type: 'Maiden', surface: 'Kum' };
  const ranked = [
    { number: 1, name: 'A', score: 80, agf: 60 },
    { number: 2, name: 'B', score: 70, agf: 20 },
    { number: 3, name: 'C', score: 60, agf: 10 }
  ];
  const decision = six.singleDecision(race, ranked);
  assert.equal(decision.blocked, false);
  assert.equal(decision.overwhelming, true);
  const advice = six.analyze({ races: [race], rankedByRace: { 1: ranked }, outcomes: [] });
  assert.equal(advice.legs[0].risk, true);
  assert.equal(advice.legs[0].target >= 4, true);
  const weak = six.singleDecision({ ...race, type: 'Handikap' }, [{ number: 1, score: 70, agf: 30 }, { number: 2, score: 65, agf: 25 }]);
  assert.equal(weak.blocked, true);
});

test('v328.0 5/6 kök neden derinliği arşivdeki kazanan sıralarından büyütülür', () => {
  const race = { no: 1, city: 'İzmir', countryCode: 'TR', type: 'Maiden', surface: 'Kum' };
  const outcomes = [1, 2, 3].map((no) => ({ city: 'İzmir', countryCode: 'TR', type: 'Maiden', surface: 'Kum', raceNo: no, winnerRank: 5 }));
  const depth = six.depthFromOutcomes(outcomes, race);
  assert.equal(depth.samples, 3);
  assert.equal(depth.depth, 5);
  assert.equal(depth.fiveOfSix, 3);
  const advice = six.analyze({ races: [race], rankedByRace: { 1: [{ number: 1, score: 80, agf: 30 }, { number: 2, score: 70, agf: 25 }] }, outcomes });
  assert.equal(advice.legs[0].target, 5);
});

test('v328.0 Koşmaz/AGF/jokey güncellemesi kapsama önerisini tazeler', () => {
  const race = { no: 1, city: 'Gulfstream Park', countryCode: 'US', type: 'Handikap', surface: 'Çim' };
  const before = six.liveRefresh({ race, ranked: [{ number: 1, score: 70, agf: 30 }, { number: 2, score: 65, agf: 25 }], outcomes: [] });
  const after = six.liveRefresh({ race, ranked: [{ number: 2, score: 65, agf: 25 }, { number: 3, score: 60, agf: 20 }], outcomes: [], previous: { target: 3, singleBlocked: false } });
  assert.equal(before.target >= 4, true);
  assert.equal(after.changed, true);
});

test('v328.0 gerçek timePace/start verisinden rol ve tempo senaryosu üretir; veri yoksa uydurmaz', () => {
  const race = { no: 1, city: 'İzmir', countryCode: 'TR', surface: 'Kum', type: 'Handikap' };
  const ranked = [
    { number: 1, name: 'KACAK', timePace: 60, startStall: 3, weight: 54, features: FEATURES(30) },
    { number: 2, name: 'TAKTIK', timePace: 62, startStall: 6, weight: 55, features: FEATURES(30) },
    { number: 3, name: 'SPRINT', timePace: 65, startStall: 8, weight: 56, features: FEATURES(30) }
  ];
  const report = dynamics.summarizeRace(race, ranked);
  assert.equal(report.scenario, 'tek-kacak');
  assert.equal(report.roles.find((entry) => entry.number === 1).role, 'front');
  assert.equal(report.roles.find((entry) => entry.number === 3).role, 'closer');
  assert.equal(report.proxy, true);
  const noPace = dynamics.summarizeRace(race, ranked.map((horse) => ({ ...horse, timePace: null })));
  assert.equal(noPace.scenario, 'veri-yetersiz');
  assert.equal(noPace.roles.every((entry) => entry.role === 'unknown'), true);
});

test('v328.0 taktik niyet sinyalleri ve yarış sonrası otopsi yerli/yabancı ayrı çalışır', () => {
  const race = { no: 1, city: 'İzmir', countryCode: 'TR', surface: 'Kum', type: 'Handikap' };
  const ranked = [
    { number: 1, name: 'A', timePace: 60, startStall: 3, weight: 52, tackStarts: 0, daysSinceLastRace: 30, classMovement: { direction: 'düşüş' }, features: FEATURES(30, { weightFit: 70, restFit: 60, jockeyFit: 70, tackFit: 30 }) },
    { number: 2, name: 'B', timePace: 62, startStall: 5, weight: 55, features: FEATURES(30) },
    { number: 3, name: 'C', timePace: 65, startStall: 7, weight: 56, features: FEATURES(30) }
  ];
  const report = dynamics.summarizeRace(race, ranked);
  assert.ok(report.tactical.find((entry) => entry.number === 1).signals.includes('sınıf düşüşü'));
  assert.ok(report.tactical.find((entry) => entry.number === 1).signals.includes('takı değişikliği'));
  const audit = dynamics.auditOutcome({ race, ranked, winner: { number: 1 }, scenario: report });
  assert.equal(audit.winnerRole, 'front');
  assert.equal(audit.matched, true);
  const post = dynamics.postRaceAudit({
    entries: [
      { date: '2026-12-01', city: 'İzmir', raceNo: 1, countryCode: 'TR', foreign: false, dynamics: report, horses: ranked },
      { date: '2026-12-01', city: 'Gulfstream Park', raceNo: 1, countryCode: 'US', foreign: true, dynamics: report, horses: ranked }
    ],
    outcomes: [
      { date: '2026-12-01', city: 'İzmir', raceNo: 1, winner: 1 },
      { date: '2026-12-01', city: 'Gulfstream Park', raceNo: 1, winner: 1 }
    ]
  });
  assert.equal(post.domestic.samples, 1);
  assert.equal(post.foreign.samples, 1);
  assert.equal(post.domestic.matched, 1);
});

test('v328.0 arayüz ve service worker yeni izole modülleri yükler', () => {
  const html = read('index.html');
  const sw = read('service-worker.js');
  const script = read('script.js');
  assert.match(html, /lib\/six-of-six-optimizer\.js/);
  assert.match(html, /lib\/race-dynamics-engine\.js/);
  assert.match(sw, /\.\/lib\/six-of-six-optimizer\.js/);
  assert.match(sw, /\.\/lib\/race-dynamics-engine\.js/);
  assert.match(script, /function raceDynamicsMarkup/);
  assert.match(script, /function refreshSixOfSixAdvice/);
  assert.match(script, /Yerli Karnesi/);
  assert.match(script, /Yabancı Karnesi/);
  assert.match(script, /data-foreign-compensation/);
});

test('v328.0 yeni modüller DOM/ağ/Math.random/duvar saati içermez', () => {
  for (const file of ['lib/six-of-six-optimizer.js', 'lib/race-dynamics-engine.js']) {
    const source = read(file);
    assert.doesNotMatch(source, /document\.|fetch\(|XMLHttpRequest|Math\.random|Date\.now|new Date\(/);
  }
});
