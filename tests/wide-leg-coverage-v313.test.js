// v313 — KALABALIK AYAK (14+) KAPSAM KİLİDİ (davranış değişmez, ölçüm pinlenir).
//
// ADIM 2.4 "bütçe dar (2 at)" dengesizliği için üç ayrı uygulama ölçüldü ve ÜÇÜ DE REDDEDİLDİ
// (12.09.2026 İzmir 1-6 gerçek kart, canlı kompozisyon, 1,25 TL):
//   A) Kalabalık ayağa `minPicks=3` tabanı → 80 TL'de güvenli taban 96 kolona çıkıp kupon
//      REDDEDİLİYOR (önce 64 kolon kuruluyordu) ve 180→240 TL geçişinde 2. ayak 3→2 düşüyor
//      (KURAL A ihlali).
//   B) Kalabalık ayağa `riskLeg` (2,5× öncelik) → 600 TL'de plan 432 yerine 384 kolonda
//      duruyor (bütçe kullanımı düşüyor), yine ölçüldü.
//   C) Kolon çarpımını koruyan seçim taşıma (dar ayaktan kalabalık ayağa) → çarpım yalnız
//      donor sayısı = hedef+1 iken korunur; 240 TL'de donor 4 / hedef 2 olduğu için çarpım
//      192 → 216 çıkıp bütçeyi aşıyor (kupon reddediliyor) ya da donor değiştirilince
//      180→240 TL'de 2. ayak 3→2 düşüyor (KURAL A ihlali).
// Bu yüzden kolon dağıtımı DEĞİŞTİRİLMEDİ (kupon motoru ana akışı + dondurulmuş çekirdek).
// Bu dosya mevcut ve korunması gereken davranışı pinler:
//   • Kalabalık ayak hiçbir bütçede tek ata inmez; bütçe büyüdükçe 3'e ve 4'e açılır.
//   • Altın kart birebir aynı (432 kolon / 540 TL).
//   • KURAL A: bütçe artınca hiçbir ayağın at sayısı azalmaz.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const ekuri = require('../lib/ekuri.js');
const guard = require('../lib/analysis-guard.js');
const maiden = require('../lib/maiden-protection.js');
const edge = require('../lib/race-edge-protection.js');
const bankoCap = require('../lib/banko-cap.js');
const protection = require('../lib/coupon-protection.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

// script.js `buildCouponPicks` ile birebir aynı canlı kompozisyon.
function livePicks(file) {
  const parsed = parser.parseRacesDetailed(read(file));
  const legs = parsed.races.map((race) => {
    const ranked = scoring.analyzeBulletinRace(race, [], {});
    const protectedRanked = maiden.protectRanking ? maiden.protectRanking(race, ranked, {}) : ranked;
    const edged = edge.protectRanking ? edge.protectRanking(race, protectedRanked, {}) : protectedRanked;
    const capped = edge.capSideSignals ? edge.capSideSignals(edged, ranked, {}) : edged;
    const guarded = guard.guardRanking(race, capped, { annotate: false });
    const options = { foreignContext: false, marketFirst: true };
    let leg = protection.buildLeg(race, ekuri.selectionUnits(guarded.ranked), options);
    if (maiden.protectLeg) leg = maiden.protectLeg(race, leg);
    if (edge.protectLeg) leg = edge.protectLeg(race, leg, options);
    return leg;
  });
  let picks = protection.legsToPicks(legs);
  if (maiden.applyToPicks) picks = maiden.applyToPicks(legs, picks);
  if (edge.applyToPicks) picks = edge.applyToPicks(legs, picks);
  if (bankoCap.cap) picks = bankoCap.cap(picks);
  return picks;
}

function planAt(picks, budget) {
  const planned = protection.planCoupon(picks, budget, 1.25, 'auto', {});
  assert.equal(planned.ok, true, `${budget} TL: ${planned.error || ''}`);
  assert.ok(planned.plan.total <= budget, `${budget} TL bütçe aşılmamalı`);
  return planned.plan;
}

test('v313 · 15 atlı Handikap ayağı bütçeyle 3 ve 4 ata açılır, hiç tek ata inmez', () => {
  const picks = livePicks('fixtures/izmir-2026-09-12-r1-r6.txt');
  const wideIndex = picks.findIndex((pick) => Number(pick.fieldSize) === 15);
  assert.ok(wideIndex >= 0, '15 atlı ayak bulunmalı');
  assert.match(String(picks[wideIndex].raceType), /HAND[İI]KAP/i, 'kalabalık ayak Handikap olmalı');

  const counts = {};
  for (const budget of [80, 120, 180, 300, 480, 600, 900, 1200]) {
    const plan = planAt(picks, budget);
    counts[budget] = plan.counts[wideIndex];
    assert.ok(plan.counts[wideIndex] >= 2, `${budget} TL: kalabalık ayak tek ata inmemeli (${plan.counts.join(',')})`);
  }
  // Ölçülen kapsam eğrisi: 300 TL'de 2, 480/600/900 TL'de 3, 1200 TL'de 4.
  assert.equal(counts[300], 2);
  assert.equal(counts[480], 3);
  assert.equal(counts[1200], 4);
});

test('v313 · KURAL A: bütçe artınca hiçbir ayağın at sayısı azalmaz', () => {
  const picks = livePicks('fixtures/izmir-2026-09-12-r1-r6.txt');
  let previous = null;
  for (const budget of [80, 120, 180, 240, 300, 480, 600, 900, 1200]) {
    const plan = planAt(picks, budget);
    if (previous) {
      plan.counts.forEach((count, index) => {
        assert.ok(count >= previous[index], `${budget} TL: ${index + 1}. ayak ${previous[index]} → ${count} düştü`);
      });
    }
    previous = plan.counts;
  }
});

test('v313 · altın kart birebir: 432 kolon / 540 TL ve kalabalık ayak kuralı tetiklenmez', () => {
  const picks = livePicks('fixtures/istanbul-2026-11-15-r1-r6.txt');
  const plan = planAt(picks, 600);
  assert.deepEqual(plan.counts, [3, 3, 2, 4, 2, 3]);
  assert.equal(plan.columns, 432);
  assert.equal(plan.total, 540);
  assert.ok(picks.every((pick) => Number(pick.fieldSize) <= 13), 'altın kartta 14+ atlı ayak yok');
});

test('v313 · kaos ayak tek ata inmez (KURAL B) ve 14+ ayak 2+ seçim taşır', () => {
  const picks = livePicks('fixtures/izmir-2026-09-12-r1-r6.txt');
  const plan = planAt(picks, 300);
  plan.counts.forEach((count, index) => {
    assert.ok(count >= 1);
    if (plan.chaosFlags[index]) assert.ok(count >= 2, `${index + 1}. ayak kaos ama ${count} at`);
  });
  const fieldSizes = picks.map((pick) => Number(pick.fieldSize) || pick.ranked.length);
  plan.counts.forEach((count, index) => {
    if (fieldSizes[index] >= 10) assert.ok(count >= 2, `${index + 1}. ayak ${fieldSizes[index]} atlı ama ${count} seçim`);
  });
});
