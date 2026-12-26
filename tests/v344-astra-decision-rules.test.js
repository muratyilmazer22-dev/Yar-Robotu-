// v345.0 — GPT-6.3 Astra ÜST KATMAN KARAR KURALLARI (kör/kenar test).
//
// 24.12.2026 İzmir (SİYAH PENÇE · TILISIM · BOLD RUNNER) ve 24.12.2026 Tampa Bay Downs
// (PINPOINT %60 AGF) sonuçlarından çıkan 4 kural YALNIZ Astra karar motorunda uygulanır:
//   1) Kaos ayak tek yasağı + bütçe kaydırma
//   2) Yabancı yarış (ABD/İngiltere/Fransa): AGF>=45 güçlü favori koruması, KGS>=60 ağır risk,
//      KGS<=25 taze öncelik, ABD kumunda iç kulvar (St 1-3) + front-runner avantajı
//   3) Son yarış tuzağı + derece/kilo koruması (En İyi Derece / 4+ kg / KGS<=14)
//   4) Maiden: taze (1-3 start) + ilk yarış 2.-4. veya iç start önceliği
//
// Bu test yalnız OKUR; kilitli çekirdek (CORE_LOCK 25 dosya) DEĞİŞMEZ, kupon matematiği DEĞİŞMEZ.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const parser = require('../parser');
const scoring = require('../scoring');
const astra = require('../lib/astra-orchestrator');
const local = require('../lib/local-astra-core');

const FIXTURE = 'fixtures/izmir-2026-12-24-v344-sim.txt';

function izmirInput() {
  const detailed = parser.parseRacesDetailed(read(FIXTURE));
  const rankedByRace = detailed.races.map((race) => scoring.analyzeBulletinRace(race, []));
  return astra.buildInput({
    races: detailed.races,
    rankedByRace,
    meta: { foreign: false, city: 'İzmir', date: '2026-12-24', budget: 600, unitPrice: 1.25 }
  });
}

function horse(n, name, rank, score, agf, kg, kgs, stall, form, style, features = {}) {
  return {
    number: n, name, rank, score, modelShare: score / 100, agf, odds: null, weight: kg, weightExtra: 0,
    daysSinceLastRace: kgs, handicapPoints: 70, s20: 14, last6: form, runningStyle: style, jockey: 'J',
    startStall: stall, coverage: 70, confidence: 'Orta', marketRank: rank, flags: [],
    features: { market: agf, form: 50, rating: 60, ...features }
  };
}

function tampaInput() {
  const race = { no: 5, type: 'MAIDEN', distance: 1200, surface: 'Kum', countryCode: 'US', country: 'ABD' };
  const ranked = [
    horse(1, 'PINPOINT', 1, 78, 60, 55, 20, 2, '213', 'front', { distanceFit: 70, trackFit: 65, speed: 72 }),
    horse(2, 'LONGSHOT', 2, 66, 15, 56, 80, 8, '786', '', { distanceFit: 40, trackFit: 35 }),
    horse(3, 'FRESH ONE', 3, 64, 10, 54, 10, 1, '24', 'closer', { distanceFit: 62, trackFit: 60 }),
    horse(4, 'MID', 4, 60, 8, 57, 30, 5, '455', '', {})
  ];
  return astra.buildInput({
    races: [race],
    rankedByRace: [ranked],
    meta: { foreign: true, country: 'ABD', city: 'Tampa Bay Downs', date: '2026-12-24', budget: 300, unitPrice: 1.0 }
  });
}

test('v344 Astra KURAL 3: 24.12.2026 İzmir üç atı gizli form adayı olarak yakalanır', () => {
  const report = local.buildReport(izmirInput(), 'local');
  const names = report.decision.hiddenForm.map((row) => row.name);
  for (const name of ['SİYAH PENÇE', 'TILISIM', 'BOLD RUNNER']) {
    assert.ok(names.includes(name), `${name} gizli form adayı olmalı`);
  }
  for (const row of report.decision.hiddenForm) {
    assert.ok(row.evidenceCount >= 2, `${row.name} en az 2 kanıt taşımalı`);
    assert.equal(row.hiddenForm, true);
  }
  const advice = report.coupon.advice.join('\n');
  assert.match(advice, /gizli form/i);
  assert.match(advice, /son 1-2 slotuna ayır/i);
  // Sürpriz hamleleri YALNIZ gizli form adaylarından seçilir (uydurma at yok).
  // v346: form yönü düzeltildiği için aday sıralaması değişebilir; kural aynı kalır.
  const hidden = new Set(report.decision.hiddenForm.map((row) => `${row.leg}:${row.number}`));
  assert.ok(report.coupon.sleeperMoves.length > 0, 'en az bir sürpriz hamlesi');
  for (const move of report.coupon.sleeperMoves) {
    assert.ok(hidden.has(`${move.leg}:${move.number}`), `${move.leg}. ayak #${move.number} gizli form adayı olmalı`);
  }
  // SİYAH PENÇE kaos ayağın sürpriz adayı olarak tavsiyede adıyla geçer.
  assert.match(advice, /SİYAH PENÇE/);
});

test('v344 Astra KURAL 1: kaos/riskli ayak tek yasağı ve bütçe kaydırma danışmanlığı', () => {
  const report = local.buildReport(izmirInput(), 'local');
  assert.ok(report.decision.chaos.chaos.length >= 2, 'en az iki kaos/riskli ayak');
  for (const row of report.decision.chaos.chaos) {
    assert.ok(row.minPicks >= 4, `${row.leg}. ayak kaos min 4 at`);
  }
  const advice = report.coupon.advice.join('\n');
  assert.match(advice, /KAOS\/RİSKLİ/);
  assert.match(advice, /tek at YASAK/i);
  assert.match(report.decision.chaos.note, /en az 4/i);
});

test('v344 Astra KURAL 2: yabancı AGF>=45 güçlü favori korunur, KGS>=60 ağır risk', () => {
  const input = tampaInput();
  const leg = input.legs[0];
  assert.equal(leg.foreign, true, 'Tampa leg yabancı işaretlenir');
  assert.equal(leg.country, 'ABD');
  assert.equal(leg.horses[0].starts, 3, 'horse digest start sayısı taşır');
  assert.ok('bestTime' in leg.horses[0], 'horse digest bestTime taşır');

  const risks = input.deterministic.favoriteRisks;
  assert.ok(!risks.some((row) => row.number === 1), 'PINPOINT (AGF %60) tuzağa yazılmaz');
  const longshot = risks.find((row) => row.number === 2);
  assert.ok(longshot, 'KGS 80 at risk listesinde');
  assert.equal(longshot.severity, 'yüksek');

  const report = local.buildReport(input, 'local');
  const policy = report.decision.foreign[0];
  assert.equal(policy.strongFavorite.number, 1);
  assert.equal(policy.bankoCandidate, true);
  assert.ok(policy.kgsRisks.some((row) => row.number === 2 && row.kgs === 80));
  assert.ok(policy.fresh.some((row) => row.number === 1 && row.kgs === 20));
  assert.equal(policy.dirt, true);
  assert.ok(policy.innerStall.some((row) => row.number === 1 && row.stall === 2));
  assert.ok(policy.frontRunners.some((row) => row.number === 1));
  assert.match(report.coupon.advice.join('\n'), /banko adayı/i);
});

test('v344 Astra KURAL 2: güçlü yabancı favoride dezavantaj varsa banko adayı olmaz', () => {
  const race = { no: 1, type: 'HANDİKAP', distance: 1200, surface: 'Kum', countryCode: 'US', country: 'ABD' };
  const ranked = [
    horse(1, 'PINPOINT', 1, 78, 60, 55, 90, 2, '213', 'front', { distanceFit: 70 }),
    horse(2, 'OTHER', 2, 60, 10, 56, 20, 5, '222', '', {})
  ];
  const input = astra.buildInput({ races: [race], rankedByRace: [ranked], meta: { foreign: true } });
  const report = local.buildReport(input, 'local');
  assert.equal(report.decision.foreign[0].bankoCandidate, false, 'KGS 90 dezavantaj → banko değil');
  assert.ok(report.decision.foreign[0].strongFavoriteDisadvantage.some((line) => /KGS 90/.test(line)));
});

test('v344 Astra KURAL 4: Maiden taze isim önceliği, deneyimli tabela dışı geri plana', () => {
  const race = { no: 1, type: 'MAIDEN', distance: 1200, surface: 'Kum', countryCode: 'TR' };
  const ranked = [
    horse(1, 'DENEYIMLI', 1, 70, 20, 57, 30, 8, '645678', '', {}),
    horse(2, 'TAZE IYI', 2, 66, 15, 55, 10, 2, '3', '', {}),
    horse(3, 'TAZE KOTU', 3, 60, 10, 56, 15, 9, '8', '', {}),
    horse(4, 'DENEYIMLI2', 4, 55, 8, 57, 40, 12, '775544', '', {})
  ];
  const input = astra.buildInput({ races: [race], rankedByRace: [ranked], meta: { foreign: false } });
  const report = local.buildReport(input, 'local');
  const policy = report.decision.maiden[0];
  assert.ok(policy.preferred.some((row) => row.number === 2 && row.starts === 1 && row.placedFirst && row.inner));
  assert.ok(policy.stale.some((row) => row.number === 1 && row.starts === 6));
  assert.match(report.coupon.advice.join('\n'), /Maiden/i);
});

test('v344 Astra: rapor deterministiktir ve kupon matematiğini değiştirmez', () => {
  const input = izmirInput();
  const first = JSON.stringify(local.buildReport(input, 'local'));
  const second = JSON.stringify(local.buildReport(input, 'local'));
  assert.equal(first, second, 'aynı girdi → aynı rapor');
  const report = local.buildReport(input, 'local');
  assert.match(report.notes.join('\n'), /Kupon matematiği değişmedi/i);
  assert.ok(report.decision && report.coverage, 'decision + coverage birlikte');
});

test('v344 Astra: Şef istemi 4 kuralı ve somut örnekleri taşır (tek kaynak)', () => {
  const rules = astra.V344_CHAOS_RULES;
  assert.match(rules, /KAOS AYAK TEK YASAĞI/);
  assert.match(rules, /SON YARIŞ TUZAĞI/);
  assert.match(rules, /YABANCI YARIŞ/);
  assert.match(rules, /MAIDEN KOŞU/);
  assert.match(rules, /Tampa Bay 5\. Koşu %60 AGF PINPOINT/);
  assert.match(rules, /TILISIM, BOLD RUNNER, SİYAH PENÇE/);
  const api = require('../api/astra-orchestrator');
  assert.match(api.SYSTEM_PROMPT, /YABANCI YARIŞ/);
  assert.match(api.SYSTEM_PROMPT, /MAIDEN KOŞU/);
});

test('v344 Astra: sürüm hizası ve çekirdek (CORE_LOCK 25 dosya) DEĞİŞMEDİ', () => {
  const worker = read('service-worker.js').match(/CACHE_NAME = "([^"]+)"/)[1];
  assert.equal(worker, 'race-analysis-shell-v347.0');
  assert.match(read('index.html'), /Sürüm v347\.0/);
  assert.match(read('script.js'), /const APP_VERSION = "v347.0";/);
  assert.match(read('AGENTS.md'), /- Cache: `race-analysis-shell-v347\.0`/);

  const lock = JSON.parse(read('CORE_LOCK.json'));
  const files = lock.files || {};
  assert.equal(Object.keys(files).length, 25, '25 çekirdek dosya');
  for (const [file, expected] of Object.entries(files)) {
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex');
    assert.equal(actual, expected, `${file} çekirdek hash birebir olmalı (Astra katmanı çekirdeği değiştirmez)`);
  }
});
