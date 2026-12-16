const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const scoring = require('../scoring');
const modelVersion = require('./model-version');
const optimizer = require('./coupon-optimizer');
const { evaluateWalkForward } = require('./advanced-model-evaluation');

const { BASE_WEIGHTS, FEATURE_LABELS, analyzeBulletinRace } = scoring;
const { classifyRaceDifficulty, getFlexibleCouponPlan, selectCouponMode, verifyCouponPlan } = optimizer;

function unit(share, options = {}) {
  return {
    number: options.number,
    name: options.name || `At ${options.number || 1}`,
    modelShare: share,
    score: options.score ?? 60,
    independentCoverage: options.independentCoverage ?? 60,
    members: [{ number: options.number, name: options.name || 'At' }]
  };
}

test('browser and server read the same model version from one module', () => {
  const source = fs.readFileSync(path.join(__dirname, 'model-version.js'), 'utf8');
  const browserContext = {};
  vm.runInNewContext(source, browserContext);
  const script = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

  assert.equal(browserContext.RaceModelVersion.MODEL_VERSION, modelVersion.MODEL_VERSION);
  assert.equal(browserContext.RaceModelVersion.MODEL_KEY, modelVersion.MODEL_KEY);
  assert.match(script, /const MODEL_VERSION = window\.RaceModelVersion\.MODEL_VERSION/);
  assert.doesNotMatch(script, /analytical-primary-v6/);
  assert.match(html, /<script src="\/lib\/model-version\.js"><\/script>/);
});

test('probability coverage is re-derived for the weight set being scored', () => {
  const fullFeatures = Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, 50]));
  Object.assign(fullFeatures, { rating: 80, market: 40, marketMovementFit: 90 });
  const horses = [
    { number: 1, features: fullFeatures, coverage: 1 },
    { number: 2, features: { rating: 20, market: 60 }, coverage: 1 }
  ];

  const stale = scoring.raceWinProbabilities(horses, BASE_WEIGHTS);
  const fresh = scoring.raceWinProbabilities(horses.map((horse) => ({ ...horse, coverage: undefined })), BASE_WEIGHTS);

  assert.deepEqual(stale, fresh);
});

test('stored coverage remains a fallback when a caller has no features', () => {
  const probabilities = scoring.raceWinProbabilities([
    { number: 1, coverage: 100 },
    { number: 2, coverage: 10 }
  ], BASE_WEIGHTS);

  assert.ok(probabilities[0] > probabilities[1]);
  assert.ok(Math.abs(probabilities.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
});

test('browser weight projection matches the server zero-preserving projection', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
  const scoringSource = fs.readFileSync(path.join(__dirname, '..', 'scoring.js'), 'utf8');

  assert.match(scoringSource, /Math\.max\(0, Number\(weights\?\.\[key\]\) \|\| 0\)/);
  assert.match(source, /window\.RaceScoring\.projectWeights/);
  assert.doesNotMatch(source, /function projectWeights/);
  assert.doesNotMatch(scoringSource, /Math\.max\(0\.02, weights\[key\]\)/);
});

test('the automatic-model backtest reports the shipped probability model, not softmax', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'api', 'backtest.js'), 'utf8');

  assert.match(source, /raceWinProbabilities\(scores, BASE_WEIGHTS\)/);
  assert.match(source, /raceWinProbabilities\(learnedScores, automaticWeights\)/);
  assert.doesNotMatch(source, /softmaxScores\(/);
});

test('the shipped weight set is the only one and its values are real shares', () => {
  const total = Object.values(BASE_WEIGHTS).reduce((sum, value) => sum + value, 0);
  assert.ok(Math.abs(total - 1) < 1e-9, `weights must sum to 1, got ${total}`);
  assert.equal(scoring.BULLETIN_WEIGHTS, undefined);
  for (const key of Object.keys(BASE_WEIGHTS)) {
    assert.ok(FEATURE_LABELS[key], `feature ${key} needs a label`);
    assert.ok(BASE_WEIGHTS[key] >= 0, `feature ${key} must not be negative`);
  }
  // v292: piyasa payı gürültü temizliğinden sonra %11,7 (aktif ağırlıklar 100 puana ölçekli).
  assert.ok(Math.abs(BASE_WEIGHTS.market - 0.117) < 1e-9);
  assert.ok(Math.abs(BASE_WEIGHTS.market - scoring.BASE_WEIGHT_POINTS.market / 100) < 1e-12);
});

test('bulletin analysis uses the shipped weights when no weights are passed', () => {
  const race = {
    no: 1, date: '2026-12-06', city: 'İstanbul', countryCode: 'TR', distance: 1400, surface: 'Kum',
    horses: [
      { number: 1, name: 'A', hp: 40, agf: 30, form: '1', weight: 56 },
      { number: 2, name: 'B', hp: 35, agf: 20, form: '3', weight: 56 }
    ]
  };
  const implicit = analyzeBulletinRace(race);
  const explicit = analyzeBulletinRace(race, [], { modelWeights: BASE_WEIGHTS });
  assert.deepEqual(implicit.map((horse) => horse.modelShare), explicit.map((horse) => horse.modelShare));
});

test('every difficulty class is reachable on the calibrated probability scale', () => {
  const easy = classifyRaceDifficulty([0.40, 0.20, 0.15, 0.10, 0.08, 0.07].map((share) => unit(share)));
  const hard = classifyRaceDifficulty([0.22, 0.19, 0.17, 0.15, 0.14, 0.13].map((share) => unit(share)));
  const trap = classifyRaceDifficulty([
    unit(0.6, { score: 100 }), unit(0.1, { score: 63 }), unit(0.1, { score: 61 }),
    unit(0.1, { score: 52 }), unit(0.1, { score: 52 })
  ]);
  const chaosShape = classifyRaceDifficulty(Array.from({ length: 8 }, (_, index) => unit(0.125, { number: index + 1 })));

  assert.equal(easy.key, 'easy');
  assert.equal(hard.key, 'hard');
  assert.equal(trap.key, 'trap');
  // v262: "kaos" artik siniflandirma anahtari degil; sekil olcutu (chaosShape) ve merkezi
  // bayrak (lib/chaos-legs.js) kullanilir.
  assert.equal(chaosShape.chaosShape, true);
  assert.equal(easy.topThreeShare > 0.7, true);
  assert.equal(chaosShape.topThreeShare < 0.5, true);
});

test('a dominant favourite in a big field is no longer classified as chaos', () => {
  const shares = [0.32, 0.17, 0.14, 0.11, 0.09, 0.07, 0.06, 0.04];
  const difficulty = classifyRaceDifficulty(shares.map((share, index) => unit(share, { number: index + 1 })));
  assert.notEqual(difficulty.key, 'chaos');
  assert.ok(difficulty.topThreeShare > 0.6);
});

test('thin independent evidence still marks a leg as chaos', () => {
  const difficulty = classifyRaceDifficulty([0.5, 0.3, 0.2].map((share) => unit(share, { independentCoverage: 10 })));
  assert.equal(difficulty.chaosShape, true);
  // Kaos bayrağı tek kaynaktan (lib/chaos-legs.js): piyasanın en dağınık iki ayağı.
  const chaos = require('./chaos-legs');
  const flags = chaos.chaosFlagsFor([
    { ranked: [{ agf: 80 }, { agf: 15 }, { agf: 5 }] },
    { ranked: [{ agf: 40 }, { agf: 35 }, { agf: 25 }] },
    { ranked: [{ agf: 60 }, { agf: 30 }, { agf: 10 }] }
  ]).flags;
  // En dagink iki ayak: 2. (0,75) ve 3. (0,90); 1. (0,95) degil.
  assert.deepEqual(flags, [false, true, true]);
});

test('a chaos leg is a target, not a hard floor, so a tight budget stays a real plan', () => {
  const chaosLeg = (index) => ({
    no: index + 1,
    ranked: Array.from({ length: 10 }, (_, horse) => ({ number: horse + 1, name: `At ${horse + 1}`, modelShare: 0.1 })),
    difficulty: { key: 'chaos', leaderShare: 0.1 },
    marketFavoriteIndex: 0,
    singleEligible: false
  });
  const picks = Array.from({ length: 6 }, (_, index) => chaosLeg(index));
  const plan = getFlexibleCouponPlan(picks, 300, 1.25);

  assert.equal(plan.error, undefined);
  assert.equal(plan.budgetCoverageLimited, false);
  assert.ok(plan.total <= 300);
  assert.ok(plan.counts.every((count) => count >= 2), `every leg needs two picks, got ${plan.counts}`);
  assert.ok(plan.counts.reduce((product, count) => product * count, 1) <= 240);
});

test('the hunter mode is not selected when its structural floor cannot fit the budget', () => {
  // v262: kaos havuz-göreli; en dağınık 2 ayak 3 seçim, diğerleri 2 seçim ister => 144 kolon.
  const picks = Array.from({ length: 6 }, (_, index) => ({
    no: index + 1,
    ranked: [
      { number: 1, agf: index < 2 ? 20 : 70 },
      { number: 2, agf: index < 2 ? 15 : 20 },
      { number: 3, agf: 10 }
    ],
    marketFavorite: { number: 1 },
    marketFavoriteIndex: 0,
    singleEligible: false
  }));
  const selected = selectCouponMode(picks, 60, 1.25);
  assert.equal(selected.mode, 'balanced');
  assert.equal(selected.metrics.structuralColumns, 144);
  assert.match(selected.reason, /en az 240 kolon/);
});

test('trap-aware allocation never drops a protected market contender below its floor', () => {
  const legs = [
    {
      ranked: Array.from({ length: 8 }, (_, index) => unit(0.13 - index * 0.01, { number: index + 1 })),
      difficulty: { key: 'trap' },
      singleEligible: false,
      marketFavoriteIndex: 0,
      marketContenderIndex: 4
    },
    {
      ranked: [unit(1, { number: 9 })],
      difficulty: { key: 'easy' },
      singleEligible: false,
      marketFavoriteIndex: 0,
      marketContenderIndex: 0
    }
  ];

  const plan = getFlexibleCouponPlan(legs, 4, 1);
  assert.equal(plan.error, undefined);
  assert.equal(plan.budgetCoverageLimited, true);

  assert.deepEqual(plan.counts, [4, 1]);
});

test('every coupon keeps the budget and the protected market favourite', () => {
  const shares = [0.19, 0.16, 0.14, 0.12, 0.11, 0.09, 0.08, 0.06, 0.05];
  const picks = Array.from({ length: 6 }, (_, index) => ({
    no: index + 1,
    ranked: shares.map((share, horse) => ({
      number: horse + 1,
      name: `At ${horse + 1}`,
      modelShare: share,
      independentCoverage: 60,
      members: [{ number: horse + 1, name: `At ${horse + 1}` }]
    })),
    difficulty: classifyRaceDifficulty(shares.map((share, horse) => unit(share, { number: horse + 1 }))),
    marketFavorite: { number: 1 },
    marketFavoriteIndex: 0,
    singleEligible: false
  }));
  for (const budget of [150, 300, 600, 1200]) {
    const plan = getFlexibleCouponPlan(picks, budget, 1.25);
    assert.equal(plan.error, undefined);
    assert.ok(plan.total <= budget + 1e-9, `${budget} TL plan spent ${plan.total}`);
    assert.ok(plan.counts.every((count, index) => count >= 1 && count <= picks[index].ranked.length));
    picks.forEach((pick, index) => { pick.count = plan.counts[index]; });
    const verification = verifyCouponPlan(picks, plan, budget, 1.25);
    assert.equal(verification.ok, true, verification.error);
  }
});

test('walk-forward comparisons report a common sample for market and model models', () => {
  const dates = Array.from({ length: 24 }, (_, index) => `2026-11-${String(index + 1).padStart(2, '0')}`);
  const races = [];
  for (const [dateIndex, date] of dates.entries()) {
    for (let raceIndex = 0; raceIndex < 4; raceIndex += 1) {
      const horses = Array.from({ length: 6 }, (_, horse) => ({
        number: horse + 1,
        name: `At ${horse + 1}`,
        agf: raceIndex === 0 ? null : 10 + horse,
        features: { rating: 40 + ((horse * 7 + raceIndex * 3) % 40), market: 30 + ((horse * 5 + dateIndex) % 50) }
      }));
      races.push({ date, no: raceIndex + 1, winner: (raceIndex % 6) + 1, horses });
    }
  }
  const result = evaluateWalkForward(races, {
    fitModel: () => ({ verified: true, updated: false, weights: { ...BASE_WEIGHTS }, holdoutStartDate: dates[2] })
  });

  assert.ok(result.races > 0);
  assert.ok(result.byModelComparable, 'comparable block must exist');
  const counts = Object.values(result.byModelComparable).map((metric) => metric.races);
  assert.equal(new Set(counts).size, 1, `all models must share one sample, got ${counts}`);
  assert.equal(counts[0], result.comparableRaces);
  assert.ok(result.byModel.fixed.races >= result.byModelComparable.fixed.races);
});

test('server holdout Brier uses the same probability model as live scoring', () => {
  const { evaluateHoldout } = require('./automatic-learning');
  const race = {
    date: '2026-11-20',
    winner: 2,
    horses: [
      { number: 1, name: 'A', features: { rating: 55, market: 40 }, marketScore: 40 },
      { number: 2, name: 'B', features: { rating: 70, market: 60 }, marketScore: 60 },
      { number: 3, name: 'C', features: { rating: 45, market: 30 }, marketScore: 30 }
    ]
  };
  const evaluation = evaluateHoldout([race], BASE_WEIGHTS, BASE_WEIGHTS, BASE_WEIGHTS);
  const probabilities = scoring.raceWinProbabilities(race.horses, BASE_WEIGHTS);
  const expected = probabilities.reduce((sum, probability, index) => sum + (probability - (race.horses[index].number === race.winner ? 1 : 0)) ** 2, 0);

  assert.ok(Math.abs(probabilities.reduce((sum, probability) => sum + probability, 0) - 1) < 1e-12);
  assert.ok(Math.abs(evaluation.learned.brier - expected) < 1e-12, `${evaluation.learned.brier} != ${expected}`);
});
