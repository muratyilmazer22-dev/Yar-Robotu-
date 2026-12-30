// v362.0 — Astra hattı ↔ Voltron düellosu, Birleşik Süper Beyin, Gemini kopyası ve sınav kâğıtları.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
// Önce yüklenir: kör test parmak izi, ölçülen dosyaları kendisi yüklenirken sayar.
const cli = require('../voltron-council/duel-cli');
const duel = require('../voltron-council/duel');
const { run } = require('../voltron-council/duel-exam');
const { batches } = require('../voltron-council/ask-gemini');
const panel = require('../voltron-council/panel');

const ROOT = path.join(__dirname, '..');
const evidence = { plus: ['gear_on'], risk: ['long_layoff'] };
// Kupon sırası 1-2-3-4-5; beyin ve Gemini 4'ü öne alıyor.
const leg = (extra = {}) => ({ city: 'Bursa', surface: 'Kum', type: 'Handikap', order: 5, count: 3, units: [[[1], 40], [[2], 20], [[3], 15], [[4], 14], [[5], 5]], win: { 1: 0.4, 2: 0.2, 3: 0.1, 4: 0.25, 5: 0.05 }, vote: { triple: [1, 4, 2], hidden: 5 }, signals: {}, ...extra });
const zone = (owner, trait = 'surface', name = 'Kum') => ({ trait, name, owner });
const numbers = (order) => order.map(([own]) => own[0]);

test('VOLTRON SIRASI: beyin ile Gemini ortaklaşa; kanıtlı işaret yarım basamak oynatır', () => {
  assert.deepEqual(numbers(duel.voltronOrder(leg(), evidence)), [1, 4, 2, 5, 3]);
  assert.deepEqual(numbers(duel.voltronOrder(leg({ signals: { 5: ['long_layoff'], 3: ['gear_on'] } }), evidence)), [1, 4, 2, 3, 5]);
  assert.equal(duel.votePlace([7, 5], leg().vote), 4, 'eküride en iyi sıra geçerlidir');
});

test('BİRLEŞİK: tek ayak, tam saha, oysuz ayak ve üstünlüğü olmayan bölge canlı kuponda kalır', () => {
  const zones = [zone('voltron')];
  const live = (extra, reason, map = zones) => { const verdict = duel.unify(leg(extra), { zones: map, evidence }); assert.deepEqual([verdict.owner, verdict.reason], ['astra', reason]); assert.deepEqual(verdict.units, leg(extra).units.slice(0, leg(extra).count).map(([own]) => own)); };
  live({ count: 1 }, 'single'); live({ count: 5 }, 'full'); live({ vote: undefined }, 'no_data'); live({ win: null }, 'no_data');
  live({}, 'even', []); live({}, 'even', [zone('even')]); live({}, 'astra_zone', [zone('astra')]); live({}, 'astra_zone', [zone('voltron'), zone('astra', 'type', 'Handikap')]);
  const moved = duel.unify(leg(), { zones, evidence });
  assert.deepEqual([moved.owner, moved.units], ['voltron', [[1], [4], [2]]]);
});

test('HARİTA: üstünlük yalnız farklı sonuç veren en az 10 ayaktan ilan edilir', () => {
  const rows = (count, astra, voltron, surface = 'Kum') => Array.from({ length: count }, () => ({ surface, astra, voltron }));
  const owner = (list) => duel.duelMap(list)[0].owner;
  assert.equal(owner([...rows(200, true, true), ...rows(9, false, true)]), 'even');
  assert.equal(owner(rows(10, false, true)), 'voltron');
  assert.equal(owner(rows(10, true, false)), 'astra');
  assert.equal(owner([...rows(10, true, false), ...rows(11, false, true)]), 'even');
});

const poolsOf = (wonOf) => Array.from({ length: 24 }, (_, p) => { const date = p < 16 ? '2026-10-02' : '2026-10-09'; return { key: `${date}|${p}`, date, legs: Array.from({ length: 6 }, (_, i) => ({ date, city: 'Bursa', no: p * 6 + i + 1, surface: 'Kum', type: 'Handikap', won: wonOf(p) })), coupons: { 300: { total: 300, counts: [3, 3, 3, 3, 1, 5], units: Array.from({ length: 6 }, () => leg().units) } } }; });
const examOf = (pools, extra = {}) => { const all = (value) => Object.fromEntries(pools.flatMap((pool) => pool.legs.map((item) => [`${item.date}|${item.city}|${item.no}`, value]))); return run({ pools, budgets: [300], folds: [{ from: '2026-10-01' }, { from: '2026-10-08' }], evidenceBefore: () => evidence, answers: all({ win: leg().win }), signals: {}, votes: all(leg().vote), ...extra }); };

test('KÖR SINAV: harita yalnız önceki haftadan; sınav haftasının sonucu yönlendirmeyi değiştirmez', () => {
  const good = examOf(poolsOf((p) => (p < 16 ? [4] : [4])));
  const bad = examOf(poolsOf((p) => (p < 16 ? [4] : [3])));
  assert.deepEqual(good.routes, bad.routes);
  assert.deepEqual(good.routes, { even: 64, voltron_zone: 32, single: 24, full: 24 }, 'ilk hafta geçmiş yok: canlı kupon');
  const [astra, unified] = ['astra', 'unified'].map((id) => good.arms[id].budgets[0]);
  assert.deepEqual([astra.hits[1], unified.hits[5], unified.up, unified.down], [24, 8, 8, 0]);
  assert.equal(bad.arms.unified.budgets[0].down, 8);
  assert.deepEqual([good.gate.locked, good.gate.status], [true, 'failed']);
});

test('KÖR SINAV: cevabı eksik altılı girmez; cevap yoksa sayı uydurulmaz', () => {
  const pools = poolsOf(() => [4]);
  assert.deepEqual([examOf(pools, { votes: {} }).status, examOf(pools, { votes: {} }).arms], ['not_measured', undefined]);
});

test('SINAV KÂĞIDI: bir atın iki ayrı günü aynı isteğe girmez, istek 48 koşuyu geçmez', () => {
  const item = (date, ...horses) => ({ date, horses });
  assert.deepEqual(batches([item('b', 'X'), item('b', 'X', 'Y'), item('a', 'Z'), item('a', 'Y')]).map((batch) => batch.length), [3, 1]);
  assert.deepEqual(batches(Array.from({ length: 100 }, (_, index) => item('a', `h${index}`))).map((batch) => batch.length), [48, 48, 4]);
});

test('RAPOR GÜNCEL: parmak izi tutar, kilit kapalıdır, ekran ölçülmeyeni ölçülmedi diye yazar', () => {
  const report = JSON.parse(fs.readFileSync(cli.FILE, 'utf8'));
  assert.equal(report.fingerprint, cli.fingerprint(), 'node voltron-council/duel-cli.js yeniden çalıştırılmalı');
  assert.equal(report.gate.locked, true);
  const plain = (value) => String(value);
  const ui = { table: (head, rows) => JSON.stringify([head, rows]), escape: plain, amount: plain, day: plain, chance: plain };
  assert.match(panel.duelMarkup(report, require('../ai-strategist/gemini-copy'), ui), /KAPALI/);
  assert.match(panel.duelMarkup({ status: 'not_measured', answered: 0, wanted: 10 }, null, ui), /henüz ölçülmedi/);
  if (report.status !== 'measured') assert.equal('arms' in report, false);
});

test('İZOLASYON: canlı puan ve kupon dosyaları düelloyu ve kopyayı tanımaz', () => {
  for (const file of ['script.js', 'scoring.js', 'parser.js', 'lib/live-chain.js', 'lib/value-ladder.js', 'lib/coupon-ladder.js', 'lib/coupon-engine.js']) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, file), 'utf8'), /VoltronDuel|voltron-council|AiGeminiCopy|gemini-copy/, file);
});

test('TOPLAYICI: akışla gelen cevap tek cevaba toplanır, yarım kalan cevap bitmiş sayılmaz', () => {
  const { joinStream } = require('../voltron-council/ask-gemini');
  const line = (value) => `data: ${JSON.stringify(value)}\n\n`;
  const start = line({ model: 'm', choices: [{ delta: { content: '{"a"' } }] }) + line({ model: 'm', choices: [{ delta: { content: ':1}' } }] });
  const whole = joinStream(`${start}${line({ model: 'm', choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 3 } })}data: [DONE]\n`);
  assert.deepEqual([whole.model, whole.choices[0].message.content, whole.choices[0].finish_reason, whole.usage.prompt_tokens], ['m', '{"a":1}', 'stop', 3]);
  assert.equal(joinStream(start).choices[0].finish_reason, null);
});
