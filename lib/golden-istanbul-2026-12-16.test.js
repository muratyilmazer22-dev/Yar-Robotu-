// İkinci altın kart (16.12.2026 İstanbul · 2. Altılı, 6 koşu / 64 at).
//
// NEDEN: birinci altın kart (15.11.2026) bültende `form`, `s20` ve `En İyi D.` alanlarını
// taşımıyor; bu yüzden CI'da `form` (ağırlık 11,7) ve `s20Fit` (ağırlık 4,7) hiç sınanmıyordu.
// Bu kart üç alanı da 64/64 dolu taşır, böylece ağırlıkların gerçekten hesaplamaya girdiği ve
// kupon planının değişmediği kilitlenir. Kart bir SİMÜLASYONDUR (gerçek TJK satırları değil).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../parser');
const pipeline = require('./pipeline');

const root = path.join(__dirname, '..');
const fixture = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-12-16-altili2-sim.txt'), 'utf8');

const COVERAGE = Object.freeze({ races: 6, horses: 64, warnings: 0, blockingWarnings: 0 });
// v307: geniş Maiden ayağı (6. koşu, 1200 m Kum, 10 at) ekstra kolon alır; toplam kolon ve tutar
// bütçe içinde kalır (KURAL A: sığmayan adımda durulur, atlanmaz).
// v346: form artık ağırlıklı (en son koşu en yüksek ağırlık) ve kapsam karekök cezası
// zayıf atı yukarı ÇEKMİYOR; bu yüzden geniş ayakların kolon dağılımı değişti. Toplam
// kolon/tutar bütçe içinde ve KURAL A korunur (432/540 birinci kartta birebir korunur).
const PLAN_600 = Object.freeze({ counts: [2, 2, 2, 2, 3, 8], columns: 384, total: 480, sixLegProbability: 0.010613260349999997 });
const PLAN_300 = Object.freeze({ counts: [2, 2, 2, 2, 2, 7], columns: 224, total: 280, sixLegProbability: 0.00677759082 });

const filled = (horses, key) => horses.filter((horse) => horse[key] !== '' && horse[key] !== null && horse[key] !== undefined).length;
const hasPlacing = (form) => /[1-9]/.test(String(form || ''));

function plan(budget) {
  return pipeline.runAnalysisPipeline(fixture, { budget, unit: 1.25 });
}

test('second golden card carries form, s20 and best time for every runner', () => {
  const detailed = parser.parseRacesDetailed(fixture);
  assert.equal(detailed.races.length, COVERAGE.races);
  const horses = detailed.races.flatMap((race) => race.horses);
  assert.equal(horses.length, COVERAGE.horses);
  assert.equal(detailed.warnings.length, COVERAGE.warnings);
  assert.equal((detailed.blockingWarnings || []).length, COVERAGE.blockingWarnings);
  // Bu kartın varlık nedeni: eksik olan üç sinyal de dolu.
  assert.equal(filled(horses, 'form'), 64, 'Son 6 her atta dolu olmalı');
  assert.equal(filled(horses, 's20'), 64, 's20 her atta dolu olmalı');
  assert.equal(filled(horses, 'bestTime'), 64, 'En İyi D. her atta dolu olmalı');
  assert.equal(filled(horses, 'daysSinceLastRace'), 64, 'KGS her atta dolu olmalı');
  assert.equal(filled(horses, 'handicapPoints'), 64, 'HP her atta dolu olmalı');
  assert.equal(filled(horses, 'agf'), 64, 'AGF her atta dolu olmalı');
});

test('form and s20 weights actually score on this card (null only where the form has no placing)', () => {
  const run = plan(600);
  assert.equal(run.ok, true, run.error);
  assert.equal((run.stageErrors || []).length, 0, JSON.stringify(run.stageErrors));
  const ranked = run.rankings.flat();
  assert.equal(ranked.length, COVERAGE.horses);
  const formNulls = run.races
    .flatMap((race, index) => race.horses.map((horse, horseIndex) => ({ horse, feature: run.rankings[index][horseIndex] })))
    .filter(({ horse }) => hasPlacing(horse.form) === false);
  // "0" koşmadı demektir; form puanı null kalır (0 puan değil). Diğer herkes puan alır.
  assert.equal(ranked.filter((horse) => horse.features.form === null).length, formNulls.length, 'form yalnız geçerli bitirişi olmayanlarda null');
  assert.equal(ranked.filter((horse) => horse.features.s20Fit === null).length, 0, 's20Fit her atta hesaplanmalı');
  for (const horse of ranked) {
    assert.ok(Number.isFinite(horse.score), 'skor sonlu olmalı');
    // v346: ağırlıklı form + n/(n+2) örneklem düzeltmesi → üst sınır 87,5 (6/6 galibiyet).
    assert.ok(horse.features.form === null || (horse.features.form >= 0 && horse.features.form <= 87.5), `form 0..87.5: ${horse.features.form}`);
    assert.ok(horse.features.s20Fit === null || (horse.features.s20Fit >= 0 && horse.features.s20Fit <= 100), `s20Fit 0..100: ${horse.features.s20Fit}`);
  }
});

test('the coupon plan on the second golden card is pinned at 300 and 600 TL', () => {
  for (const [budget, expected] of [[300, PLAN_300], [600, PLAN_600]]) {
    const run = plan(budget);
    assert.equal(run.ok, true, run.error);
    assert.deepEqual(run.plan.counts, expected.counts);
    assert.equal(run.plan.columns, expected.columns);
    assert.equal(run.plan.total, expected.total);
    assert.equal(run.plan.budgetCoverageLimited, false);
    assert.ok(Math.abs(run.plan.sixLegProbability - expected.sixLegProbability) < 1e-12, `6/6: ${run.plan.sixLegProbability}`);
    // Kolon × birim = tutar ve bütçe aşılmıyor.
    assert.equal(Math.round(run.plan.columns * 1.25 * 100) / 100, run.plan.total);
    assert.ok(run.plan.total <= budget);
  }
});

test('the second golden card is deterministic and its ranks are stable', () => {
  const first = plan(600);
  for (let index = 0; index < 3; index += 1) {
    const next = plan(600);
    assert.deepEqual(next.plan.counts, first.plan.counts);
    assert.equal(next.plan.total, first.plan.total);
    assert.deepEqual(
      next.rankings.map((race) => race.map((horse) => `${horse.number}:${horse.score.toFixed(6)}`)),
      first.rankings.map((race) => race.map((horse) => `${horse.number}:${horse.score.toFixed(6)}`))
    );
  }
  // İlk koşunun ilk üçü (bu kartta ölçülmüş sıra).
  assert.deepEqual(first.rankings[0].slice(0, 3).map((horse) => horse.number), [1, 2, 3]);
  // v346.1: form ağırlıklandırması + eksik-veri çekmesinin 50 yerine SAHA ORTALAMASINA
  // dönmesi sonrası ölçülen puanlar.
  assert.deepEqual(first.rankings[0].slice(0, 3).map((horse) => Number(horse.score.toFixed(1))), [81.1, 71.8, 66.3]);
});
