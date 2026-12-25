const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeRace, analyzeBulletinRace, sortByMarketRank, leaderConfidence, restFitScore } = require('./scoring');

test('bulletin rankings include every active runner in descending model probability', () => {
  const ranked = analyzeBulletinRace({
    distance: 1400,
    surface: 'Kum',
    horses: [
      { number: 8, name: 'AT SEKİZ', handicapPoints: 35, form: '888888', agf: 4 },
      { number: 2, name: 'AT İKİ', handicapPoints: 80, form: '111111', agf: 36 },
      { number: 5, name: 'AT BEŞ', handicapPoints: 62, form: '223322', agf: 18 }
    ]
  });

  assert.equal(ranked.length, 3);
  assert.deepEqual([...ranked].sort((a, b) => b.modelShare - a.modelShare), ranked);
  assert.deepEqual(ranked.map((horse) => horse.number).sort((a, b) => a - b), [2, 5, 8]);
  assert.ok(ranked.every((horse) => Number.isFinite(horse.score) && Number.isFinite(horse.modelShare)));
});

test('race context discovers venue-specific distance and surface combinations with safe fallbacks', () => {
  const { raceContextKeys } = require('./scoring');
  const race = { city: 'İstanbul', surface: 'Kum', type: 'HANDİKAP', distance: 1200 };

  assert.deepEqual(raceContextKeys(race), ['TR|İSTANBUL|Kum|HANDİKAP|kisa', 'TR|İSTANBUL|Kum|HANDİKAP', 'TR|Kum|HANDİKAP|kisa', 'TR|Kum|HANDİKAP', 'Kum|HANDİKAP|kisa', 'Kum|HANDİKAP']);
  assert.deepEqual(raceContextKeys({ ...race, distance: 1600 }), ['TR|İSTANBUL|Kum|HANDİKAP|orta', 'TR|İSTANBUL|Kum|HANDİKAP', 'TR|Kum|HANDİKAP|orta', 'TR|Kum|HANDİKAP', 'Kum|HANDİKAP|orta', 'Kum|HANDİKAP']);
  assert.deepEqual(raceContextKeys({ ...race, distance: 2000 }), ['TR|İSTANBUL|Kum|HANDİKAP|uzun', 'TR|İSTANBUL|Kum|HANDİKAP', 'TR|Kum|HANDİKAP|uzun', 'TR|Kum|HANDİKAP', 'Kum|HANDİKAP|uzun', 'Kum|HANDİKAP']);
  assert.deepEqual(raceContextKeys({ ...race, city: '', distance: 1200 }), ['Kum|HANDİKAP|kisa', 'Kum|HANDİKAP']);
});

test('race context uses country and course configuration when those fields are available', () => {
  const { raceContextKeys } = require('./scoring');
  const keys = raceContextKeys({ country: 'Hong Kong', countryCode: 'HK', city: 'Sha Tin', venueConfig: 'B+2', surface: 'Turf', type: 'HANDICAP', distance: 1600 });

  assert.equal(keys[0], 'HK|SHA TİN|B+2|Turf|HANDICAP|orta');
  assert.ok(keys.includes('HK|SHA TİN|Turf|HANDICAP|orta'));
  assert.ok(keys.includes('HK|Turf|HANDICAP|orta'));
  assert.ok(keys.includes('Turf|HANDICAP|orta'));
});

test('the model prefers an exact distance context over a broader one', () => {
  const race = {
    distance: 1200,
    surface: 'Kum',
    type: 'HANDİKAP',
    horses: [
      { number: 1, hp: 95, agf: 20, odds: 4, last6: '888888' },
      { number: 2, hp: 45, agf: 15, odds: 5, last6: '111111' }
    ]
  };
  const broadOnly = analyzeRace(race, {
    contextWeights: { 'Kum|HANDİKAP': { rating: 0.8, form: 0.05, market: 0.1, pedigree: 0.05 } },
  });
  const exactAndBroad = analyzeRace(race, {
    contextWeights: {
      'Kum|HANDİKAP': { rating: 0.8, form: 0.05, market: 0.1, pedigree: 0.05 },
      'Kum|HANDİKAP|kisa': { rating: 0.05, form: 0.8, market: 0.1, pedigree: 0.05 }
    },
  });

  assert.equal(broadOnly[0].number, 1);
  assert.equal(exactAndBroad[0].number, 2);
});

test('the single model ranks by the active weighted signals', () => {
  const race = {
    distance: 1400,
    surface: 'Kum',
    type: 'HANDIKAP',
    horses: [
      { number: 1, hp: 90, agf: 40, odds: 2, last6: '111111', sire: 'TOROK', damSire: 'LUXOR' },
      { number: 2, hp: 30, agf: 5, odds: 12, last6: '888888', sire: 'MENDIP', damSire: 'KAIZBERT' }
    ]
  };

  const ranked = analyzeRace(race, { profileScore: () => 80 });

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].number, 1);
  assert.ok(ranked[0].score > ranked[1].score);
  assert.ok(Math.abs(ranked.reduce((sum, horse) => sum + horse.modelShare, 0) - 1) < 1e-12);
});

test('bulletin analysis ignores archive, profile, learned, and manually supplied signals', () => {
  const bulletin = {
    no: 1,
    distance: 1400,
    surface: 'Kum',
    horses: [
      { number: 1, name: 'A', hp: 80, form: '123456', agf: 20, odds: 4, sire: 'TOROK' },
      { number: 2, name: 'B', hp: 60, form: '654321', agf: 12, odds: 7, sire: 'LUXOR' }
    ]
  };
  const enriched = {
    ...bulletin,
    city: 'Başka veri',
    contextWeights: { 'Kum|DİĞER|orta': { rating: 0, form: 1, market: 0 } },
    horses: bulletin.horses.map((horse) => ({
      ...horse,
      pedigreeFit: 100,
      classHistoryScore: 100,
      groupFit: 100,
      rivalFit: 100,
      venueFit: 100,
      analystFit: 100,
      externalSignals: { banko: [horse.number] }
    }))
  };
  const cleanRanks = analyzeBulletinRace(bulletin);
  const enrichedRanks = analyzeBulletinRace(enriched);

  assert.deepEqual(enrichedRanks.map(({ number, score }) => [number, score]), cleanRanks.map(({ number, score }) => [number, score]));
  assert.ok(enrichedRanks.every(({ features }) => features.pedigree === null && features.classHistory === null && features.groupFit === null && features.rivalFit === null && features.analystFit === null));
});

test('bulletin analysis uses supplied validated global and context weights', () => {
  const race = {
    distance: 1200,
    surface: 'Kum',
    type: 'HANDİKAP',
    horses: [
      { number: 1, hp: 95, agf: 20, odds: 4, last6: '888888' },
      { number: 2, hp: 45, agf: 15, odds: 5, last6: '111111' }
    ]
  };
  const modelWeights = { ...require('./scoring').BASE_WEIGHTS };
  const fixed = analyzeBulletinRace(race);
  const learned = analyzeBulletinRace(race, [], {
    modelWeights,
    contextWeights: { 'Kum|HANDİKAP|kisa': { ...modelWeights, rating: 0.05, form: 0.8 } }
  });

  assert.equal(fixed[0].number, 1);
  assert.equal(learned[0].number, 2);
});

test('incomplete signals report low confidence while ranking from the available score', () => {
  const race = {
    distance: 1400,
    surface: 'Kum',
    type: 'HANDIKAP',
    horses: [
      { number: 2, hp: 32 },
      { number: 4, hp: 29, agf: 42, odds: 2, last6: '121213' },
      { number: 3, hp: 27, agf: 18, odds: 5, last6: '123214', classHistoryScore: 75 }
    ]
  };
  const ranked = analyzeRace(race);
  const sparseRunner = ranked.find((horse) => horse.number === 2);

  assert.equal(sparseRunner.signal, 'Veri yetersiz');
  assert.equal(sparseRunner.confidence, 'Düşük');
  // v346.1: puan 50'ye ÇEKİLMEZ; az verili at kapsam oranında SAHA ORTALAMASINA çekilir
  // (50 sabitine değil). Küçük sahada (n<4) öncül kullanılmaz, puan orantılı ortalamadır.
  assert.ok(sparseRunner.score <= sparseRunner.rawScore);
  assert.ok(sparseRunner.coverage < 100);
  assert.ok(Number.isFinite(sparseRunner.score));
  assert.notEqual(ranked[0].number, 2);
  assert.ok(Math.abs(ranked.reduce((sum, horse) => sum + horse.modelShare, 0) - 1) < 1e-12);
});

test('independent evidence coverage includes venue, weather, jockey, distance, rest, and analyst signals', () => {
  const race = {
    distance: 1400,
    horses: [
      { number: 1, hp: 80, venueFit: 75, weatherFit: 70, trackFit: 85, jockeyFit: 90, distanceFit: 80, daysSinceLastRace: 28, analystFit: 72 },
      { number: 2, hp: 50, form: '123456', agf: 20, odds: 4 }
    ]
  };
  const runner = analyzeRace(race).find((horse) => horse.number === 1);

  assert.ok(runner.independentCoverage > 35);
  assert.equal(runner.missingSignals.includes('Jokey'), false);
  assert.equal(runner.missingSignals.includes('Hava'), false);
  assert.equal(runner.marketConflict, false);
});

test('strong disagreement between AGF and odds reduces market influence and trust', () => {
  const race = {
    distance: 1400,
    horses: [
      { number: 1, hp: 80, last6: '222222', agf: 50, odds: 10 },
      { number: 2, hp: 80, last6: '222222', agf: 20, odds: 1.5 }
    ]
  };
  const ranked = analyzeRace(race);
  const agfLeader = ranked.find((horse) => horse.number === 1);
  const oddsLeader = ranked.find((horse) => horse.number === 2);

  assert.ok(agfLeader.marketAgreement < 40);
  assert.equal(agfLeader.confidence, 'Düşük');
  // v346.1: çelişki piyasa AĞIRLIĞINI düşürür (rawScore'u değiştirir); puan ayrıca 50'ye çekilmez.
  assert.ok(agfLeader.score <= agfLeader.rawScore);
  assert.ok(oddsLeader.marketAgreement < 50);
});

test('bulletin-only analysis ignores archive, learned, and unlisted signals', () => {
  const { analyzeBulletinRace } = require('./scoring');
  const race = {
    distance: 1400,
    surface: 'Kum',
    horses: [
      { no: 1, name: 'At A', handicapPoints: 80, form: '111', agf: 30, odds: 3, weight: 58, daysSinceLastRace: 28 },
      { no: 2, name: 'At B', handicapPoints: 40, form: '888', agf: 10, odds: 12, weight: 60, daysSinceLastRace: 90 }
    ]
  };
  const original = analyzeBulletinRace(race);
  const withExternalSignals = analyzeBulletinRace({
    ...race,
    date: '2099-12-31',
    city: 'External venue',
    horses: race.horses.map((horse) => ({
      ...horse,
      pedigreeFit: 100,
      classHistoryScore: 100,
      venueFit: 100,
      weatherFit: 100,
      jockeyPairFit: 100,
      marketMovementFit: 100
    }))
  });

  assert.deepEqual(withExternalSignals, original);
  assert.ok(original.every((horse) => horse.features.pedigree === null));
  assert.ok(original.every((horse) => horse.features.classHistory === null));
});

test('bulletin analysis accepts only separately supplied historical evidence and scores it', () => {
  const race = {
    distance: 1400,
    horses: [
      { no: 1, name: 'At A', handicapPoints: 50, form: '333', agf: 10, odds: 8 },
      { no: 2, name: 'At B', handicapPoints: 50, form: '333', agf: 10, odds: 8 }
    ]
  };
  const ranked = analyzeBulletinRace(race, [
    { jockeyFit: 95, jockeyPairFit: 90, trackFit: 85, distanceFit: 88, weightFit: 80, rivalFit: 92, classHistoryScore: 75 },
    {}
  ]);
  const first = ranked.find((horse) => horse.number === 1);
  const second = ranked.find((horse) => horse.number === 2);

  assert.equal(first.features.jockeyFit, 95);
  assert.equal(first.features.jockeyPairFit, 90);
  assert.equal(first.features.trackFit, 85);
  assert.equal(first.features.distanceFit, 88);
  assert.equal(first.features.weightFit, 80);
  assert.equal(first.features.rivalFit, 92);
  assert.equal(first.features.classHistory, 75);
  // v346.1: sağlanan kanıt skoru DEĞİŞTİRİR (ağırlıklı ortalamada pay sahibi) ve güveni
  // yükseltir; "her zaman yukarı çeker" iddiası eski kapsam-çekmesine aitti, artık geçerli
  // değil. Kanıtın puana girdiği iki yönlü olarak kanıtlanır.
  assert.notEqual(first.score, second.score);
  assert.ok(first.coverage > second.coverage);
  assert.ok(first.independentCoverage > second.independentCoverage);
  assert.equal(second.features.jockeyFit, null);
});

test('bulletin analysis can use a verified static sire-profile callback from parsed pedigree fields', () => {
  const race = {
    distance: 1400,
    surface: 'Kum',
    horses: [
      { no: 1, name: 'At A', sire: 'TOROK', dam: 'ANNE A', damSire: 'LUXOR', handicapPoints: 60, form: '111', agf: 20, odds: 3, weight: 56 },
      { no: 2, name: 'At B', sire: 'MENDIP', dam: 'ANNE B', damSire: 'POWER', handicapPoints: 60, form: '111', agf: 20, odds: 3, weight: 56 }
    ]
  };
  const ranked = analyzeBulletinRace(race, [], {
    sireProfileScore: (horse, context) => horse.sire === 'TOROK' && context.surface === 'Kum' ? 90 : 10
  });

  assert.equal(ranked[0].number, 1);
  assert.equal(ranked[0].features.pedigree, 90);
  assert.equal(ranked[0].pedigreeSource, 'Aygır veri tabanı');
});

test('bulletin-only analysis uses the listed weights without importing archive signals', () => {
  const ranked = analyzeBulletinRace({
    distance: 1400,
    horses: [
      { no: 1, name: 'At A', handicapPoints: 50, weight: 56 },
      { no: 2, name: 'At B', handicapPoints: 50, weight: 62 }
    ]
  });
  const lighter = ranked.find((horse) => horse.number === 1);
  const heavier = ranked.find((horse) => horse.number === 2);

  assert.equal(lighter.features.weightFit, 65);
  assert.equal(heavier.features.weightFit, 50);
  assert.ok(lighter.score > heavier.score);
  assert.equal(lighter.features.pedigree, null);
  assert.equal(lighter.features.jockeyFit, null);
});

test('known names do not receive a static pedigree estimate without sourced evidence', () => {
  const race = { distance: 1400, horses: [{ number: 1, sire: 'TOROK', hp: 80 }, { number: 2, sire: 'TOROK', hp: 40 }] };
  const ranked = analyzeRace(race);
  assert.ok(ranked.every((horse) => horse.features.pedigree === null));
  assert.ok(ranked.every((horse) => horse.pedigreeSource === 'Veri yok'));
});

test('unknown race distance does not fabricate pedigree fit from a speed/stamina profile', () => {
  const race = { distance: null, horses: [{ number: 1, sire: 'TOROK', hp: 80 }, { number: 2, sire: 'TOROK', hp: 40 }] };
  const ranked = analyzeRace(race);
  assert.ok(ranked.every((horse) => horse.features.pedigree === null));
});

test('zero in the recent form history means no start and is not scored as tenth', () => {
  const modelWeights = Object.fromEntries(Object.keys(require('./scoring').BASE_WEIGHTS).map((name) => [name, name === 'form' ? 1 : 0]));
  const ranked = analyzeRace({
    horses: [
      { number: 1, last6: '000000' },
      { number: 2, last6: '111111' }
    ]
  }, { modelWeights });

  assert.equal(ranked[0].number, 2);
  assert.equal(ranked.find((horse) => horse.number === 1).features.form, null);
  // v346: ağırlıklı form + küçük örneklem düzeltmesi (n/(n+2)). Altı galibiyet nötr 50'den
  // yukarı çekilir ama artık 100'e yaklaşmaz (6/(6+2) = 0,75 güven).
  assert.equal(ranked.find((horse) => horse.number === 2).features.form, 87.5);
});

test('a zero inside otherwise numeric form is ignored, not averaged as tenth', () => {
  // v346: "655008" → bitirişler [6,5,5,8]; EN SON koşu sağdaki 8'dir. Ağırlıklı ortalama
  // (en son 1.0 → 0.55) ve n/(n+2) örneklem düzeltmesi uygulanır; 0 hiç sayılmaz.
  const ranked = analyzeRace({ horses: [{ number: 1, last6: '655008' }, { number: 2, last6: '555555' }] });
  const value = ranked.find((horse) => horse.number === 1).features.form;
  assert.ok(Math.abs(value - 45.2) < 0.2, `beklenen ~45.2, gelen ${value}`);
  assert.ok(value > 0, 'sıfır hanesi onuncu sıra gibi ortalamayı dibe çekmemeli');
});

test('form direction: the rightmost digit is the most recent race (improving beats declining)', () => {
  const modelWeights = Object.fromEntries(Object.keys(require('./scoring').BASE_WEIGHTS).map((name) => [name, name === 'form' ? 1 : 0]));
  const ranked = analyzeRace({
    horses: [
      { number: 1, last6: '987321' }, // en son 2,1 → formu İYİLEŞİYOR
      { number: 2, last6: '123789' }  // en son 8,9 → formu KÖTÜLEŞİYOR
    ]
  }, { modelWeights });
  assert.equal(ranked[0].number, 1);
  assert.ok(ranked[0].features.form > ranked[1].features.form);
});

test('historical race-time performance influences ranking when available', () => {
  const race = {
    distance: 1400,
    surface: 'Kum',
    type: 'HANDİKAP',
    horses: [
      { number: 1, timePace: 90 },
      { number: 2, timePace: 96 }
    ]
  };
  const modelWeights = Object.fromEntries(Object.keys(require('./scoring').BASE_WEIGHTS).map((name) => [name, name === 'timeFit' ? 1 : 0]));
  const ranked = analyzeRace(race, { modelWeights });

  assert.equal(ranked[0].number, 1);
  assert.ok(ranked[0].features.timeFit > ranked[1].features.timeFit);
  assert.equal(analyzeRace({ ...race, horses: [{ number: 1, timePace: 60 }, { number: 2 }] }).find((horse) => horse.number === 1).features.timeFit, null);
});

test('venue, weather, and track history signals influence scores when matched data exists', () => {
  const race = {
    distance: 1400, surface: 'Kum', type: 'HANDIKAP',
    horses: [
      { number: 1, rating: 50, venueFit: 90, weatherFit: 90, trackFit: 90 },
      { number: 2, rating: 50, venueFit: 10, weatherFit: 10, trackFit: 10 }
    ]
  };
  for (const key of ['venueFit', 'weatherFit', 'trackFit']) {
    const weights = Object.fromEntries(Object.keys(require('./scoring').BASE_WEIGHTS).map((name) => [name, name === key ? 1 : 0]));
    assert.equal(analyzeRace(race, { modelWeights: weights })[0].number, 1, `${key} should affect the rank`);
  }
});

test('bulletin KGS fills the rest signal when archive history is unavailable', () => {
  const race = {
    distance: 1400,
    horses: [
      { number: 1, daysSinceLastRace: 28 },
      { number: 2, daysSinceLastRace: 90, s20: 18 },
      { number: 3 },
      { number: 4, daysSinceLastRace: 90, s20: 10 },
      { number: 5, daysSinceLastRace: 90 }
    ]
  };
  const ranked = analyzeRace(race);
  const rested = ranked.find((horse) => horse.number === 1);
  const readyReturn = ranked.find((horse) => horse.number === 2);
  const unknown = ranked.find((horse) => horse.number === 3);
  const unprepared = ranked.find((horse) => horse.number === 4);
  const unknownS20 = ranked.find((horse) => horse.number === 5);

  // 28 gün 50 (nötr); 90 gün + s20 18 = hazır dönüş; 90 gün + ölçülmüş s20 10 = hazırlıksız.
  assert.equal(rested.features.restFit, 50);
  assert.equal(readyReturn.features.restFit, 65);
  assert.ok(readyReturn.features.restFit > rested.features.restFit, 'hazır uzun ara kısa aradan düşük puan almamalı');
  assert.equal(unprepared.features.restFit, 35);
  assert.ok(unprepared.features.restFit < rested.features.restFit, 'hazırlıksız uzun ara ceza almalı');
  // v292: s20 bilinmiyorsa ceza yok — eksik veri ceza değildir.
  assert.equal(unknownS20.features.restFit, 50, 's20 yoksa nötr 50');
  assert.equal(unknown.features.restFit, null);
});

test('legacy newspaper analyst values and weights do not affect rankings', () => {
  const race = {
    distance: 1400,
    horses: [{ number: 1, hp: 80, analystFit: 50 }, { number: 2, hp: 80, analystFit: 92 }]
  };
  const baseline = analyzeRace(race);
  const withLegacyWeights = analyzeRace(race, { modelWeights: { analystFit: 100 } });

  assert.equal(Object.hasOwn(baseline[0].features, 'analystFit'), false);
  assert.deepEqual(withLegacyWeights.map((horse) => horse.number), baseline.map((horse) => horse.number));
});

test('learned class-history evidence influences the ranking without replacing other features', () => {
  const race = {
    distance: 1400,
    surface: 'Kum',
    type: 'HANDİKAP',
    horses: [
      { number: 1, hp: 90, agf: 20, odds: 4, last6: '222222', classHistoryScore: 20 },
      { number: 2, hp: 90, agf: 20, odds: 4, last6: '222222', classHistoryScore: 95 }
    ]
  };

  const ranked = analyzeRace(race);

  assert.equal(ranked[0].number, 2);
  assert.equal(ranked[0].features.classHistory, 95);
  assert.ok(ranked[0].score > ranked[1].score);
});

test('learned group strength influences ranking when prior-group evidence exists', () => {
  const race = {
    distance: 1400,
    surface: 'Kum',
    type: 'HANDİKAP',
    horses: [
      { number: 1, groupFit: 25 },
      { number: 2, groupFit: 90 }
    ]
  };
  const modelWeights = Object.fromEntries(Object.keys(require('./scoring').BASE_WEIGHTS).map((name) => [name, name === 'groupFit' ? 1 : 0]));
  const ranked = analyzeRace(race, { modelWeights });

  assert.equal(ranked[0].number, 2);
  assert.equal(ranked[0].features.groupFit, 90);
});

test('head-to-head evidence affects ranking when past meetings are available', () => {
  const race = {
    distance: 1400,
    surface: 'Kum',
    horses: [
      { number: 1, rivalFit: 95 },
      { number: 2, rivalFit: 5 }
    ]
  };
  const modelWeights = Object.fromEntries(Object.keys(require('./scoring').BASE_WEIGHTS).map((name) => [name, name === 'rivalFit' ? 1 : 0]));
  const ranked = analyzeRace(race, { modelWeights });

  assert.equal(ranked[0].number, 1);
  assert.equal(ranked[0].features.rivalFit, 95);
});

test('the verified sire database can contribute pedigree without changing other score features', () => {
  const race = {
    distance: 1400,
    surface: 'Kum',
    horses: [{ number: 1, sire: 'TOROK', hp: 80 }]
  };
  const ranked = analyzeRace(race, { sireProfileScore: () => 72 });

  assert.equal(ranked[0].features.pedigree, 72);
  assert.equal(ranked[0].pedigreeSource, 'Aygır veri tabanı');
  assert.equal(ranked[0].features.rating, 100);
});

test('learned pedigree evidence takes precedence over the static sire profile', () => {
  const race = {
    distance: 1400,
    surface: 'Kum',
    type: 'HANDİKAP',
    horses: [
      { number: 1, sire: 'TOROK', pedigreeFit: 20 },
      { number: 2, sire: 'TOROK', pedigreeFit: 95 }
    ]
  };
  const modelWeights = Object.fromEntries(Object.keys(require('./scoring').BASE_WEIGHTS).map((name) => [name, name === 'pedigree' ? 1 : 0]));
  const ranked = analyzeRace(race, { modelWeights, profileScore: () => 99, sireProfileScore: () => 99 });

  assert.equal(ranked[0].number, 2);
  assert.equal(ranked[0].features.pedigree, 95);
  assert.equal(ranked[0].pedigreeSource, 'Arşiv soy hattı');
});

test('missing horse numbers do not collapse distinct runners in the main ranking', () => {
  const race = {
    distance: 1400,
    surface: 'Kum',
    type: 'HANDIKAP',
    horses: [
      { name: 'SANÇARLI BEY', hp: 90, agf: 40, odds: 2, last6: '111111', weight: 60 },
      { name: 'FIRTINA BİÇEN', hp: 30, agf: 5, odds: 12, last6: '888888', weight: 54 }
    ]
  };

  const ranked = analyzeRace(race);

  assert.equal(ranked.length, 2);
  assert.ok(ranked.every((horse) => horse.number === null));
  assert.deepEqual(new Set(ranked.map((horse) => horse.name)), new Set(['SANÇARLI BEY', 'FIRTINA BİÇEN']));
});

test('rank stability is capped by available evidence coverage', () => {
  const ranked = analyzeRace({ horses: [{ number: 1 }, { number: 2 }] });

  assert.ok(ranked.every((horse) => horse.reasoning.rankStability === 0));
});

test('analysis explains positive evidence, counter-signals, and missing-data risks', () => {
  const ranked = analyzeRace({
    horses: [
      { number: 1, hp: 90, last6: '111111', agf: 40, odds: 2 },
      { number: 2, hp: 30, last6: '888888' }
    ]
  });
  const leader = ranked[0];

  assert.ok(leader.reasoning.positiveDrivers.length > 0);
  assert.ok(Array.isArray(leader.reasoning.counterSignals));
  assert.ok(Number.isFinite(leader.reasoning.rankStability));
  assert.ok(leader.reasoning.baseRank >= 1);
  assert.ok(leader.reasoning.withoutMarketRank >= 1);
  assert.ok(leader.reasoning.riskFlags.some((flag) => flag.includes('Eksik sinyaller')));
});

test('market-heavy saved weights cannot let AGF override HP and form', () => {
  const { BASE_WEIGHTS } = require('./scoring');
  const ranked = analyzeRace({
    horses: [
      { number: 1, hp: 60, agf: 40, odds: 1.05 },
      { number: 2, hp: 100, agf: 20, odds: 4, last6: '111111' }
    ]
  }, { modelWeights: { ...BASE_WEIGHTS, rating: 0.05, form: 0.05, market: 0.9 } });

  assert.equal(ranked[0].number, 2);
  assert.ok(ranked[0].breakdown.hp > ranked[1].breakdown.hp);
  assert.ok(ranked.every((horse) => 'agf' in horse.breakdown && 'originTrack' in horse.breakdown && Number.isFinite(horse.breakdown.total)));
});

test('AGF movement contributes a bounded market trend feature when both snapshots exist', () => {
  const ranked = analyzeRace({
    horses: [
      { number: 1, hp: 80, agf: 35, agfPrevious: 25, odds: 3 },
      { number: 2, hp: 78, agf: 20, agfPrevious: 30, odds: 4 }
    ]
  });

  assert.equal(ranked.find((horse) => horse.number === 1).features.marketMovementFit, 70);
  assert.equal(ranked.find((horse) => horse.number === 2).features.marketMovementFit, 30);
  assert.equal(analyzeRace({ horses: [{ number: 1, odds: 2, oddsPrevious: 4 }] })[0].features.marketMovementFit, 62.5);
  assert.equal(analyzeRace({ horses: [{ number: 1, agf: 20, odds: 2 }] })[0].features.marketMovementFit, null);
});

test('foreign races disclose when no validated country-specific context model is available', () => {
  const race = { countryCode: 'HK', city: 'Sha Tin', surface: 'Çim', type: 'HANDICAP', distance: 1600, horses: [
    { number: 1, hp: 80, agf: 35, odds: 2.4, last6: '121321' },
    { number: 2, hp: 72, agf: 20, odds: 4, last6: '213231' }
  ] };
  const withoutRegionalContext = analyzeRace(race);
  const withRegionalContext = analyzeRace(race, { contextWeights: { 'HK|SHA TİN|Çim|HANDICAP|orta': { ...require('./scoring').BASE_WEIGHTS } } });

  assert.equal(withoutRegionalContext[0].countryContextAvailable, false);
  assert.ok(withoutRegionalContext[0].reasoning.riskFlags.some((flag) => flag.includes('genel model kullanılıyor')));
  assert.equal(withRegionalContext[0].countryContextAvailable, true);
});

test('analytical probabilities are finite, normalized, ranked, and need no simulation output', () => {
  const ranked = analyzeRace({
    horses: [
      { number: 1, hp: 88, agf: 35, odds: 2.2, coverage: 90, last6: '111111' },
      { number: 2, hp: 74, agf: 18, odds: 5, coverage: 70, last6: '222222' },
      { number: 3, hp: 60, agf: 10, odds: 9, coverage: 55, last6: '333333' }
    ]
  });

  assert.ok(ranked.every((horse) => Number.isFinite(horse.theoreticalProbability)));
  assert.ok(Math.abs(ranked.reduce((sum, horse) => sum + horse.theoreticalProbability, 0) - 1) < 1e-12);
  assert.ok(ranked.every((horse) => horse.modelShare === horse.theoreticalProbability));
  assert.ok(ranked.every((horse, index) => index === 0 || ranked[index - 1].modelShare >= horse.modelShare));
  assert.ok(ranked.every((horse) => !('simulationProbability' in horse)));
});

test('analytical model handles one runner and normalizes odd or invalid integration intervals', () => {
  const { BASE_WEIGHTS, theoreticalWinProbabilities } = require('./scoring');
  const horses = [
    { number: 1, features: { rating: 70 }, coverage: 100 },
    { number: 2, features: { rating: 50 }, coverage: 100 }
  ];

  assert.deepEqual(theoreticalWinProbabilities([horses[0]], BASE_WEIGHTS), [1]);
  for (const intervals of [101, 0, Number.NaN]) {
    const probabilities = theoreticalWinProbabilities(horses, BASE_WEIGHTS, undefined, intervals);
    assert.ok(probabilities.every(Number.isFinite));
    assert.ok(Math.abs(probabilities.reduce((sum, probability) => sum + probability, 0) - 1) < 1e-12);
  }
});

test('analysis returns calibrated-language-safe primary probabilities and deterministic rankings', () => {
  const race = {
    distance: 1800,
    minutesToPost: 10,
    horses: [
      { number: 1, hp: 88, agf: 35, odds: 2.2, weight: 52, pedigreeFit: 84, workoutFit: 78, marketMovementFit: 65, isFrontRunner: true },
      { number: 2, hp: 74, agf: 18, odds: 5, weight: 58, pedigreeFit: 62, workoutFit: 55, marketMovementFit: 45 }
    ]
  };
  const ranked = analyzeRace(race);
  const repeated = analyzeRace(race);

  assert.ok(Math.abs(ranked.reduce((sum, horse) => sum + horse.modelShare, 0) - 1) < 1e-12);
  assert.ok(ranked.every((horse) => horse.modelShare === horse.theoreticalProbability));
  assert.ok(ranked.every((horse) => horse.reasoning.summary.includes('tarihsel olarak kalibre edilmiş')));
  assert.ok(ranked[0].reasoning.evidence.some((item) => item.includes('kg sıklet')));
  assert.deepEqual(ranked.map((horse) => [horse.number, horse.modelShare]), repeated.map((horse) => [horse.number, horse.modelShare]));
});

test('probability calibration shrinks overconfident leaders toward the field baseline', () => {
  const { calibrateProbabilities, PROBABILITY_SHRINK } = require('./scoring');
  const raw = [0.62, 0.14, 0.09, 0.05, 0.04, 0.03, 0.02, 0.01];
  const calibrated = calibrateProbabilities(raw, PROBABILITY_SHRINK);

  assert.ok(Math.abs(calibrated.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
  assert.ok(calibrated[0] < raw[0]);
  assert.ok(calibrated[0] > 1 / raw.length);
  assert.deepEqual([...calibrated].sort((a, b) => b - a), calibrated);
  assert.deepEqual(calibrateProbabilities(raw, 0), raw);
  assert.deepEqual(calibrateProbabilities([0.9, 0.1], 0.75), [0.9, 0.1]);
});

test('probability calibration keeps a model signal in large fields', () => {
  const { calibrateProbabilities } = require('./scoring');
  const raw = [0.30, 0.18, 0.12, 0.10, 0.08, 0.06, 0.05, 0.04, 0.03, 0.02, 0.015, 0.005];
  const calibrated = calibrateProbabilities(raw, 0.75);

  assert.ok(Math.abs(calibrated.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
  assert.ok(calibrated[0] > 1 / raw.length, 'leader should stay above uniform');
  assert.ok(calibrated[0] < raw[0], 'leader should still be shrunk');
  assert.ok(calibrated[1] > calibrated[2] && calibrated[2] > calibrated[3], 'ordering should be preserved');
});

test('archive-derived form score fills a missing bulletin form signal', () => {
  const { BASE_WEIGHTS } = require('./scoring');
  const modelWeights = Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, key === 'form' ? 1 : 0]));
  const ranked = analyzeRace({
    horses: [
      { number: 1, formScore: 90 },
      { number: 2, formScore: 20 }
    ]
  }, { modelWeights, disableDynamicWeights: true });

  assert.equal(ranked[0].number, 1);
  assert.equal(ranked[0].features.form, 90);
  assert.equal(ranked[1].features.form, 20);
});

test('same-class horse-jockey pairing performance influences the race ranking', () => {
  const { BASE_WEIGHTS } = require('./scoring');
  const modelWeights = Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, key === 'jockeyPairFit' ? 1 : 0]));
  const ranked = analyzeRace({
    horses: [
      { number: 1, jockeyPairFit: 90 },
      { number: 2, jockeyPairFit: 10 }
    ]
  }, { modelWeights });

  assert.equal(ranked[0].number, 1);
  assert.ok(ranked[0].score > ranked[1].score);
  assert.equal(ranked[0].features.jockeyPairFit, 90);
});

test('pedigree quality, dosage distance, and historical distance are separate score features', () => {
  const { BASE_WEIGHTS } = require('./scoring');
  const race = {
    distance: 1400,
    horses: [
      { number: 1, pedigreeFit: 90, dosageDistanceFit: 20, distanceFit: 10 },
      { number: 2, pedigreeFit: 40, dosageDistanceFit: 95, distanceFit: 80 }
    ]
  };
  const weightsFor = (feature) => Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, key === feature ? 1 : 0]));

  assert.equal(analyzeRace(race, { modelWeights: weightsFor('pedigree') })[0].number, 1);
  assert.equal(analyzeRace(race, { modelWeights: weightsFor('dosageDistanceFit') })[0].number, 2);
  assert.equal(analyzeRace(race, { modelWeights: weightsFor('distanceFit') })[0].number, 2);
  assert.equal(analyzeRace(race, { modelWeights: weightsFor('dosageDistanceFit') })[0].features.dosageDistanceFit, 95);
});

test('bulletin analysis accepts a separate dosage distance signal', () => {
  const { BASE_WEIGHTS } = require('./scoring');
  const modelWeights = Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, key === 'dosageDistanceFit' ? 1 : 0]));
  const ranked = analyzeBulletinRace({
    distance: 1400,
    horses: [{ number: 1, name: 'LOW DOSAGE' }, { number: 2, name: 'HIGH DOSAGE' }]
  }, [
    { dosageDistanceFit: 20 },
    { dosageDistanceFit: 95 }
  ], { modelWeights });

  assert.equal(ranked[0].number, 2);
  assert.equal(ranked[0].features.dosageDistanceFit, 95);
});

test('identical model shares break ties by horse number for deterministic output', () => {
  const ranked = analyzeBulletinRace({
    distance: 1400,
    surface: 'Kum',
    horses: [
      { number: 2, name: 'İKİZ B', handicapPoints: 70, form: '111111', agf: 20 },
      { number: 1, name: 'İKİZ A', handicapPoints: 70, form: '111111', agf: 20 }
    ]
  });

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].modelShare, ranked[1].modelShare);
  assert.deepEqual(ranked.map((horse) => horse.number), [1, 2]);
});

test('analysis output follows model share, AGF and horse-number tie-break order', () => {
  const ranked = analyzeRace({
    distance: 1600,
    surface: 'Çim',
    horses: [
      { number: 4, hp: 72, form: '121212', agf: 24, odds: 4.5 },
      { number: 1, hp: 72, form: '121212', agf: 24, odds: 4.5 },
      { number: 7, hp: 88, form: '111111', agf: 35, odds: 2.1 },
      { number: 2, hp: 60, form: '333333', agf: 12, odds: 9 },
      { number: 5, hp: 80, form: '211211', agf: 28, odds: 3.2 }
    ]
  }, { disableDynamicWeights: true });

  for (let index = 1; index < ranked.length; index += 1) {
    const previous = ranked[index - 1];
    const current = ranked[index];
    if (Math.abs(previous.modelShare - current.modelShare) > 1e-12) {
      assert.ok(previous.modelShare > current.modelShare, `share order at ${index}`);
      continue;
    }
    const previousAgf = Number(previous.agf) || 0;
    const currentAgf = Number(current.agf) || 0;
    assert.ok(previousAgf >= currentAgf, `AGF tie-break at ${index}`);
    if (previousAgf === currentAgf) assert.ok(previous.number < current.number, `number tie-break at ${index}`);
  }
});

test('score gradient matches finite differences for learned weight updates', () => {
  const { BASE_WEIGHTS, weightedFeatureScore, weightedFeatureScoreGradient } = require('./scoring');
  const features = { rating: 82, form: 64, market: 71, pedigree: 55, classHistory: 60, timeFit: 58, workoutFit: 70, speed: 66, marketMovementFit: 45 };
  const weights = { ...BASE_WEIGHTS };
  const gradient = weightedFeatureScoreGradient(features, weights, 80);
  const epsilon = 1e-6;

  for (const key of Object.keys(weights)) {
    if (!(weights[key] > 0)) continue;
    const plus = { ...weights, [key]: weights[key] + epsilon };
    const minus = { ...weights, [key]: weights[key] - epsilon };
    const numeric = (weightedFeatureScore(features, plus, plus, 80).score - weightedFeatureScore(features, minus, minus, 80).score) / (2 * epsilon);
    assert.ok(Math.abs(numeric - gradient[key]) < 1e-5, `${key} gradient does not match finite difference`);
  }
});

test('probability integration converges as the interval count grows', () => {
  const { BASE_WEIGHTS, theoreticalWinProbabilities } = require('./scoring');
  const features = Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, 60]));
  const horses = [90, 75, 55, 40].map((rating, index) => ({
    number: index + 1,
    features: { ...features, rating, form: rating, market: rating },
    coverage: 80,
    marketAgreement: 75
  }));

  const coarse = theoreticalWinProbabilities(horses, BASE_WEIGHTS, {}, 600);
  const fine = theoreticalWinProbabilities(horses, BASE_WEIGHTS, {}, 2400);

  assert.equal(coarse.length, horses.length);
  assert.equal(fine.length, horses.length);
  coarse.forEach((probability, index) => {
    assert.ok(Math.abs(probability - fine[index]) < 1e-4, `runner ${index + 1} probability did not converge`);
  });
});

test('market-first display order follows market rank, not the model score', () => {
  const horses = [
    { number: 10, score: 70.1, marketRank: 3 },
    { number: 4, score: 64.1, marketRank: 1 },
    { number: 2, score: 52.9, marketRank: 2 },
    { number: 7, score: 42.1, marketRank: 4 }
  ];
  assert.deepEqual(sortByMarketRank(horses).map((horse) => horse.number), [4, 2, 10, 7]);
  assert.deepEqual(sortByMarketRank([
    { number: 1, score: 50, marketRank: null },
    { number: 2, score: 60, marketRank: null }
  ]).map((horse) => horse.number), [2, 1]);
});

test('leader confidence uses the validated gap and independent coverage thresholds', () => {
  assert.equal(leaderConfidence([{ score: 70, independentCoverage: 60 }, { score: 57.5, independentCoverage: 60 }]).level, 'medium-high');
  assert.equal(leaderConfidence([{ score: 70, independentCoverage: 60 }, { score: 55, independentCoverage: 60 }]).level, 'high');
  assert.equal(leaderConfidence([{ score: 70, independentCoverage: 60 }, { score: 60, independentCoverage: 60 }]).level, 'low');
  assert.equal(leaderConfidence([{ score: 70, independentCoverage: 40 }, { score: 50, independentCoverage: 40 }]).level, 'low');
  assert.equal(leaderConfidence([]).level, 'unknown');
});

test('equal scores break ties by horse name, not input/result order', () => {
  const race = {
    distance: 1200,
    surface: 'Kum',
    horses: [
      { number: 3, name: 'ZORBEY', hp: 50, agf: 20, odds: 4 },
      { number: 1, name: 'ALP', hp: 50, agf: 20, odds: 4 },
      { number: 2, name: 'MERT', hp: 50, agf: 20, odds: 4 }
    ]
  };
  const ranked = analyzeRace(race);
  assert.deepEqual(ranked.map((horse) => horse.name), ['ALP', 'MERT', 'ZORBEY']);
});

test('the market feature weights single-race odds above AGF', () => {
  const { MARKET_AGF_WEIGHT, MARKET_ODDS_WEIGHT } = require('./scoring');
  assert.equal(MARKET_AGF_WEIGHT, 0.35);
  assert.equal(MARKET_ODDS_WEIGHT, 0.65);
  assert.equal(MARKET_AGF_WEIGHT + MARKET_ODDS_WEIGHT, 1);
});

test('an odds favourite outranks an AGF favourite on the market feature', () => {
  const race = {
    distance: 1400,
    surface: 'Kum',
    horses: [
      { number: 1, name: 'AGF LİDERİ', hp: 60, agf: 40, odds: 9 },
      { number: 2, name: 'ORAN LİDERİ', hp: 60, agf: 10, odds: 1.8 }
    ]
  };
  const ranked = analyzeRace(race);
  const agfLeader = ranked.find((horse) => horse.number === 1);
  const oddsLeader = ranked.find((horse) => horse.number === 2);
  assert.ok(oddsLeader.marketScore > agfLeader.marketScore, 'odds leader must carry the higher market score');
  assert.equal(oddsLeader.marketRank, 1);
});

test('bulletin analysis carries workout, speed, pace and identity fields into the scored horse', () => {
  const race = {
    no: 1,
    distance: 1200,
    surface: 'Kum',
    horses: [
      { number: 1, name: 'HIZLI', hp: 80, agf: 30, odds: 2, weight: 55, workoutFit: 90, speed: 16, workoutTime: '1.02.15', bestTime: '1.30.45', startStall: 1, owner: 'SAHIP A', trainer: 'ANTRENOR A', jockey: 'JOKEY A', age: 4, weightExtra: 2, s20: 20, runningStyle: 'önde', styleConfidence: 1 },
      { number: 2, name: 'YAVAS', hp: 60, agf: 20, odds: 4, weight: 57, workoutFit: 20, speed: 14, startStall: 8, owner: 'SAHIP B', trainer: 'ANTRENOR B', jockey: 'JOKEY B', age: 3, weightExtra: 0, s20: 10, runningStyle: 'sprinter', styleConfidence: 1 }
    ]
  };
  const ranked = analyzeBulletinRace(race, []);
  const fast = ranked.find((horse) => horse.number === 1);
  const slow = ranked.find((horse) => horse.number === 2);
  assert.equal(fast.features.workoutFit, 90);
  assert.equal(slow.features.workoutFit, 20);
  assert.ok(fast.features.speed > slow.features.speed);
  assert.equal(fast.startStall, 1);
  assert.equal(fast.owner, 'SAHIP A');
  assert.equal(fast.trainer, 'ANTRENOR A');
  assert.equal(fast.jockey, 'JOKEY A');
  assert.equal(fast.age, 4);
  assert.equal(fast.weightExtra, 2);
  assert.equal(fast.s20, 20);
  assert.equal(fast.workoutTime, '1.02.15');
  assert.equal(fast.bestTime, '1.30.45');
  // v262: tempo senaryosu kaldirildi; stil verisi hicbir uretim yolunda yok.
  assert.equal(fast.paceScenario, undefined);
});

test('missing HP, time and track stay null instead of being scored as zero', () => {
  const ranked = analyzeBulletinRace({
    no: 1,
    distance: 1400,
    surface: 'Kum',
    horses: [
      { number: 1, name: 'VERISIZ', agf: 20, odds: 4, weight: 55 },
      { number: 2, name: 'VERILI', hp: 80, agf: 20, odds: 4, weight: 55, timePace: 60 }
    ]
  }, []);
  const missing = ranked.find((horse) => horse.number === 1);
  assert.equal(missing.features.rating, null);
  assert.equal(missing.features.timeFit, null);
  assert.equal(missing.features.trackFit, null);
  assert.ok(missing.score > 0);
  assert.ok(missing.score !== 0);
});

test('the gate number in the bulletin St column reaches the model as startStall', () => {
  // Bültende kapı numarası "St" sütunundadır ve parser onu programStartNumber olarak saklar.
  // Model startStall okur; eşleme olmadığında yapıştırılan kartta kapı sinyali sessizce ölüydü.
  const race = {
    no: 1,
    distance: 1400,
    surface: 'Kum',
    horses: [
      { number: 1, name: 'A', programStartNumber: 7, weight: 57, hp: 60, agf: 20, odds: 4 },
      { number: 2, name: 'B', programStartNumber: 3, weight: 57, hp: 55, agf: 15, odds: 6 },
      { number: 3, name: 'C', startStall: 9, weight: 57, hp: 50, agf: 12, odds: 8 }
    ]
  };
  const scored = analyzeBulletinRace(race, [], {});
  const byNumber = new Map(scored.map((horse) => [horse.number, horse]));
  assert.equal(byNumber.get(1).startStall, 7);
  assert.equal(byNumber.get(2).startStall, 3);
  assert.equal(byNumber.get(3).startStall, 9, 'acik startStall degeri ezilmemeli');
});

test('restFit follows the measured direction: a long layoff no longer scores below a short one', () => {
  // Ölçüm: ≤15 gün 0,96x · 16-30 0,97x · 31-60 1,08x · 61-120 1,07x. Eski formül 28 günü zirve
  // sayıp uzun arayı cezalandırıyordu (AUC 0,493). Yön artık veriyle aynı.
  assert.equal(restFitScore(28), 50);
  // v292: s20 bültende YOKKEN ceza verilmez (eksik veri ceza değildir); ceza yalnız ölçülmüş
  // ve < 13 olan s20 için geçerli.
  assert.equal(restFitScore(90), 50, 's20 bilinmiyorsa nötr');
  assert.equal(restFitScore(90, { s20: 10 }), 35, 'hazırlıksız (ölçülmüş s20 < 13) uzun ara risk puanı');
  assert.equal(restFitScore(90, { s20: 18 }), 65, 'hazır dönüş puanı');
  assert.ok(restFitScore(90, { s20: 18 }) > restFitScore(28));
  assert.ok(restFitScore(28) > restFitScore(7));
  assert.equal(restFitScore(300, { s20: 18 }), restFitScore(120, { s20: 18 }), '120 günden sonra düzleşir');
  assert.equal(restFitScore(null), null);
  assert.equal(restFitScore(-5), null);

  const scored = analyzeBulletinRace({
    no: 1,
    distance: 1400,
    surface: 'Kum',
    horses: [
      { number: 1, name: 'KISA', hp: 60, agf: 20, odds: 5, weight: 57, daysSinceLastRace: 7 },
      { number: 2, name: 'UZUN', hp: 60, agf: 20, odds: 5, weight: 57, daysSinceLastRace: 90, s20: 18 },
      { number: 3, name: 'ARSIV', hp: 60, agf: 20, odds: 5, weight: 57, restDays: 90, s20: 18 }
    ]
  }, [], {});
  const byNumber = new Map(scored.map((horse) => [horse.number, horse]));
  assert.ok(byNumber.get(2).features.restFit > byNumber.get(1).features.restFit);
  assert.equal(byNumber.get(3).features.restFit, byNumber.get(2).features.restFit, 'arşiv restDays ile bülten KGS aynı sonucu vermeli');
});


test('s20Fit and drawFit are real field-relative features; missing values stay null', () => {
  const race = { distance: 1300, horses: [
    { number: 1, name: 'İÇ', programStartNumber: 1, tack: [], s20: 20, hp: 50, weight: 56, agf: 20 },
    { number: 2, name: 'DIŞ', programStartNumber: 12, tack: ['DS'], s20: 10, hp: 50, weight: 56, agf: 20 }
  ] };
  const ranked = analyzeRace(race);
  const by = new Map(ranked.map((horse) => [horse.number, horse]));
  assert.ok(by.get(1).features.drawFit > by.get(2).features.drawFit);
  assert.ok(by.get(1).features.s20Fit > by.get(2).features.s20Fit);
  const missing = analyzeRace({ distance: 1300, horses: [{ number: 1, name: 'X', hp: 50 }] });
  assert.equal(missing[0].features.s20Fit, null);
  assert.equal(missing[0].features.drawFit, null);
});

test('weightFit uses the total weight including the apprentice extra', () => {
  const race = { distance: 1400, horses: [
    { number: 1, name: 'A', weight: 53, weightExtra: 1.5, agf: 20 },
    { number: 2, name: 'B', weight: 60, weightExtra: 0, agf: 20 }
  ] };
  const by = new Map(analyzeRace(race).map((horse) => [horse.number, horse]));
  assert.ok(by.get(1).features.weightFit > by.get(2).features.weightFit);
  assert.equal(by.get(1).features.weightFit, 63.75);
});

test('weightFit gives the current card weight priority over a stale historical context value', () => {
  const modelWeights = Object.fromEntries(Object.keys(require('./scoring').BASE_WEIGHTS).map((name) => [name, name === 'weightFit' ? 1 : 0]));
  const ranked = analyzeRace({
    horses: [
      { number: 1, weight: 54, weightFit: 90 },
      { number: 2, weight: 54 },
      { number: 3, weight: 60 }
    ]
  }, { modelWeights });
  const first = ranked.find((horse) => horse.number === 1);
  assert.ok(first.features.weightFit > 50, 'current weight should pull toward the field median');
  assert.ok(first.features.weightFit < 90, 'historical context must not dominate the current card weight');
});

test('family, hidden-coupling and sibling signals add a bounded positive core bonus', () => {
  const modelWeights = Object.fromEntries(Object.keys(require('./scoring').BASE_WEIGHTS).map((name) => [name, 0]));
  const ranked = analyzeRace({
    horses: [
      { number: 1, familyFit: 85, couplingFit: 80, siblingFit: 100 },
      { number: 2 }
    ]
  }, { modelWeights });
  const first = ranked.find((horse) => horse.number === 1);
  assert.ok(first.relationshipBonus > 0);
  assert.ok(first.relationshipBonus <= 3);
  assert.ok(first.score > ranked.find((horse) => horse.number === 2).score);
});

test('a debut horse with a real fallback base is not locked at 50', () => {
  const modelWeights = Object.fromEntries(Object.keys(require('./scoring').BASE_WEIGHTS).map((name) => [name, 0]));
  const ranked = analyzeRace({
    horses: [
      { number: 1, startStarts: 0, startFallbackScore: 70 },
      { number: 2, startStarts: 0, startFallbackScore: 50 }
    ]
  }, { modelWeights });
  const first = ranked.find((horse) => horse.number === 1);
  const second = ranked.find((horse) => horse.number === 2);
  assert.ok(first.debutBaseBonus > 0);
  assert.ok(first.score > second.score);
});
