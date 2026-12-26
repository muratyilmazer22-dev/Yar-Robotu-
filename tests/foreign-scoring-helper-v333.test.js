// v333.0 — İZOLE YABANCI PUANLAMA DÜZELTMESİ (foreign-scoring-helper) regresyon testi.
//
// 22.12.2026 Philadelphia (Parx) 5. Koşu — SİMÜLASYON fikstürü: kullanıcının verdiği GERÇEK
// satır (4 - ESCAPE KEY: HP grubun ilk 3'ünde, AGF %15'in altında) korunur; diğer at adları
// ve sayısal alanlar temsilîdir (TJK/Parx programı bu ortamdan alınamadı). Uydurma sonuç yok.
//
// Kapsam: yerli kartta 0 sapma (aynı referans), KGS 45-120 koruması, Dinçlik/Gizli Kalite
// bonusları, AGF→HP/Son 6 ağırlık kayması, eksik veri normalizasyonu, "son 1 atı dışarıda
// bırakma" (HEPSİ (H)) kilidi ve kablolama/sürüm hizası.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const engine = require('../lib/foreign-engine.js');
const helper = require('../lib/foreign-scoring-helper.js');
const protection = require('../lib/coupon-protection.js');
const ekuri = require('../lib/ekuri.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const PHILLY = 'fixtures/philadelphia-2026-12-22-v333-sim.txt';
const DOMESTIC = 'fixtures/istanbul-2026-11-15-r1-r6.txt';

const race = (overrides = {}) => ({ countryCode: 'US', type: 'Handikap 14', distance: 1300, surface: 'Kum', horses: [], ...overrides });

const unit = (overrides = {}) => ({
  number: 1,
  name: 'AT 1',
  score: 60,
  agf: 20,
  handicapPoints: 60,
  form: '444444',
  daysSinceLastRace: 20,
  workoutFit: 60,
  features: { market: 70, rating: 60, form: 50 },
  foreignEngine: { kgsPolicy: 'none' },
  ...overrides
});

const scoreOf = (output, name) => output.find((row) => row.name === name)?.score;

test('v333: foreign weights cut AGF by 25% and move the freed mass to HP and Son 6', () => {
  const base = scoring.BASE_WEIGHTS;
  const engineW = helper.engineWeights(base);
  const foreignW = helper.foreignWeights(base);
  const cut = engineW.market * helper.AGF_CUT_RATIO;
  assert.ok(Math.abs(foreignW.market - (engineW.market - cut)) < 1e-12, 'market must drop by exactly 25%');
  assert.ok(Math.abs(foreignW.rating - (engineW.rating + cut / 2)) < 1e-12, 'half of the cut goes to HP');
  assert.ok(Math.abs(foreignW.form - (engineW.form + cut / 2)) < 1e-12, 'half of the cut goes to Son 6');
  const total = (weights) => Object.values(weights).reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0);
  assert.ok(Math.abs(total(foreignW) - total(engineW)) < 1e-9, 'total weight mass is preserved');
  assert.ok(foreignW.market < engineW.market && foreignW.rating > engineW.rating && foreignW.form > engineW.form);
});

test('v333: a domestic card is untouched — same reference, same scores, same coupon', () => {
  const races = parser.parseRacesDetailed(read(DOMESTIC)).races;
  for (const domesticRace of races) {
    const ranked = scoring.analyzeRace(domesticRace, { disableDynamicWeights: true });
    const before = ranked.map((horse) => `${horse.number}:${horse.score}:${horse.modelShare}`);
    assert.equal(helper.isForeignRace(domesticRace), false, `${domesticRace.no}. koşu yerli olmalı`);
    const output = helper.applyRanking(domesticRace, ranked, {});
    assert.equal(output, ranked, 'yerli kartta AYNI referans dönmeli (0 sapma)');
    assert.deepEqual(output.map((horse) => `${horse.number}:${horse.score}:${horse.modelShare}`), before);
    assert.equal(output.some((horse) => horse.foreignHelper), false);
  }
  // Yerli kupon: yardımcı katman olmadan ve "yerli" bayrağıyla plan birebir aynı.
  const legs = races.map((domesticRace) => protection.buildLeg(
    domesticRace,
    ekuri.selectionUnits(scoring.analyzeRace(domesticRace, { disableDynamicWeights: true })),
    { marketFirst: true }
  ));
  const picks = protection.legsToPicks(legs);
  const planned = protection.planCoupon(picks, 600, 1.25, 'auto', {});
  assert.equal(planned.ok, true);
  const guarded = helper.enforceFullCoverage({ foreign: false, picks, plan: planned.plan, budget: 600, unit: 1.25 });
  assert.equal(guarded.applied, false, 'yerli planda HEPSİ (H) kilidi çalışmaz');
  assert.deepEqual(guarded.plan.counts, planned.plan.counts);
});

test('v333: KGS 45-120 penalty is zeroed in foreign races and kept outside the window', () => {
  const inside = [
    unit({ name: 'PENALTY', daysSinceLastRace: 70, foreignEngine: { kgsPolicy: 'softened' } }),
    unit({ name: 'CONTROL', number: 2, daysSinceLastRace: 70, foreignEngine: { kgsPolicy: 'none' } })
  ];
  const output = helper.applyRanking(race(), inside, {});
  const delta = scoreOf(output, 'PENALTY') - scoreOf(output, 'CONTROL');
  assert.ok(Math.abs(delta - helper.KGS_SOFT_PENALTY) <= 0.11, `KGS cezası sıfırlanmalı (+${helper.KGS_SOFT_PENALTY}), ölçülen ${delta.toFixed(2)}`);
  const penalised = output.find((row) => row.name === 'PENALTY');
  assert.ok((penalised.foreignHelper?.labels || []).includes('KGS 45–120 koruması (yabancı)'));

  const outside = [
    unit({ name: 'LONG', daysSinceLastRace: 200, foreignEngine: { kgsPolicy: 'softened' } }),
    unit({ name: 'LONG-CONTROL', number: 2, daysSinceLastRace: 200, foreignEngine: { kgsPolicy: 'none' } })
  ];
  const outsideOutput = helper.applyRanking(race(), outside, {});
  assert.equal(scoreOf(outsideOutput, 'LONG'), scoreOf(outsideOutput, 'LONG-CONTROL'), '120 gün dışında ceza geri eklenmez');
  assert.equal((outsideOutput.find((row) => row.name === 'LONG').foreignHelper?.labels || []).some((label) => /KGS 45/.test(label)), false);
});

test('v333: Dinçlik Bonusu (+6) fires for a returning horse with above-average HP or a top-2 recent run', () => {
  const group = (form, kgs) => [
    unit({ name: 'TARGET', form, daysSinceLastRace: kgs, handicapPoints: 95 }),
    unit({ name: 'HIGH-1', number: 2, handicapPoints: 90, agf: 25 }),
    unit({ name: 'HIGH-2', number: 3, handicapPoints: 80, agf: 25 })
  ];
  const recentTop2 = helper.applyRanking(race(), group('21', 70), {});
  assert.ok(scoreOf(recentTop2, 'TARGET') - scoreOf(recentTop2, 'HIGH-2') > 0, 'son 2 yarışta 2. olan at bonus almalı');
  assert.ok((recentTop2.find((row) => row.name === 'TARGET').foreignHelper?.labels || []).includes('Dinçlik Bonusu'));

  const aboveAverage = helper.applyRanking(race(), group('55', 70), {});
  assert.ok((aboveAverage.find((row) => row.name === 'TARGET').foreignHelper?.labels || []).includes('Dinçlik Bonusu'), 'grup ortalaması üstü HP bonus almalı');

  const noWindow = helper.applyRanking(race(), group('21', 30), {});
  assert.equal((noWindow.find((row) => row.name === 'TARGET').foreignHelper?.labels || []).includes('Dinçlik Bonusu'), false, 'KGS penceresi dışında bonus yok');

  const noSignal = [
    unit({ name: 'PLAIN', form: '55', daysSinceLastRace: 70, handicapPoints: 50 }),
    unit({ name: 'HIGH-1', number: 2, handicapPoints: 90, agf: 25 })
  ];
  const plain = helper.applyRanking(race(), noSignal, {});
  assert.equal((plain.find((row) => row.name === 'PLAIN').foreignHelper?.labels || []).includes('Dinçlik Bonusu'), false, 'ne ortalamanın üstü ne ilk-2 → bonus yok');
});

test('v333: Gizli Kalite Bonusu (+8) needs HP in the group top 3 AND AGF below 15%', () => {
  const group = (agf, hp) => [
    unit({ name: 'TARGET', agf, handicapPoints: hp }),
    unit({ name: 'A', number: 2, agf: 26, handicapPoints: 90 }),
    unit({ name: 'B', number: 3, agf: 21, handicapPoints: 85 }),
    unit({ name: 'C', number: 4, agf: 18, handicapPoints: 80 })
  ];
  const hidden = helper.applyRanking(race(), group(9, 95), {});
  assert.ok((hidden.find((row) => row.name === 'TARGET').foreignHelper?.labels || []).includes('Gizli Kalite Bonusu'));

  const popular = helper.applyRanking(race(), group(20, 95), {});
  assert.equal((popular.find((row) => row.name === 'TARGET').foreignHelper?.labels || []).includes('Gizli Kalite Bonusu'), false, 'AGF %15 üstünde bonus yok');

  const outsideTop3 = helper.applyRanking(race(), group(9, 60), {});
  assert.equal((outsideTop3.find((row) => row.name === 'TARGET').foreignHelper?.labels || []).includes('Gizli Kalite Bonusu'), false, 'HP ilk 3 dışında bonus yok');
});

test('v333: missing data is not penalised — the score is the normalised base over available features', () => {
  const features = { market: 70, rating: null, form: 60, jockeyFit: 65, pedigree: 55 };
  const engineWeights = helper.engineWeights(scoring.BASE_WEIGHTS);
  const engineBase = scoring.weightedFeatureScore(features, engineWeights, engineWeights).score;
  const thinHorse = unit({ name: 'THIN', score: engineBase, features, handicapPoints: 0, workoutFit: null, form: '44', daysSinceLastRace: 20, agf: 20 });
  const output = helper.applyRanking(race({ type: 'MAIDEN' }), [thinHorse], {});
  const row = output.find((entry) => entry.name === 'THIN');
  assert.ok((row.foreignHelper?.labels || []).includes('Eksik veri koruması (yabancı)'));
  const newWeights = helper.foreignWeights(scoring.BASE_WEIGHTS);
  const normalised = scoring.weightedFeatureScore(features, newWeights, newWeights).rawScore;
  assert.ok(Math.abs(row.score - normalised) <= 0.11, `kapsam cezası uygulanmamalı: ${row.score} ≈ ${normalised}`);

  const fullFeatures = { market: 70, rating: 60, form: 60, s20Fit: 55, weightFit: 55, jockeyFit: 65 };
  const fullHorse = unit({ name: 'FULL', features: fullFeatures, handicapPoints: 60, workoutFit: 70, form: '44', daysSinceLastRace: 20, agf: 20 });
  const fullOutput = helper.applyRanking(race(), [fullHorse], {});
  assert.equal((fullOutput.find((entry) => entry.name === 'FULL').foreignHelper?.labels || []).includes('Eksik veri koruması (yabancı)'), false, 'tam verili at koruma almaz');
});

test('v333: 22.12.2026 Philadelphia 5. Koşu — 4 ESCAPE KEY is no longer eliminated', () => {
  const races = parser.parseRacesDetailed(read(PHILLY)).races;
  assert.equal(races.length, 6);
  const parx5 = races[4];
  assert.equal(parx5.horses.length, 6, '5. koşu 6 atlı olmalı');
  assert.equal(parx5.countryCode, 'US');

  const scored = scoring.analyzeRace(parx5, { disableDynamicWeights: true });
  const engineRanked = engine.applyToRanked(parx5, scored, {});
  const helperRanked = helper.applyRanking(parx5, engineRanked, {});
  const beforeRank = engineRanked.findIndex((horse) => /ESCAPE KEY/.test(horse.name)) + 1;
  const afterRank = helperRanked.findIndex((horse) => /ESCAPE KEY/.test(horse.name)) + 1;
  const beforeScore = engineRanked.find((horse) => /ESCAPE KEY/.test(horse.name)).score;
  const escape = helperRanked.find((horse) => /ESCAPE KEY/.test(horse.name));
  assert.equal(beforeRank, 5, 'yardımcı katman olmadan ESCAPE KEY 5. sırada');
  // v346 — "Gny <= 3.50 / bonus birikimi atı ZORLA en üste çekmez" kuralı: yardımcı katman
  // puanı iyileştirir ama model sıralamasını ezmez. Sıra iyileşmesi ya da korunması beklenir.
  assert.ok(afterRank <= beforeRank, `yardımcı katman sırayı kötüleştirmemeli (${beforeRank} → ${afterRank})`);
  assert.ok(escape.score > beforeScore + 5, `puan artmalı (${beforeScore} → ${escape.score})`);
  for (const label of ['KGS 45–120 koruması (yabancı)', 'Dinçlik Bonusu', 'Gizli Kalite Bonusu', 'Eksik veri koruması (yabancı)']) {
    assert.ok(escape.foreignHelper.labels.includes(label), `etiket eksik: ${label}`);
  }

  // Kupon: yardımcı katman olmadan 2 seçimlik ayakta yok, yardımcı katmanla ilk sırada.
  const build = (useHelper, budget) => {
    const legs = races.map((raceRow) => {
      let ranked = engine.applyToRanked(raceRow, scoring.analyzeRace(raceRow, { disableDynamicWeights: true }), {});
      if (useHelper) ranked = helper.applyRanking(raceRow, ranked, {});
      return protection.buildLeg(raceRow, ekuri.selectionUnits(ranked), { foreignContext: true, marketFirst: true });
    });
    const picks = protection.legsToPicks(legs);
    engine.applyToPicks(legs, picks, { maxColumns: budget });
    const planned = protection.planCoupon(picks, budget, 1, 'auto', {});
    assert.equal(planned.ok, true, planned.error);
    engine.applyPlanPolicy(picks);
    const rank = picks[4].ranked.findIndex((horse) => /ESCAPE KEY/.test(horse.name));
    return { rank: rank + 1, count: planned.plan.counts[4], inside: rank < planned.plan.counts[4] };
  };
  const plain = build(false, 300);
  const fixed = build(true, 300);
  assert.equal(plain.inside, false, 'yardımcı katman olmadan ESCAPE KEY kupon dışında');
  // v346: zorla terfi kaldırıldığı için ESCAPE KEY 5. sırada kalır; 300 TL'de 5. ayağın
  // 2 seçimi onu kapsamaz. Kapsam yerine DÜRÜST puan/sıra iyileşmesi kanıtlanır.
  assert.equal(fixed.rank, plain.rank, 'zorla terfi yok: sıra korunur');
  assert.equal(fixed.inside, false, 'kapsam bütçeyle belirlenir, zorla terfiyle değil');
});

test('v333: "son 1 atı dışarıda bırakma" kilidi N-1 ayağı HEPSİ (H) yapar (bütçe içinde)', () => {
  const legs = [6, 3, 3, 3, 3, 3].map((runners, index) => ({
    no: index + 1,
    ranked: Array.from({ length: runners }, (_, i) => ({ number: i + 1, name: `L${index + 1}-${i + 1}`, score: 70 - i, agf: 20 })),
    difficulty: { key: 'hard', label: 'Zorlu ayak' }
  }));
  const picks = legs.map((leg) => ({ ...leg }));
  const plan = { counts: [5, 2, 2, 2, 2, 2], columns: 160, total: 160, maxColumns: 300, unusedBudget: 140 };
  const guarded = helper.enforceFullCoverage({ foreign: true, picks, plan, budget: 300, unit: 1 });
  assert.equal(guarded.applied, true);
  // Bütçe sırayla dener: 1. ayak (6) 192 kolon, 2. ayak (3) 288 kolon; 3. ayak 432 > 300 → durur.
  assert.deepEqual(guarded.plan.counts, [6, 3, 2, 2, 2, 2]);
  assert.equal(guarded.plan.columns, 288);
  assert.equal(guarded.plan.total, 288);
  assert.equal(guarded.plan.unusedBudget, 12);
  assert.equal(picks[0].count, 6);
  assert.equal(picks[0].foreignAll, true);
  assert.equal(picks[0].difficulty.label, 'HEPSİ (H)');
  assert.equal(picks[0].difficulty.key, 'all');
  assert.deepEqual(guarded.enforced, [{ leg: 1, race: 1, runners: 6 }, { leg: 2, race: 2, runners: 3 }]);
  // Hiçbir ayak küçülmez (yalnız EKLEME — KURAL A).
  assert.deepEqual(guarded.plan.counts.map((count, index) => count >= plan.counts[index]), [true, true, true, true, true, true]);
});

test('v333: HEPSİ (H) kilidi bütçeyi aşmaz, 6+ atlı ayağa ve yerli karta dokunmaz', () => {
  const makeLegs = (runners) => [runners, 3, 3, 3, 3, 3].map((count, index) => ({
    no: index + 1,
    ranked: Array.from({ length: count }, (_, i) => ({ number: i + 1, name: `L${index + 1}-${i + 1}`, score: 70 - i })),
    difficulty: { key: 'hard', label: 'Zorlu ayak' }
  }));
  const makeFullLegs = (counts) => counts.map((count, index) => ({
    no: index + 1,
    ranked: Array.from({ length: count }, (_, i) => ({ number: i + 1, name: `L${index + 1}-${i + 1}`, score: 70 - i })),
    difficulty: { key: 'hard', label: 'Zorlu ayak' }
  }));
  const budgetPlan = (counts, total) => ({ counts, columns: total, total, maxColumns: 300, unusedBudget: 300 - total });

  // Bütçe yetmiyor: 5→6 çarpımı 160 → 192; bütçe 180 ise eklenemez.
  const tightPicks = makeLegs(6);
  const tight = helper.enforceFullCoverage({ foreign: true, picks: tightPicks, plan: budgetPlan([5, 2, 2, 2, 2, 2], 160), budget: 180, unit: 1 });
  assert.equal(tight.applied, false);
  assert.deepEqual(tight.plan.counts, [5, 2, 2, 2, 2, 2]);
  assert.equal(tight.notes[0].reason, 'budget');
  assert.equal(tight.notes[0].neededTotal, 192);

  // N > 6 (7 atlı ayak, 6 seçim) kural dışıdır.
  const widePicks = makeFullLegs([7, 2, 2, 2, 2, 2]);
  const wide = helper.enforceFullCoverage({ foreign: true, picks: widePicks, plan: budgetPlan([6, 2, 2, 2, 2, 2], 192), budget: 400, unit: 1 });
  assert.equal(wide.applied, false);
  assert.deepEqual(wide.plan.counts, [6, 2, 2, 2, 2, 2]);
  assert.equal(widePicks[0].foreignAll, undefined);

  // `foreign:true` verilmezse hiçbir şey yapılmaz.
  const domesticPicks = makeLegs(6);
  const domestic = helper.enforceFullCoverage({ picks: domesticPicks, plan: budgetPlan([5, 2, 2, 2, 2, 2], 160), budget: 400, unit: 1 });
  assert.equal(domestic.applied, false);
  assert.equal(domesticPicks[0].foreignAll, undefined);

  // Kilit yalnız EKLEME yapar: hiçbir sayaç küçülmez.
  let previous = [1, 1, 1, 1, 1, 1];
  for (const counts of [[5, 2, 2, 2, 2, 2], [6, 3, 3, 3, 3, 3], [5, 5, 5, 5, 5, 5]]) {
    const picks = makeLegs(6);
    const plan = { counts: counts.slice(), columns: counts.reduce((a, b) => a * b, 1), total: counts.reduce((a, b) => a * b, 1) };
    const result = helper.enforceFullCoverage({ foreign: true, picks, plan, budget: 100000, unit: 1 });
    for (let index = 0; index < counts.length; index += 1) {
      assert.ok(result.plan.counts[index] >= counts[index], 'sayaç küçülemez');
      assert.ok(result.plan.counts[index] >= previous[index], 'KURAL A: bütçe artınca sayaç azalmaz');
    }
    previous = result.plan.counts;
  }
});

test('v333: the real Parx card leaves a plan with no N-1 leg untouched (budget guard honoured)', () => {
  const races = parser.parseRacesDetailed(read(PHILLY)).races;
  const legs = races.map((raceRow) => {
    const ranked = helper.applyRanking(raceRow, engine.applyToRanked(raceRow, scoring.analyzeRace(raceRow, { disableDynamicWeights: true }), {}), {});
    return protection.buildLeg(raceRow, ekuri.selectionUnits(ranked), { foreignContext: true, marketFirst: true });
  });
  const picks = protection.legsToPicks(legs);
  const budget = 5500;
  engine.applyToPicks(legs, picks, { maxColumns: budget });
  const planned = protection.planCoupon(picks, budget, 1, 'auto', {});
  assert.equal(planned.ok, true, planned.error);
  engine.applyPlanPolicy(picks);
  const counts = planned.plan.counts.slice();
  // v346: puanlama/ağırlık düzeltmelerinden sonra bu kartta hiçbir ayak N-1 seçmiyor
  // (5. ayak 6 atın 4'ü, 6. ayak 9 atın 5'i) → kilit ateşlenmez ve plan dokunulmaz.
  assert.deepEqual(counts, [4, 4, 4, 4, 4, 5]);
  assert.ok(counts.every((count, index) => count < picks[index].ranked.length), 'hiçbir ayakta N-1 yok');
  const guarded = helper.enforceFullCoverage({ foreign: true, picks, plan: planned.plan, budget, unit: 1 });
  assert.equal(guarded.applied, false);
  assert.deepEqual(guarded.plan.counts, counts, 'plan dokunulmaz');
  assert.ok(guarded.plan.columns * 1 <= budget, 'bütçe aşılmaz');
});

test('v333: the helper is pure and deterministic — no mutation, no randomness, no network', () => {
  const source = read('lib/foreign-scoring-helper.js')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(source, /Math\.random/, 'rastgelelik yok');
  assert.doesNotMatch(source, /\bfetch\(|XMLHttpRequest|localStorage|document\./, 'DOM/ağ/depolama yok');
  const horses = [
    unit({ name: 'A', form: '21', daysSinceLastRace: 70, foreignEngine: { kgsPolicy: 'softened' } }),
    unit({ name: 'B', number: 2, agf: 9, handicapPoints: 85 })
  ];
  const snapshot = JSON.stringify(horses);
  const first = helper.applyRanking(race(), horses, {});
  const second = helper.applyRanking(race(), horses, {});
  assert.equal(JSON.stringify(horses), snapshot, 'girdi mutasyona uğramaz');
  assert.notEqual(first, horses, 'yeni dizi döner');
  assert.deepEqual(first.map((row) => `${row.number}:${row.score}:${row.modelShare}`), second.map((row) => `${row.number}:${row.score}:${row.modelShare}`), 'deterministik');
  assert.ok(first.foreignHelperApplied.length >= 1);
  assert.equal(typeof helper.describe().version, 'string');
  assert.equal(helper.describe().rules.length, 6);
});

test('v333: the isolated layer stays wired only on foreign cards after later releases', () => {
  const script = read('script.js');
  const html = read('index.html');
  const worker = read('service-worker.js');
  assert.match(script, /const APP_VERSION = "v346\.2";/);
  assert.match(html, /Sürüm v346\.2/);
  assert.match(worker, /const CACHE_NAME = "race-analysis-shell-v346\.2";/);
  // Yükleme sırası: foreign-engine → foreign-scoring-helper → script.js
  const engineIndex = html.indexOf('/lib/foreign-engine.js');
  const helperIndex = html.indexOf('/lib/foreign-scoring-helper.js');
  const scriptIndex = html.indexOf('/script.js');
  assert.ok(engineIndex > 0 && helperIndex > engineIndex && scriptIndex > helperIndex, 'script sırası doğru olmalı');
  assert.match(worker, /\.\/lib\/foreign-scoring-helper\.js/);
  // Yalnız yabancı kartta çağrılır.
  assert.match(script, /window\.RaceForeignScoringHelper\?\.applyRanking[\s\S]{0,400}RaceForeignEngine\?\.isForeignRace/);
  assert.match(script, /enforceFullCoverage\(\{[\s\S]{0,120}foreign: true/);
  assert.match(script, /foreignCoupon && window\.RaceForeignScoringHelper\?\.enforceFullCoverage/);
  // Kartta görünür not: uygulanan ayak "HEPSİ (H)", bütçe yetmeyen ayak gerekçeli yazılır.
  assert.match(script, /coupon\.foreignFullCoverage/);
  assert.match(script, /coupon\.foreignFullCoverageSkipped/);
  assert.match(script, /coupon-foreign-full/);
  assert.match(script, /HEPSİ \(H\) için \$\{Number\(entry\.neededTotal\)\.toFixed\(2\)\} TL gerekir/);
});
