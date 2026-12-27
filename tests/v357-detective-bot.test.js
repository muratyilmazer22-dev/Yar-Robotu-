// v357 — Dedektif Robot: canlıyı etkilemez, eksik veriyi uydurmaz, sonucu önceden görmez.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness.js');
const bot = require('../lib/intelligence/detective-bot');
const { FILE, fingerprint } = require('../scripts/detective-archive');
const { loadBacktestRows } = require('../lib/archive-file');

const horse = (number, extra = {}) => ({ number, name: `AT ${'ABCDEFGHIJ'[number]}`, agf: 10, agfValues: [10], owner: '', trainer: '', jockey: '', tack: [], ...extra });
const card = (horses, extra = {}) => ({ date: '2026-12-28', city: 'İzmir', at: '2026-12-28T06:00:00.000Z', races: [{ no: 1, time: '14.00', surface: 'Kum', distance: 1400, horses }], ...extra });
const see = (horses, { history = bot.createHistory(), previous = [], order, ...extra } = {}) => bot.observe({ card: card(horses, extra), history, previous, order: { 1: order || horses.map((item) => item.number) } })[0];
const row = (date, runners, winner, { city = 'İzmir', no = 1, surface = 'Kum', distance = 1400 } = {}) => ({
  race_date: date, city, race_no: no, program: { surface, distance, runners }, results: { runners: runners.map((item) => ({ horseNumber: item.number, name: item.name, finishPosition: item.number === winner ? 1 : 2 })) }
});
const flagged = (record, id) => (record.m.includes(id) ? (record.s[id] || []).map((hit) => hit[0]) : null);

test('AGF farkı ilk ve son okumadan hesaplanır; tek okumada fark yoktur', () => {
  const first = see([horse(1, { agf: 6, agfValues: [6] }), horse(2, { agf: 50, agfValues: [50] })]);
  assert.equal(flagged(first, 'agf_jump'), null, 'ilk okuma: ölçülmedi, "sıçrama yok" değil');
  const later = { at: '2026-12-28T10:30:00.000Z' };
  const second = see([horse(1, { agf: 18, agfValues: [18] }), horse(2, { agf: 38, agfValues: [38] })], { previous: [first], ...later });
  assert.deepEqual([flagged(second, 'agf_jump'), flagged(second, 'agf_climb')], [[1], [1]]);
  assert.deepEqual(second.h[0].slice(2, 4), [6, 18]);
  const third = see([horse(1, { agf: 9, agfValues: [9] }), horse(2, { agf: 45, agfValues: [45] })], { previous: [second], at: '2026-12-28T10:50:00.000Z' });
  assert.deepEqual([flagged(third, 'agf_jump'), third.h[0][2]], [[], 6], 'fark her zaman ilk değere göre');
  const twoPools = see([horse(1, { agf: 30, agfValues: [18, 30] }), horse(2, { agf: 38, agfValues: [38, 40] })], { previous: [first], ...later });
  assert.equal(flagged(twoPools, 'agf_jump'), null, 'havuz sayısı değişince iki okuma karşılaştırılmaz');
});

test('AGF, idman jokeyi veya geçmiş yoksa sinyal ölçülmez ve değer null kalır', () => {
  const record = see([horse(1, { agf: null, agfValues: [] }), horse(2, { agf: null, agfValues: [] })]);
  assert.deepEqual(record.h.map((item) => [item[2], item[3]]), [[null, null], [null, null]]);
  assert.equal(record.t0, '');
  assert.deepEqual(record.m, []);
  const published = see([horse(1), horse(2, { agf: 60, agfValues: [60] })], { previous: [record], at: '2026-12-28T09:00:00.000Z' });
  assert.equal(published.t0, '2026-12-28T09:00:00.000Z', 'AGF sonradan yayınlanınca ilk değer o andır');
  assert.equal(flagged(published, 'agf_jump'), null);
});

test('idman jokeyi: kısaltma ve AP eki eşleşir, başkası eşleşmez, boş olan ölçülmez', () => {
  const record = see([horse(1, { jockey: 'E.AKPINAR AP', workoutJockey: 'ERTAN AKPINAR' }), horse(2, { jockey: 'A.ÇELİK', workoutJockey: 'G.KOCAKAYA' }), horse(3, { jockey: 'M.KAYA' })]);
  assert.deepEqual(flagged(record, 'gallop_rider'), [1]);
  assert.equal(flagged(see([horse(1, { jockey: 'M.KAYA' }), horse(2)]), 'gallop_rider'), null);
});

test('soyadı: aynı kişi, şirket ve yaygın soyadı akrabalık sayılmaz; güven kişi sayısına bağlıdır', () => {
  const history = bot.createHistory();
  const kin = (a, b) => bot.kinship(a, b, history)?.confidence ?? null;
  assert.equal(kin('MUSTAFA TIRPAN', 'S.TIRPAN AP'), 0.9);
  assert.equal(kin('SELİM TIRPAN', 'S.TIRPAN'), null, 'aynı kişi olabilir');
  assert.equal(kin('TIRPAN ÇİFTLİĞİ', 'S.TIRPAN'), null);
  assert.equal(kin('ALİ X / VELİ TIRPAN', 'S.TIRPAN'), 0.9, 'ortak sahiplik');
  assert.ok(kin('MUSTAFA KAYA', 'A.KAYA') <= 0.2);
  const crowded = 'ABCDEFGH'.split('').map((letter, index) => horse(index + 1, { name: `AT ${letter}`, owner: `${letter}LI TIRPAN` }));
  bot.addRow(history, row('2026-12-01', crowded, 1));
  assert.equal(kin('MUSTAFA TIRPAN', 'S.TIRPAN'), 0.25);
  assert.deepEqual(flagged(see([horse(1, { owner: 'MUSTAFA TIRPAN', jockey: 'S.TIRPAN' }), horse(2, { owner: 'MUSTAFA KAYA', jockey: 'A.KAYA' })]), 'kin_owner_jockey'), [1]);
});

test('takı, jokey yükseltme, tek yarış seyahati ve ahırın hedef atı geçmişten okunur', () => {
  const rows = [];
  // USTA İzmir'de 20 binişte 10, ÇAYLAK 25 binişte 0 kazanır; GEZGİN hep Ankara'da biner.
  for (let index = 1; index <= 25; index += 1) {
    const date = `2026-11-${String(index).padStart(2, '0')}`;
    rows.push(row(date, [horse(1, { name: `U${index}`, jockey: 'U.USTA', tack: ['KG'] }), horse(2, { name: index === 25 ? 'AT C' : `C${index}`, jockey: 'C.ÇAYLAK', tack: ['KG'] }), horse(3, { name: `D${index}`, jockey: 'D.DOLGU' })], index % 2 ? 1 : 3));
    rows.push(row(date, [horse(1, { name: `G${index}`, jockey: 'G.GEZGİN' }), horse(2, { name: `H${index}`, jockey: 'H.BAŞKA' })], 1, { city: 'Ankara' }));
  }
  const history = bot.buildHistory(rows, '2026-12-28');
  const field = [horse(1, { jockey: 'G.GEZGİN', tack: ['SK'] }), horse(2, { jockey: 'U.USTA', tack: ['DB'], owner: 'ALİ VELİ' }), horse(3, { jockey: 'C.ÇAYLAK', owner: 'ALİ VELİ' })];
  const filler = [2, 3, 4, 5].map((no) => ({ no, time: '15.00', horses: [horse(1, { name: `Y${no}` }), horse(2, { name: `Z${no}` })] }));
  const [record] = bot.observe({ card: { ...card(field), races: [...card(field).races, ...filler] }, history, order: {} });
  assert.deepEqual(flagged(record, 'trip_jockey'), [1]);
  assert.deepEqual(flagged(record, 'jockey_upgrade'), [2]);
  assert.deepEqual(flagged(record, 'tack_added'), [2], 'geçmişi olmayan atta "ilk kez" denmez');
  assert.deepEqual(flagged(record, 'tack_removed'), [2]);
  assert.deepEqual(flagged(record, 'stable_target'), [2]);
  assert.equal(flagged(see(field, { history }), 'trip_jockey'), null, 'yarım kartta seyahat ölçülmez');
});

test('sızıntı yok: geçmiş yalnız önceki günleri görür, yarış başlayınca kart izlenmez', () => {
  const rows = [row('2026-12-27', [horse(1), horse(2)], 1), row('2026-12-28', [horse(1), horse(2)], 2), row('2026-12-29', [horse(1), horse(2)], 2)];
  assert.equal(bot.buildHistory(rows, '2026-12-28').rows, 1);
  assert.equal(see([horse(1), horse(2)], { at: '2026-12-28T11:00:00.000Z' }), undefined, '14.00 koşusu Türkiye saatiyle başladı');
  assert.equal(see([horse(1), horse(2)], { at: '2026-12-29T06:00:00.000Z' }), undefined);
  assert.ok(see([horse(1), horse(2)], { at: '2026-12-29T02:00:00.000Z', foreign: true, city: 'Penn National' }), 'Amerika kartı ertesi güne taşar');
});

test('sonuç yalnız aynı koşuya bağlanır; kaçan kazanan sayımı ve AGF beklentisi doğru', () => {
  const field = [horse(1, { agf: 60, agfValues: [60] }), horse(2, { agf: 30, agfValues: [30], owner: 'MUSTAFA TIRPAN', jockey: 'S.TIRPAN' }), horse(3)];
  const [record] = bot.observe({ card: card(field), history: bot.createHistory(), order: { 1: [1, 3, 4, 2] }, coupons: { 1: { 300: [1], 1200: [1, 2] } } });
  const report = bot.evaluate([record], bot.winnersIndex([row('2026-12-28', field, 2)]));
  const signal = report.signals.find((item) => item.id === 'kin_owner_jockey');
  assert.deepEqual([signal.horses, signal.wins, signal.expected, signal.extraTop, signal.extra[300], signal.extra[1200]], [1, 1, 0.3, 1, 1, 0]);
  assert.deepEqual([report.missed[300].missed, report.missed[300].caught, report.missed[1200].missed], [1, 1, 0]);
  const wrong = bot.winnersIndex([row('2026-12-28', [horse(1), horse(2, { name: 'BAŞKA AT' })], 2)]);
  assert.equal(bot.evaluate([record], wrong).settled, 0);
});

test('karar 7 gün ve yeterli koşu dolmadan kilitli; hazır hükmü yalnız öneridir', () => {
  const start = '2026-12-28T00:00:00.000Z';
  const at = (days) => bot.progress(start, new Date(Date.parse(start) + days * 86400000).toISOString());
  assert.deepEqual([at(0).days, at(6.9).days, at(6.9).done, at(7).done, at(30).days], [0, 6, false, true, 7]);
  const report = (settled, z) => ({ settled, signals: [{ id: 'x', priced: 60, z, extra: { 300: 4, 1200: 2 } }] });
  assert.equal(bot.decide(report(500, 9), at(6.9)).label, 'GÖZLEM DEVAM EDİYOR (6/7 Gün)');
  assert.equal(bot.decide(report(99, 9), at(8)).status, 'watching');
  assert.equal(bot.decide(report(200, 3), at(8)).label, 'CANLIYA ALINMAYA HAZIR (ONAY BEKLİYOR)');
  assert.equal(bot.decide(report(200, 2), at(8)).label, 'YETERSİZ KATKI - GÖLGEDE KALMALI');
  assert.equal(bot.decide(report(200, 3), at(8)).locked, true);
});

test('birleşme: başlangıç geri kalan tarihtir, sıra önemsizdir, ilk AGF korunur, bozuk kayıt atılır', () => {
  const morning = see([horse(1, { agf: 6, agfValues: [6] }), horse(2)]);
  const noon = see([horse(1, { agf: 20, agfValues: [20] }), horse(2)], { at: '2026-12-28T09:00:00.000Z' });
  const a = { observationStartDate: '2026-12-28T05:00:00.000Z', races: [morning] };
  const b = { observationStartDate: '2026-12-27T05:00:00.000Z', races: [noon, null, { d: 'x' }] };
  const merged = bot.merge(a, b);
  assert.deepEqual(bot.merge(b, a), merged);
  assert.deepEqual(bot.merge(merged, merged), merged);
  assert.equal(merged.observationStartDate, '2026-12-27T05:00:00.000Z');
  assert.deepEqual(merged.races.map((item) => item.h[0].slice(2, 4)), [[6, 20]]);
  assert.equal(bot.merge(null, undefined), null);
});

test('kayıt defteri: yeni sinyal eklenir, aynı kimlik reddedilir, hatalı sinyal ötekileri durdurmaz', () => {
  const file = require.resolve('../lib/intelligence/detective-bot');
  const saved = require.cache[file];
  delete require.cache[file];
  const fresh = require(file);
  require.cache[file] = saved;
  fresh.register({ id: 'broken', label: 'Bozuk', detect: () => { throw new Error('x'); } });
  fresh.register({ id: 'first', label: 'Bir numara', detect: ({ horses }) => horses.filter((item) => item.number === 1).map(({ number }) => ({ number })) });
  assert.throws(() => fresh.register({ id: 'first', label: 'x', detect: () => [] }), /zaten kayıtlı/);
  const [record] = fresh.observe({ card: card([horse(1), horse(2)]), history: fresh.createHistory(), order: {} });
  assert.deepEqual(record.s.first, [[1]]);
  assert.ok(!record.m.includes('broken'));
  assert.ok(fresh.evaluate([record], fresh.winnersIndex([row('2026-12-28', [horse(1), horse(2)], 1)])).signals.some((item) => item.id === 'first' && item.wins === 1));
});

test('arşiv raporu bugünkü modülle ölçülmüş; verisi olmayan sinyal sayı taşımaz', () => {
  const summary = JSON.parse(read('data/detective-archive.json'));
  assert.ok(FILE.endsWith('detective-archive.json'));
  assert.equal(summary.code, fingerprint(), 'modül değişti: npm run detective:archive çalıştırın');
  assert.deepEqual(summary.signals.map((item) => item.id).sort(), bot.signals.map((item) => item.id).sort());
  for (const id of ['agf_jump', 'agf_climb', 'gallop_rider', 'kin_gallop_jockey']) assert.equal(summary.signals.find((item) => item.id === id).races, 0, id);
});

test('bulut: gözlem Supabase kaydına girer; yer dolarsa bülten değil eski gözlem kısalır', () => {
  const { cloudPayload } = require('../lib/memory-compact');
  const { cleanMemory } = require('../api/user-memory');
  const races = Array.from({ length: 400 }, (_, index) => ({ d: '2026-12-28', c: 'İzmir', n: index + 1, note: 'x'.repeat(200) }));
  const memory = { bulletins: [{ id: 'b', text: 'y'.repeat(1000) }], predictions: [], outcomes: [], detective: { observationStartDate: '2026-12-28T05:00:00.000Z', races } };
  assert.deepEqual(cleanMemory(cloudPayload(memory)).detective, memory.detective);
  const tight = cloudPayload(memory, 50000);
  assert.deepEqual(tight.bulletins, memory.bulletins);
  assert.equal(tight.detective.observationStartDate, memory.detective.observationStartDate);
  assert.equal(tight.detective.races.at(-1).n, 400);
  assert.ok(tight.detective.races.length > 0 && JSON.stringify(tight.detective).length <= 5200);
  assert.equal(memory.detective.races.length, 400);
});

// ---------------------------------------------------------------- gerçek uygulama
const program = read('fixtures/days/2026-12-02-istanbul.csv');
const clock = (app, iso) => app.evaluate(`(() => { const Real = globalThis.__RealDate ||= Date; const now = Real.parse("${iso}"); globalThis.Date = class extends Real { constructor(...args) { if (args.length) super(...args); else super(now); } static now() { return now; } }; })()`);
const settleQueue = async (app) => { await new Promise((resolve) => setTimeout(resolve, 20)); await app.evaluate('detectiveQueue'); };
const live = (app) => app.evaluate(`JSON.stringify({
  scores: lastAnalysis.map((race) => race.horses),
  coupons: Object.values(lastCoupons).map(({ picks, total, columns, budget }) => ({ total, columns, budget, picks: picks.map((pick) => ({ ...pick })) })),
  html: document.getElementById('kurguCoupons').innerHTML
})`);
async function open(t, { storage = new Map(), at = '2026-12-02T06:00:00.000Z', before = '' } = {}) {
  const app = session(storage);
  t.after(() => app.close());
  clock(app, at);
  if (before) app.evaluate(before);
  await app.boot();
  return app;
}

test('izolasyon: robot açık, kapalı ve bozukken puan, sıra ve kupon bayt-eşit', async (t) => {
  const on = await open(t);
  await on.analyze(program);
  const before = live(on);
  await settleQueue(on);
  assert.equal(live(on), before, 'gözlem bittikten sonra ekrandaki kupon ve puan aynı');
  assert.ok(on.json('state.detective.races').length >= 6);

  const off = await open(t, { storage: new Map([['yaris-robotu:feature-flags', '{"detectiveBot":false}']]) });
  await off.analyze(program);
  await settleQueue(off);
  assert.equal(off.json('state.detective'), null);
  assert.equal(live(off), before);

  const broken = await open(t, { before: 'for (const name of ["observe", "merge", "evaluate", "createHistory", "progress"]) window.RaceDetectiveBot[name] = () => { throw new Error("bozuk"); };' });
  await broken.analyze(program);
  await settleQueue(broken);
  assert.equal(live(broken), before);
  assert.ok(before.length > 20000);
});

test('puanlama ve kupon zinciri dedektifi okumaz', () => {
  for (const file of ['scoring.js', 'parser.js', 'lib/live-chain.js', 'lib/value-ladder.js', 'lib/coupon-ladder.js', 'lib/coupon-protection.js', 'lib/foreign-engine.js', 'lib/model-selection.js', 'lib/race-edge-protection.js', 'lib/intelligence/index.js', 'scripts/blind-gate.js']) {
    assert.doesNotMatch(read(file), /detective/i, file);
  }
});

test('gerçek akış: bülten → AGF güncellemesi → yenileme → sonuç; 300 TL kıyası canlı kuponla aynı', async (t) => {
  const storage = new Map();
  let app = await open(t, { storage });
  assert.equal(app.json('state.detective.observationStartDate'), '2026-12-02T06:00:00.000Z');
  await app.analyze(program);
  await settleQueue(app);
  const first = app.json('state.detective.races');
  const written = app.json('Object.values(lastCoupons).flatMap((coupon) => coupon.picks.map((pick) => [Number(pick.no), pick.ranked.slice(0, pick.count).flatMap((unit) => (unit.members || [unit]).map((horse) => Number(horse.number)))]))');
  for (const record of first) {
    const expected = new Set(written.filter(([no]) => no === record.n).flatMap(([, numbers]) => numbers));
    if (expected.size) assert.deepEqual(new Set(record.k[300]), expected, `${record.n}. koşu`);
  }
  // Son koşunun en düşük AGF'li atı öğlen %40'a çıkar.
  const last = first.at(-1);
  const riser = last.h.filter((item) => item[3]).sort((a, b) => a[3] - b[3])[0];
  const changed = program.split('\n').map((line) => (line.split(';')[1]?.startsWith(riser[1]) ? line.replace(/%[\d.,]+\(\d+\)/, '%40(1)') : line)).join('\n');
  assert.notEqual(changed, program);
  clock(app, '2026-12-02T09:00:00.000Z');
  await app.analyze(changed);
  await settleQueue(app);
  const updated = app.json('state.detective.races').find((record) => record.n === last.n);
  assert.deepEqual(updated.h.find((item) => item[0] === riser[0]).slice(2, 4), [riser[3], 40]);
  assert.ok(updated.s.agf_jump.some(([number]) => number === riser[0]));

  app.close();
  app = await open(t, { storage, at: '2026-12-05T06:00:00.000Z' });
  assert.equal(app.json('state.detective.observationStartDate'), '2026-12-02T06:00:00.000Z', 'yenileme sayacı sıfırlamaz');
  assert.equal(app.json('state.detective.races').length, first.length);
  assert.equal(storage.get('yaris-robotu:detective-start'), '2026-12-02T06:00:00.000Z');
  const official = loadBacktestRows({ scope: 'domestic' }).filter((item) => String(item.race_date).slice(0, 10) === '2026-12-02' && item.city === 'İstanbul');
  app.sandbox.__official = JSON.stringify(official);
  app.evaluate('detectiveRows = JSON.parse(__official); renderDetective()');
  const html = app.byId('detectiveBot').innerHTML;
  assert.match(html, new RegExp(`sonucu gelen <strong>${first.length}</strong>`));
  assert.match(html, /GÖZLEM DEVAM EDİYOR \(3\/7 Gün\)/);
  assert.equal(app.byId('detectiveTitle').textContent, 'Dedektif Robot (Gölge İzleme · 3/7 Gün)');
  assert.doesNotMatch(html, /<button/, 'canlıya alma düğmesi yok');
});
