// v361.0 — Voltron Konseyi: dokunulmazlık, oybirliği, kör yarış, sert kabul bariyeri ve izolasyon.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const cli = require('../voltron-council/cli');
const council = require('../voltron-council/council');
const exam = require('../voltron-council/exam');
const panel = require('../voltron-council/panel');
const { decide, LIMITS } = require('../voltron-council/gatekeeper');

const ROOT = path.join(__dirname, '..');
const read = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));

const map = { zones: [{ trait: 'surface', name: 'Kum', grade: 'weak' }, { trait: 'type', name: 'Maiden', grade: 'strong' }, { trait: 'city', name: 'Bursa', grade: 'weak' }] };
const memory = { map, evidence: { plus: ['gear_on'], risk: ['long_layoff'] } };
// 1-2-3 kuponda, 4 dışarıda ve beyne göre 3'ten güçlü.
const leg = (extra = {}) => ({ city: 'Bursa', surface: 'Kum', type: 'Şartlı', order: 1, count: 3, units: [[[1], 40], [[2], 20], [[3], 15], [[4], 14], [[5], 5]], win: { 1: 0.4, 2: 0.2, 3: 0.1, 4: 0.15, 5: 0.05 }, signals: { 4: ['gear_on'] }, ...extra });

test('HAKEM: oybirliği varsa 1e 1 takas önerir; at sayısı ve öteki atlar aynı kalır', () => {
  const input = leg();
  const before = structuredClone(input);
  const { swap, reason, grade } = council.judge(input, memory);
  assert.deepEqual([reason, grade, swap.out, swap.into, swap.cloud], ['swap', 'weak', [3], [4], 'absent']);
  assert.deepEqual(council.applySwap(input, swap), [[1], [2], [4]]);
  assert.deepEqual(input, before, 'girdi değişmez');
});

test('HAKEM: tek ayak, güçlü bölge, tam saha, veri yokluğu ve kanıtsız ayak olduğu gibi kalır', () => {
  const reasonOf = (extra) => { const verdict = council.judge(leg(extra), memory); assert.equal(verdict.swap, null); return verdict.reason; };
  assert.equal(reasonOf({ count: 1 }), 'single');
  assert.equal(reasonOf({ count: 5 }), 'full');
  assert.equal(reasonOf({ city: 'İzmir', type: 'Maiden' }), 'protected');
  assert.equal(reasonOf({ city: 'İzmir', surface: 'Çim', type: 'Maiden' }), 'protected');
  assert.equal(reasonOf({ win: null }), 'no_data');
  assert.equal(reasonOf({ win: { 1: 0.4, 2: 0.2, 3: 0.2, 4: 0.15, 5: 0.05 } }), 'brain_keeps');
  assert.equal(reasonOf({ signals: { 4: ['tack_removed'] } }), 'no_evidence');
  assert.equal(council.judge(leg({ signals: { 3: ['long_layoff'] } }), memory).reason, 'swap', 'çıkacak attaki kanıtlı risk de yeter');
});

test('HAKEM: bulut üyesi varsa oyu gerekir, yoksa yerel karar geçerlidir', () => {
  assert.equal(council.judge(leg({ cloud: [1, 2, 4] }), memory).swap.cloud, 'agreed');
  assert.equal(council.judge(leg({ cloud: [1, 2, 3] }), memory).reason, 'cloud_disagrees');
  assert.equal(council.judge(leg({ cloud: undefined }), memory).reason, 'swap');
});

test('BÖLGE HARİTASI: az örnek zayıf sayılmaz, okunamayan özellik uydurulmaz', () => {
  const rows = (count, city, hits) => Array.from({ length: count }, (_, index) => ({ city, surface: null, type: 'Maiden', order: 1, hit: index < hits, expected: 0.6 }));
  const { zones } = council.zoneMap([...rows(100, 'A', 80), ...rows(100, 'B', 30), ...rows(5, 'C', 0)]);
  const grade = (name) => zones.find((zone) => zone.name === name).grade;
  assert.deepEqual([grade('A'), grade('B'), grade('C')], ['strong', 'weak', 'unknown']);
  assert.ok(!zones.some((zone) => zone.trait === 'surface'));
  assert.deepEqual(council.zoneMap([]).zones, []);
});

// İlk 16 altılı geçmiş (bölge başına 48 ayak), son 4 altılı sınav haftası.
const poolsOf = (wonOf) => Array.from({ length: 20 }, (_, p) => {
  const date = p < 16 ? `2026-10-0${1 + (p % 8)}` : '2026-10-10';
  const units = Array.from({ length: 6 }, () => leg().units);
  return { key: `${date}|${p}`, date, legs: Array.from({ length: 6 }, (_, i) => ({ date, city: 'Bursa', no: p * 6 + i + 1, surface: i < 3 ? 'Kum' : 'Çim', type: 'Şartlı', won: wonOf(p, i) })), coupons: { 300: { total: 300, counts: [3, 3, 3, 3, 1, 5], units } } };
});
const raceOf = (pools) => exam.race({
  pools, budgets: [300], folds: [{ from: '2026-10-09' }], evidenceBefore: (day) => { assert.equal(day, '2026-10-09'); return memory.evidence; },
  answers: Object.fromEntries(pools.flatMap((pool) => pool.legs.map((item) => [exam.keyOf(item), { win: leg().win, hidden: 4 }]))), signals: Object.fromEntries(pools.flatMap((pool) => pool.legs.map((item) => [exam.keyOf(item), leg().signals])))
});

test('KÖR YARIŞ: sınav haftasının sonucu değişse de konseyin kararı değişmez; karne doğru sayar', () => {
  const past = (p, i) => (i < 3 ? [5] : [1]);
  const first = raceOf(poolsOf((p, i) => (p < 16 ? past(p, i) : [4])));
  const second = raceOf(poolsOf((p, i) => (p < 16 ? past(p, i) : [3])));
  const choices = ({ moves }) => moves.map(({ no, out, into }) => [no, out, into]);
  assert.equal(first.moves.length, 12, 'yalnız zayıf bölgedeki (kum) ayaklar');
  assert.deepEqual(choices(first), choices(second));
  const [row] = first.arms.council.budgets;
  // Canlı: kazanan 4, yalnız tam saha yazılan ayak tutar (1/6). Konsey üç kum ayağını kurtarır (4/6).
  assert.deepEqual([row.system.hits[1], row.council.hits[4], row.up, row.down], [4, 4, 4, 0]);
  const [bad] = second.arms.council.budgets;
  assert.deepEqual([bad.system.hits[5], bad.council.hits[2], bad.down, bad.broken, bad.p5.losses], [4, 4, 4, 4, 4]);
  assert.equal(second.gate.status, 'failed');
});

test('SERT BARİYER: her eşik tek başına durdurur, geçse bile kilit açılmaz', () => {
  assert.deepEqual([decide().locked, decide().status], [true, 'not_measured']);
  const row = (extra = {}) => ({ budget: 300, pools: 300, system: { hits: [10, 20, 50, 80, 70, 50, 20], legHits: 1000 }, council: { hits: [5, 15, 45, 80, 70, 55, 30], legHits: 1050 }, up: 20, down: 0, broken: 0, p6: { wins: 10, losses: 0, p: 0.002 }, p5: { wins: 15, losses: 0, p: 0.0001 }, ...extra });
  const passed = decide({ budgets: [row()] });
  assert.deepEqual([passed.locked, passed.status], [true, 'ready_for_approval']);
  const failed = (extra, id, nested = 0) => { const gate = decide({ budgets: [row(extra)], nested }); assert.equal(gate.status, 'failed'); assert.equal(gate.checks.find((check) => check.id === id).pass, false, id); };
  failed({ pools: LIMITS.pools - 1 }, 'sample');
  failed({ council: { hits: [5, 15, 45, 80, 70, 65, 20], legHits: 1050 } }, 'rise');
  failed({ council: { hits: [11, 15, 45, 80, 64, 55, 30], legHits: 1050 } }, 'drops');
  failed({ council: { hits: [5, 15, 45, 80, 70, 55, 30], legHits: 999 } }, 'legs');
  failed({ down: 1 }, 'down');
  failed({}, 'nested', 1);
  failed({ p6: { wins: 1, losses: 0, p: 1 }, p5: { wins: 2, losses: 0, p: 0.5 } }, 'proof');
});

test('RAPOR GÜNCEL: parmak izi, kapı ve resmî kör test sayıları birbirini tutar', () => {
  const report = read('data/voltron-xray.json');
  assert.equal(report.fingerprint, cli.fingerprint(), 'node voltron-council/cli.js yeniden çalıştırılmalı');
  assert.deepEqual(report.contest.gate, JSON.parse(JSON.stringify(decide({ budgets: report.contest.arms.council.budgets, nested: report.contest.nested }))));
  assert.equal(report.contest.gate.locked, true);
  // Röntgenin canlı kuponu, npm run blind:summary'nin ölçtüğü kuponla aynıdır.
  const official = read('data/coupon-blind-summary.json').foreign.budgets.find((row) => row.budget === 300);
  assert.deepEqual([report.foreign.pools, report.foreign.last.five], [official.pools, official.hit5 - official.hit6]);
  for (const arm of Object.values(report.contest.arms)) for (const row of arm.budgets) for (const side of [row.system, row.council]) {
    assert.equal(side.hits.reduce((a, b) => a + b, 0), row.pools);
    assert.equal(side.hits.reduce((sum, count, hits) => sum + count * hits, 0), side.legHits);
  }
});

const ui = { table: (head, rows) => JSON.stringify(rows), escape: (value) => String(value ?? '').replace(/</g, '&lt;'), amount: (value) => String(Math.round(value * 10) / 10), day: String, chance: String };
test('PANEL: kupon yalnız okunur, ad kaçışlanır, rapor eksiksiz çizilir', () => {
  const record = { n: 3, c: 'BURSA', q: { surface: 'KUM', type: 'Şartlı' }, h: [[3, '<b>X</b>'], [4, 'Y']] };
  const legs = [{ record, detail: { win: leg().win }, packet: { horses: [{ number: 4, signals: [{ id: 'gear_on', label: 'Takı eklendi' }] }] } }];
  const coupon = Object.freeze({ picks: Object.freeze([Object.freeze({ no: 3, count: 3, ranked: Object.freeze(leg().units.map(([numbers, agf]) => Object.freeze({ number: numbers[0], agf }))) }), Object.freeze({ no: 4, count: 2, ranked: Object.freeze([]) })]) });
  const { verdicts } = panel.judgeCoupon(coupon, legs, memory, (value) => String(value).toLocaleUpperCase('tr-TR'));
  assert.deepEqual(verdicts.map((item) => item.reason), ['swap', 'no_data']);
  const markup = panel.couponMarkup({ title: '1. altılı', verdicts, legs }, ui);
  assert.ok(markup.includes('&lt;b>X') && !markup.includes('<b>X') && markup.includes('Takı eklendi'));
  const html = panel.xrayMarkup(read('data/voltron-xray.json'), ui);
  assert.match(html, /kilidi: KAPALI/);
  assert.doesNotMatch(html, /undefined|NaN|\[object/);
});

test('KİLİT: dondurulmuş dosyalar bayt bayt aynı; canlı zincir konseyi hiç okumaz', () => {
  for (const [file, entry] of Object.entries(read('lib/frozen-manifest.json').files)) {
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex'), typeof entry === 'string' ? entry : entry.sha256 || entry.hash, file);
  }
  const live = ['parser.js', 'scoring.js', 'script.js', ...fs.readdirSync(path.join(ROOT, 'lib'), { recursive: true }).filter((file) => file.endsWith('.js') && !file.endsWith('.test.js')).map((file) => path.join('lib', file))];
  for (const file of live) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, file), 'utf8'), /voltron/i, file);
  for (const file of ['council.js', 'panel.js']) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'voltron-council', file), 'utf8'), /fetch\(|localStorage|lastCoupons|\bstate\./, file);
});
