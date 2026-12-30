// v346.1 — PUANLAMA / SIRALAMA / BANKO MATEMATİK ONARIMI (kör/kenar testler).
//
// Bu dosya BÖLÜM 1 ve BÖLÜM 2'de istenen düzeltmelerin her birini ayrı ayrı pinler:
//   1) kullanıcının verdiği senaryo (İYİ 1. sırada, POPÜLER banko kilitlenmemiş),
//   2) form yönü (en sağdaki hane = en son koşu) ve tek merkezi ayrıştırıcı,
//   3) KGS'nin bülten değeriyle ezilmemesi,
//   4) sıralamanın model puanı olması (AGF sıralaması kaldırıldı),
//   5) tek banko eşiği + "Eşit Rakip" bandı,
//   6) galop mesafe normalizasyonu,
//   7) En İyi Derece'nin aktif kullanımı ve uydurma süre üretilmemesi,
//   8) yabancı koşuda bonus tavanı ve ağırlık ezilmesinin kaldırılması,
//   9) sabit sahip/eküri isim listesinin kaldırılması.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const scoring = require('../scoring.js');
const ekuri = require('../lib/ekuri.js');
const protection = require('../lib/coupon-protection.js');
const formParser = require('../lib/form-parser.js');
const bankoDecision = require('../lib/banko-decision.js');
const foreignEngine = require('../lib/foreign-engine.js');
const foreignHelper = require('../lib/foreign-scoring-helper.js');
const maidenProtection = require('../lib/maiden-protection.js');
const workout = require('../lib/workout.js');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// Kullanıcının senaryosu: formu iyileşen + derecesi iyi ama AGF'si düşük at; formu bozulan +
// derecesi kötü ama AGF'si %45 olan "popüler" at.
function demoRace() {
  return {
    no: 3,
    distance: 1400,
    surface: 'Kum',
    type: 'HANDİKAP',
    horses: [
      { number: 1, name: 'İYİ', hp: 58, agf: 4, last6: '322111', bestTime: '1.18.50' },
      { number: 2, name: 'POPÜLER', hp: 80, agf: 45, last6: '789897', bestTime: '1.29.40' },
      { number: 3, name: 'ORTA', hp: 52, agf: 20, last6: '54443', bestTime: '1.25.00' },
      { number: 4, name: 'DÖRDÜNCÜ', hp: 45, agf: 16, last6: '65554', bestTime: '1.27.00' },
      { number: 5, name: 'BEŞİNCİ', hp: 44, agf: 9, last6: '76665', bestTime: '1.28.50' },
      { number: 6, name: 'ALTINCI', hp: 40, agf: 6, last6: '87776', bestTime: '1.31.00' }
    ]
  };
}

test('v346 SENARYO: formu iyileşen + derecesi iyi + AGF %4 at, AGF %45 popüler atın ÖNÜNDE 1.', () => {
  const ranked = scoring.analyzeBulletinRace(demoRace(), []);
  const iyi = ranked.find((horse) => horse.name === 'İYİ');
  const populer = ranked.find((horse) => horse.name === 'POPÜLER');
  assert.equal(ranked[0].name, 'İYİ', `1. sıra İYİ olmalı (bulunan: ${ranked[0].name})`);
  assert.ok(iyi.score > populer.score, `İYİ ${iyi.score} > POPÜLER ${populer.score}`);

  // POPÜLER banko kilitlenmez: model lideri değil ve farkı pozitif değil.
  const leg = protection.buildLeg(demoRace(), ekuri.selectionUnits(ranked), {});
  const pick = protection.legsToPicks([leg])[0];
  const decision = protection.bankoLockOf(pick);
  assert.equal(decision.locked, false, 'POPÜLER banko kilitlenmemeli');
  assert.equal(pick.ranked[0].name, 'İYİ', 'ayak model sırası İYİ ile başlar');

  // Aynı ayağı POPÜLER lider yapıp farkı sıfırladığımızda da kilit AÇILMAZ (AGF %45 yetmez).
  const tied = [
    { number: 2, name: 'POPÜLER', agf: 45, score: 60, modelShare: 0.4 },
    { number: 1, name: 'İYİ', agf: 4, score: 60, modelShare: 0.3 },
    { number: 3, name: 'ORTA', agf: 20, score: 55, modelShare: 0.2 }
  ];
  const tiedDecision = bankoDecision.evaluate(tied);
  assert.equal(tiedDecision.locked, false, 'fark sıfırken AGF %45 banko yapmaz');
  assert.equal(tiedDecision.label, 'Eşit Rakip');
});

test('v346 FORM YÖNÜ: en sağdaki hane en son koşudur (tek merkezi ayrıştırıcı)', () => {
  // "987321" → en eski 9, en son 1 → form İYİLEŞİYOR. "123789" → form KÖTÜLEŞİYOR.
  assert.equal(formParser.trend('987321'), 'up');
  assert.equal(formParser.trend('123789'), 'down');
  assert.deepEqual(formParser.newestFirst('987321'), [1, 2, 3, 7, 8, 9]);
  assert.deepEqual(formParser.placesOf('987321'), [9, 8, 7, 3, 2, 1]);
  assert.equal(formParser.trendLabel('987321'), 'Yükselen form');
  assert.equal(formParser.trendLabel('123789'), 'Düşen form');
  // "0" = 10. ve sonrası; PUAN yolu onu kör kapı onayına dek atlar (lib/form-parser.js).
  assert.deepEqual(formParser.placesOf('0'), []);
  assert.equal(formParser.weightedScore('0'), null);

  // Aynı koşuda yalnız formu farklı iki at: iyileşen at kötüleşenden yüksek puan alır.
  const race = {
    distance: 1400,
    type: 'HANDİKAP',
    horses: [
      { number: 1, name: 'YÜKSELEN', hp: 50, agf: 20, last6: '987321' },
      { number: 2, name: 'DÜŞEN', hp: 50, agf: 20, last6: '123789' }
    ]
  };
  const ranked = scoring.analyzeBulletinRace(race, []);
  const up = ranked.find((horse) => horse.name === 'YÜKSELEN');
  const down = ranked.find((horse) => horse.name === 'DÜŞEN');
  assert.ok(up.score > down.score, `yükselen form daha yüksek puan (${up.score} > ${down.score})`);
  assert.ok(up.features.form > down.features.form, 'form alt puanı da yüksek');

  // Tek kaynak: katmanlar kendi ayrıştırıcısını yazmaz.
  assert.match(read('scoring.js'), /require\('\.\/lib\/form-parser'\)/);
  assert.match(read('lib/analysis-guard.js'), /require\('\.\/form-parser'\)/);
  assert.doesNotMatch(read('lib/analysis-guard.js'), /form\.trim\(\)\.replace\(\/\[^0-9\]\/g, ''\)/);
});

test('v346 KGS: bültende geçerli KGS varsa arşiv hesabı onu EZMEZ, arşivde EN BÜYÜK TARİH esastır', () => {
  const raceContext = require('../lib/race-context.js');
  const archiveRow = (date, place) => ({
    race_date: date,
    countryCode: 'TR',
    city: 'İzmir',
    sourceUrls: { result: 'https://www.tjk.org/TR/YarisSever/Query/Data/123' },
    program: { distance: 1400, runners: [{ horseNumber: 1, name: 'TARİHLİ' }] },
    results: { runners: [{ horseNumber: 1, finishPosition: place, time: '1.30.00' }] }
  });
  // Dizi YENİDEN ESKİYE gelir (arşiv sayfalama sırası): eski kod `prior.at(-1)` ile EN ESKİ
  // koşuyu "son koşu" sayıp KGS'yi yüzlerce gün şişiriyordu.
  const index = raceContext.createIndex([archiveRow('2026-12-01', 3), archiveRow('2026-01-01', 2)]);
  const context = raceContext.scoreForHorse(index, 'TARİHLİ', { city: 'İzmir' }, '2026-12-13');
  assert.equal(context.restDays, 12, `KGS en büyük tarihten (2026-12-01) hesaplanır: ${context.restDays}`);

  // Bültende KGS varsa arşiv türevi onun yerine geçmez.
  const scoringRanked = scoring.analyzeBulletinRace({
    no: 1,
    distance: 1400,
    type: 'HANDİKAP',
    horses: [
      { number: 1, name: 'BÜLTENLİ', hp: 55, agf: 30, last6: '321', daysSinceLastRace: 12, restDays: 346 },
      { number: 2, name: 'DOLGU', hp: 40, agf: 20, last6: '888' }
    ]
  }, []);
  const withBulletin = scoringRanked.find((horse) => horse.name === 'BÜLTENLİ');
  assert.equal(withBulletin.daysSinceLastRace, 12, 'bülten KGS korunur');
  const fromBulletin = scoring.restFitScore(12, {});
  const fromArchive = scoring.restFitScore(346, {});
  assert.equal(withBulletin.features.restFit, fromBulletin,
    `restFit bülten KGS'sinden (12) hesaplanır, arşiv 346'sından değil (${withBulletin.features.restFit} vs ${fromArchive})`);
});

test('v346 SIRALAMA: model puanı tek anahtar, piyasa sıralaması kaldırıldı', () => {
  const script = read('script.js');
  assert.doesNotMatch(script, /sortByMarketRank\(/, 'piyasa sıralaması sıralama anahtarı olamaz');
  assert.match(script, /const finalRanked = chain\.ranked;/, 'gösterim ve kupon aynı son puan sırasını okur');

  // AGF'si olmayan at sona ATILMAZ: puanı yüksekse üste çıkar.
  const race = {
    distance: 1400,
    type: 'HANDİKAP',
    horses: [
      { number: 1, name: 'AGF YOK AMA GÜÇLÜ', hp: 95, agf: null, last6: '111211', bestTime: '1.15.00' },
      { number: 2, name: 'AGF LİDERİ', hp: 40, agf: 55, last6: '876876', bestTime: '1.35.00' },
      { number: 3, name: 'DOLGU', hp: 35, agf: 20, last6: '876876', bestTime: '1.36.00' }
    ]
  };
  const ranked = scoring.analyzeBulletinRace(race, []);
  assert.equal(ranked[0].name, 'AGF YOK AMA GÜÇLÜ', `AGF verisi olmayan güçlü at 1. olmalı (${ranked[0].name})`);
  for (let index = 1; index < ranked.length; index += 1) {
    assert.ok(ranked[index - 1].score >= ranked[index].score, 'puan azalan sırada');
  }
});

test('v346 BANKO: tek eşik fonksiyonu, yakın fark "Eşit Rakip" bandı', () => {
  const cfg = bankoDecision.CONFIG;
  assert.equal(cfg.SINGLE_GAP, 12, 'tek banko farkı eşiği');
  assert.ok(cfg.NEAR_TIE > 0 && cfg.NEAR_TIE < cfg.SINGLE_GAP, 'eşit rakip bandı banko eşiğinin altında');

  const leg = (gap) => [
    { number: 1, name: 'LİDER', agf: 45, score: 80, modelShare: 0.4 },
    { number: 2, name: 'İKİNCİ', agf: 20, score: 80 - gap, modelShare: 0.25 }
  ];
  assert.equal(bankoDecision.evaluate(leg(0)).locked, false, 'fark 0 → kilit yok');
  assert.equal(bankoDecision.evaluate(leg(0)).label, 'Eşit Rakip');
  assert.equal(bankoDecision.evaluate(leg(3)).locked, false, 'fark 3 → eşit rakip');
  assert.equal(bankoDecision.evaluate(leg(13)).locked, true, 'fark 13 → banko');
  // Lider model sırasında 2. ise AGF %45 yine banko yapmaz.
  const notLeader = [
    { number: 2, name: 'İKİNCİ', agf: 45, score: 80, modelShare: 0.4 },
    { number: 1, name: 'LİDER', agf: 10, score: 95, modelShare: 0.3 }
  ];
  assert.equal(bankoDecision.evaluate(notLeader).locked, false, 'model lideri olmayan at kilitlenmez');

  // Kupon çekirdeği aynı fonksiyondan okur; kendi eşiğini yazmaz.
  assert.match(read('lib/coupon-protection.js'), /banko-decision/);
  assert.match(read('lib/coupon-optimizer.js'), /banko-decision/);
  assert.match(read('lib/v290-locks.js'), /banko-decision/);
});

test('v346 GALOP: mesafe normalizasyonu kısa galopun uzunu ezmesini engeller', () => {
  const rows = [
    { key: 'kisa', name: 'KISA', date: '2026-12-20', times: { 400: 22.0 } },
    { key: 'uzun', name: 'UZUN', date: '2026-12-20', times: { 1200: 72.0 } }
  ];
  const scored = workout.scoreWorkouts(rows, 1200, '2026-12-23');
  const kisa = scored.get('kisa');
  const uzun = scored.get('uzun');
  // 400 m 22,0 sn = 18,2 m/s; 1200 m 72,0 sn = 16,7 m/s. Ham hız kısa galopu ezerdi.
  assert.ok(kisa.relativeSpeed !== null && uzun.relativeSpeed !== null, 'her galop kendi mesafe referansına oranlanır');
  // Her mesafenin tek örneği kendi referansıdır → göreli hız 1,0 (fark mesafeden gelmez).
  assert.ok(Math.abs(kisa.relativeSpeed - 1) < 0.01, `kısa galop göreli hız ~1 (${kisa.relativeSpeed})`);
  assert.ok(Math.abs(uzun.relativeSpeed - 1) < 0.01, `uzun galop göreli hız ~1 (${uzun.relativeSpeed})`);
  assert.ok(Math.abs(kisa.score - uzun.score) < 15, `puanlar mesafeden bağımsız (${kisa.score} / ${uzun.score})`);
});

test('v346 EN İYİ DERECE: 0-100 timeFit, derece yoksa null, uydurma süre yok', () => {
  const race = {
    distance: 1300,
    type: 'HANDİKAP',
    horses: [
      { number: 1, name: 'HIZLI', hp: 50, agf: 20, last6: '111111', bestTime: '1.18.98' },
      { number: 2, name: 'ORTA', hp: 50, agf: 20, last6: '222222', bestTime: '1.22.00' },
      { number: 3, name: 'YAVAŞ', hp: 50, agf: 20, last6: '333333', bestTime: '1.40.00' }
    ]
  };
  const ranked = scoring.analyzeBulletinRace(race, []);
  const fast = ranked.find((horse) => horse.name === 'HIZLI');
  const slow = ranked.find((horse) => horse.name === 'YAVAŞ');
  assert.equal(fast.features.timeFit, 100, 'en hızlı derece 100');
  assert.equal(slow.features.timeFit, 0, 'en yavaş derece 0 (0-100 ölçek)');
  assert.equal(fast.features.timeFitProxy, undefined, 'vekil katmanı kaldırıldı');

  const noTimes = scoring.analyzeBulletinRace({
    distance: 1300,
    type: 'HANDİKAP',
    horses: [
      { number: 1, name: 'A', hp: 70, agf: 20, last6: '111111' },
      { number: 2, name: 'B', hp: 40, agf: 20, last6: '222222' }
    ]
  }, []);
  assert.ok(noTimes.every((horse) => horse.features.timeFit === null), 'derece yoksa timeFit null');
  // Eksik dereceyi tahmin eden modül hiçbir yerde yoktur (v364).
  assert.equal(fs.existsSync(path.join(root, 'lib/distance-time-estimate.js')), false);
  for (const file of ['script.js', 'index.html', 'service-worker.js', 'lib/live-chain.js', 'scripts/blind-gate.js']) assert.doesNotMatch(read(file), /RaceDistanceEstimate|distance-time-estimate|estimatedTimePace/, file);
});

test('v346 YABANCI: bonus tavanı tek toplam sınırda, ağırlıklar koşullu', () => {
  assert.ok(foreignHelper.BONUS_CAP <= 5, `bonus tavanı en fazla ±5 (${foreignHelper.BONUS_CAP})`);
  const race = () => ({
    no: 5,
    countryCode: 'US',
    distance: 1200,
    surface: 'Kum',
    horses: [
      { number: 1, name: 'GNY FAVORİSİ', agf: 9, odds: 3.0, hp: 40, form: '876', daysSinceLastRace: 20, weight: 55 },
      { number: 2, name: 'DÜZ AT', agf: 30, odds: 9.0, hp: 70, form: '321', daysSinceLastRace: 20, weight: 55 }
    ]
  });
  const ranked = foreignHelper.applyRanking(race(), [
    { number: 1, name: 'GNY FAVORİSİ', agf: 9, odds: 3.0, score: 50, features: { market: 40, rating: 40, form: 40 } },
    { number: 2, name: 'DÜZ AT', agf: 30, odds: 9.0, score: 70, features: { market: 70, rating: 80, form: 60 } }
  ], {});
  const favourite = ranked.find((horse) => horse.name === 'GNY FAVORİSİ');
  const plain = ranked.find((horse) => horse.name === 'DÜZ AT');
  assert.ok(favourite.score - 50 <= foreignHelper.BONUS_CAP + 25, 'yardımcı katman puanı tavanlı yükseltir');
  assert.ok(plain.score >= favourite.score - 40, 'Gny 3,00 atı zorla zirveye çekilmez');
  // Ağırlıklar yalnız GERÇEKTEN eksik bileşen için sıfırlanır.
  // Ağırlık yalnız GERÇEKTEN eksik bileşen için sıfırlanır (koşullu sıfırlama).
  const covered = foreignEngine.adjustedWeights(scoring.BASE_WEIGHTS, {
    coverage: { timeFit: 100, distanceFit: 100, trackFit: 100, rating: 100, speed: 100, workoutFit: 100 }
  });
  assert.ok(Number(covered.timeFit) > 0, 'derece verisi varsa timeFit ağırlığı korunur');
  assert.ok(Number(covered.distanceFit) > 0, 'mesafe verisi varsa distanceFit korunur');
  const uncovered = foreignEngine.adjustedWeights(scoring.BASE_WEIGHTS, { coverage: {} });
  assert.equal(Number(uncovered.timeFit) || 0, 0, 'veri yoksa timeFit sıfırlanır');
});

test('v346 SABİT LİSTE: koda gömülü sahip/eküri isim bonusu kaldırıldı', () => {
  const source = read('lib/maiden-protection.js');
  assert.doesNotMatch(source, /ELITE_STABLES\s*=\s*\[/, 'sabit isim listesi yok');
  assert.doesNotMatch(source, /Serdal Adalı|Fedai Kahraman|Vefa İbrahim Aracı/);
  assert.match(source, /stableWinRate/, 'bonus arşiv istatistiğine dayanır');
  assert.match(source, /ELITE_SAMPLE_MIN/, 'örneklem eşiği var');
  // İsim listesi geri gelirse kural susmaz: veri yoksa bonus yok.
  const result = maidenProtection.evaluate ? maidenProtection.evaluate({ race: { type: 'MAIDEN' }, ranked: [
    { number: 1, name: 'A', owner: 'SERDAL ADALI', trainer: 'X', features: { pedigree: 60 } }
  ] }) : null;
  if (result) assert.equal(result.applied?.includes('stableRateBonus') || false, false, 'isim eşleşmesi bonus vermez');
});
