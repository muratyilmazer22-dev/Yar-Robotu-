// ============================================================================
// UÇTAN UCA MOTOR DOĞRULAMA (verify-engine.test.js)
//   npm test            → tüm paketle birlikte koşar
//   node --test verify-engine.test.js → yalnız bu dosya
// 3 zorunlu senaryo:
//   1) Aynı bülten 5 kez → %100 aynı puan ve kupon
//   2) 100 TL → 500 TL: 100 TL'lik kupondaki her at 500 TL'lik kuponda da var
//   3) Eksik/boş verili (maiden) at → NaN yok, haksız 0 yok, nötr puan
// ============================================================================
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('./parser');
const engine = require('./lib/engine');
const protection = require('./lib/coupon-protection');
const ekuri = require('./lib/ekuri');

const root = __dirname;
const fixture = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
const context = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.context.json'), 'utf8'));
const UNIT = 1.25;

// Üretim yolu: Modül 2 (puanlama) → koruma ayağı → Modül 3 (kupon).
function runEngine(budget) {
  const detailed = parser.parseRacesDetailed(fixture);
  const rankings = detailed.races.map((race) => engine.scoring.rankRace(race, context[race.no] || [], {}));
  const legs = detailed.races.map((race, index) => protection.buildLeg(race, ekuri.selectionUnits(rankings[index]), { marketFirst: true }));
  const picks = protection.legsToPicks(legs);
  const planned = engine.coupon.plan(picks, budget, UNIT);
  return { races: detailed.races, rankings, legs, picks, planned };
}

test('SENARYO 1 · aynı bülten 5 kez → %100 aynı puan ve kupon', () => {
  const runs = Array.from({ length: 5 }, () => runEngine(300));
  const signature = (run) => JSON.stringify({
    scores: run.rankings.map((ranking) => ranking.map((horse) => [horse.number, horse.score, horse.modelShare])),
    counts: run.planned.plan.counts,
    columns: run.planned.plan.columns,
    total: run.planned.plan.total,
    picks: run.picks.map((pick) => pick.ranked.slice(0, pick.count).map((unit) => unit.number))
  });
  const first = signature(runs[0]);
  for (let index = 1; index < runs.length; index += 1) {
    assert.equal(signature(runs[index]), first, `çalıştırma ${index + 1} farklı sonuç üretti`);
  }
  // Sayısal sağlık: hiçbir skorda NaN/Infinity yok, olasılıklar toplamı 1.
  for (const ranking of runs[0].rankings) {
    assert.ok(engine.scoring.isFiniteRanking(ranking), 'puanlama NaN/Infinity üretti');
    const total = ranking.reduce((sum, horse) => sum + horse.modelShare, 0);
    assert.ok(Math.abs(total - 1) < 1e-9, `modelShare toplamı ${total}`);
  }
});

test('SENARYO 2 · 100 TL → 500 TL: hiçbir at kupondan düşmez', () => {
  const small = runEngine(100);
  const large = runEngine(500);
  assert.equal(small.planned.ok, true, small.planned.error);
  assert.equal(large.planned.ok, true, large.planned.error);
  small.planned.plan.counts.forEach((count, index) => {
    const next = large.planned.plan.counts[index];
    assert.ok(next >= count, `${index + 1}. ayak 100 TL'de ${count}, 500 TL'de ${next} (at düştü)`);
    const smallHorses = small.picks[index].ranked.slice(0, count).map((unit) => unit.number);
    const largeHorses = large.picks[index].ranked.slice(0, next).map((unit) => unit.number);
    for (const number of smallHorses) {
      assert.ok(largeHorses.includes(number), `${index + 1}. ayakta #${number} 500 TL kupondan düştü`);
    }
  });
  // KURAL A tüm bütçe merdiveninde de tutmalı.
  const ladder = engine.coupon.planLadder(runEngine(100).picks, [60, 80, 100, 120, 200, 300, 400, 500, 600, 800, 1200], UNIT);
  assert.equal(ladder.ok, true, JSON.stringify(ladder.steps.filter((step) => step.ok && !step.ruleA.ok)));
});

test('SENARYO 3 · eksik/boş verili (maiden) at → NaN yok, haksız 0 yok', () => {
  const race = {
    no: 1,
    distance: 1400,
    surface: 'Kum',
    horses: [
      { number: 1, name: 'FULL DATA', weight: 56, handicapPoints: 50, agf: 30, odds: 3.2, form: '123', bestTime: '1.24.10', startStall: 1 },
      { number: 2, name: 'MAIDEN UNKNOWN', weight: 56 },
      { number: 3, name: 'EMPTY STRINGS', weight: '', handicapPoints: '', agf: '', odds: '', form: '', bestTime: '' }
    ]
  };
  const ranking = engine.scoring.rankRace(race, [], {});
  assert.equal(ranking.length, 3);
  assert.ok(ranking.every((horse) => Number.isFinite(horse.score)), 'NaN puan üretildi');
  assert.ok(ranking.every((horse) => Number.isFinite(horse.modelShare)), 'NaN olasılık üretildi');
  for (const horse of ranking) {
    if (horse.number === 1) continue;
    assert.notEqual(horse.score, 0, `#${horse.number} haksız yere 0 puan aldı`);
    assert.ok(horse.score >= 40 && horse.score <= 60, `#${horse.number} nötr bantta değil: ${horse.score}`);
  }
  // Modül 1 sözleşmesi: eksik alanlar null, 0 değil.
  const normalized = engine.normalize.normalizeHorse(race.horses[1]);
  assert.equal(normalized.handicapPoints, null);
  assert.equal(normalized.agf, null);
  assert.equal(normalized.maiden, true);
  // Bütçe/kupon yolu da tek ayaklı planda patlamamalı (6 ayak kuralı açık hata verir).
  const leg = protection.buildLeg(race, ekuri.selectionUnits(ranking), {});
  const planned = protection.planCoupon(protection.legsToPicks([leg]), 100, UNIT);
  assert.equal(planned.ok, false);
  assert.match(String(planned.error), /6 ayak/i, 'tek ayaklı plan doğrulanmamalı');
});

test('KURAL B · kaos/sürpriz ayağa tek at yazılmaz (kart etiketi ile kupon aynı)', () => {
  const { picks, planned } = runEngine(300);
  assert.equal(planned.ok, true, planned.error);
  assert.equal(planned.audit.ruleB.ok, true, JSON.stringify(planned.audit.ruleB));
  planned.plan.counts.forEach((count, index) => {
    const chaos = planned.plan.chaosFlags[index];
    const key = picks[index].difficulty.key;
    // v290 ETİKET <-> AT SAYISI KİLİDİ: etiket ile yazılan at sayısı asla çelişmez.
    // "Kaos ayak" yalnızca >=4 atta görünür; 2-3 atlı kaos-flag'li ayak "Zorlu/Daha net" etiketi alır.
    if (key === 'chaos') assert.ok(count >= 4, `${index + 1}. ayak "Kaos ayak" ama ${count} at`);
    if (key === 'banko') assert.equal(count, 1, `${index + 1}. ayak "Banko ayak" ama ${count} at`);
    if (key === 'easy') assert.ok(count >= 2 && count <= 3, `${index + 1}. ayak "Daha net ayak" ${count} at`);
    if (key === 'hard') assert.ok(count >= 3 && count <= 4, `${index + 1}. ayak "Zorlu ayak" ${count} at`);
    if (chaos) assert.ok(count >= 2, `${index + 1}. kaos ayağı tek at`);
  });
});

test('motor dosyalarında rastgelelik ve ağ erişimi yok', () => {
  for (const file of ['lib/engine/normalize.js', 'lib/engine/scoring-robot.js', 'lib/engine/coupon-budget-robot.js', 'lib/engine/index.js', 'lib/state-schema.js']) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(source, /Math\.random/, `${file} rastgelelik içeriyor`);
    assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|require\(['"]node:https?['"]\)/, `${file} ağ erişimi içeriyor`);
    assert.match(source, /DO NOT MODIFY WITHOUT REGRESSION TEST/, `${file} dondurma uyarısı eksik`);
  }
});

test('bozuk önbellek açılışı kilitlemez: şema onarımı her zaman durum döndürür', () => {
  const schema = require('./lib/state-schema');
  const defaults = { version: 4, predictions: [], outcomes: [], coupons: [], bulletins: [], memoryNotes: [], modelWeights: { rating: 22 }, lastGoodModelWeights: { rating: 22 }, modelWeightVersions: [], contextWeights: {} };
  for (const raw of [null, 'x', { version: 999 }, { version: 3, predictions: [null, 5, { id: 1 }], modelWeights: 'bad' }]) {
    const result = schema.repairState(raw, defaults);
    assert.ok(result.state && Array.isArray(result.state.predictions));
    assert.equal(result.state.version, schema.STATE_SCHEMA_VERSION);
  }
});
