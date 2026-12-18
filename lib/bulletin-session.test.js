// v310 — Bülten odaklı oturum katmanı: kimlik, sıfırlama, immutability ve piyasa durumu.
const test = require('node:test');
const assert = require('node:assert/strict');
const session = require('./bulletin-session.js');

test('bulletin identity is DD-MM-YYYY-CITY and folds Turkish characters', () => {
  assert.equal(session.identity({ date: '2026-12-18', city: 'Cranbourne' }).id, '18-12-2026-CRANBOURNE');
  assert.equal(session.identity({ date: '2026-12-18', city: 'İstanbul' }).id, '18-12-2026-ISTANBUL');
  assert.equal(session.identity({ date: '2026-12-18', city: 'Şanlıurfa' }).id, '18-12-2026-SANLIURFA');
  assert.equal(session.identity({ date: '18.12.2026', city: 'Gulfstream Park' }).id, '18-12-2026-GULFSTREAM-PARK');
  // Eksik alanlar uydurulmaz; sabit ve okunur bir kimlik üretilir.
  assert.equal(session.identity({ date: '2026-12-18' }).id, '18-12-2026-BULTEN');
  assert.equal(session.identity({ city: 'Bursa' }).id, 'TARIH-YOK-BURSA');
  assert.equal(session.identity({}).id, 'TARIH-YOK-BULTEN');
});

test('resetSession returns a cleared session and never mutates its input', () => {
  const previous = {
    bulletinId: '18-12-2026-GULFSTREAM-PARK',
    lastAnalyzedBulletin: 'Gulfstream Park card text',
    lastAnalysis: [{ no: 1, bulletinId: '18-12-2026-GULFSTREAM-PARK', horses: [{ name: 'GULF STAR' }] }],
    lastCoupons: { '1-6': { columns: 96 } },
    lastParsedRaces: [{ no: 1, horses: [{ name: 'GULF STAR' }] }],
    lastWorkoutSummary: { horses: 8 },
    lastEstimateSummary: { horses: 2 },
    lastBulletinInspection: { raceCount: 6 },
    lastPreRaceCheck: '<section>check</section>',
    lastRankingChangeWarning: '<p>warning</p>',
    analysisSnapshot: { activeModel: { source: 'fixed' } },
    poolValueInputs: { '1-6': { amount: 1000 } },
    singleEvidenceCache: { key: 'x' }
  };
  const before = JSON.stringify(previous);
  const cleared = session.resetSession();
  assert.equal(JSON.stringify(previous), before, 'resetSession must not mutate the previous session');
  assert.equal(cleared.bulletinId, '');
  assert.equal(cleared.lastAnalyzedBulletin, '');
  assert.deepEqual(cleared.lastAnalysis, []);
  assert.deepEqual(cleared.lastCoupons, {});
  assert.deepEqual(cleared.lastPoolCoupons, {});
  assert.deepEqual(cleared.lastParsedRaces, []);
  assert.equal(cleared.lastWorkoutSummary, null);
  assert.equal(cleared.lastEstimateSummary, null);
  assert.equal(cleared.lastBulletinInspection, null);
  assert.equal(cleared.lastPreRaceCheck, '');
  assert.equal(cleared.lastRankingChangeWarning, '');
  assert.equal(cleared.analysisSnapshot, null);
  assert.deepEqual(cleared.poolValueInputs, {});
  assert.equal(cleared.singleEvidenceCache, null);
  assert.equal(session.sessionHasBulletinData(cleared), false);
  assert.equal(session.sessionHasBulletinData(previous), true);
  // Sıfırlanmış oturumun serileşmiş hâlinde önceki bültenin hiçbir atı/hipodromu yoktur.
  const serialized = JSON.stringify(cleared);
  assert.ok(!/GULF STAR|GULFSTREAM/i.test(serialized));
});

test('stampBulletinId is immutable and matchesActive rejects a different bulletin', () => {
  const original = [{ no: 1 }, { no: 2, bulletinId: '18-12-2026-ISTANBUL' }];
  const snapshot = JSON.stringify(original);
  const stamped = session.stampBulletinId(original, '18-12-2026-ISTANBUL');
  assert.equal(JSON.stringify(original), snapshot, 'stampBulletinId must not mutate its input');
  assert.deepEqual(stamped.map((entry) => entry.bulletinId), ['18-12-2026-ISTANBUL', '18-12-2026-ISTANBUL']);
  assert.equal(session.matchesActive(stamped, '18-12-2026-ISTANBUL'), true);
  assert.equal(session.matchesActive(stamped, '18-12-2026-CRANBOURNE'), false);
  // Damgalanmamış (eski) kayıt bilinmiyor sayılır ve kabul edilmez.
  assert.equal(session.matchesActive(original, '18-12-2026-ISTANBUL'), false);
  assert.equal(session.matchesActive([], '18-12-2026-ISTANBUL'), false);
  assert.equal(session.matchesActive(stamped, ''), false);
});

test('isActive only accepts a non-empty exact match', () => {
  assert.equal(session.isActive('18-12-2026-ISTANBUL', '18-12-2026-ISTANBUL'), true);
  assert.equal(session.isActive('', ''), false);
  assert.equal(session.isActive('', '18-12-2026-ISTANBUL'), false);
  assert.equal(session.isActive('18-12-2026-ISTANBUL', '18-12-2026-CRANBOURNE'), false);
  assert.equal(session.isActive('18-12-2026-ISTANBUL', ''), false);
});

test('marketStatus treats %0 AGF and 999.99 odds as not published, without inventing data', () => {
  const pendingRaces = [
    { horses: [{ agf: 0, odds: 999.99 }, { agf: 0, odds: 999.99 }] },
    { horses: [{ agf: 0, odds: null }, { agf: null, odds: '' }] }
  ];
  const pending = session.marketStatus(pendingRaces);
  assert.equal(pending.pending, true);
  assert.equal(pending.label, 'AGF/Ganyan Bekleniyor (Veri Eksik Modu)');
  assert.equal(pending.horses, 4);
  assert.equal(pending.agfHorses, 0);
  assert.equal(pending.oddsHorses, 0);

  const complete = session.marketStatus([{ horses: [{ agf: 12, odds: 4.5 }, { agf: 0, odds: 999.99 }] }]);
  assert.equal(complete.pending, false);
  assert.equal(complete.label, '');
  assert.equal(complete.agfHorses, 1);

  const oddsOnly = session.marketStatus([{ horses: [{ agf: 0, odds: 3.2 }] }]);
  assert.equal(oddsOnly.pending, false);
  assert.equal(oddsOnly.oddsHorses, 1);

  // Boş kart "bekleniyor" sayılmaz; bu bir analiz hatası değil, veri yokluğudur.
  assert.equal(session.marketStatus([]).pending, false);
  assert.equal(session.marketStatus(null).pending, false);
  assert.equal(session.publishedAgf('0'), false);
  assert.equal(session.publishedAgf('12'), true);
  assert.equal(session.publishedOdds(999.99), false);
  assert.equal(session.publishedOdds(2.1), true);
});

test('the module is pure: no DOM, storage or network primitives in its source', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, 'bulletin-session.js'), 'utf8');
  assert.doesNotMatch(source, /\bdocument\./);
  assert.doesNotMatch(source, /\bwindow\./);
  assert.doesNotMatch(source, /localStorage|sessionStorage|fetch\(|XMLHttpRequest/);
});
