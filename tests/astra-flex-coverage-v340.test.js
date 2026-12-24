// v340.0 — ESNEK BAĞLAMSAL MUHAKEME + AYAK DÜZEYİNDE AKILLI KAPSAM testleri.
//
// Kapsam:
//  1) Determinizm + girdi mutasyonsuzluğu (aynı girdi → bayt-eşit rapor; buildReport girdiyi yazmaz).
//  2) Esnek tartım: dört aile (sıklet/tempo/sınıf/pist) birlikte tartılır; veri yoksa `null`.
//     Güçlü kanıt birleşimi (≥3 aile ≥60) inisiyatif üretir; tek aile ile ısrar edilmez (yetersiz veri).
//  3) Ayak kapsamı: TEMİZ ONAYLI ayakta daraltma (banko/çatı), RİSKLİ ayakta büyük kurguda sürpriz
//     adayı, bütçe yetmezse küçük kurguda güvenli alternatif, hiçbiri sığmazsa "koru".
//  4) Kapsam aritmetiği: kolon = sayaçların çarpımı oranı, TL = kolon × birim fiyat, delta tutarlı.
//  5) Danışmanlık sınırı: kupon matematiği değişmez (raporda not + kaynak taraması).
//  6) API istemi kuralları (10 esnek muhakeme, 11 ayak kapsamı) + `local_core.coverage` taşınır.
//  7) Arayüz kablolaması: panel esnek tartım & kapsam bloğunu basar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const core = require('../lib/local-astra-core.js');
const astra = require('../lib/astra-orchestrator.js');
const api = require('../api/astra-orchestrator.js');
const parser = require('../parser.js');
const scoring = require('../scoring.js');

function horse(overrides = {}) {
  return {
    n: 1,
    name: 'AT',
    rank: 1,
    score: 70,
    kg: 56,
    kgs: 20,
    form: '123',
    stall: 3,
    marketRank: 1,
    coverage: 80,
    timePace: 60,
    features: {},
    ...overrides
  };
}

function legInput(overrides = {}) {
  return {
    leg: 1,
    race: 1,
    type: 'Handikap 15',
    distance: 1600,
    surface: 'Kum',
    fieldSize: 6,
    agfMass: 100,
    top2AgfShare: 60,
    horses: [],
    ...overrides
  };
}

function planInput(legs, { columns = 64, counts = [2, 2, 2, 2, 2, 2], unitPrice = 1.25, budget = 300 } = {}) {
  const picks = legs.map((leg, index) => ({
    leg: index + 1,
    label: '',
    numbers: (leg.horses || []).slice(0, counts[index] || 2).map((entry) => entry.n)
  }));
  return {
    schema: 'orchestrator-input@1',
    meta: { city: 'İzmir', date: '2026-09-12', country: 'TR', foreign: false, unitPrice, budget, poolOrdinals: [1] },
    legs,
    couponDraft: [{ ordinal: 1, columns, total: Math.round(columns * unitPrice * 100) / 100, picks }],
    deterministic: { favoriteRisks: [], sleepers: [] },
    learning: { samples: 0 }
  };
}

// ---------------------------------------------------------------- 1) determinizm / mutasyonsuzluk
test('v340: flex+kapsam raporu deterministiktir ve girdiyi değiştirmez', () => {
  const races = parser.parseRaces(read('fixtures/izmir-2026-09-12-r1-r6.txt'));
  const ranked = races.map((race) => scoring.analyzeBulletinRace(race, []));
  const input = astra.buildInput({
    races,
    rankedByRace: ranked,
    coupons: [{ ordinal: 1, columns: 64, total: 80, picks: ranked.map((units) => ({ ranked: units.slice(0, 2).map((unit) => ({ number: unit.number })) })) }],
    meta: { city: 'İzmir', date: '2026-09-12', unitPrice: 1.25, budget: 300 },
    learningState: {}
  });
  const before = JSON.stringify(input);
  const first = core.buildReport(input, 'test');
  const second = core.buildReport(input, 'test');
  assert.equal(JSON.stringify(input), before, 'buildReport girdiyi yazmamalı');
  assert.equal(JSON.stringify(first), JSON.stringify(second), 'aynı girdi → bayt-eşit rapor');
  assert.ok(first.coverage && Array.isArray(first.coverage.rows));
  assert.equal(first.coverage.rows.length, input.legs.length);
  assert.ok(first.flexible && Array.isArray(first.flexible.legs));
  assert.match(first.coverage.note, /DEĞİŞMEDİ/);
});

// ---------------------------------------------------------------- 2) esnek tartım
test('v340: esnek tartım dört aileyi birlikte tartar; üç aile güçlü birleşince inisiyatif üretir', () => {
  // Medyan 57 kg: #2 hafif (54), pist/mesafe uyumu yüksek, sınıf geçmişi yüksek, tempoda kapanışçı.
  // Aynı ayakta kaçak roller (düşük timePace + iç kulvar) yüksek tempo senaryosu üretir.
  const horses = [
    horse({ n: 1, rank: 1, name: 'LİDER', kg: 58, marketRank: 1, timePace: 57.0, stall: 2, features: { classHistory: 40, trackFit: 40, distanceFit: 40, form: 55 } }),
    horse({ n: 2, rank: 2, name: 'GÜÇLÜ', kg: 54, marketRank: 2, timePace: 62.0, stall: 4, features: { classHistory: 78, trackFit: 82, distanceFit: 84, form: 70 } }),
    horse({ n: 3, rank: 3, name: 'KAÇAK-1', kg: 58, marketRank: 3, timePace: 56.8, stall: 1, features: { form: 50 } }),
    horse({ n: 4, rank: 4, name: 'KAÇAK-2', kg: 58, marketRank: 4, timePace: 56.9, stall: 2, features: { form: 50 } }),
    horse({ n: 5, rank: 5, name: 'KAÇAK-3', kg: 58, marketRank: 5, timePace: 57.0, stall: 3, features: { form: 50 } })
  ];
  const leg = legInput({ horses });
  const context = { stats: core.fieldStats(leg), pace: core.paceModel(leg), adaptive: core.adaptiveWeights({}) };
  const flexible = core.flexibleWeighing(leg, context);
  const strong = flexible.rows.find((row) => row.number === 2);
  assert.equal(strong.evidenceCount, 4, 'dört aile de ölçülmeli');
  assert.ok(strong.families.weight > 60 && strong.families.tempo >= 60 && strong.families.classHistory >= 60 && strong.families.track >= 60);
  assert.equal(strong.verdict, 'güçlü birleşim');
  assert.ok(flexible.initiatives.some((row) => row.number === 2), 'model lideri olmayan güçlü at inisiyatif olmalı');
  assert.equal(flexible.initiatives.some((row) => row.number === 1), false, 'model lideri inisiyatif sayılmaz');
});

test('v340: tek aile varsa inisiyatif yok (yetersiz veri) ve çelişki ayrı işaretlenir', () => {
  const leg = legInput({ horses: [
    horse({ n: 1, rank: 1, kg: 58, timePace: 57, stall: 2, features: {} }),
    horse({ n: 2, rank: 2, kg: 57, timePace: 57, stall: 3, features: {} }),
    horse({ n: 3, rank: 3, kg: 57, timePace: 57, stall: 4, features: {} }),
    horse({ n: 4, rank: 4, kg: 60, timePace: 57, stall: 5, features: { classHistory: 90, trackFit: 95, distanceFit: 95 } })
  ] });
  const context = { stats: core.fieldStats(leg), pace: core.paceModel(leg), adaptive: core.adaptiveWeights({}) };
  const flexible = core.flexibleWeighing(leg, context);
  const thin = flexible.rows.find((row) => row.number === 1);
  assert.ok(thin.evidenceCount <= 2);
  assert.equal(flexible.initiatives.length, 0, 'tek/iki aile ile inisiyatif alınmaz');
  // Çelişki: sıklet zayıf (ağır at) ama sınıf+pist güçlü → güçlü destek + güçlü karşıt.
  const conflictHorse = flexible.rows.find((row) => row.number === 4);
  assert.equal(conflictHorse.verdict, 'çelişki');
});

// ---------------------------------------------------------------- 3) ayak düzeyinde kapsam
test('v340: temiz onaylı ayakta kapsam daraltılır (banko) ve kolon azalır', () => {
  const cleanHorses = [
    horse({ n: 1, rank: 1, kg: 56, marketRank: 1, coverage: 72, timePace: 60, stall: 3, features: { classHistory: 60, trackFit: 60, distanceFit: 60 } }),
    horse({ n: 2, rank: 2, kg: 57, marketRank: 2, coverage: 55, timePace: 60.4, stall: 4, features: { classHistory: 55 } }),
    horse({ n: 3, rank: 3, kg: 58, marketRank: 3, coverage: 50, timePace: 60.6, stall: 5, features: { classHistory: 50 } }),
    horse({ n: 4, rank: 4, kg: 58, marketRank: 4, coverage: 40, timePace: 61.0, stall: 6, features: {} })
  ];
  const legs = [legInput({ horses: cleanHorses, top2AgfShare: 66 }), legInput({ leg: 2, horses: cleanHorses, top2AgfShare: 66 })];
  const input = planInput(legs, { columns: 9, counts: [3, 3] });
  const report = core.buildReport(input, 'test');
  const row = report.coverage.rows[0];
  assert.equal(row.risk, 'temiz');
  assert.equal(row.mode, 'daralt (banko)');
  assert.equal(row.countNow, 3);
  assert.equal(row.countSuggested, 1);
  assert.ok(report.coverage.columnsSuggested < report.coverage.columnsNow);
  assert.equal(report.coverage.costNow, Math.round(report.coverage.columnsNow * 1.25 * 100) / 100);
  assert.equal(report.coverage.costSuggested, Math.round(report.coverage.columnsSuggested * 1.25 * 100) / 100);
});

test('v340: riskli ayakta büyük kurgu sürpriz adayını, bütçe yetmezse küçük kurgu güvenli alternatifi kapsar', () => {
  // Favori #1: ağır sıklet + uzun ara (pist geçmişi yok) + piyasa desteği yok + düşük kapsam → yüksek risk.
  const riskyHorses = [
    horse({ n: 1, rank: 1, kg: 62, kgs: 130, marketRank: 6, coverage: 30, timePace: 60, stall: 11, features: { form: '9-99062' } }),
    horse({ n: 2, rank: 2, kg: 56, marketRank: 1, coverage: 70, timePace: 60.5, stall: 4, features: { classHistory: 55, trackFit: 60, distanceFit: 60 } }),
    horse({ n: 3, rank: 3, kg: 57, marketRank: 2, coverage: 65, timePace: 60.7, stall: 5, features: { distanceFit: 70, jockeyFit: 66 } }),
    horse({ n: 4, rank: 4, kg: 57, marketRank: 3, coverage: 60, timePace: 61, stall: 6, features: {} }),
    horse({ n: 5, rank: 5, kg: 53, marketRank: 5, coverage: 45, timePace: 61.2, stall: 7, features: { distanceFit: 74, jockeyFit: 68 } }),
    horse({ n: 6, rank: 6, kg: 58, marketRank: 4, coverage: 55, timePace: 61.4, stall: 8, features: {} })
  ];
  const neutralHorses = [
    horse({ n: 1, rank: 1, kg: 56, marketRank: 1, coverage: 72, timePace: 60, stall: 3, features: { classHistory: 60, trackFit: 60, distanceFit: 60 } }),
    horse({ n: 2, rank: 2, kg: 57, marketRank: 2, coverage: 60, timePace: 60.4, stall: 4, features: { classHistory: 58 } })
  ];
  const legs = [
    legInput({ horses: riskyHorses, distance: 1900, top2AgfShare: 40 }),
    ...[2, 3, 4, 5, 6].map((legNo) => legInput({ leg: legNo, horses: neutralHorses, top2AgfShare: 60 }))
  ];
  const big = core.buildReport(planInput(legs, { columns: 64, counts: [2, 2, 2, 2, 2, 2], unitPrice: 1.25, budget: 600 }), 'test');
  const bigRow = big.coverage.rows[0];
  assert.equal(bigRow.risk, 'yüksek');
  assert.match(bigRow.mode, /genişlet \(büyük kurgu/);
  assert.ok(bigRow.countSuggested > bigRow.countNow, 'seçim artmalı');
  assert.ok(bigRow.reason.includes('sürpriz adayı'));
  assert.ok(big.coverage.withinBudget === true);

  // Aynı ayak, dar bütçe: +2 seçim sığmaz → +1 güvenli alternatif (küçük kurgu).
  // +2 seçim 128 kolon / 160 TL, +1 seçim 96 kolon / 120 TL → bütçe 130 yalnız küçük kurguya yeter.
  const small = core.buildReport(planInput(legs, { columns: 64, counts: [2, 2, 2, 2, 2, 2], unitPrice: 1.25, budget: 130 }), 'test');
  const smallRow = small.coverage.rows[0];
  assert.match(smallRow.mode, /genişlet \(küçük kurgu/);
  assert.equal(smallRow.countSuggested, smallRow.countNow + 1);
  assert.ok(small.coverage.costSuggested <= 130);
  // Hiçbiri sığmazsa mevcut seçim korunur.
  const none = core.buildReport(planInput(legs, { columns: 64, counts: [2, 2, 2, 2, 2, 2], unitPrice: 1.25, budget: 90 }), 'test');
  assert.equal(none.coverage.rows[0].mode, 'koru');
  assert.match(none.coverage.rows[0].reason, /bütçeye sığmıyor/);
});

test('v340: kapsam aritmetiği tutarlıdır (kolon oranı, TL = kolon × birim, delta)', () => {
  const races = parser.parseRaces(read('fixtures/izmir-2026-09-12-r1-r6.txt'));
  const ranked = races.map((race) => scoring.analyzeBulletinRace(race, []));
  const input = astra.buildInput({
    races,
    rankedByRace: ranked,
    coupons: [{ ordinal: 1, columns: 96, total: 120, picks: ranked.map((units) => ({ ranked: units.slice(0, 2).map((unit) => ({ number: unit.number })) })) }],
    meta: { unitPrice: 1.25, budget: 300 },
    learningState: {}
  });
  const report = core.buildReport(input, 'test');
  const { coverage } = report;
  assert.equal(coverage.costNow, Math.round(coverage.columnsNow * coverage.unitPrice * 100) / 100);
  assert.equal(coverage.costSuggested, Math.round(coverage.columnsSuggested * coverage.unitPrice * 100) / 100);
  assert.equal(coverage.deltaCost, Math.round((coverage.costSuggested - coverage.costNow) * 100) / 100);
  assert.equal(coverage.withinBudget, coverage.costSuggested <= coverage.budget);
  for (const row of coverage.rows) {
    assert.ok(row.countSuggested >= 1);
    assert.ok(Number.isFinite(row.columnDelta) && Number.isFinite(row.costDelta));
  }
});

// ---------------------------------------------------------------- 4) danışmanlık sınırı
test('v340: yerel çekirdek kupon matematiğine dokunmaz (kaynak + rapor notu)', () => {
  const source = read('lib/local-astra-core.js');
  for (const symbol of ['coupon-protection', 'column-allocation', 'planCoupon', 'legsToPicks', 'buildCoupon']) {
    assert.equal(source.includes(symbol), false, `yerel çekirdek ${symbol} çağırmamalı`);
  }
  assert.match(source, /Kupon matematiği değişmedi/);
  const races = parser.parseRaces(read('fixtures/izmir-2026-09-12-r1-r6.txt'));
  const ranked = races.map((race) => scoring.analyzeBulletinRace(race, []));
  const input = astra.buildInput({ races, rankedByRace: ranked, meta: { unitPrice: 1.25, budget: 300 }, learningState: {} });
  const report = core.buildReport(input, 'test');
  assert.ok(report.notes.some((note) => /Kupon matematiği değişmedi/.test(note)));
});

// ---------------------------------------------------------------- 5) API istemi
test('v340: canlı Şef istemi esnek muhakeme + ayak kapsamı kurallarını taşır, kapsamı denetim için alır', () => {
  assert.match(api.SYSTEM_PROMPT, /10\. ESNEK MUHAKEME/);
  assert.match(api.SYSTEM_PROMPT, /11\. AYAK KAPSAMI/);
  assert.match(api.SYSTEM_PROMPT, /local_core\.coverage/);
  const report = core.buildReport(planInput([
    legInput({ horses: [horse({ n: 1, rank: 1, kg: 56, marketRank: 1, coverage: 72 }), horse({ n: 2, rank: 2 })] })
  ], { columns: 4, counts: [2] }), 'test');
  const digest = api.localCoreDigest(report);
  assert.ok(digest.coverage, 'coverage canlı modele taşınmalı');
  assert.equal(digest.coverage.columnsNow, report.coverage.columnsNow);
  assert.ok(Array.isArray(digest.coverage.rows));
  assert.ok(digest.flexible && Array.isArray(digest.flexible.conflicts));
  const payload = api.promptPayload({ legs: [], couponDraft: [] }, digest);
  assert.ok(payload.local_core && payload.local_core.coverage, 'istem gövdesinde kapsam olmalı');
});

test('v340: canlı modda da kapsam özeti istemciye döner (panel bloğu boş kalmaz)', async () => {
  const races = parser.parseRaces(read('fixtures/izmir-2026-09-12-r1-r6.txt'));
  const ranked = races.map((race) => scoring.analyzeBulletinRace(race, []));
  const payloadInput = astra.buildInput({
    races,
    rankedByRace: ranked,
    coupons: [{ ordinal: 1, columns: 64, total: 80, picks: ranked.map((units) => ({ ranked: units.slice(0, 2).map((unit) => ({ number: unit.number })) })) }],
    meta: { unitPrice: 1.25, budget: 300 }
  });
  const modelReport = {
    verdict: { status: 'dikkat', confidence: 60, summary: 'stub Şef' },
    favoriteRisks: [], sleepers: [],
    coupon: { anchors: [], coreRaces: [], sleeperMoves: [], advice: ['kapsamı denetle'] },
    notes: []
  };
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content: JSON.stringify(modelReport) } }], model: 'gpt-6.3-astra' })
  });
  const handler = api.createAstraOrchestratorHandler({ env: { OPENAI_API_KEY: 'k' }, fetchImpl });
  const calls = [];
  const res = { status(code) { calls.push(code); return this; }, json(body) { this.body = body; return this; }, setHeader() { } };
  await handler({ method: 'POST', body: { input: payloadInput, cacheKey: `v340-live-${Date.now()}` } }, res);
  assert.equal(calls[0], 200);
  assert.equal(res.body.ok, true);
  assert.ok(res.body.localCore, 'canlı modda yerel uzman özeti dönmeli');
  assert.ok(res.body.localCore.coverage, 'kapsam özeti canlı modda da dönmeli');
  assert.equal(res.body.localCore.coverage.columnsNow, 64);
  assert.ok(Array.isArray(res.body.localCore.coverage.rows) && res.body.localCore.coverage.rows.length === 6);
  assert.ok(res.body.localCore.coverage.rows.every((row) => String(row.reason).length <= 120), 'gerekçe kırpılır');
  assert.equal(typeof res.body.localCore.flexible?.initiatives, 'number');
  // Panel canlı modda yerel kapsam ölçümünü kullanır ve bunu yazar.
  const script = read('script.js');
  assert.match(script, /yerel uzman ölçümü \(canlı Şef denetledi\)/);
  assert.match(script, /result\.localCore\.coverage/);
});

// ---------------------------------------------------------------- 6) arayüz kablolaması
test('v340: Şef paneli esnek tartım & ayak kapsamı bloğunu danışmanlık notuyla basar', () => {
  const script = read('script.js');
  assert.match(script, /Esnek tartım &amp; ayak kapsamı \(danışmanlık\)/);
  assert.match(script, /İnisiyatif adayı \(≥3 aile aynı atı destekliyor\)/);
  assert.match(script, /kolon dağıtımı \(KURAL A\/B\) ve birim fiyat \(1,25\/1,00 TL\) değişmedi/);
  // Dört adımlı uzman bloğu korunur (v339 sözleşmesi bozulmadı).
  assert.match(script, /Uzman kopyasının 4 adımı \(çelişki → tempo → eşleştirme → kurgu\)/);
});
