// v345.0 — OVERFITTING KORUMASI + NO-BET KASA KİLİDİ + 20 GÜN CODE FREEZE (kör/kenar test).
//
// Bu test yalnız OKUR:
//   1) NO-BET kasa koruma kalkanı (4+ dağınık ayak + banko yok → PAS GEÇ uyarısı),
//   2) Astra raporu `report.kasa` / `verdict.noBet`,
//   3) çoklu fikstür + arşiv gün/hipodrom doğrulama scripti ve overfitting dedektörü,
//   4) arayüz kablolaması + sürüm rozeti `v345.0 (FROZEN)`,
//   5) README/AGENTS code freeze protokolü,
//   6) çekirdek (CORE_LOCK 25 dosya) DEĞİŞMEDİ.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const astra = require('../lib/astra-orchestrator');
const local = require('../lib/local-astra-core');
const kasaGuard = require('../lib/v345-kasa-guard');
const multi = require('../scripts/verify-multi-fixture');

function horse(n, name, agf, rank) {
  return {
    number: n, name, rank, score: 60 - rank, modelShare: (60 - rank) / 100, agf, odds: null,
    weight: 55, weightExtra: 0, daysSinceLastRace: 30, handicapPoints: 70, s20: 14, last6: '345',
    runningStyle: '', jockey: 'J', startStall: n, coverage: 70, confidence: 'Orta', marketRank: rank,
    flags: [], features: { market: agf, form: 50, rating: 60 }
  };
}

function syntheticInput({ strongLeg = 0 } = {}) {
  const races = [];
  const rankedByRace = [];
  for (let leg = 1; leg <= 6; leg += 1) {
    const agfs = leg === strongLeg ? [40, 25, 20, 15] : [25, 25, 25, 25];
    races.push({ no: leg, type: 'ŞARTLI 4', distance: 1400, surface: 'Kum', countryCode: 'TR' });
    rankedByRace.push(agfs.map((agf, index) => horse(index + 1, `AT${index + 1}-${leg}`, agf, index + 1)));
  }
  return astra.buildInput({
    races,
    rankedByRace,
    meta: { foreign: false, city: 'Test', date: '2026-12-25', budget: 300, unitPrice: 1.25 }
  });
}

test('v345 MADDE 1: 4+ dağınık ayak ve banko yoksa PAS GEÇ uyarısı üretilir', () => {
  const chaos = { chaosLeg: true, ranked: [{ agf: 25 }, { agf: 25 }, { agf: 25 }, { agf: 25 }] };
  const banker = { chaosLeg: false, count: 1, bankoLocked: true, ranked: [{ agf: 50 }, { agf: 20 }] };

  const noBanker = kasaGuard.evaluate([chaos, chaos, chaos, chaos]);
  assert.equal(noBanker.noBet, true);
  assert.equal(noBanker.chaosCount, 4);
  assert.equal(noBanker.message, '⛔ BUGÜN PAS GEÇ (YÜKSEK KAOS — KASA KORUMA MODU)');
  assert.match(noBanker.detail, /oynamaman önerilir/i);
  assert.match(noBanker.note, /engellenmedi/i);

  const withBanker = kasaGuard.evaluate([chaos, chaos, chaos, chaos, banker]);
  assert.equal(withBanker.noBet, false, 'banko varsa uyarı verilmez');
  assert.equal(withBanker.banker.leg, 5);

  assert.equal(kasaGuard.evaluate([chaos, chaos, chaos]).noBet, false, '3 kaos eşiği aşmaz');
  assert.equal(kasaGuard.evaluate([]).noBet, false, 'boş liste uyarı üretmez');

  // İlk-2 AGF payı < %55 tek başına kaos sayılır (Astra chaosPolicy ile aynı eşik).
  assert.equal(kasaGuard.riskKindOf(chaos), 'kaos');
  assert.equal(kasaGuard.riskKindOf({ ranked: [{ agf: 40 }, { agf: 30 }, { agf: 30 }] }), null);
  assert.equal(kasaGuard.riskKindOf({ noSingle: true, ranked: [] }), 'yüksek risk');
});

test('v345 MADDE 1: Astra raporu kasa koruma bloğunu taşır (noBet + banko bastırır)', () => {
  const noBetReport = local.buildReport(syntheticInput(), 'local');
  assert.equal(noBetReport.kasa.noBet, true);
  assert.equal(noBetReport.verdict.noBet, true);
  assert.ok(noBetReport.kasa.chaosCount >= 4);
  assert.deepEqual(noBetReport.kasa.bankerLegs, []);
  assert.match(noBetReport.coupon.advice[0], /BUGÜN PAS GEÇ/);
  assert.ok(noBetReport.notes.some((note) => /Kasa koruma \(v345\): PAS GEÇ uyarısı AKTİF/.test(note)));

  const bankerReport = local.buildReport(syntheticInput({ strongLeg: 4 }), 'local');
  assert.equal(bankerReport.kasa.noBet, false, 'güçlü banko adayı varsa uyarı susar');
  assert.ok(bankerReport.kasa.bankerLegs.includes(4));
  assert.equal(bankerReport.verdict.noBet, false);
  assert.ok(!bankerReport.coupon.advice.some((line) => /BUGÜN PAS GEÇ/.test(line)));
});

test('v345 MADDE 2: çoklu fikstür doğrulama scripti tüm bültenleri tarar ve overfitting raporlar', () => {
  const fixtures = multi.discoverFixtures();
  assert.ok(fixtures.length >= 20, `fixtures/ en az 20 bülten içermeli (bulunan ${fixtures.length})`);
  const names = fixtures.map((file) => path.basename(file));
  assert.ok(names.some((name) => /istanbul|izmir|antalya|bursa/i.test(name)), 'yerli bülten bulunmalı');
  assert.ok(names.some((name) => /tampa|cranbourne|oaklawn|turfway|penn|valparaiso|zia|philadelphia/i.test(name)), 'yabancı bülten bulunmalı');

  const overfit = multi.detectOverfit([
    { day: 'A', deltaTop3: 6 },
    { day: 'B', deltaTop3: -5 },
    { day: 'C', deltaTop3: 0 }
  ]);
  assert.equal(overfit.overfit, true);
  assert.equal(overfit.improved.length, 1);
  assert.equal(overfit.degraded.length, 1);
  assert.match(overfit.summary, /OVERFIT/);

  const consistent = multi.detectOverfit([
    { day: 'A', deltaTop3: 2 },
    { day: 'B', deltaTop3: 1 },
    { day: 'C', deltaTop3: 0.5 }
  ]);
  assert.equal(consistent.overfit, false);
  assert.match(consistent.summary, /Tutarlı/);
  assert.equal(multi.detectOverfit([]).overfit, false, 'boş ölçüm overfit saymaz');

  // Gerçek fikstür: plan kurulur ve kaos sayısı raporlanır (puanlama değişmez).
  const fixture = multi.evaluateFixture(path.join(ROOT, 'fixtures', 'izmir-2026-12-24-v344-sim.txt'), { budget: 300, unit: 1.25 });
  assert.equal(fixture.plan.ok, true);
  assert.ok(fixture.plan.columns > 0);
  assert.ok(fixture.plan.chaosCount >= 3);

  const self = multi.run({ fixtures: true, archive: false });
  assert.equal(self.overfit.overfit, false, 'referans koşu kendisiyle çelişmez');
  assert.ok(self.fixtures.length >= 20);
});

test('v345 MADDE 1+3: arayüz kablolaması, NO-BET rozeti ve FROZEN sürüm damgası', () => {
  const script = read('script.js');
  assert.match(script, /window\.RaceV345KasaGuard\?\.evaluatePools/);
  assert.match(script, /data-kasa-no-bet="1"/);
  assert.match(script, /data-astra-no-bet="1"/);
  assert.match(script, /const APP_VERSION = "v353.1";/);

  const html = read('index.html');
  assert.match(html, /<script src="\/lib\/v345-kasa-guard\.js"><\/script>/);
  assert.match(html, /id="buildVersion"[^>]*>Sürüm v353\.1 \(FROZEN\)</);
  assert.match(html, /\.kasa-guard\{/);

  const worker = read('service-worker.js');
  assert.match(worker, /CACHE_NAME = "race-analysis-shell-v353\.1"/);
  assert.match(worker, /"\.\/lib\/v345-kasa-guard\.js"/);

  const lib = read('lib/local-astra-core.js');
  assert.match(lib, /function kasaGuard\(/);
  assert.match(lib, /KASA_MIN_CHAOS = 4/);
  assert.match(lib, /report\.kasa|kasa,/, 'rapor kasa bloğunu taşımalı');
  assert.match(read('lib/astra-orchestrator.js'), /V345_KASA_RULES/);
  assert.match(read('lib/astra-orchestrator.js'), /17\. KASA KORUMA \/ PAS GEÇ/);
  assert.match(read('api/astra-orchestrator.js'), /V345_KASA_RULES/);
});

test('v345 MADDE 3: 20 yarış günü CODE FREEZE protokolü README ve AGENTS içinde açık talimat', () => {
  const sentence = 'En az 20 farklı yarış günü boyunca puanlama ağırlıklarına ve kupon kurallarına tekil yarış sonucuna göre yeni istisna eklenmesi yasaktır';
  assert.ok(read('AGENTS.md').includes(sentence), 'AGENTS.md code freeze kuralını taşımalı');
  assert.ok(read('README.md').includes(sentence), 'README.md code freeze kuralını taşımalı');
  assert.match(read('README.md'), /verify:multi/);
  assert.match(read('AGENTS.md'), /CODE FREEZE PROTOKOLÜ \(v346\.1\)/);
  assert.match(read('package.json'), /"verify:multi": "node scripts\/verify-multi-fixture\.js"/);
});

test('v345: sürüm hizası ve çekirdek (CORE_LOCK 25 dosya) DEĞİŞMEDİ', () => {
  const worker = read('service-worker.js').match(/CACHE_NAME = "([^"]+)"/)[1];
  assert.equal(worker, 'race-analysis-shell-v353.1');
  assert.match(read('index.html'), /Sürüm v353\.1 \(FROZEN\)/);
  assert.match(read('script.js'), /const APP_VERSION = "v353.1";/);
  assert.match(read('AGENTS.md'), /- Cache: `race-analysis-shell-v353\.1`/);

  const lock = JSON.parse(read('CORE_LOCK.json'));
  const files = lock.files || {};
  assert.equal(Object.keys(files).length, 25, '25 çekirdek dosya');
  for (const [file, expected] of Object.entries(files)) {
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex');
    assert.equal(actual, expected, `${file} çekirdek hash birebir olmalı (v345 koruma katmanı çekirdeği değiştirmez)`);
  }
});
