const test = require('node:test');
const assert = require('node:assert/strict');
const pipeline = require('./pipeline');
const { sameSelection } = require('./ekuri');

function unit(number, { agf, modelShare, signal = 'Sinyaller uyumlu', rating = 60, form = 60, confidence = 'Orta', score = 60, independentCoverage = 55, performanceScore = null, marketScore = null, pedigree = 55, trackFit = 55, distanceFit = 55 }) {
  return {
    number,
    name: `AT ${number}`,
    agf,
    odds: Math.round(100 / agf * 100) / 100,
    modelShare,
    confidence,
    score,
    independentCoverage,
    coverage: independentCoverage,
    signal,
    performanceScore,
    marketScore,
    couplingGroup: '',
    features: { rating, form, pedigree, trackFit, distanceFit }
  };
}

function race() {
  return { no: 1, date: '2026-12-07', city: 'İstanbul', distance: 1400, surface: 'Kum', type: 'Handikap' };
}

function fillerPick(no) {
  return { no, ranked: [{ number: no * 10 + 1, agf: 30, modelShare: 0.5 }, { number: no * 10 + 2, agf: 20, modelShare: 0.3 }], marketFavoriteIndex: 0, marketContenderIndex: 1, singleEligible: false };
}

function rankedUnits() {
  return [
    unit(1, { agf: 32, modelShare: 0.3, rating: 70, form: 70, confidence: 'Yüksek', score: 70, independentCoverage: 60 }),
    unit(2, { agf: 26, modelShare: 0.24, rating: 65, form: 65, score: 65 }),
    unit(3, { agf: 7, modelShare: 0.18, signal: 'Sürpriz adayı', rating: 82, form: 60, score: 66, independentCoverage: 60, performanceScore: 78, marketScore: 7, pedigree: 75, trackFit: 75, distanceFit: 75 }),
    unit(4, { agf: 15, modelShare: 0.12 }),
    unit(5, { agf: 12, modelShare: 0.09 }),
    unit(6, { agf: 8, modelShare: 0.07 })
  ];
}

test('the surprise-candidate index points into the union order the coupon uses', () => {
  const leg = pipeline.buildCouponLeg(race(), rankedUnits());
  assert.ok(leg.coverageCandidate, 'the fixture must produce a surprise candidate');
  assert.equal(leg.coverageCandidate.number, 3);
  assert.equal(leg.ranked[leg.coverageCandidateIndex].number, 3);
  assert.equal(leg.coverageCandidateIndex, leg.ranked.findIndex((entry) => sameSelection(entry, leg.coverageCandidate)));
});

test('the union order keeps the market favourite and contender protected', () => {
  const leg = pipeline.buildCouponLeg(race(), rankedUnits());
  assert.equal(leg.ranked[0].number, 1);
  assert.equal(leg.ranked[1].number, 2);
  assert.equal(leg.marketFavoriteIndex, 0);
  assert.equal(leg.marketContenderIndex, 1);
  assert.deepEqual(leg.marketContenderIndices, [1]);
});

test('a market contender blocks a one-horse leg even when the favourite is strong', () => {
  const [pick] = pipeline.legsToPicks([pipeline.buildCouponLeg(race(), rankedUnits())]);
  assert.equal(pick.singleEligible, false);
});

test('legsToPicks carries the union-based candidate index', () => {
  const leg = pipeline.buildCouponLeg(race(), rankedUnits());
  const [pick] = pipeline.legsToPicks([leg]);
  assert.equal(pick.coverageCandidateIndex, leg.coverageCandidateIndex);
  assert.equal(pick.ranked[pick.coverageCandidateIndex].number, 3);
  assert.equal(pick.singleEligible, false);
});

test('the coupon pipeline tolerates missing units instead of throwing', () => {
  const leg = pipeline.buildCouponLeg(race(), null);
  assert.deepEqual(leg.ranked, []);
  assert.deepEqual(pipeline.legsToPicks(null), []);
  assert.deepEqual(pipeline.legsToPicks([leg]).map((pick) => pick.ranked), [[]]);
});

// P0-2: `planCoupon` artık canlı planlayıcıya DELEGE eder (tek dağıtıcı). Eski breakMode /
// smallSix dalları canlı akıştan çıktı; kıyas satırı yalnız lib/six-leg-plan-backtest.js içinde.
test('pipeline.planCoupon delegates to the live protected planner (same counts, columns, total, picks)', () => {
  const protection = require('./coupon-protection');
  const build = () => [
    { no: 1, ranked: [{ number: 1, agf: 60, modelShare: 0.4 }, { number: 2, agf: 20, modelShare: 0.2 }, { number: 3, agf: 10, modelShare: 0.1 }], marketFavoriteIndex: 0, marketContenderIndex: 1, singleEligible: false },
    { no: 2, ranked: [{ number: 11, agf: 15, modelShare: 0.12 }, { number: 12, agf: 14, modelShare: 0.11 }, { number: 13, agf: 13, modelShare: 0.1 }, { number: 14, agf: 12, modelShare: 0.09 }], marketFavoriteIndex: 0, marketContenderIndex: 1, singleEligible: false },
    fillerPick(3), fillerPick(4), fillerPick(5), fillerPick(6)
  ];
  for (const budget of [64, 120, 300]) {
    const viaPipeline = pipeline.planCoupon(build(), budget, 1, 'auto', {});
    const direct = protection.planCoupon(build(), budget, 1, 'auto', {});
    assert.equal(viaPipeline.ok, true, viaPipeline.error);
    assert.deepEqual(viaPipeline.plan.counts, direct.plan.counts, `counts must match at ${budget} TL`);
    assert.equal(viaPipeline.plan.columns, direct.plan.columns);
    assert.equal(viaPipeline.plan.total, direct.plan.total);
    assert.equal(viaPipeline.selectedMode, direct.selectedMode);
    assert.equal(viaPipeline.selectedMode, 'guarded', 'the live path is the protected planner');
    assert.equal(viaPipeline.plan.breakMode, true);
    assert.equal(viaPipeline.verification.ok, true, viaPipeline.verification.error);
    // KURAL A: kolon çarpımı sayaçlarla tutarlı, hiçbir ayak tek ata indirilmedi (banko şartı yok).
    assert.equal(viaPipeline.plan.counts.reduce((total, count) => total * count, 1), viaPipeline.plan.columns);
    viaPipeline.plan.counts.forEach((count, index) => {
      if (count === 1) assert.equal(build()[index].ranked.length, 1, `${index + 1}. ayak banko şartı yokken tek seçim aldı`);
    });
  }
});

test('planCoupon ignores the retired breakMode/smallSix options instead of switching planners', () => {
  const build = () => [
    { no: 1, ranked: [{ number: 1, agf: 60, modelShare: 0.4 }, { number: 2, agf: 20, modelShare: 0.2 }, { number: 3, agf: 10, modelShare: 0.1 }], marketFavoriteIndex: 0, marketContenderIndex: 1, singleEligible: false },
    { no: 2, ranked: [{ number: 11, agf: 15, modelShare: 0.12 }, { number: 12, agf: 14, modelShare: 0.11 }, { number: 13, agf: 13, modelShare: 0.1 }, { number: 14, agf: 12, modelShare: 0.09 }], marketFavoriteIndex: 0, marketContenderIndex: 1, singleEligible: false },
    fillerPick(3), fillerPick(4), fillerPick(5), fillerPick(6)
  ];
  const plain = pipeline.planCoupon(build(), 120, 1, 'auto', {});
  const withLegacy = pipeline.planCoupon(build(), 120, 1, 'auto', { breakMode: true, smallSix: 'form+surprise' });
  assert.deepEqual(withLegacy.plan.counts, plain.plan.counts);
  assert.equal(withLegacy.selectedMode, 'guarded');
});

test('planCoupon never reorders the picks (model order is the coupon order)', () => {
  const picks = [
    { no: 1, ranked: [{ number: 2, agf: 20, modelShare: 0.2 }, { number: 1, agf: 60, modelShare: 0.4 }, { number: 3, agf: 10, modelShare: 0.1 }], marketFavoriteIndex: 1, marketContenderIndex: 0, singleEligible: false },
    { no: 2, ranked: [{ number: 11, agf: 15, modelShare: 0.12 }, { number: 12, agf: 14, modelShare: 0.11 }, { number: 13, agf: 13, modelShare: 0.1 }, { number: 14, agf: 12, modelShare: 0.09 }], marketFavoriteIndex: 0, marketContenderIndex: 1, singleEligible: false },
    fillerPick(3), fillerPick(4), fillerPick(5), fillerPick(6)
  ];
  const planned = pipeline.planCoupon(picks, 64, 1, 'auto', {});
  assert.equal(planned.ok, true, planned.error);
  assert.equal(picks[0].ranked[0].number, 2, 'model #1 must stay first');
  assert.equal(picks[0].ranked[1].number, 1);
  assert.equal(planned.verification.ok, true);
});

test('the orchestrator isolates a failing scoring stage and reports it', () => {
  const races = Array.from({ length: 6 }, (_, index) => ({
    no: index + 1,
    date: '2026-12-07',
    city: 'İstanbul',
    distance: 1400,
    surface: 'Kum',
    type: 'Handikap',
    horses: [
      { number: 1, name: `A${index + 1}`, agf: 30, modelShare: 0.4, score: 70, features: { rating: 70, form: 70 } },
      { number: 2, name: `B${index + 1}`, agf: 20, modelShare: 0.3, score: 60, features: { rating: 60, form: 60 } }
    ]
  }));
  let calls = 0;
  const result = pipeline.runAnalysisPipeline('', {
    races,
    budget: 300,
    unit: 1.25,
    scoreFn: (race) => {
      calls += 1;
      if (race.no === 3) throw new Error('kasıtlı skor hatası');
      return race.horses.map((horse) => ({ ...horse, independentCoverage: 55, confidence: 'Orta', signal: 'Sinyaller uyumlu' }));
    }
  });
  assert.equal(calls, 6, 'every race is still attempted');
  assert.equal(result.rankings.length, 6, 'rankings stay aligned with the race list');
  assert.equal(result.rankings[2].length, 2);
  assert.ok(result.rankings[2].every((horse) => horse.score === 50), 'the failed race gets a neutral fallback ranking');
  assert.equal(result.legs.length, 5, 'the other five races still build coupon legs');
  assert.ok(result.stageErrors.some((entry) => entry.stage === 'score' && entry.race === 3));
});

test('the orchestrator reports a failing coupon stage instead of throwing', () => {
  const result = pipeline.runAnalysisPipeline('', {
    races: [{ no: 1, date: '2026-12-07', city: 'İstanbul', distance: 1400, surface: 'Kum', type: 'Handikap', horses: [{ number: 1, name: 'A', agf: 30 }, { number: 2, name: 'B', agf: 20 }] }],
    budget: 300,
    unit: 1.25,
    scoreFn: (race) => race.horses.map((horse) => ({ ...horse, modelShare: 0.5, score: 60, features: { rating: 60 } }))
  });
  assert.equal(result.ok, false);
  assert.ok(result.error, 'the plan failure is returned as an error string');
  assert.equal(result.stageErrors.length, 0, 'a planner error is not a stage exception');
});

test('the pipeline reads context signals from the horses when the caller does not pass them explicitly', () => {
  // analyzeBulletinRace at üzerindeki bağlam alanlarını bilinçli olarak yok sayar; dönüşümü
  // pipeline yapar. Bu olmadan aynı kart üretimdekinden daha az özellikle puanlanıyordu.
  const races = [{
    no: 1,
    distance: 1400,
    surface: 'Kum',
    horses: [
      { number: 1, name: 'A', hp: 70, agf: 20, odds: 4, weight: 57, venueFit: 80, distanceFit: 80, classHistoryScore: 80, jockeyFit: 80 },
      { number: 2, name: 'B', hp: 70, agf: 20, odds: 4, weight: 57, venueFit: 40, distanceFit: 40, classHistoryScore: 40, jockeyFit: 40 }
    ]
  }];
  const run = pipeline.runAnalysisPipeline('', { races, budget: 0, unit: 1.25 });
  const scores = run.rankings[0].map((horse) => horse.score);
  assert.ok(scores[0] > scores[1], 'yüksek bağlam puanlı at önde olmalı');
  const first = run.rankings[0].find((horse) => horse.number === 1);
  assert.equal(first.features.venueFit, 80);
  assert.equal(first.features.distanceFit, 80);
  assert.equal(first.features.classHistory, 80);
  assert.equal(first.features.jockeyFit, 80);

  const explicit = pipeline.runAnalysisPipeline('', {
    races,
    budget: 0,
    unit: 1.25,
    historicalSignals: { 1: [{ venueFit: 10, distanceFit: 10 }, { venueFit: 90, distanceFit: 90 }] }
  });
  const explicitFirst = explicit.rankings[0].find((horse) => horse.number === 1);
  assert.equal(explicitFirst.features.venueFit, 10, 'açık sinyal at alanını ezer');
  assert.ok(explicit.rankings[0][0].number === 2, 'ters bağlamda ikinci at öne geçmeli');
});

test('every context signal that reaches the pipeline also reaches the scored features', () => {
  // v250'de bulunan hata sınıfı: puanlama yoluna bağlam verilmiş gibi görünürken
  // özellikler sessizce boş kalıyordu (22 yerine 4 özellik). Bu test, verilen her
  // bağlam sinyalinin skorlanmış özellikte karşılığı olduğunu doğrular.
  const fs = require('node:fs');
  const path = require('node:path');
  const parser = require('../parser');
  const root = path.join(__dirname, '..');
  const fixture = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
  const context = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.context.json'), 'utf8'));
  const detailed = parser.parseRacesDetailed(fixture);
  const run = pipeline.runAnalysisPipeline(fixture, { budget: 0, unit: 1.25, historicalSignals: context });
  const mapping = {
    pedigreeFit: 'pedigree', dosageDistanceFit: 'dosageDistanceFit', classHistoryScore: 'classHistory',
    groupFit: 'groupFit', rivalFit: 'rivalFit', venueFit: 'venueFit', weatherFit: 'weatherFit',
    trackFit: 'trackFit', jockeyFit: 'jockeyFit', jockeyPairFit: 'jockeyPairFit',
    distanceFit: 'distanceFit', weightFit: 'weightFit',
    tackFit: 'tackFit', timePace: 'timeFit', daysSinceLastRace: 'restFit'
  };
  let checked = 0;
  detailed.races.forEach((race, index) => {
    const signals = context[race.no] || [];
    const ranked = run.rankings[index] || [];
    race.horses.forEach((horse, horseIndex) => {
      const horseNo = horse.number ?? horse.no ?? horse.horseNumber;
      const scored = ranked.find((item) => item.number === horseNo);
      assert.ok(scored, `${race.no}. koşu #${horseNo} sıralamada bulunmalı`);
      for (const [signalKey, featureKey] of Object.entries(mapping)) {
        const value = signals[horseIndex]?.[signalKey];
        if (value === null || value === undefined || !Number.isFinite(Number(value))) continue;
        checked += 1;
        assert.ok(Number.isFinite(scored.features[featureKey]), `${race.no}. koşu #${horseNo}: ${featureKey} bağlamda varken boş kaldı`);
      }
    });
  });
  assert.ok(checked > 100, `yeterli bağlam sinyali sınanmalı (sınanan: ${checked})`);
});
