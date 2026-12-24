// v338.0 — BAĞLAMSAL MUHAKEME + KENDİ KENDİNE ÖĞRENEN BAĞLAM HAFIZASI regresyon testi.
//
// Fikstür: 23.12.2026 Valparaiso (CHI) kartı, kullanıcının yapıştırdığı GERÇEK bülten.
// Kart 8 koşu / 88 at taşır, yabancıdır (birim 1.00 TL) ve 2. Altılı 3–8. koşulardır.
// Testler katmanın (a) doğru bağlam sinyallerini ürettiğini, (b) bütçeyi aşamadığını,
// (c) öğrenme hafızasının sınırlı ve deterministik olduğunu, (d) kupon matematiğine
// dokunmadığını pinler.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const ekuri = require('../lib/ekuri.js');
const unitPrice = require('../lib/unit-price.js');
const contextual = require('../lib/contextual-reasoning.js');
const learning = require('../lib/contextual-learning.js');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const CARD = read('fixtures/valparaiso-2026-12-23-real.txt');

function cardRaces() {
  const detailed = parser.parseRacesDetailed(CARD);
  return detailed.races.filter((race) => race.no >= 3);
}

function reportFor(race, options = {}) {
  const ranked = ekuri.selectionUnits(scoring.analyzeRace(race, { disableDynamicWeights: true }));
  return contextual.analyzeRace(race, ranked, { foreign: true, ...options });
}

function reportsFor(options = {}) {
  return cardRaces().map((race) => reportFor(race, options));
}

function signalIds(report) {
  return report.signals.map((signal) => signal.id);
}

test('v334: the real Valparaiso card parses as a 1.00 TL foreign card and the 2nd Altılı is races 3–8', () => {
  const detailed = parser.parseRacesDetailed(CARD);
  assert.equal(detailed.races.length, 8);
  assert.equal(detailed.races.reduce((sum, race) => sum + race.horses.length, 0), 88);
  assert.equal(detailed.warnings.length, 0);
  assert.equal((detailed.blockingWarnings || []).length, 0);
  const unit = unitPrice.resolveUnitPrice({ rawText: CARD });
  assert.equal(unit.price, 1);
  assert.equal(unit.foreign, true);
  const markets = detailed.races.map((race) => race.horses.filter((horse) => Number(horse.agf) > 0).length);
  assert.ok(markets.every((count) => count > 0), 'her koşuda AGF var');
});

test('v334: a net leg with a 1.05 favourite yields the aggressive banko suggestions', () => {
  const races = cardRaces();
  const race3 = races.find((race) => race.no === 3);
  const report = reportFor(race3);
  assert.equal(report.depth, 'net');
  assert.ok(report.topTwoShare >= 0.6, `ilk-2 AGF payı ${report.topTwoShare}`);
  assert.equal(report.banko, 8, 'BLACK HEAD (AGF %59, Ganyan 1.05) banko adayı');
  assert.ok(signalIds(report).includes(contextual.SIGNAL.BANKO_LOCK));
  // 1,05 oranlı lider "şişkin AGF" olarak işaretlenmez (Ganyan zaten en kısa).
  assert.ok(!signalIds(report).includes(contextual.SIGNAL.AGF_INFLATED));
  // Koşmaz at hiçbir sinyalde yok.
  assert.ok(!report.reasons.some((line) => /PELUKA/.test(line)));
});

test('v334: AGF–Ganyan uçurumu iki yönde de yakalanır (şişkin AGF / gizli piyasa)', () => {
  const reports = reportsFor();
  const byRace = new Map(reports.map((report) => [report.raceNo, report]));

  const inflated = (report) => report.signals.filter((signal) => signal.id === contextual.SIGNAL.AGF_INFLATED).flatMap((signal) => signal.numbers);
  const underpriced = (report) => report.signals.filter((signal) => signal.id === contextual.SIGNAL.MARKET_UNDERPRICED).flatMap((signal) => signal.numbers);

  assert.ok(inflated(byRace.get(4)).includes(9), '4. koşu LUCA BRASI: AGF %22 / Ganyan 6.75 → şişkin AGF');
  assert.ok(inflated(byRace.get(5)).includes(6), '5. koşu MAX ALL IN: AGF %20 / Ganyan 29.90 → şişkin AGF');
  assert.ok(inflated(byRace.get(6)).includes(4), '6. koşu TRUCO DE CARTAS: AGF %22 / Ganyan 9.20 → şişkin AGF');
  assert.ok(inflated(byRace.get(8)).includes(4), '8. koşu PEGALE MAS ekürisi: AGF %44 / Ganyan 9.00 → şişkin AGF');
  assert.ok(inflated(byRace.get(8)).includes(2), '8. koşu MARENGO: AGF %14 / Ganyan 12.60 → şişkin AGF');

  assert.ok(underpriced(byRace.get(6)).includes(8), '6. koşu CLACO: Ganyan 4.95 / AGF %5 → gizli piyasa');
  for (const number of [1, 3, 7, 9]) {
    assert.ok(underpriced(byRace.get(8)).includes(number), `8. koşu ${number}: Ganyan 3.70 / AGF dar → gizli piyasa`);
  }
  // Uzun oranlı (Ganyan > 6) atlar "gizli piyasa" sayılmaz.
  assert.ok(!underpriced(byRace.get(3)).includes(9), '28.35 oranlı CELEBRA LA VIDA aday değil');
});

test('v334: pool depth, coupled-entry efficiency and extreme KGS are read from the real card', () => {
  const reports = reportsFor();
  const byRace = new Map(reports.map((report) => [report.raceNo, report]));

  assert.equal(byRace.get(4).depth, 'dağınık');
  assert.equal(byRace.get(5).depth, 'dağınık');
  assert.equal(byRace.get(6).depth, 'dağınık');
  assert.equal(byRace.get(3).depth, 'net');

  const ekuri8 = byRace.get(8).signals.find((signal) => signal.id === contextual.SIGNAL.EKURI_EFFICIENCY);
  assert.ok(ekuri8, '8. koşuda eküri verimliliği sinyali var');
  assert.deepEqual([...ekuri8.numbers].sort((a, b) => a - b), [4, 8, 10]);
  assert.match(ekuri8.text, /%4[0-9]/);

  const ekuri7 = byRace.get(7).signals.find((signal) => signal.id === contextual.SIGNAL.EKURI_EFFICIENCY);
  assert.deepEqual([...ekuri7.numbers].sort((a, b) => a - b), [3, 4]);

  const kgs7 = byRace.get(7).signals.find((signal) => signal.id === contextual.SIGNAL.KGS_EXTREME);
  assert.ok(kgs7, '7. koşuda uzun ara sinyali var');
  assert.equal(kgs7.tone, 'risk');
  assert.ok(kgs7.numbers.includes(6), 'MIL BESOS AMANDA 399 gün');
  assert.match(kgs7.text, /399 gün/);

  // KGS 365+ olan at banko yapılmaz: lider olsa bile banko null kalır.
  const synthetic = contextual.analyzeRace(
    { no: 99, horses: [{}, {}, {}, {}, {}, {}] },
    [
      { number: 1, name: 'LIDER', agf: 70, odds: 1.2, daysSinceLastRace: 400 },
      { number: 2, name: 'IKINCI', agf: 20, odds: 4, daysSinceLastRace: 14 },
      { number: 3, name: 'UCUNCU', agf: 10, odds: 9, daysSinceLastRace: 14 }
    ],
    { foreign: true }
  );
  assert.equal(synthetic.banko, null, 'KGS 400 günlük lider banko olamaz');
  assert.ok(signalIds(synthetic).includes(contextual.SIGNAL.KGS_EXTREME));
});

test('v334: the suggested shape is advisory, deterministic and can never exceed the budget', () => {
  const reports = reportsFor();
  const shape = contextual.suggestShape(reports, { budget: 96, unit: 1 });
  assert.equal(shape.ok, true);
  assert.equal(shape.counts.length, 6);
  assert.equal(shape.columns, 96);
  assert.equal(shape.total, 96);
  assert.equal(shape.counts[0], 1, '3. koşu banko önerisi tek at');
  assert.equal(shape.counts.reduce((product, count) => product * count, 1), shape.columns);
  assert.ok(shape.columns * 1 <= 96);

  const check = contextual.validateShape(shape.counts, reports.map((report) => report.units.length), { budget: 96, unit: 1 });
  assert.equal(check.ok, true);

  // Bütçe güvenli tabanın altındaysa öneri üretilmez (sessiz kırpma yok).
  const tooTight = contextual.suggestShape(reports, { budget: 20, unit: 1 });
  assert.equal(tooTight.ok, false);
  assert.equal(tooTight.reason, 'budget');

  // Güvenlik filtresi: bütçe aşımı ve sınır dışı seçim reddedilir.
  assert.equal(contextual.validateShape([2, 2, 2, 2, 2, 7], [20, 20, 20, 20, 20, 20], { budget: 96, unit: 1 }).ok, false);
  assert.equal(contextual.validateShape([3, 3, 3, 3, 3, 3], [20, 20, 20, 20, 20, 20], { budget: 96, unit: 1 }).reason, 'budget');
  assert.equal(contextual.validateShape([0, 2, 2, 2, 2, 2], [20, 20, 20, 20, 20, 20], { budget: 96, unit: 1 }).reason, 'bounds');

  // Determinizm: aynı girdi aynı öneri.
  const again = contextual.suggestShape(reportsFor(), { budget: 96, unit: 1 });
  assert.deepEqual(again, shape);
});

test('v334: the layer is pure — no DOM, network, storage, clock or randomness — and never mutates input', () => {
  for (const file of ['lib/contextual-reasoning.js', 'lib/contextual-learning.js']) {
    const source = read(file);
    assert.ok(!/Math\.random/.test(source), `${file}: Math.random yok`);
    assert.ok(!/new Date\(|Date\.now\(/.test(source), `${file}: saat okunmaz`);
    assert.ok(!/fetch\(|XMLHttpRequest|localStorage|indexedDB|document\./.test(source), `${file}: DOM/ağ/depolama yok`);
  }
  const race = cardRaces()[0];
  const ranked = ekuri.selectionUnits(scoring.analyzeRace(race, { disableDynamicWeights: true }));
  const before = JSON.stringify(ranked);
  const first = contextual.analyzeRace(race, ranked, { foreign: true });
  const second = contextual.analyzeRace(race, ranked, { foreign: true });
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(ranked), before, 'girdi mutasyona uğramaz');
});

test('v334: the learning memory counts signal hits, stays bounded and only re-orders advice', () => {
  const memory = learning.emptyMemory('2026-12-23T00:00:00.000Z');
  const outcome = (winner, numbers, extra = {}) => ({
    winner,
    countryCode: 'CL',
    contextual: { signals: [{ id: contextual.SIGNAL.AGF_INFLATED, numbers }, { id: contextual.SIGNAL.MARKET_UNDERPRICED, numbers }] },
    ...extra
  });

  // "Şişkin AGF" doğru = işaretlenen at kaybetti; "gizli piyasa" doğru = işaretlenen at kazandı.
  const correct = learning.recordOutcome(memory, outcome(5, [1, 2]));
  assert.equal(correct.recorded, 2);
  assert.equal(correct.memory.signals.agf_inflated.samples, 1);
  assert.equal(correct.memory.signals.agf_inflated.hits, 1);
  assert.equal(correct.memory.signals.market_underpriced.hits, 0);
  assert.equal(correct.memory.signals.agf_inflated.foreign.samples, 1);

  const wrong = learning.recordOutcome(memory, outcome(1, [1, 2]));
  assert.equal(wrong.memory.signals.agf_inflated.hits, 0);
  assert.equal(wrong.memory.signals.market_underpriced.hits, 1);

  // Örneklem eşiği: 12'nin altında çarpan 1.00.
  let small = learning.emptyMemory();
  for (let index = 0; index < 11; index += 1) small = learning.recordOutcome(small, outcome(9, [1])).memory;
  assert.equal(learning.calibrate(small).agf_inflated.multiplier, 1);
  assert.equal(learning.calibrate(small).agf_inflated.ready, false);

  // 12 doğru → çarpan üst sınırda; 12 yanlış → alt sınırda.
  let allHit = learning.emptyMemory();
  for (let index = 0; index < 12; index += 1) allHit = learning.recordOutcome(allHit, outcome(9, [1])).memory;
  assert.equal(learning.calibrate(allHit).agf_inflated.ready, true);
  assert.ok(learning.calibrate(allHit).agf_inflated.multiplier <= learning.MAX_MULTIPLIER);
  assert.ok(learning.calibrate(allHit).agf_inflated.multiplier > 1);

  let allMiss = learning.emptyMemory();
  for (let index = 0; index < 12; index += 1) allMiss = learning.recordOutcome(allMiss, outcome(1, [1])).memory;
  assert.ok(learning.calibrate(allMiss).agf_inflated.multiplier >= learning.MIN_MULTIPLIER);
  assert.ok(learning.calibrate(allMiss).agf_inflated.multiplier < 1);

  // Öğrenme yalnız öneriyi sıralar: düşük çarpanda "gizli piyasa" ek kapsama adayı üretilmez.
  const race6 = cardRaces().find((race) => race.no === 6);
  const without = reportFor(race6);
  assert.ok(without.extraCoverage.includes(8));
  const suppressed = reportFor(race6, { learning: { market_underpriced: { multiplier: 0.5 } } });
  assert.deepEqual(suppressed.extraCoverage, []);
  // Sinyal metni değişmez, yalnız öneri süzülür; skor/kupon üretilmez.
  assert.deepEqual(suppressed.signals, without.signals);

  // rankCandidates deterministik ve çarpana göre sıralı.
  const ranked = learning.rankCandidates(allHit, [
    { number: 3, blend: 0.2, signalId: contextual.SIGNAL.MARKET_UNDERPRICED },
    { number: 4, blend: 0.1, signalId: contextual.SIGNAL.AGF_INFLATED }
  ]);
  // agf_inflated 12/12 doğru → çarpan > 1; market_underpriced örneklemsiz → 1.00.
  assert.deepEqual(ranked.map((item) => item.number), [4, 3]);
  const sameSignal = learning.rankCandidates(allHit, [
    { number: 9, blend: 0.1, signalId: contextual.SIGNAL.AGF_INFLATED },
    { number: 7, blend: 0.3, signalId: contextual.SIGNAL.AGF_INFLATED }
  ]);
  assert.deepEqual(sameSignal.map((item) => item.number), [7, 9], 'aynı sinyalde harman payı belirler');

  const summary = learning.summarize(allHit);
  assert.equal(summary.rows.length, learning.SIGNALS.length);
  assert.equal(summary.totalSamples, 24);
  assert.ok(summary.calibrated >= 1);
});

test('v334: learning outside the advice path cannot touch the deterministic coupon', () => {
  const script = read('script.js');
  // Kupon kurma gövdesi bağlamsal katmanı çağırmaz: tek dağıtıcı ve bütçe matematiği korunur.
  const buildCouponBody = script.slice(script.indexOf('function buildCoupon('), script.indexOf('function buildCoupon(') + 6000);
  assert.ok(!/contextual/i.test(buildCouponBody), 'buildCoupon bağlamsal katmana bağlı değil');
  const picksBody = script.slice(script.indexOf('function couponLegsForRaces('), script.indexOf('function buildCouponPicks('));
  assert.ok(!/contextual/i.test(picksBody), 'ayak/seçim üretimi bağlamsal katmana bağlı değil');
  // Çekirdek dosyalar dondurulmuş manifestte kalır; yeni modüller orada DEĞİL.
  const frozen = JSON.parse(read('lib/frozen-manifest.json'));
  const files = Object.keys(frozen.files || frozen);
  assert.ok(files.length >= 18);
  assert.ok(!files.includes('lib/contextual-reasoning.js'));
  assert.ok(!files.includes('lib/contextual-learning.js'));
});

test('v334: the layer ships as v341.0 with UI, learning-status and service-worker wiring', () => {
  const script = read('script.js');
  const html = read('index.html');
  const worker = read('service-worker.js');

  assert.match(script, /const APP_VERSION = "v341\.0";/);
  assert.match(html, /Sürüm v341\.0/);
  assert.match(worker, /const CACHE_NAME = "race-analysis-shell-v341\.0";/);
  assert.match(worker, /\.\/lib\/contextual-reasoning\.js/);
  assert.match(worker, /\.\/lib\/contextual-learning\.js/);

  // Yükleme sırası: contextual-reasoning → contextual-learning → script.js
  const reasoningIndex = html.indexOf('/lib/contextual-reasoning.js');
  const learningIndex = html.indexOf('/lib/contextual-learning.js');
  const scriptIndex = html.indexOf('/script.js');
  assert.ok(reasoningIndex > 0 && learningIndex > reasoningIndex && scriptIndex > learningIndex);

  // Arayüz: koşu kartı ve kupon kartı gerekçeleri + öğrenme hafızası durumu.
  assert.match(script, /function contextualRaceMarkup\(race, ranked\)/);
  assert.match(script, /const contextualNote = contextualRaceMarkup\(race, ranked\);/);
  assert.match(script, /const contextualBlock = contextualCouponMarkup\(coupon\);/);
  assert.match(script, /window\.RaceContextualLearning\.recordOutcomes\(state\.contextualMemory, outcomes/);
  assert.match(html, /id="contextualLearningStatus"/);
  assert.match(script, /contextualEl\.innerHTML = contextualLearningStatusMarkup\(\)/);
  assert.match(script, /data-contextual="1"/);
  assert.match(html, /\.contextual-reasons\{/);
  // Öğrenme izi tahmine ve sonuca yazılır (sonuç yoksa sinyal değerlendirilmez).
  assert.match(script, /contextual: window\.RaceErrorBoundary\?\.guard\("contextualSnapshot"/);
  assert.match(script, /contextual: prediction\.contextual \|\| null/);
});
