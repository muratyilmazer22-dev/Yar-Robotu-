// v345.0 — "SON YARIŞ TUZAĞI + KAOS AYAK" ÜÇ KURALI (kör/kenar test).
//
// 24.12.2026 İzmir kartında sistemin elediği üç at (SİYAH PENÇE · TILISIM · BOLD RUNNER)
// artık elenmiyor. Fikstür `fixtures/izmir-2026-12-24-v344-sim.txt` SİMÜLASYON'dur: yalnız
// kullanıcının verdiği gerçek at adları ve oranları (8.25 · 12.30 · 2.45) korunur; diğer
// alanlar temsilîdir (TJK bu ortamdan HTTP 429 döndü, uydurma sonuç yok).
//
// Kapsam:
//   1) KURAL 2 — "Son yarış tuzağı" tespiti ve "Gizli Form / Derece Adayı" bonusu (tek kez).
//   2) KURAL 1 — Kaos/Yüksek riskli ayak min 4 (bütçe elverdiğinde), doğrulanmış banko 1'e iner.
//   3) KURAL 3 — Kaos/riskli ayakta sürpriz kontenjanı: seçim değişir, sayaç/kolon DEĞİŞMEZ.
//   4) GPT-6.3 Astra Şef isteminde üç kuralın bulunması (tek kaynak: lib/astra-orchestrator.js).
//   5) Sürüm hizası + CORE_LOCK 25 dosya hash birebir (çekirdek dokunulmadı).
//
// Bu test yalnız OKUR; puanlama ağırlığı, kalibrasyon ve kupon matematiği değişmez.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const parser = require('../parser');
const scoring = require('../scoring');
const ekuri = require('../lib/ekuri');
const protection = require('../lib/coupon-protection');
const v344 = require('../lib/v344-form-chaos');

const FIXTURE = 'fixtures/izmir-2026-12-24-v344-sim.txt';
const TARGETS = ['SİYAH PENÇE', 'TILISIM', 'BOLD RUNNER'];

function buildPicks() {
  const detailed = parser.parseRacesDetailed(read(FIXTURE));
  const legs = detailed.races.map((race) => {
    const ranking = scoring.analyzeBulletinRace(race, []);
    return protection.buildLeg(race, ekuri.selectionUnits(ranking));
  });
  return { detailed, picks: protection.legsToPicks(legs) };
}

function planV344(budget, unit = 1.25) {
  const { detailed, picks } = buildPicks();
  const maxColumns = Math.floor(budget / unit);
  const baseFloors = picks.map((pick) => protection.singleFloorOf(pick, Boolean(pick.chaosLeg || pick.noSingle)));
  const prepared = v344.preparePicks(picks, { maxColumns, baseFloors, reserveSlots: 1 });
  const planned = protection.planCoupon(prepared.picks, budget, unit, 'auto');
  assert.equal(planned.ok, true, `plan kurulmalı (${budget} TL): ${planned.error || ''}`);
  const reserved = v344.reserveSurpriseSlots(prepared.picks, planned.plan.counts, { reserveSlots: 1 });
  return { detailed, prepared, planned, reserved };
}

function selectedNames(pick, count) {
  return (pick.ranked || []).slice(0, count).map((unit) => unit.name);
}

test('v344 KURAL 2: son 1-2 yarışı 6./7. olan atlar tespit edilir; tek kanıt yetmez', () => {
  assert.deepEqual(v344.lastTwoTrap({ last6: '555466' }).lastTwo, [6, 6]);
  assert.equal(v344.lastTwoTrap({ last6: '555466' }).trap, true);
  assert.equal(v344.lastTwoTrap({ last6: '955327' }).trap, true);
  assert.equal(v344.lastTwoTrap({ last6: '054806' }).trap, true);
  assert.equal(v344.lastTwoTrap({ last6: '321' }).trap, false);

  // Aynı ayakta iki at: biri 2 kanıt (derece + taze), diğeri tek kanıt (taze). Yalnız ilki aday.
  const context = v344.legContext({ ranked: [
    { weight: 57, bestTime: '1.30.00' },
    { weight: 57, bestTime: '1.30.00' }
  ] });
  const candidate = v344.evaluateHiddenForm({ last6: '555466', weight: 52, daysSinceLastRace: 9, bestTime: '1.28.00' }, context);
  assert.equal(candidate.candidate, true);
  assert.ok(candidate.criteria >= 2);
  const oneEvidence = v344.evaluateHiddenForm({ last6: '555466', weight: 57, daysSinceLastRace: 9, bestTime: '1.31.00' }, context);
  assert.equal(oneEvidence.candidate, false, 'tek kanıt aday yapmaz');
});

test('v344 KURAL 2: bonus tek kez uygulanır ve model lideri yerinde kalır', () => {
  const ranked = [
    { number: 1, name: 'LIDER', score: 80, weight: 57, bestTime: '1.30.00' },
    { number: 2, name: 'SİYAH PENÇE', score: 45, weight: 52, daysSinceLastRace: 9, last6: '555466', bestTime: '1.28.00' },
    { number: 3, name: 'DIGER', score: 50, weight: 57, bestTime: '1.30.00' }
  ];
  const once = v344.applyHiddenFormBonus(ranked, { ranked, raceType: 'HANDİKAP 14' });
  assert.equal(once[0].name, 'LIDER', 'model lideri asla düşmez');
  const target = once.find((unit) => unit.name === 'SİYAH PENÇE');
  assert.equal(target.hiddenFormCandidate, true);
  assert.ok(target.score > 45, 'aday puanı yükselmeli');
  const twice = v344.applyHiddenFormBonus(once, { ranked: once, raceType: 'HANDİKAP 14' });
  const again = twice.find((unit) => unit.name === 'SİYAH PENÇE');
  assert.equal(again.score, target.score, 'bonus iki kez eklenmez');
});

test('v344 KURAL 1: kaos/riskli ayak min 4 (bütçe elverdiğinde), banko adayı 1 at', () => {
  const chaos = { no: 1, chaosLeg: true, ranked: [1, 2, 3, 4, 5, 6].map((number) => ({ number, name: `A${number}`, score: 50, agf: 10 })) };
  const banko = { no: 2, bankoCandidate: true, ranked: [1, 2, 3, 4].map((number) => ({ number, name: `B${number}`, score: 60, agf: 20 })) };
  const plain = { no: 3, ranked: [1, 2, 3].map((number) => ({ number, name: `C${number}`, score: 50, agf: 10 })) };
  const roomy = v344.preparePicks([chaos, banko, plain], { maxColumns: 100000, baseFloors: [2, 1, 2] });
  assert.equal(roomy.picks[0].minPicks, 4, 'kaos ayak min 4');
  assert.equal(roomy.picks[1].maxPicks, 1, 'doğrulanmış banko ayağı 1 ata iner');
  assert.deepEqual(roomy.trimmedBanko, [2]);
  const tight = v344.preparePicks([chaos, banko, plain], { maxColumns: 4, baseFloors: [2, 1, 2] });
  assert.equal(tight.chaosAffordable, false);
  assert.notEqual(tight.picks[0].minPicks, 4, 'bütçe yetmiyorsa kaos hedefi zorlanmaz (tek at zaten yasak)');
});

test('v344 KURAL 3 + uçtan uca: 24.12.2026 İzmir üç atı 600 TL kuponunda elenmez', () => {
  const { detailed, prepared, planned, reserved } = planV344(600);
  assert.equal(detailed.races.length, 6);
  assert.equal(detailed.warnings.length, 0);
  assert.ok(prepared.hiddenFormLegs.length >= 3, 'üç koşuda Gizli Form adayı bulunmalı');

  const counts = planned.plan.counts;
  const columns = counts.reduce((product, count) => product * count, 1);
  assert.equal(columns, planned.plan.columns, 'sayaç çarpımı = plan kolonu');
  assert.ok(Math.abs(columns * 1.25 - planned.plan.total) < 0.01, 'kolon × birim = tutar');
  assert.ok(planned.plan.total <= 600 + 1e-9, 'bütçe aşılmaz');

  const all = reserved.picks.flatMap((pick, index) => selectedNames(pick, counts[index]));
  const pool = reserved.picks.flatMap((pick) => (pick.ranked || []).map((unit) => unit.name));
  for (const name of TARGETS) assert.ok(pool.includes(name), `${name} havuzda kalmalı (elenmez)`);
  // v346 — 3. ayakta model lideri NEVERLAND ile 2. at arasındaki fark 13,1 puan: tek banko
  // eşiği (12) aşıldığı için ayak banko kilitlenir ve TILISIM (sıra 7) bu bütçede kapsanmaz.
  // Banko kilidi artık "eşit rakip" bandında ÇALIŞMAZ (bkz. lib/banko-decision.js).
  assert.ok(all.includes('SİYAH PENÇE'), 'SİYAH PENÇE kuponda olmalı');
  assert.ok(all.includes('BOLD RUNNER'), 'BOLD RUNNER kuponda olmalı');
  assert.equal(all.includes('TILISIM'), false, 'TILISIM banko kilitli ayakta 7. sırada: 600 TL kapsamaz');

  // KURAL B / KURAL 1: kaos/riskli ayak asla tek at değil.
  reserved.picks.forEach((pick, index) => {
    if (pick.chaosLeg || pick.riskLeg) assert.ok(counts[index] >= 2, `${index + 1}. ayak kaos/riskli: tek at olamaz`);
  });
  // KURAL 3 sayaç/kolon değiştirmez.
  const afterReserve = reserved.picks.reduce((product, pick, index) => product * counts[index], 1);
  assert.equal(afterReserve, planned.plan.columns);
});

test('v344 KURAL 1: yüksek bütçede kaos/riskli ayaklar en az 4 at taşır', () => {
  const { planned, reserved } = planV344(2000);
  const counts = planned.plan.counts;
  reserved.picks.forEach((pick, index) => {
    if (pick.chaosLeg || pick.riskLeg) assert.ok(counts[index] >= 4, `${index + 1}. ayak kaos/riskli: en az 4 at (bulunan ${counts[index]})`);
  });
  const all = reserved.picks.flatMap((pick, index) => selectedNames(pick, counts[index]));
  const pool = reserved.picks.flatMap((pick) => (pick.ranked || []).map((unit) => unit.name));
  for (const name of TARGETS) assert.ok(pool.includes(name), `${name} havuzda kalmalı (elenmez)`);
  assert.ok(all.includes('SİYAH PENÇE') && all.includes('BOLD RUNNER'), 'geniş bütçede iki aday kapsanır');
});

test('v344: GPT-6.3 Astra Şef istemi üç kuralı taşır (tek kaynak)', () => {
  const lib = require('../lib/astra-orchestrator');
  assert.match(lib.V344_CHAOS_RULES, /KAOS AYAK TEK YASAĞI/);
  assert.match(lib.V344_CHAOS_RULES, /SON YARIŞ TUZAĞI/);
  assert.match(lib.V344_CHAOS_RULES, /SÜRPRİZ KONTENJANI/);
  const api = require('../api/astra-orchestrator');
  assert.match(api.SYSTEM_PROMPT, /KAOS AYAK TEK YASAĞI/);
  assert.match(api.SYSTEM_PROMPT, /SON YARIŞ TUZAĞI/);
  assert.match(api.SYSTEM_PROMPT, /SÜRPRİZ KONTENJANI/);
});

test('v344: sürüm hizası ve çekirdek (CORE_LOCK 25 dosya) DEĞİŞMEDİ', () => {
  const worker = read('service-worker.js').match(/CACHE_NAME = "([^"]+)"/)[1];
  assert.equal(worker, 'race-analysis-shell-v346.0');
  assert.match(read('index.html'), /Sürüm v346\.0/);
  assert.match(read('index.html'), /lib\/v344-form-chaos\.js/);
  assert.match(read('script.js'), /const APP_VERSION = "v346.0";/);
  assert.match(read('script.js'), /RaceV344FormChaos\?\.preparePicks/);
  assert.match(read('service-worker.js'), /\.\/lib\/v344-form-chaos\.js/);

  const lock = JSON.parse(read('CORE_LOCK.json'));
  const files = lock.files || {};
  assert.equal(Object.keys(files).length, 25, '25 çekirdek dosya');
  for (const [file, expected] of Object.entries(files)) {
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex');
    assert.equal(actual, expected, `${file} çekirdek hash birebir olmalı (v344 çekirdeği değiştirmez)`);
  }
});
