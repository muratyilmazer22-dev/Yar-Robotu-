// v360.0 · AŞAMA 2 — kör maske, karne, karar eşiği ve ileriye doğru sınav.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadRows, observeAll, truthOf, keyOf } = require('../backtest-validator/dataset');
const { blindPacket, leaksOf } = require('../backtest-validator/blind');
const { REFERENCES, score } = require('../backtest-validator/scorecard');
const { decide, LIMITS } = require('../backtest-validator/gatekeeper');
const walk = require('../backtest-validator/walk-forward');
const cli = require('../backtest-validator/cli');

const ROOT = path.join(__dirname, '..');
const LAST = '2026-10-18';
const rows = loadRows().rows.filter((row) => row.race_date <= LAST);
// Sınama puanı: AGF sırası. Gerçek puan hattının körlüğünü tests/v358-no-lookahead.test.js denetler.
const scoredOf = (list) => Object.fromEntries(list.map((row) => [keyOf(row), row.program.runners.filter((horse) => !horse.scratched).map((horse) => ({ ...horse, number: Number(horse.horseNumber ?? horse.number), score: Number(horse.agf) || 0 })).sort((a, b) => b.score - a.score || a.number - b.number)]));
const packetsOf = (list) => { const cards = observeAll(list, scoredOf(list)); return Object.fromEntries(Object.entries(cards).filter(([, card]) => card.date === LAST).map(([key, card]) => [key, blindPacket(card, null)])); };

test('KÖR MASKE: günün sonucu, derecesi, farkı ve ganyanı değişse de paket bayt bayt aynıdır', () => {
  const base = packetsOf(rows);
  assert.ok(Object.keys(base).length >= 5, 'sınanan günde koşu var');
  assert.ok(Object.values(base).every((packet) => packet.horses.length > 2), 'paket atları taşır');
  assert.ok(Object.values(base).some((packet) => packet.horses.some((horse) => horse.runs.length)), 'geçmiş koşular pakette');
  const changed = rows.map((row) => {
    if (row.race_date !== LAST) return row;
    const copy = structuredClone(row);
    copy.results.runners.forEach((runner, index, all) => { runner.finishPosition = all.length - index; });
    for (const horse of copy.program.runners) Object.assign(horse, { time: '9:99.99', odds: 999, margin: '9 Boy', marginLengths: 9 });
    return copy;
  });
  assert.deepEqual(packetsOf(changed), base);
  assert.notDeepEqual(truthOf(changed), truthOf(rows), 'sonuç gerçekten değişti');
});

test('KÖR MASKE: ad, tarih ya da fazladan alan sızarsa paket gönderilmez', () => {
  const card = Object.values(observeAll(rows, scoredOf(rows))).findLast((item) => item.date === LAST);
  const packet = blindPacket(card, null);
  assert.deepEqual(leaksOf(packet, card), []);
  assert.ok(leaksOf({ ...packet, winner: 3 }, card).length);
  assert.ok(leaksOf({ ...packet, leg: { ...packet.leg, type: card.date } }, card).includes('tarih'));
  const named = structuredClone(packet);
  named.leg.type = card.race.horses[0].jockey + ' ' + card.race.horses[0].owner;
  assert.ok(leaksOf(named, card).some((leak) => /jokey|sahip/.test(leak)));
});

// Altı ayak, on at; kazananın puan sırası verilir.
const setup = (ranks) => {
  const cards = {};
  const truth = {};
  const legs = ranks.map((rank, index) => {
    const leg = ['2026-12-01', 'X', index + 1];
    cards[leg.join('|')] = { record: { h: Array.from({ length: 10 }, (_, i) => [i + 1, `A${i}`, 20 - i, 20 - i, i + 1]) } };
    truth[leg.join('|')] = [rank];
    return leg;
  });
  return { cards, truth, windows: [{ date: '2026-12-01', legs }, { date: '2026-12-01', legs }] };
};

test('KARNE: ayaklar bir kez sayılır, 4-6 yakalama ve kayıplar doğru', () => {
  const data = setup([1, 2, 3, 4, 5, 9]);
  const system = score({ ...data, pick: REFERENCES.system.pick });
  assert.deepEqual([system.pools.hits[3], system.legs, system.legHits, system.midLost, system.midCaught, system.farLost], [2, 6, 3, 2, 0, 1]);
  const swap = score({ ...data, pick: REFERENCES.swap.pick });
  assert.deepEqual([swap.legHits, swap.midCaught, swap.gained, swap.given, swap.captureRate], [3, 1, 1, 1, 50]);
});

test('KARNE: AGF yazılmamış ayakta AGF kolu atsız kalmaz, puan sırasına döner', () => {
  const data = setup([2, 2, 2, 2, 2, 2]);
  for (const card of Object.values(data.cards)) for (const row of card.record.h) row[3] = null;
  assert.equal(score({ ...data, pick: REFERENCES.agf.pick }).legHits, 6);
});

test('KARAR EŞİĞİ: hiçbir sonuç kilidi kendiliğinden açmaz; her eşik tek başına durdurur', () => {
  assert.deepEqual([decide().locked, decide().status], [true, 'not_measured']);
  const arm = (extra = {}, pools = {}) => ({ pools: { pools: 100, six: 10, five: 40, four: 70, ...pools }, legs: 500, midLost: 100, gained: 60, given: 30, p: 0.002, captureRate: 60, ...extra });
  const references = { system: arm({}, { six: 8, five: 30 }), agf: arm({ captureRate: 28 }), swap: arm({ captureRate: 48 }) };
  const passed = decide({ ai: arm(), ...references });
  assert.deepEqual([passed.locked, passed.status], [true, 'ready_for_approval']);
  for (const [ai, failed] of [[arm({ captureRate: 40 })], [arm({ p: 0.2 })], [arm({}, { six: 7 })], [arm({}, { five: 30 })], [arm({ gained: 20 })], [arm(), 60]]) assert.equal(decide({ ai, ...references, failed }).status, 'failed');
  assert.equal(decide({ ai: arm({}, { pools: LIMITS.pools - 1 }), ...references }).status, 'small_sample');
});

test('İLERİYE DOĞRU SINAV: bir haftanın cevabı o haftanın ve sonrasının sonucundan etkilenmez', () => {
  const cards = observeAll(rows, scoredOf(rows));
  const truth = truthOf(rows);
  const items = Object.entries(cards).map(([key, card]) => ({ key, date: card.date, packet: blindPacket(card, null), winners: truth[key] }));
  const fold = walk.folds(items)[1];
  const solved = walk.solveFold(items, fold);
  assert.ok(Object.keys(solved.answers).length > 20);
  assert.ok(solved.trainedTo < fold[0], 'öğrenme son günü haftadan önce');
  const flipped = items.map((item) => (item.date < fold[0] ? item : { ...item, winners: [item.packet.horses.at(-1).number] }));
  assert.deepEqual(walk.solveFold(flipped, fold), solved);
});

test('RAPORLAR GÜNCEL: parmak izi, katsayı ve karne dosyaları birbirini tutar', () => {
  const read = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', file), 'utf8'));
  const summary = read('ai-blind-summary.json');
  const report = read('detective-v2-report.json');
  assert.equal(summary.fingerprint, cli.fingerprint(), 'node backtest-validator/cli.js yeniden çalıştırılmalı');
  assert.equal(report.fingerprint, summary.fingerprint);
  assert.deepEqual(summary.local.gate, JSON.parse(JSON.stringify(decide(summary.local.all))));
  assert.equal(summary.local.gate.locked, true);
  assert.equal(require('../ai-strategist/local-weights').to, report.to);
  assert.equal(report.signals.length, 49);
  if (summary.cloud.status !== 'measured') assert.equal('all' in summary.cloud, false, 'ölçülmeyen bulut için sayı yazılmaz');
});
