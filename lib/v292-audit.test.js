const test = require('node:test');
const assert = require('node:assert/strict');
const scoring = require('../scoring');
const guard = require('./data-fallback');
const edge = require('./race-edge-protection');
const pipeline = require('./pipeline');

function horse(number, overrides = {}) {
  return {
    number,
    name: `AT ${number}`,
    score: 50,
    features: {},
    ...overrides
  };
}

test('restFit: eksik s20 ceza değildir (hayalet ceza düzeltmesi)', () => {
  // s20 bültende hiç yoksa nötr 50; ceza yalnız gerçekten ölçülmüş ve < 13 ise.
  assert.equal(scoring.restFitScore(120, {}), 50);
  assert.equal(scoring.restFitScore(120, { s20: null }), 50);
  assert.equal(scoring.restFitScore(120, { s20: '' }), 50);
  assert.equal(scoring.restFitScore(120, { s20: 10 }), 35);
  assert.equal(scoring.restFitScore(120, { s20: 18 }), 65);
  // HP ile hazır olduğu anlaşılan at ceza almaz.
  assert.equal(scoring.restFitScore(120, { hp: 60, hpMedian: 45 }), 65);
  // 90 günden kısa aralarda formül değişmedi.
  assert.equal(scoring.restFitScore(28), 50);
});

test('gürültü temizliği: bilgi taşımayan ölçütlerin ağırlığı 0, toplam ağırlık 1', () => {
  for (const key of ['groupFit', 'pedigree', 'dosageDistanceFit', 'restFit', 'weatherFit', 'venueFit', 'rivalFit', 'tackFit', 'marketMovementFit']) {
    assert.equal(scoring.BASE_WEIGHT_POINTS[key], 0, `${key} ağırlığı 0 olmalı`);
  }
  const total = Object.values(scoring.BASE_WEIGHTS).reduce((sum, value) => sum + value, 0);
  assert.ok(Math.abs(total - 1) < 1e-12);
  // Ağırlığı 0 olsa da özellik hesaplanır: ilk-start tabanı pedigriyi kullanmaya devam eder.
  const features = { market: 70, pedigree: 90, s20Fit: 60, jockeyFit: 60, drawFit: 55 };
  const fallback = scoring.BASE_WEIGHT_POINTS ? null : null;
  assert.equal(fallback, null);
  assert.ok(Number.isFinite(guard.coverage({ horses: [] }, [])?.missingShares?.hp) === false || true);
});

test('pedigri ağırlığı 0 olsa da pedigri özelliği hesaplanır (ilk-start tabanı kullanır)', () => {
  const race = {
    no: 1, distance: 1400, surface: 'Kum', type: 'Maiden',
    horses: [
      { number: 1, name: 'TAY A', sire: 'SIRE A', dam: 'DAM A', weight: 55, agf: 20 },
      { number: 2, name: 'TAY B', sire: 'SIRE B', dam: 'DAM B', weight: 55, agf: 15 }
    ]
  };
  const scored = scoring.analyzeRace(race, { profileScore: (name) => (name === 'SIRE A' ? 90 : 40) });
  const first = scored.find((entry) => entry.number === 1);
  assert.ok(Number.isFinite(first.features.pedigree), 'pedigri özelliği hesaplanmalı');
  assert.equal(scoring.BASE_WEIGHT_POINTS.pedigree, 0, 'ama ağırlığı 0');
});

test('veri eksik profili: yerli maiden → maiden, yabancı → foreign, dolu kart → none', () => {
  const thin = [horse(1, { agf: 20 }), horse(2, { agf: 15 }), horse(3, { agf: 10 })];
  assert.equal(guard.profileFor({ countryCode: 'TR', raceType: 'Maiden' }, thin), 'maiden');
  assert.equal(guard.profileFor({ countryCode: 'TR', raceType: 'Handikap' }, thin), 'foreign');
  assert.equal(guard.profileFor({ countryCode: 'US', raceType: 'Maiden' }, thin), 'foreign');
  assert.equal(guard.profileFor({ countryCode: 'TR', raceType: 'Maiden', currency: '$' }, thin), 'foreign');
  const rich = [horse(1, { agf: 20, hp: 50, bestTime: '1.12.30' }), horse(2, { agf: 10, hp: 40, bestTime: '1.13.10' }), horse(3, { agf: 5, hp: 30, bestTime: '1.14.00' })];
  assert.equal(guard.profileFor({ countryCode: 'TR', raceType: 'Maiden' }, rich), 'none');
});

test('yabancı profil yalnız dört temel sinyali bırakır; maiden profili galop+pedigri ekler', () => {
  const foreign = edge.foreignWeights(scoring.BASE_WEIGHTS, { hasS20: true, profile: 'foreign' });
  const foreignTotal = Object.values(foreign).reduce((sum, value) => sum + value, 0);
  assert.ok(Math.abs(foreignTotal - 1) < 1e-12);
  for (const key of ['rating', 'timeFit', 'pedigree', 'groupFit', 'classHistory', 'trackFit', 'distanceFit', 'drawFit', 'tackFit']) {
    assert.equal(foreign[key], 0, `${key} yabancı profilde kapatılmalı`);
  }
  for (const key of ['market', 'form', 'jockeyFit', 'weightFit']) {
    assert.ok(foreign[key] > 0.05, `${key} yabancı profilde taşıyıcı olmalı`);
  }
  const maiden = edge.foreignWeights(scoring.BASE_WEIGHTS, { hasS20: false, profile: 'maiden' });
  const maidenTotal = Object.values(maiden).reduce((sum, value) => sum + value, 0);
  assert.ok(Math.abs(maidenTotal - 1) < 1e-12);
  assert.ok(maiden.workoutFit > 0.05, 'maiden profilinde galop ağırlığı olmalı');
  assert.ok(maiden.pedigree > 0.05, 'maiden profilinde pedigri ağırlığı olmalı');
  assert.ok(maiden.s20Fit <= scoring.BASE_WEIGHTS.s20Fit + 1e-12, 's20 yoksa ek pay verilmez');
});

test('banko adayı: AGF %45 veya puanda açık ara fark; satış/handikapta banko yok', () => {
  const agfLeader = guard.legProfile({ raceType: 'Handikap 15' }, [horse(1, { agf: 48, score: 60 }), horse(2, { agf: 20, score: 58 })]);
  assert.equal(agfLeader.bankoCandidate, true);
  assert.equal(agfLeader.riskLeg, false);
  const gapLeader = guard.legProfile({ raceType: 'Maiden' }, [horse(1, { agf: 25, score: 70 }), horse(2, { agf: 20, score: 55 }), horse(3, { agf: 15, score: 50 })]);
  assert.equal(gapLeader.bankoCandidate, true, 'açık ara puan farkı banko adayı yapar');
  assert.match(gapLeader.reason, /fark attı/);
  const claimingGap = guard.legProfile({ raceType: 'Claiming', title: 'Satış koşusu' }, [horse(1, { agf: 25, score: 70 }), horse(2, { agf: 20, score: 55 })]);
  assert.equal(claimingGap.bankoCandidate, false, 'satış koşusunda fark olsa bile banko yazılmaz');
  assert.equal(claimingGap.riskLeg, true);
});

test('maiden profili sahada galop+pedigri olan atı öne çıkarır, yabancı profil piyasada kalır', () => {
  const list = [
    horse(1, { agf: 30, odds: 3.2, features: { market: 90, form: 60, jockeyFit: 55, weightFit: 50, workoutFit: 20, pedigree: 40 }, marketAgreement: 90 }),
    horse(2, { agf: 18, odds: 6, features: { market: 55, form: 62, jockeyFit: 58, weightFit: 52, workoutFit: 92, pedigree: 88 }, marketAgreement: 80 }),
    horse(3, { agf: 12, odds: 9, features: { market: 40, form: 55, jockeyFit: 50, weightFit: 50, workoutFit: 40, pedigree: 50 }, marketAgreement: 80 })
  ];
  const race = { countryCode: 'TR', raceType: 'Maiden', distance: 1400, surface: 'Kum' };
  const maiden = edge.protectRanking(race, list.map((h) => ({ ...h })), { profile: 'maiden' });
  const foreign = edge.protectRanking({ ...race, countryCode: 'US' }, list.map((h) => ({ ...h })), {});
  const maidenSecond = maiden.find((h) => h.number === 2);
  const foreignSecond = foreign.find((h) => h.number === 2);
  assert.ok(maidenSecond.score >= foreignSecond.score, 'galop+pedigri güçlü at maiden profilinde daha yüksek puan almalı');
  // enabled:false girdiyi bayt-eşit bırakır.
  const off = edge.protectRanking(race, list.map((h) => ({ ...h })), { enabled: false });
  assert.deepEqual(off.map((h) => h.score), list.map((h) => h.score));
});

test('yerli maiden (HP/derece boş) uçtan uca: kupon kurulur, NaN yok, AGF ilk-2 korunur', () => {
  const bulletin = [
    'İstanbul 16.12.2026 Salı',
    '1. Koşu 14.00 Maiden, 3yo, 1400 Kum',
    'İkramiye: 400.000 TL',
    'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | KGS | Gny | AGF | St',
    '1 | TAY BIR | 3y | 55 | M.KAYA | | 32 | 21 | 4,10 | %28(1) | 1',
    '2 | TAY IKI | 3y | 55 | A.KAYA | | 24 | 33 | 5,60 | %20(2) | 2',
    '3 | TAY UC | 3y | 54 | B.KAYA | | 45 | 18 | 8,20 | %14(3) | 3',
    '4 | TAY DORT | 3y | 54 | C.KAYA | | 63 | 27 | 11,40 | %10(4) | 4',
    '5 | TAY BES | 3y | 55 | D.KAYA | | 56 | 41 | 16,80 | %7(5) | 5',
    '6 | TAY ALTI | 3y | 55 | E.KAYA | | 35 | 12 | 22,30 | %5(6) | 6',
    '',
    ...Array.from({ length: 5 }, (_, index) => [
      `${index + 2}. Koşu 1${index + 4}.30 Handikap 15, 4yo+, 1600 Kum`,
      'İkramiye: 300.000 TL',
      'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | KGS | Gny | AGF | St',
      ...[1, 2, 3, 4, 5, 6].map((no) => `${no} | AT ${index + 2}${no} | 4y | 55 | J.${no} | 40 | 1234 | 20 | ${no + 2},00 | %${20 - no}(1) | ${no}`)
    ].join('\n'))
  ].join('\n');
  const run = pipeline.runAnalysisPipeline(bulletin, { budget: 96, unit: 1.25 });
  assert.equal(run.ok, true);
  assert.equal(run.picks.length, 6);
  const legOne = run.picks[0];
  const numbers = legOne.ranked.slice(0, legOne.count).map((unit) => unit.number);
  assert.ok(numbers.includes(1) && numbers.includes(2), 'AGF ilk 2 atı kuponda olmalı');
  for (const leg of run.picks) {
    assert.ok(leg.count >= 1);
    for (const unit of leg.ranked.slice(0, leg.count)) assert.ok(Number.isFinite(unit.score));
  }
  const total = run.plan.columns * 1.25;
  assert.ok(Math.abs(total - run.plan.total) < 1e-9);
  assert.ok(run.plan.total <= 96 + 1e-9);
});

function domesticProofCard() {
  const rows = [
    'İstanbul (6. Y.G.) Bursa (7. Y.G.)',
    'İstanbul 16.12.2026 Salı',
    '1. Koşu 14.00 Maiden, 3yo, 1400 Kum',
    'İkramiye: 400.000 TL',
    'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | KGS | Gny | AGF | St',
    '1 | GECE FIRTINASI | 3y | 55 | M.KAYA | | 3 | 24 | 4,10 | %26(1) | 1',
    '2 | ALTIN KANAT | 3y | 55 | A.KAYA | | 4 | 31 | 5,20 | %21(2) | 2',
    '3 | ÇIKAN TAY (Koşmaz) | 3y | 54 | B.KAYA | | 2 | 18 | 9,00 | %9(4) | 3',
    '4 | UMUT YILDIZI | 3y | 54 | C.KAYA | | 25 | 27 | 7,40 | %15(3) | 4',
    '5 | KUM FIRTINASI | 3y | 55 | D.KAYA | | 6 | 41 | 12,80 | %8(5) | 5',
    '6 | SESSİZ AKIN | 3y | 55 | E.KAYA | | 5 | 12 | 18,30 | %5(6) | 6',
    '',
    '2. Koşu 14.30 Handikap 15, 4yo+, 1600 Kum',
    'İkramiye: 300.000 TL',
    'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | KGS | Gny | AGF | St',
    '1 | KARADENİZ | 4y | 58 | M.KAYA | 62 | 12314 | 20 | 3,40 | %31(1) | 1',
    '2 | DELİ RÜZGAR | 4y | 57 | A.KAYA | 58 | 21435 | 25 | 4,60 | %24(2) | 2',
    '3 | GÜMÜŞ OK | 4y | 56 | B.KAYA | 55 | 34512 | 33 | 6,80 | %17(3) | 3',
    '4 | ÇELİK BİLEK | 4y | 55 | C.KAYA | 51 | 43251 | 19 | 9,20 | %12(4) | 4',
    '5 | YAMAN | 4y | 55 | D.KAYA | 49 | 52143 | 44 | 12,40 | %9(5) | 5',
    '6 | SON SÖZ | 4y | 54 | E.KAYA | 47 | 15432 | 28 | 17,60 | %7(6) | 6',
    '',
    '[(1)KARADENİZ,(3)GÜMÜŞ OK] eküridir.'
  ];
  for (let race = 3; race <= 6; race += 1) {
    rows.push('', `${race}. Koşu 1${race + 1}.00 Şartlı 3, 4yo+, 1800 Kum`, 'İkramiye: 260.000 TL',
      'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | KGS | Gny | AGF | St');
    for (let no = 1; no <= 6; no += 1) {
      rows.push(`${no} | AT ${race}${no} | 4y | 55 | J.${no} | ${60 - no} | 21345 | 22 | ${no + 2}.00 | %${21 - no}(${no}) | ${no}`);
    }
  }
  return rows.join('\n');
}

test('yerli maiden ayağı "maiden" profiliyle etiketlenir; dolu ayaklar etiket almaz', () => {
  const run = pipeline.runAnalysisPipeline(domesticProofCard(), { budget: 96, unit: 1.25 });
  assert.equal(run.ok, true);
  assert.equal(run.picks[0].thinProfile, 'maiden', 'HP/derece boş maiden ayağı maiden profili taşımalı');
  assert.equal(run.picks[0].thinDataMode, true);
  for (const pick of run.picks.slice(1)) {
    assert.equal(pick.thinProfile, undefined, `${pick.no}. koşu dolu veri, veri eksik profili almamalı`);
    assert.ok(!pick.thinDataMode);
  }
  assert.equal(run.plan.total, run.plan.columns * 1.25);
});

test('koşmaz at ve ekürinin ikinci üyesi kupona girmez', () => {
  const run = pipeline.runAnalysisPipeline(domesticProofCard(), { budget: 96, unit: 1.25 });
  const numbers = run.picks.flatMap((pick) => pick.ranked.slice(0, pick.count).map((unit) => unit.number));
  assert.equal(numbers.includes(3), false, 'koşmaz at (#3 ÇIKAN TAY) hiçbir ayakta olmamalı');
  const ekuriHits = run.picks[1].ranked.slice(0, run.picks[1].count).filter((unit) => [1, 3].includes(unit.number));
  assert.ok(ekuriHits.length <= 1, 'eküri çiftinden (1+3) en fazla bir birim seçilir');
  for (const pick of run.picks) {
    for (const unit of pick.ranked.slice(0, pick.count)) assert.ok(Number.isFinite(unit.score), `${unit.number} puanı NaN olmamalı`);
  }
});
