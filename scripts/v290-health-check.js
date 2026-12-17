// v290 uçtan uca bozulma kontrolü (BÖLÜM 4).
//
// Beş kapıyı tek komutta çalıştırır ve TEK BİR kapı bile kırmızıysa exit 1 verir, böylece
// CI (ci-lock.yml) derlemeyi durdurur:
//   1) Derleme: build kapısı ayrı adımda (`npm run build`) çalışır; burada motorlar yüklenir.
//   2) Fiyat & kolon: yerli 72 kolon = 90.00 TL, yabancı 72 kolon = 72.00 TL.
//   3) Kurgu tutarlılığı: "Kaos ayak" etiketi <4 at almaz, banko puan farkı <12 iken yazılmaz,
//      bütçe aşılmaz, kolon x birim = tutar, bütçe büyüdükçe hiçbir at düşmez (KURAL A).
//   4) Uçtan uca akış: bülten -> 6 motor puanlaması -> kupon -> doğrulama; NaN/Infinity yok,
//      determinist (aynı girdi aynı çıktı).
//   5) Otomatik geri alma: bu betik kırmızıysa yayına alınmaz; operatör `git reset --hard
//      v281-backup` ile sağlam sürüme döner.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../parser');
const pipeline = require('../lib/pipeline');
const coupon = require('../lib/coupon-optimizer');
const v290 = require('../lib/v290-locks');
const protection = require('../lib/coupon-protection');
const orchestrator = require('../lib/v290-orchestrator');

const root = path.join(__dirname, '..');
const fixture = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
const context = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.context.json'), 'utf8'));
const simFixture = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-12-16-altili2-sim.txt'), 'utf8');

const UNIT_DOMESTIC = 1.25;
const UNIT_FOREIGN = 1.00;
const BUDGETS = [80, 120, 200, 300, 400, 600, 900, 1200];

function assertFiniteDeep(value, label = 'root') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${label}: NaN/Infinity`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertFiniteDeep(item, `${label}[${index}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      assert.notEqual(item, undefined, `${label}.${key}: undefined`);
      assertFiniteDeep(item, `${label}.${key}`);
    }
  }
}

function checkPriceAndColumns() {
  const domestic = coupon.recommendedUnitPrice('İstanbul', {});
  const foreign = coupon.recommendedUnitPrice('Gulfstream Park', { foreign: true });
  assert.equal(domestic.price, UNIT_DOMESTIC, `yerli birim ${domestic.price}`);
  assert.equal(foreign.price, UNIT_FOREIGN, `yabancı birim ${foreign.price}`);
  assert.equal(Math.round(72 * domestic.price * 100) / 100, 90.0, 'yerli 72 kolon 90.00 TL');
  assert.equal(Math.round(72 * foreign.price * 100) / 100, 72.0, 'yabancı 72 kolon 72.00 TL');
  return `yerli 72 kolon = 90.00 TL (birim ${domestic.price}) · yabancı 72 kolon = 72.00 TL (birim ${foreign.price})`;
}

function checkPlanConsistency() {
  const cases = [
    { name: 'altın kart', fixture, context, unit: UNIT_DOMESTIC },
    { name: 'İstanbul 2. Altılı simülasyonu', fixture: simFixture, context: null, unit: UNIT_DOMESTIC }
  ];
  const notes = [];
  for (const testCase of cases) {
    const runs = BUDGETS.map((budget) => pipeline.runAnalysisPipeline(testCase.fixture, { budget, unit: testCase.unit, historicalSignals: testCase.context }));
    // Feasible (ok) planların sayaçları bütçeyle monoton artmalı; aynı sıra korunmalı.
    let previous = null;
    for (let index = 0; index < runs.length; index += 1) {
      const run = runs[index];
      const budget = BUDGETS[index];
      if (!run.ok) {
        // Bütçe güvenli tabanın altındaysa plan üretilmez; bu bir çökme değil, güvenli reddir.
        assert.match(String(run.error || ''), /güvenli taban|bütçe|ayak/i, `${testCase.name} ${budget} TL: beklenmeyen hata: ${run.error}`);
        previous = null;
        continue;
      }
      const plan = run.plan;
      assertFiniteDeep(plan, `${testCase.name} ${budget} TL plan`);
      assert.equal(plan.columns, plan.counts.reduce((product, count) => product * count, 1), `${testCase.name} ${budget} TL kolon çarpımı`);
      assert.ok(Math.abs(plan.columns * testCase.unit - plan.total) < 0.011, `${testCase.name} ${budget} TL kolon x birim = tutar`);
      assert.ok(plan.total <= budget + 1e-9, `${testCase.name} ${budget} TL bütçe aşıldı (${plan.total})`);
      run.picks.forEach((pick, legIndex) => {
        const count = plan.counts[legIndex];
        const label = pick.difficulty?.key;
        if (label === 'chaos') {
          assert.ok(count >= 4, `${testCase.name} ${budget} TL ${legIndex + 1}. ayak "Kaos ayak" ama ${count} at`);
        }
        if (count === 1 && pick.ranked.length > 1) {
          // Tek at meşruiyeti: v290 doğrulaması VEYA banko kilidi. Kilit bayrağı körü körüne
          // kabul edilmez: kanıt (piyasa lideri >= %45 veya model farkı >= 25) yeniden hesaplanır.
          const lockEvidence = protection.bankoLockOf(pick);
          const validated = v290.bankoConditions(run.races[legIndex], pick).ok
            || (pick.bankoLocked === true && lockEvidence.locked === true);
          assert.equal(validated, true, `${testCase.name} ${budget} TL ${legIndex + 1}. ayak doğrulanmamış banko`);
        }
      });
      if (previous) {
        plan.counts.forEach((count, legIndex) => {
          assert.ok(count >= previous[legIndex], `${testCase.name} ${budget} TL ${legIndex + 1}. ayak bütçe büyüdükçe düştü (${previous[legIndex]} -> ${count})`);
        });
      }
      previous = plan.counts.slice();
    }
    notes.push(`${testCase.name}: ${runs.filter((run) => run.ok).length}/${BUDGETS.length} bütçe planı tutarlı`);
  }
  return notes.join(' · ');
}

function checkEndToEnd() {
  const runA = pipeline.runAnalysisPipeline(fixture, { budget: 600, unit: UNIT_DOMESTIC, historicalSignals: context });
  const runB = pipeline.runAnalysisPipeline(fixture, { budget: 600, unit: UNIT_DOMESTIC, historicalSignals: context });
  assert.equal(runA.ok, true, runA.error);
  assert.equal(runA.races.length, 6, '6 ayak okunmalı');
  assert.equal(runA.plan.counts.length, 6, '6 ayak planı');
  assert.equal(runA.verification?.ok, true, 'plan doğrulanmalı');
  assertFiniteDeep(runA.rankings, 'rankings');
  assert.deepEqual(runA.plan.counts, runB.plan.counts, 'deterministik sayaçlar');
  assert.equal(runA.plan.total, runB.plan.total, 'deterministik tutar');
  // 6 motor ilan edilmiş ve skor katmanı deterministik olmalı.
  assert.equal(orchestrator.describeEngines().length, 6, '6 motor ilan edilmeli');
  orchestrator.describeEngines().forEach((engine) => {
    assert.ok(engine.files.length > 0 && engine.entry, `${engine.id} dosya/fonksiyon haritası eksik`);
  });
  const scoringA = orchestrator.applyScoring(runA.races[0], runA.rankings[0], { weights: undefined });
  const scoringB = orchestrator.applyScoring(runA.races[0], runA.rankings[0], { weights: undefined });
  assert.deepEqual(
    scoringA.map((horse) => [horse.number, horse.score]),
    scoringB.map((horse) => [horse.number, horse.score]),
    'v290 puanlama deterministik'
  );
  return `${runA.races.length} koşu · ${runA.plan.columns} kolon / ${runA.plan.total.toFixed(2)} TL · doğrulama ${runA.verification.ok ? 'OK' : 'FAIL'} · 6 motor`;
}

const checks = [
  ['2) Fiyat & kolon', checkPriceAndColumns],
  ['3) Kurgu tutarlılığı', checkPlanConsistency],
  ['4) Uçtan uca akış', checkEndToEnd]
];

function runHealthCheck(log = console) {
  let failed = false;
  for (const [label, fn] of checks) {
    try {
      const detail = fn();
      log.log(`PASS · ${label}: ${detail}`);
    } catch (error) {
      failed = true;
      log.error(`FAIL · ${label}: ${error?.message || error}`);
    }
  }
  return failed;
}

module.exports = { runHealthCheck, checkPriceAndColumns, checkPlanConsistency, checkEndToEnd };

if (require.main === module) {
  const failed = runHealthCheck(console);
  if (failed) {
    console.error('v290 health check KIRMIZI — yayına alınmaz. Sağlam sürüme dön: git reset --hard v281-backup');
    process.exit(1);
  }
  console.log('v290 health check: TÜM KAPILAR YEŞİL');
}
