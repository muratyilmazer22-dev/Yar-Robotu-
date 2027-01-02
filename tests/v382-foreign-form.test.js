// v382 — yabancı at defteri: kart yalnız kendi gününden önceki sonuçları okur, günlük görev yerli işi etkilemez, geçmiş gelmezse uydurulmaz.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const form = require('../lib/foreign-form');
const history = require('../lib/foreign-history');
const live = require('../lib/foreign-history-data');
const store = require('../lib/foreign-form-store');
const gate = require('../scripts/blind-gate');
const parser = require('../parser');
const { createForeignFormHandler } = require('../lib/serverless/foreign-form');
const { createModelRefreshHandler } = require('../api/model-refresh');
const { session } = require('./app-harness.js');

const root = path.join(__dirname, '..');
const gunzip = (file) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, file))));
const quiet = async (run) => { const original = console.error; console.error = () => {}; try { return await run(); } finally { console.error = original; } };
const column = (name) => history.COLUMNS.indexOf(name);

const raceOf = (date, over = {}) => ({ no: 1, date, city: 'Gulfstream Park', country: 'ABD', raceType: 'MAIDEN SATIŞ KOŞUSU /Maiden', distance: 1200, surface: 'Kum', ...over });
const horsesOf = (over = []) => [40, 30, 20, 10].map((agf, index) => ({
  number: index + 1, name: `AT ${index + 1} (USA)`, age: '4y d g', weight: 55 + index, handicapPoints: 60 + index, programStartNumber: 4 - index, daysSinceLastRace: 20, form: '4321', tack: ['DB'],
  jockey: `JOKEY ${index + 1}`, trainer: `HOCA ${index + 1}`, sire: '', agf, ...over[index]
}));
const finish = (book, date, order, over) => form.learn(book, form.dayOf(date), form.packRace(raceOf(date, over), horsesOf(), order, [order[0]], { 1: 2.5, 2: 3, 3: 5, 4: 9 }));
const inputsOn = (book, date, horses = horsesOf()) => history.inputsOf(history.emptyState(), raceOf(date), horses, horses.map((horse) => book.get(form.horseKey(horse.name))));

test('defter resmî sonuçta yazanı tutar: sıra, pay, ganyan, HP, kilo, start ve isimler', () => {
  const book = finish(form.emptyBook(), '2027-01-05', [3, 1, 4, 2]);
  const { n, wins, starts } = book.get('AT3');
  const read = (name) => starts[0][form.START[name]];
  assert.deepEqual([n, wins, starts.length, read('place'), read('won'), read('share'), read('size'), read('mark'), read('weight'), read('jockey'), read('stall'), read('favourite')], [1, 1, 1, 1, 1, 0.2, 4, 62, 57, 'JOKEY3', 1, 0]);
  assert.equal(read('paid'), Number((0.2 / (1 / 2.5 + 1 / 3 + 1 / 5 + 1 / 9)).toFixed(4)), 'ganyan payı koşan atların toplamına göredir');
  assert.ok(book.get('AT3').power[0] > book.get('AT1').power[0] && book.get('AT1').power[0] > book.get('AT2').power[0], 'güç bitiş sırasını izler');
  assert.equal(book.get('AT3').edge, 0.8);
});

test('geçmiş satıra girer, koşunun kendisi ve sonrası girmez; satır sırası sonucu değiştirmez', () => {
  const book = finish(finish(form.emptyBook(), '2027-01-05', [3, 1, 4, 2]), '2027-01-15', [1, 3, 2, 4], { surface: 'Çim', distance: 1600 });
  const { rows, sequences } = inputsOn(book, '2027-01-25');
  const read = (name) => rows.map((row) => row[column(name)]);
  assert.deepEqual([read('hn')[0], read('hw')[0], read('hfin1')[0], read('distUp')[0], read('surfCh')[0], read('sameJ')[0]], [2, 1, 0.5, -1, 1, 1]);
  assert.equal(read('hdays')[0], Math.log1p(10));
  assert.deepEqual([sequences[0].length, sequences[0][0].length, sequences[0][0][form.INPUTS.indexOf('won')], sequences[0][1][form.INPUTS.indexOf('won')]], [2, form.INPUTS.length, 1, 0], 'yeni koşu önce yazılır');
  assert.ok([...rows.flat(), ...sequences.flat(2)].every(Number.isFinite));
  const shuffled = inputsOn(book, '2027-01-25', horsesOf().reverse());
  assert.deepEqual(shuffled.rows.reverse().map((row) => row.map((value) => value.toFixed(9))), rows.map((row) => row.map((value) => value.toFixed(9))));
  const fresh = inputsOn(form.emptyBook(), '2027-01-25');
  assert.deepEqual([fresh.sequences.flat().length, fresh.rows[0][column('hn')]], [0, 0], 'tanınmayan atın geçmişi uydurulmaz');
});

test('günler tarih aralığıyla işlenir; yerleşik dosya metni aynı kaydı geri verir', () => {
  const packed = (date, order) => ({ date, races: [form.packRace(raceOf(date), horsesOf(), order, [order[0]])] });
  const days = [packed('2027-01-07', [1, 2, 3, 4]), packed('2027-01-05', [3, 1, 4, 2]), packed('2027-01-06', [2, 1, 3, 4])];
  const book = form.openBook('');
  assert.equal(form.learnDays(book, days, '2027-01-04', '2027-01-07'), '2027-01-06', 'kartın günü okunmaz');
  const direct = finish(form.emptyBook(), '2027-01-05', [3, 1, 4, 2]);
  form.learn(direct, form.dayOf('2027-01-06'), packed('2027-01-06', [2, 1, 3, 4]).races[0]);
  assert.equal(book.get('AT1').n, 2);
  assert.deepEqual(book.get('AT2').power, direct.get('AT2').power);
  assert.deepEqual(form.openBook(form.packBook([...direct])).get('AT3'), direct.get('AT3'));
  assert.equal(form.openBook('').get('YOK'), undefined);
});

const memoryStore = (records = {}) => {
  const rows = new Map(Object.entries(records));
  return { rows, writes: 0, async list(prefix, { since = '' } = {}) { return [...rows].filter(([key]) => key.startsWith(prefix) && key >= since).map(([key, value]) => ({ key, value })); }, async put(entries) { this.writes += entries.length; entries.forEach(({ key, value }) => rows.set(key, value)); } };
};
const csvOf = (date, result) => {
  const row = (index, tail) => `${index};AT ${index};3y d d;BABA;ANNE;5${index};JOKEY ${index};SAHİP;HOCA ${index};${index};%${[0, 40, 30, 20, 10][index]}.00(${index});6${index};${tail}`;
  return ['﻿Gulfstream Park ABD;(0. Yarış Günü);' + date, '1. Kosu : MAIDEN KOŞUSU 19.40;Maiden/Dişi; 2 Yaşlı İngilizler; kg; 1700m; Kum;;;;Rekor Derece :', 'İkramiye;;;;;Yetiştirici Primi;;;;', '1.)47.250 $;2.)15.000 $',
    result ? 'At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Derece;Ganyan;Fark' : 'At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Son 6 Y.;',
    ...(result ? [3, 1, 2, 4].map((index) => row(index, `;${index + 1},50;`)) : [1, 2, 3, 4].map((index) => row(index, '123456;20'))), ...(result ? ['GANYAN(3) :4,50 TL'] : [])].join('\n');
};

test('günlük görev: okunan gün yazılır, okunamayan toplantı önceki kaydı silmez ve gün eksik kalır', () => quiet(async () => {
  const cloud = memoryStore();
  const options = { now: new Date('2027-01-06T04:00:00Z'), store: cloud, file: () => ({ to: '2027-01-03', book: '' }), venues: ['GulfstreamParkABD', 'Pau'] };
  const fetchText = (state) => async (url) => {
    const day = /2027-01-0(\d)|0(\d)\.01\.2027/.exec(decodeURIComponent(url));
    if (!/Gulfstream/.test(url) || !day || (day[1] || day[2]) !== '5') return null;
    if (state.down) throw Object.assign(new Error('x'), { code: 'TIMEOUT' });
    return csvOf('05/01/2027', /Sonuc/.test(url));
  };
  const first = await store.collectForeignResults({ ...options, fetchText: fetchText({}) });
  assert.deepEqual([first.days, first.races, first.failedMeetings, first.error], [3, 1, 0, null]);
  const saved = cloud.rows.get('foreign:2027-01-05');
  assert.equal(saved.complete, true);
  assert.deepEqual(saved.races['GulfstreamParkABD|1'].r.map(([name, , won]) => [name, won]), [['AT3', 1], ['AT1', 0], ['AT2', 0], ['AT4', 0]]);
  const writes = cloud.writes;
  await store.collectForeignResults({ ...options, fetchText: fetchText({}) });
  assert.equal(cloud.writes, writes, 'aynı gün ikinci kez yazılmaz');
  const down = await store.collectForeignResults({ ...options, fetchText: fetchText({ down: true }) });
  assert.deepEqual([down.error, down.failedMeetings], ['FOREIGN_SYNC_INCOMPLETE', 1]);
  assert.equal(Object.keys(cloud.rows.get('foreign:2027-01-05').races).length, 1, 'eldeki koşu durur');
  let time = 0;
  const slow = await store.collectForeignResults({ ...options, store: memoryStore(), fetchText: async () => null, deadlineMs: 10, clock: () => (time += 8) });
  assert.deepEqual([slow.error, slow.remainingDays > 0], ['FOREIGN_TIME_BUDGET', true]);
  await assert.rejects(store.collectForeignResults({ store: null }), { code: 'cloud_not_configured' });
}));

test('kayıt okuma: karttan önceki günler; eski, kesik ya da kendi dönemindeki defter "taze" sayılmaz', () => quiet(async () => {
  const day = { complete: true, races: { 'X|1': form.packRace(raceOf('2027-01-05'), horsesOf(), [3, 1, 4, 2], [3]) } };
  const ask = async (date, cloud, to = '2027-01-03') => { store.clearCache(); return store.recordsFor({ date, names: ['AT1', 'YOK'], store: cloud, file: () => ({ to, book: '' }) }); };
  const cloud = memoryStore({ 'foreign:2027-01-05': day });
  const next = await ask('2027-01-06', cloud);
  assert.deepEqual([next.fresh, next.through, Object.keys(next.horses)], [true, '2027-01-05', ['AT1']]);
  assert.deepEqual((await ask('2027-01-05', cloud)).horses, {}, 'kartın kendi günü okunmaz');
  assert.equal((await ask('2027-01-20', cloud)).fresh, false, 'günlerdir yazılmayan defter');
  assert.equal((await ask('2027-01-03', cloud)).fresh, false, 'defterin döneminde kalan kart');
  assert.equal((await ask('2027-01-06', { list: async () => { throw new Error('x'); } })).fresh, false, 'bulut kapalı');
  store.clearCache();
}));

test('uç: yalnız okur, geçersiz istek 400, arıza 503', () => quiet(async () => {
  const call = async (query, { method = 'GET', read = async (input) => input } = {}) => {
    const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await createForeignFormHandler({ read })({ method, query }, res);
    return res;
  };
  assert.deepEqual((await call({ date: '2027-01-06', names: 'AT1,AT2,AT1' })).body, { date: '2027-01-06', names: ['AT1', 'AT2'] });
  for (const query of [{}, { date: '2027-01-06' }, { date: '6 Ocak', names: 'AT1' }, { date: '2027-01-06', names: "AT1',--" }, { date: '2027-01-06', names: Array.from({ length: 401 }, (_, index) => `A${index}`).join(',') }]) assert.equal((await call(query)).code, 400);
  assert.equal((await call({ date: '2027-01-06', names: 'AT1' }, { method: 'POST' })).code, 405);
  assert.equal((await call({ date: '2027-01-06', names: 'AT1' }, { read: async () => { throw new Error('x'); } })).code, 503);
}));

test('günlük görevde yabancı toplama yerliden sonra çalışır; hatası yerli eşitlemeyi başarısız saymaz', () => quiet(async () => {
  const order = [];
  const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await createModelRefreshHandler({ sync: async () => { order.push('yerli'); return { failedMeetings: 0, writtenRaces: 3 }; }, collect: async () => { order.push('galop'); return { error: null }; }, collectForeign: async () => { order.push('yabancı'); throw new Error('x'); }, getSecret: () => 's' })(
    { method: 'GET', headers: { authorization: 'Bearer s' }, query: { step: 'prepare' } }, res);
  assert.deepEqual([order, res.code, res.body.ok, res.body.steps.foreign.ok], [['yerli', 'galop', 'yabancı'], 200, true, false]);
}));

test('yayınlanan defter: modelin bittiği günle biter, sınav defteri sınavdan önce biter', () => {
  const [book, exam] = [gunzip('data/foreign-form.json.gz'), gunzip('fixtures/blind/foreign-form-exam.json.gz')];
  assert.equal(book.to, live.to);
  assert.ok(exam.to < gate.EXAM_FROM && exam.days.every(({ date }) => date >= gate.EXAM_FROM));
  for (const { to, book: text } of [book, exam]) {
    const opened = form.openBook(text);
    const names = text.split('\n').map((line) => line.slice(0, line.indexOf('\t')));
    assert.ok(names.length > 1000);
    for (const name of names.filter((_, index) => index % 97 === 0)) assert.ok(opened.get(name).starts.every((start) => start[form.START.day] <= form.dayOf(to)));
  }
});

// ---------------------------------------------------------------- ekran
const card = (() => {
  const found = gate.foreignCards().find((item) => item.date >= gate.EXAM_FROM && /Gulfstream/.test(item.venue));
  return found.program.replaceAll(found.date.split('-').reverse().join('/'), '10/02/2027');
})();
const horses = (() => {
  const names = [...new Set(parser.parseRacesDetailed(card).races.flatMap((race) => race.horses.map((horse) => form.horseKey(horse.name))))];
  const book = finish(finish(form.emptyBook(), '2027-01-05', [3, 1, 4, 2]), '2027-01-15', [1, 3, 2, 4]);
  return Object.fromEntries(names.map((name, index) => [name, book.get(`AT${(index % 4) + 1}`)]));
})();
async function open(storage, answer) {
  const page = session(storage);
  let asked = 0;
  page.sandbox.fetch = async (url) => {
    if (!String(url).startsWith('/api/foreign-form')) throw new TypeError('Failed to fetch');
    asked += 1;
    return { ok: true, status: 200, json: async () => answer() };
  };
  await page.boot();
  return Object.assign(page, { asked: () => asked, shown: () => page.json('lastParsedRaces.map((race) => scoreRace(race, { snapshot: analysisSnapshot }).map((horse) => [horse.number, horse.winProbability]))') });
}
const MISSING = 'data-foreign-form-missing';

test('ekran: geçmiş gelince olasılığa girer ve yenilenen sayfa ağa gitmeden aynı kartı kurar', async () => {
  const storage = new Map();
  const page = await open(storage, () => ({ fresh: true, horses }));
  await page.analyze(card);
  const first = page.shown();
  assert.ok(!page.byId('bultenUyariAlani').innerHTML.includes(MISSING));
  page.close();
  const again = await open(storage, () => { throw new Error('ağa gidilmez'); });
  assert.equal(again.asked(), 0);
  assert.deepEqual(again.shown(), first);
  again.close();
});

test('ekran: geçmiş gelmezse uydurulmaz, eski olasılık geçerlidir ve söylenir', async () => {
  const shown = [];
  for (const answer of [() => ({ fresh: false, horses: {} }), () => { throw new Error('x'); }]) {
    const page = await open(new Map(), answer);
    await page.analyze(card);
    shown.push(page.shown());
    assert.ok([...page.elements.values()].some((node) => node.innerHTML.includes(MISSING)));
    assert.ok(page.json('state.predictions.every((row) => row.lockable === false)'), 'eksik katmanlı analiz kilide girmez');
    page.close();
  }
  assert.deepEqual(shown[0], shown[1]);
  assert.ok(shown[0].flat().every(([, probability]) => probability > 0));
  const page = await open(new Map(), () => ({ fresh: true, horses }));
  await page.analyze(card);
  assert.notDeepEqual(page.shown(), shown[0]);
  page.close();
});

test('yerli kart yabancı at geçmişini ne ister ne okur', async () => {
  const program = fs.readFileSync(path.join(root, 'fixtures/izmir-2026-12-27-tjk-program.csv'), 'utf8').replaceAll('27/12/2026', '10/02/2027');
  const read = async (answer) => {
    const page = await open(new Map(), answer);
    await page.analyze(program);
    const shown = page.shown();
    assert.deepEqual([page.asked(), page.evaluate('foreignForms')], [0, null]);
    page.close();
    return shown;
  };
  const shown = await read(() => ({ fresh: true, horses }));
  assert.ok(shown.length > 5 && shown.flat().some(([, probability]) => probability > 0));
  assert.deepEqual(await read(() => { throw new Error('x'); }), shown);
});
