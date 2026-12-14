const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../parser');
const scoring = require('../scoring');
const pipeline = require('../lib/pipeline');
const dosage = require('../lib/dosage-live');
const pedigree = require('../lib/pedigree-dosage');
const tempo = require('../lib/tempo-proxy');
const flags = require('../lib/feature-flags');
const boundary = require('../lib/error-boundary');

const root = path.join(__dirname, '..');
const fixture = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
const golden = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.golden.json'), 'utf8'));

function assertClean(value, label = 'root') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${label}: NaN/Infinity`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertClean(item, `${label}[${index}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      assert.notEqual(item, undefined, `${label}.${key}: undefined`);
      assertClean(item, `${label}.${key}`);
    }
  }
}

const detailed = parser.parseRacesDetailed(fixture);
assert.equal(detailed.races.length, golden.races);
assert.equal(detailed.warnings.length, 0);
assert.equal((detailed.blockingWarnings || []).length, 0);
assertClean(detailed.races, 'parse');
const scored = detailed.races.map((race) => scoring.analyzeBulletinRace(race, []));
assertClean(scored, 'score');
// Duman testi de ÜRETİM yolunu sınar: bağlam özellikleri gerçek arşivden üretilmiş fikstürden gelir.
const context = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures/istanbul-2026-11-15-r1-r6.context.json'), 'utf8'));
const run = pipeline.runAnalysisPipeline(fixture, { budget: 600, unit: 1.25, historicalSignals: context });
assert.equal(run.ok, true);
assert.deepEqual(run.plan.counts, golden.plan.counts);
assert.equal(run.plan.columns, golden.plan.columns);
assert.equal(run.plan.total, golden.plan.total);
assertClean(run.rankings, 'pipeline');

const merged = dosage.birlestirCanliAnalizVerisi({
  puanlar: { B: 16, I: 8, C: 4, S: 2, P: 0 },
  pedigreeDosage: { pedigreeScore: 80, idealDistance: 1600 },
  workout: { workoutFit: 85, speed: 78 },
  metrikler: { hp: null, dereceUyumu: 75, pistUyumu: 60, mesafeUyumu: 70 },
  ekstra: { bilinmeyen: '42.5' }
});
assert.equal(merged.dosageDistanceFit, 81.35);
assert.equal(merged.detay.metrikler.hp, null);
assert.equal(merged.detay.ekAlanlar.bilinmeyen, 42.5);

const pedigreeIndex = pedigree.createIndex([], require('../aygir_veritabani.json'));
const sadler = pedigree.evaluateHorse(pedigreeIndex, { sire: "CH SADLER'S WELLS (IRE)" }, { distance: 2000, surface: 'Çim', date: '2026-11-15' });
assert.equal(sadler.matched, true);
assert.equal(sadler.componentCoverage, '5/5');
assert.ok(sadler.pedigreeScore > 0);

const proxy = tempo.tempoProxy([
  { timePace: 60 }, { timePace: 65 }, { timePace: 70 }, { timePace: 75 }
]);
assert.ok(proxy && typeof proxy.label === 'string');

assert.equal(flags.isEnabled('liveDosageMerge'), true);
assert.equal(boundary.guard('smoke', () => 'ok'), 'ok');
assert.equal(boundary.guard('smoke-error', () => { throw new Error('boom'); }, 'safe'), 'safe');

// Birim fiyat: yerli kart 1.25 TL, yabancı kart 1.00 TL. İki kartta da analiz, kupon ve bütçe
// dağılımı aynı motorla çalışır; birim fiyat yalnızca parayı değiştirir.
const optimizer = require('../lib/coupon-optimizer');
const domesticMeta = parser.parseBulletinMetadata(fixture);
const domesticUnit = optimizer.recommendedUnitPrice(
  [domesticMeta.city, domesticMeta.country].filter(Boolean).join(' · '),
  { foreign: false }
);
assert.equal(domesticUnit.price, 1.25, 'yerli kart birim fiyatı 1.25 TL olmalı');

const foreignFixture = (() => {
  const lines = ['Gulfstream Park 14.12.2026'];
  for (let race = 1; race <= 6; race += 1) {
    lines.push(`${race}. Race 14.00 Allowance, 3yo, 1600 Dirt`);
    lines.push('N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | Gny | AGF | St');
    for (let horse = 1; horse <= 8; horse += 1) {
      lines.push(`${horse} | TEST HORSE ${race}-${horse} | 3y | ${52 + horse} | J OCKEY ${horse} | ${90 - horse * 5} | 123456 | ${(3 + horse).toFixed(2)} | ${14 - horse} | ${horse}`);
    }
    lines.push('');
  }
  return lines.join('\n');
})();
const foreignDetailed = parser.parseRacesDetailed(foreignFixture);
assert.equal(foreignDetailed.races.length, 6, 'yabancı kart 6 koşu okunmalı');
const foreignMeta = parser.parseBulletinMetadata(foreignFixture);
assert.equal(foreignMeta.countryCode, 'US');
assert.equal(foreignMeta.city, 'Gulfstream Park');
const foreignUnit = optimizer.recommendedUnitPrice(
  [foreignMeta.city, foreignMeta.country].filter(Boolean).join(' · '),
  { foreign: true }
);
assert.equal(foreignUnit.price, 1.00, 'yabancı kart birim fiyatı 1.00 TL olmalı');
const foreignRun = pipeline.runAnalysisPipeline(foreignFixture, { budget: 96, unit: 1.00, historicalSignals: {} });
assert.equal(foreignRun.ok, true, foreignRun.error || 'yabancı kupon kurulamadı');
assert.ok(Math.abs(foreignRun.plan.columns * 1.00 - foreignRun.plan.total) < 0.011, 'yabancı kolon x birim = tutar');
assert.ok(foreignRun.plan.total <= 96 + 1e-9, 'yabancı kupon bütçeyi aşmamalı');
assertClean(foreignRun.rankings, 'foreign-rankings');
assertClean(foreignRun.plan, 'foreign-plan');

console.log('E2E SMOKE: PASS');
console.log(`Bülten: ${detailed.races.length} koşu / ${detailed.races.reduce((n, r) => n + r.horses.length, 0)} at · uyarı ${detailed.warnings.length} · bloklayan ${(detailed.blockingWarnings || []).length}`);
console.log(`Hedef: 3. Koşu · ${detailed.races[2].horses.length} at · gerçek kazanan #${golden.target.winner} ${golden.target.winnerName} · model sırası ${golden.target.winnerRank}`);
console.log(`Kupon: ${run.plan.columns} kolon · ${run.plan.total} TL · 6/6 %${(run.plan.sixLegProbability * 100).toFixed(4)} · bütçe kapsamı ${run.plan.budgetCoverageLimited ? 'daraltıldı' : 'tam'}`);
console.log(`Canlı dosaj birleşimi: ${merged.dosageDistanceFit} · Sadler's Wells ${sadler.componentCoverage} · tempo vekili ${proxy.label}`);
console.log(`Yabancı kart: ${foreignMeta.city} · ${foreignRun.plan.columns} kolon · ${foreignRun.plan.total} TL (birim ${foreignUnit.price.toFixed(2)} TL)`);
console.log('NaN: 0 · undefined: 0 · bloklayıcı uyarı: 0');
