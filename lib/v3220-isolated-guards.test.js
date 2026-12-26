// v322.0 — İZOLE KALKANLAR + 4 OTONOM ROBOT sözleşme testleri.
// Hiçbir ağ/DOM/saat kullanılmaz; yalnız deterministik modül çıktıları doğrulanır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const portfolio = require('./portfolio-budget');
const origin = require('./card-origin-guard');
const identity = require('./result-identity-guard');
const reality = require('./reality-guard');
const archive = require('./coupon-archive');
const report = require('./archive-learning-report');
const timing = require('./autonomous-mesh/timing-bot');
const domesticWeight = require('./autonomous-mesh/domestic-weight-bot');
const drift = require('./autonomous-mesh/bulletin-drift-bot');
const mesh = require('./autonomous-mesh/orchestrator');
const couponEngine = require('./coupon-engine');
const edge = require('./race-edge-protection');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('v322.0 portföy bütçe: iki Altılı aynı bütçeyi ayrı kullanır ve aşım görünür', () => {
  const overlaps = portfolio.overlapsOf([1, 4]);
  assert.deepEqual(overlaps[0].sharedNos, [4, 5, 6]);
  const summary = portfolio.summarize({
    coupons: [
      { key: '1', ordinal: 1, total: 300, columns: 240, budget: 300 },
      { key: '2', ordinal: 2, total: 300, columns: 240, budget: 300 }
    ],
    budget: 300,
    overlaps
  });
  assert.equal(summary.total, 600);
  assert.equal(summary.exceeded, true);
  assert.equal(summary.overBy, 300);
  assert.match(summary.message, /Portföy bütçesi aşıldı/);
  assert.match(summary.overlapText, /ortak ayak/);
});

test('v322.0 kart kökeni: fiyat + skorlama + ülke kodu çelişirse kupon bloklanır', () => {
  const ok = origin.evaluate({
    priceDecision: { foreign: false, price: 1.25 },
    bulletinIsForeign: false,
    races: [{ countryCode: 'TR' }],
    unitPrice: 1.25
  });
  assert.equal(ok.ok, true);
  const conflict = origin.evaluate({
    priceDecision: { foreign: false, price: 1.25 },
    bulletinIsForeign: false,
    races: [{ countryCode: 'US' }],
    unitPrice: 1.25
  });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.label, 'Kart kökeni belirsiz');
  assert.ok(conflict.reasons.some((reason) => /yabancı ülke kodu/.test(reason)));
  const priceConflict = origin.evaluate({
    priceDecision: { foreign: true, price: 1.0 },
    bulletinIsForeign: true,
    races: [{ countryCode: 'US' }],
    unitPrice: 1.25
  });
  assert.equal(priceConflict.ok, false);
});

test('v322.0 sonuç kimliği: gevşek 2-4 harf eşleşmesi kapalı, mükerrer satır şüpheli', () => {
  assert.equal(identity.strictNameMatch('KADERİ', 'KADERİ GÜZEL'), true);
  assert.equal(identity.strictNameMatch('GÜZEL', 'KADERİ GÜZEL'), false);
  assert.equal(identity.strictNameMatch('ON', 'ONUR'), false);
  assert.equal(identity.strictNameMatch('ON', 'ON GÖZLÜ'), false);
  const duplicate = identity.verify({
    parsedRaces: [{ no: 1, horses: [{ number: 3, name: 'A' }, { number: 3, name: 'B' }, { number: 4, name: 'C' }] }]
  });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.duplicateRows, 1);
  const shortProgram = identity.verify({
    parsedRaces: [{ no: 1, horses: [{ number: 1, name: 'KADERİ GÜZEL' }, { number: 2, name: 'DENİZİM' }] }],
    programRaces: [{ no: 1, horses: [{ number: 1, name: 'KADERİ' }, { number: 2, name: 'DENİZ' }] }]
  });
  assert.equal(shortProgram.ok, false);
  assert.ok(shortProgram.reasons.some((reason) => /eşleşen at sayısı/.test(reason)));
  assert.equal(identity.appendText('1 | AT | 1', '1 | AT | 1'), '1 | AT | 1');
});

test('v322.0 gerçeklik bekçisi: aralık dışı/uydurma değer işaretlenir, eksik veri null kalır', () => {
  const clean = reality.audit({
    races: [{ no: 1, distance: 1400, horses: [{ number: 1, agf: 25, odds: 3.2, weight: 57, s20: 18 }] }]
  });
  assert.equal(clean.ok, true);
  assert.equal(clean.label, 'GERÇEKLİK DOĞRULANDI · SIFIR UYDURMA');
  const dirty = reality.audit({
    races: [{ no: 1, distance: 9000, horses: [{ number: 1, agf: 140, odds: 1200, weight: 5 }] }]
  });
  assert.equal(dirty.ok, false);
  assert.ok(dirty.issues.length >= 4);
  assert.equal(reality.canLearn({ outcomes: [] }).ok, false);
  const three = Array.from({ length: 3 }, (_, index) => ({
    program: { runners: [{}, {}] },
    results: { runners: [{ finishPosition: 1 }] }
  }));
  assert.equal(reality.canLearn({ outcomes: three }).ok, true);
});

test('v322.0 kupon arşivi: yerli/yabancı ayrı, eski kayıt ezilmez', () => {
  const coupon = {
    total: 240,
    columns: 192,
    picks: [{ no: 1, count: 2, ranked: [{ number: 4 }, { number: 7 }] }]
  };
  const first = archive.record({ coupon, kapsam: 'yerli', date: '2026-12-19', venue: 'İzmir', range: '1-6', budget: 300, unit: 1.25, ordinal: 1, createdAt: '2026-12-19T10:00:00.000Z' });
  const foreign = archive.record({ coupon, kapsam: 'yabanci', date: '2026-12-19', venue: 'Oaklawn', range: '3-8', budget: 300, unit: 1, ordinal: 2, createdAt: '2026-12-19T10:00:00.000Z' });
  let list = archive.upsert([], first);
  list = archive.upsert(list, foreign);
  assert.equal(list.length, 2);
  assert.deepEqual(archive.summarize(list), { total: 2, domestic: 1, foreign: 1, lastDate: '2026-12-19' });
  const updated = archive.record({ coupon: { ...coupon, total: 300 }, kapsam: 'yerli', date: '2026-12-19', venue: 'İzmir', range: '1-6', budget: 300, unit: 1.25, ordinal: 1, createdAt: '2026-12-19T11:00:00.000Z' });
  list = archive.upsert(list, updated);
  assert.equal(list.length, 2);
  assert.equal(list.find((row) => row.kapsam === 'yerli').toplam, 300);
  assert.equal(foreign.secilen_atlar[0].horses.join(','), '4,7');
});

test('v322.0 izole öğrenme raporu: yerli/yabancı ayrı ve 3 tam yarış şartı', () => {
  const row = (countryCode, winner) => ({
    countryCode,
    program: { runners: [{ horseNumber: 1, agf: 30 }, { horseNumber: 2, agf: 20 }] },
    results: { runners: [{ horseNumber: winner, finishPosition: 1 }, { horseNumber: winner === 1 ? 2 : 1, finishPosition: 2 }] }
  });
  const rows = [row('TR', 1), row('TR', 2), row('US', 1)];
  const domestic = report.report({ rows, scope: 'yerli' });
  assert.equal(domestic.races, 2);
  assert.equal(domestic.completeRaces, 2);
  assert.equal(domestic.ready, false);
  assert.match(domestic.note, /En az 3 tam gerçek yarış/);
  const foreign = report.report({ rows, scope: 'yabanci' });
  assert.equal(foreign.races, 1);
  assert.equal(foreign.label, 'Yabancı arşiv');
});

test('v322.0 Robot 1 zamanlama: AGF korunmuş düşen at 1e1 takasla geri gelir', () => {
  const previous = [{ no: 1, count: 2, ranked: [{ number: 4, agf: 30 }, { number: 5, agf: 20 }] }];
  const picks = [{ no: 1, count: 2, ranked: [{ number: 1, agf: 10 }, { number: 2, agf: 9 }, { number: 4, agf: 32 }] }];
  const out = timing.applyToPicks({ previousPicks: previous, picks, agfOf: (horse) => horse.agf });
  assert.deepEqual(out[0].ranked.slice(0, 2).map((horse) => horse.number), [1, 4]);
  assert.equal(out[0].timingSwap, '2 -> 4');
  const window = timing.windowState({ nowMinutes: 14 * 60 + 5, races: [{ time: '14.00' }, { time: '14.30' }] });
  assert.equal(window.focus, 'second');
});

test('v322.0 Robot 1B yerli sıklet: yalnız yerli kartta çalışır, ±4 içinde kalır', () => {
  const heavy = domesticWeight.adjust({ weight: 61, agf: 40 }, { countryCode: 'TR' }, { maxAgf: 40 });
  assert.equal(heavy.delta, -1.5);
  const light = domesticWeight.adjust({ weight: 52, agf: 20, bestTime: '1.30.00', features: { timeFit: 70 } }, { countryCode: 'TR' }, { maxAgf: 40 });
  assert.equal(light.delta, 2);
  assert.equal(domesticWeight.adjust({ weight: 61, agf: 40 }, { countryCode: 'US' }, { maxAgf: 40 }).delta, 0);
  assert.ok(Math.abs(light.delta) <= domesticWeight.CAP);
});

test('v322.0 Robot 2 bülten kayması: koşmaz at çıkar, GERÇEK AGF hareketi cezalanır', () => {
  const run = drift.run({ ranked: [{ number: 1 }, { number: 2, scratched: true }, { number: 3 }] });
  assert.deepEqual(run.ranked.map((horse) => horse.number), [1, 3]);
  assert.equal(run.removed, 1);
  // v330 — DÜZELTME: `agfValues` 1./2. Altılı havuz payıdır, oran hareketi değil. Eski test
  // [30,20] -> -1 ve [20,30] -> +1.5 pinliyordu; bu, sahada %45'e varan sahte ceza üretiyordu.
  const poolColumns = drift.adjust({ agfValues: [30, 20] }, {}, {});
  assert.equal(poolColumns.delta, 0);
  const poolColumnsUp = drift.adjust({ agfValues: [20, 30] }, {}, {});
  assert.equal(poolColumnsUp.delta, 0);
  const drop = drift.adjust({ marketMovement: { agfBefore: 30, agfAfter: 20 } }, {}, {});
  assert.equal(drop.delta, -1);
  const jump = drift.adjust({ marketMovement: { agfBefore: 20, agfAfter: 30 } }, {}, {});
  assert.equal(jump.delta, 1.5);
  const oddsIn = drift.adjust({ oddsBefore: 5.0, oddsAfter: 3.0 }, {}, {});
  assert.equal(oddsIn.delta, 1.5);
});

test('v322.0 orkestratör: mesh yan sinyali ±4, bağlantı durumu dürüst raporlanır', () => {
  assert.equal(mesh.health().totalCap, 4);
  assert.equal(mesh.health().bots, 29);
  const health = mesh.health();
  assert.deepEqual(health.unwired, ['noise-cleaner', 'price-classifier', 'timing']);
  assert.equal(health.wiredCount, 26);
  assert.equal(health.wiring.find((entry) => entry.id === 'blind-trainer').wired, true);
  assert.ok(health.wiring.every((entry) => typeof entry.wired === 'boolean' && entry.mode));
  const capped = edge.capSideSignals([{ number: 1, score: 60, botSideCap: 8, edgeProtection: {}, features: {} }], { 1: 50 });
  assert.equal(capped[0].score, 54);
  assert.equal(capped[0].edgeProtection.requestedSideCap, 8);
  assert.equal(capped[0].edgeProtection.cappedAt, 4);
});

test('v322.0 Robot 3 bütçe tutarlılığı: taban kurgunun güçlü atı 1e1 takasla girer, sayaç değişmez', () => {
  const ranked = [
    { number: 1, agf: 20, score: 60, name: 'A' },
    { number: 2, agf: 18, score: 58, name: 'B' },
    { number: 3, agf: 12, score: 52, name: 'C' },
    { number: 4, agf: 30, score: 50, name: 'D' }
  ];
  const picks = Array.from({ length: 6 }, (_, index) => ({
    no: index + 1,
    count: 3,
    ranked: ranked.map((horse) => ({ ...horse }))
  }));
  const baselinePicks = picks.map((pick) => ({
    ...pick,
    count: 1,
    ranked: [pick.ranked[3], pick.ranked[0], pick.ranked[1], pick.ranked[2]]
  }));
  const plan = { counts: picks.map(() => 3) };
  const result = couponEngine.audit(picks, plan, 100000, 1.25, { requireBudgetUse: false, baselinePicks });
  assert.equal(result.ok, true);
  assert.deepEqual(result.plan.counts, [3, 3, 3, 3, 3, 3]);
  assert.ok(result.picks[0].ranked.slice(0, 3).some((horse) => horse.number === 4));
  assert.ok(result.repairs.some((line) => /taban kurgu koruması/.test(line)));
});

test('v322.0 kablolama: index.html, script.js ve service worker yeni kalkanları yükler', () => {
  const html = read('index.html');
  for (const file of [
    'archive-validation', 'portfolio-budget', 'card-origin-guard', 'result-identity-guard',
    'reality-guard', 'coupon-archive', 'archive-learning-report'
  ]) {
    assert.match(html, new RegExp(`/lib/${file}\\.js`), file);
  }
  assert.match(html, /Sürüm v350\.0/);
  const script = read('script.js');
  for (const marker of [
    'missingGuardModules', 'RaceCardOriginGuard', 'RaceResultIdentityGuard', 'RaceRealityGuard',
    'RacePortfolioBudget', 'RaceCouponArchive', 'RaceArchiveLearningReport', 'RaceLiveChain', 'RaceCouponLadder',
    'data-portfolio-budget', 'archiveCouponRecords'
  ]) {
    assert.ok(script.includes(marker), marker);
  }
  const sw = read('service-worker.js');
  assert.match(sw, /race-analysis-shell-v350\.0/);
  for (const file of ['portfolio-budget', 'card-origin-guard', 'result-identity-guard', 'reality-guard', 'coupon-archive', 'archive-learning-report', 'archive-validation']) {
    assert.ok(sw.includes(`./lib/${file}.js`), file);
  }
  for (const bot of ['timing-bot', 'domestic-weight-bot', 'bulletin-drift-bot']) {
    assert.ok(sw.includes(`./lib/autonomous-mesh/${bot}.js`), bot);
  }
});
