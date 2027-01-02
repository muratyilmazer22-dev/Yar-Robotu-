// v381 — yabancı uzun geçmiş katmanı: yalnız geçmiş okunur, eğitim = canlı = ölçülen, hesaplanamıyorsa v364 kalır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const history = require('../lib/foreign-history');
const live = require('../lib/foreign-history-data');
const gate = require('../scripts/blind-gate');
const parser = require('../parser');
const optimizer = require('../lib/coupon-optimizer');
const form = require('../lib/foreign-form');
const { readResults, orderOf } = require('../lib/foreign-results');
const { walk } = require('../scripts/foreign-history/data');
const { session } = require('./app-harness.js');

const root = path.join(__dirname, '..');
const exam = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, 'fixtures/blind/foreign-history-exam.json.gz'))));
const column = (name) => history.COLUMNS.indexOf(name);
// Geçmişi okunmamış atların satırları: isim sayaçlarının sütunları bundan etkilenmez.
const rowsOf = (state, race, horses) => history.inputsOf(state, race, horses, horses.map(() => undefined))?.rows ?? null;
const close = (left, right, gap = 1e-9) => assert.ok(Math.abs(left - right) <= gap, `${left} ≠ ${right}`);

// Dört atlı koşu; 1 numara favori.
const horsesOf = (over = []) => [40, 30, 20, 10].map((agf, index) => ({
  number: index + 1, name: `AT ${index + 1}`, sire: `BABA ${index + 1}`, age: '4y d g', weight: 55 + index, handicapPoints: 60 + index, programStartNumber: index + 1,
  daysSinceLastRace: 20, form: '4321', tack: [], jockey: `JOKEY ${index + 1}`, trainer: `HOCA ${index + 1}`, agf, ...over[index]
}));
const raceOf = (date, no = 1) => ({ no, date, city: 'Gulfstream Park', country: 'ABD', raceType: 'MAIDEN SATIŞ KOŞUSU /Maiden', distance: 1200, surface: 'Kum' });
const entryOf = (date, winner, no = 1, over = []) => ({ key: `${date}|${no}`, date, race: raceOf(date, no), horses: horsesOf(over), order: [winner, ...[1, 2, 3, 4].filter((number) => number !== winner)], winners: [winner] });

test('eğitim satırı yalnız önceki çeyreğin sonuçlarını bilir; koşunun kendi sonucu ve o çeyrek satıra girmez', () => {
  const rowsWith = (winners) => {
    const rows = [];
    walk(['2025-01-10', '2025-02-10', '2025-03-10', '2025-04-10', '2025-05-10'].map((date, index) => entryOf(date, winners[index])), [], (_entry, built) => rows.push(built.rows));
    return rows;
  };
  const [first, second] = [rowsWith([4, 4, 4, 1, 1]), rowsWith([4, 4, 4, 2, 3])];
  const names = history.COLUMNS.length - form.COLUMNS.length;
  const cardOnly = (list) => list.map((rows) => rows.map((row) => row.slice(0, names)));
  assert.deepEqual(cardOnly(first), cardOnly(second), 'ikinci çeyreğin sonuçları hiçbir isim sütununu değiştirmez');
  assert.equal(first[2][3][column('jr')], 0, 'aynı çeyrek okunmaz');
  assert.ok(first[3][3][column('jr')] > 0 && first[3][0][column('jr')] < 0, 'önceki çeyrek okunur');
  assert.notDeepEqual(rowsWith([1, 1, 1, 1, 1])[3], first[3]);
});

test('üç koşudan az görülen isim nötrdür; adı yazmayan jokey ortak bir kişi sayılmaz', () => {
  const state = history.emptyState();
  for (const day of ['2025-01-01', '2025-01-02']) { const entry = entryOf(day, 1); history.observe(state, entry.race, entry.horses, entry.order, entry.winners); }
  assert.equal(rowsOf(state, raceOf('2025-01-03'), horsesOf())[0][column('jr')], 0);
  const blank = Array.from({ length: 4 }, () => ({ jockey: '', trainer: '', sire: '' }));
  for (let day = 1; day < 9; day += 1) { const entry = entryOf(`2025-02-0${day}`, 1, 1, blank); history.observe(state, entry.race, entry.horses, entry.order, entry.winners); }
  assert.ok(![...state.keys()].some((key) => /^(j|t|s|jt|jv|tv|ss|tl|ts):(\||$)/.test(key)));
});

test('bültende yazan değer doğru okunur, yazmayan uydurulmaz', () => {
  const horses = horsesOf([{ form: '123-0', daysSinceLastRace: null, handicapPoints: null, tack: ['DB'] }, { age: '3y a d' }, { age: '5y k a' }]);
  const rows = rowsOf(history.emptyState(), raceOf('2025-01-03'), horses);
  const read = (name) => rows.map((row) => row[column(name)]);
  assert.deepEqual([read('l1')[0], read('lbest')[0], read('lcount')[0], read('lwins')[0], read('brk')[0]], [10, 1, 4, 1, 1], 'en sağdaki hane son yarıştır, 0 = 10. ve gerisi');
  assert.deepEqual([read('kgs')[0], read('kgsm'), read('Hmiss')], [0, [1, 0, 0, 0], [1, 0, 0, 0]]);
  assert.deepEqual([read('filly'), read('gelding'), read('blink')], [[0, 1, 0, 0], [1, 0, 0, 1], [1, 0, 0, 0]]);
  assert.deepEqual([read('maiden')[0], read('claim')[0], read('ulke')[0]], [1, 4, 0]);
  close(read('logMarket')[0], Math.log(0.4));
  assert.equal(rowsOf(history.emptyState(), raceOf('2025-01-03'), horses.map((horse) => ({ ...horse, agf: 0 }))), null, 'AGF yoksa satır yok');
});

test('iki altılıya giren koşunun zorluğu, puanlandığı altılının AGF\'sinden okunur', () => {
  const race = (no, values) => ({ no, horses: values.map((pair, index) => ({ number: index + 1, agf: pair.at(-1), agfValues: pair })) });
  const [flat, steep] = [[[50, 90], [50, 10]], [[90, 50], [10, 50]]];
  const races = Array.from({ length: 8 }, (_, index) => race(index + 1, index < 2 ? flat.map(([first]) => [first, 0]) : index > 5 ? steep.map(([, last]) => [0, last]) : flat));
  const found = history.difficultiesOf(races, [{ start: 1, ordinal: 1 }, { start: 3, ordinal: 2 }]);
  assert.deepEqual(Object.keys(found.get(1)), ['1']);
  assert.deepEqual(Object.keys(found.get(8)), ['2']);
  assert.ok(found.get(4)[1] > found.get(4)[2]);
  const hard = (horses) => rowsOf(history.emptyState(), { ...raceOf('2025-01-03'), poolDifficulties: { 1: 1.9, 2: 1.5 } }, horses)[0][column('zorluk')];
  close(hard(horsesOf()), 1.5 - 1.75);
  close(hard(horsesOf().map((horse) => ({ ...horse, agfPool: 1 }))), 1.9 - 1.75);
  assert.equal(history.difficultiesOf(races.slice(0, 5), [{ start: 1, ordinal: 1 }]).size, 0, 'ayağı eksik altılı sayılmaz');
});

test('sonuç dosyası: kazanan GANYAN satırından, sıra satır sırasından okunur', () => {
  const text = ['1. Kosu : X', 'At No;At İsmi', '1;HIZLI (USA) KG DB;x;;;;;;;;;;;2,30;', '2;YAVAŞ;x', '3;DURAN (Koşmaz);x', 'GANYAN(7) :2,30 TL, SIRALI İKİLİ(7/3) :12,55 TL', '2. Kosu : Y', 'At No;At İsmi'].join('\n');
  const results = readResults(text);
  assert.deepEqual(results.get(1), { names: ['HIZLI (USA) KG DB', 'YAVAŞ'], odds: [2.3, 0], winners: [7] });
  assert.deepEqual(results.get(2), { names: [], odds: [], winners: [] });
  assert.deepEqual(orderOf(results.get(1).names, [{ number: 3, name: 'YAVAŞ' }, { number: 7, name: 'HIZLI (USA)' }]), [7, 3]);
});

test('yayınlanan veri: kör testinki sınavdan önce biter, sayaç metni aynı değeri geri verir, dönem içi kart puanlanmaz', () => {
  assert.ok(exam.to < gate.EXAM_FROM && live.to > exam.to);
  assert.deepEqual(Object.keys(live.rates), Object.keys(exam.rates));
  assert.deepEqual([exam.model.trees.length, live.model.trees.length], [900, 900]);
  const state = history.emptyState();
  for (let day = 1; day < 9; day += 1) { const entry = entryOf(`2025-02-0${day}`, day % 4 + 1); history.observe(state, entry.race, entry.horses, entry.order, entry.winners); }
  const [before, after] = [state, history.unpack(JSON.parse(JSON.stringify(history.pack(state))))].map((rates) => rowsOf(rates, raceOf('2025-03-01'), horsesOf()));
  before.forEach((row, horse) => row.forEach((value, index) => close(value, after[horse][index], 0.01)));
  const opened = history.withHorses(history.open(exam), {});
  assert.equal(history.predict(raceOf('2026-10-20'), horsesOf(), history.open(exam)), null, 'at defteri okunmadıysa v364 kalır');
  assert.equal(history.predict(raceOf(exam.to), horsesOf(), opened), null);
  const { probabilities } = history.predict(raceOf('2026-10-20'), horsesOf(), opened);
  close(probabilities.reduce((sum, value) => sum + value, 0), 1);
  assert.equal(history.open(null), null);
  assert.ok(history.exponentOf(opened) > 0.8 && history.exponentOf(opened) < 1.05);
});

// Uydurma at geçmişi: son koşuları farklı on at türü.
const recordOf = (index) => {
  const book = form.emptyBook();
  for (let day = 1; day < 4 + (index % 4); day += 1) {
    const entry = entryOf(`2027-01-0${day}`, (index + day) % 4 + 1);
    form.learn(book, form.dayOf(entry.date), form.packRace(entry.race, entry.horses, entry.order, entry.winners, { 1: 2.5, 2: 3, 3: 5, 4: 9 }));
  }
  return book.get(`AT${(index % 4) + 1}`);
};

const cards = gate.foreignCards().filter((card) => card.date >= gate.EXAM_FROM);

test('kör kapı katmanı gerçekten kullanır: sıradaki olasılık, katmanın aynı karttan verdiğidir', () => {
  const card = cards.find((item) => optimizer.getPoolPlan(parser.parseRacesDetailed(item.program).races.sort((a, b) => a.no - b.no), item.program).length === 2);
  const { pools, races } = gate.foreignPools([card], 1);
  assert.ok(pools.length === 2 && races.length > 6);
  for (const { race, ranked } of pools.flatMap((pool) => pool.legs)) {
    const running = race.horses.filter((horse) => !horse.scratched);
    const expected = new Map(history.predict(race, running, gate.foreignHistoryAt(card.date, [race])).probabilities.map((value, index) => [running[index].horseNumber, value]));
    for (const horse of ranked) close(horse.winProbability, expected.get(horse.number ?? horse.horseNumber));
  }
});

test('canlı ekran = ölçülen: uygulamanın iki altılı kuponu aynı olasılıklarla kurulur, bayrak kapanınca v364 kalır', async () => {
  const later = (card) => ({ ...card, date: '2027-02-10', program: card.program.replaceAll(card.date.split('-').reverse().join('/'), '10/02/2027') });
  const card = later(cards.find((item) => /Gulfstream/.test(item.venue) && optimizer.getPoolPlan(parser.parseRacesDetailed(item.program).races.sort((a, b) => a.no - b.no), item.program).length === 2));
  const runners = [...new Set(parser.parseRacesDetailed(card.program).races.flatMap((race) => race.horses.filter((horse) => !horse.scratched).map((horse) => form.horseKey(horse.name))))];
  const horses = Object.fromEntries(runners.slice(0, -5).map((name, index) => [name, recordOf(index)]));
  const page = session(new Map());
  const asked = [];
  page.sandbox.fetch = async (url) => {
    if (!String(url).startsWith('/api/foreign-form')) throw new TypeError('Failed to fetch');
    asked.push(new URL(url, 'https://x').searchParams);
    return { ok: true, status: 200, json: async () => ({ date: '2027-02-10', through: '2027-02-09', fresh: true, horses }) };
  };
  await page.boot();
  await page.analyze(card.program);
  const read = (ordinal) => page.json(`(buildCouponPicks(lastParsedRaces, ${ordinal}), lastParsedRaces.map((race) => [race.no, scoreRace(race, { snapshot: analysisSnapshot }).map((horse) => [horse.number, horse.winProbability])]))`);
  const opened = history.withHorses(history.open(live), horses);
  assert.deepEqual([asked.length, asked[0].get('date'), asked[0].get('names').split(',').length], [1, '2027-02-10', runners.length]);
  const races = parser.parseRacesDetailed(card.program).races.sort((a, b) => a.no - b.no);
  const plan = optimizer.getPoolPlan(races, card.program);
  const difficulties = history.difficultiesOf(races, plan);
  const { applyPoolAgf } = require('../lib/intelligence/foreignRaceAnalyzer');
  for (const { start, ordinal } of plan) {
    const shown = new Map(read(ordinal));
    const list = JSON.parse(JSON.stringify(races));
    applyPoolAgf(list, ordinal);
    for (const race of list.filter(({ no }) => no >= start && no < start + 6)) {
      const running = race.horses.filter((horse) => !horse.scratched);
      const expected = history.predict({ ...race, date: card.date, poolDifficulties: difficulties.get(race.no) }, running, opened).probabilities;
      const actual = new Map(shown.get(race.no));
      running.forEach((horse, index) => close(actual.get(horse.horseNumber), expected[index], 1e-6));
    }
  }
  // Bayrak kapalı: yabancı kart v364 olasılığına döner.
  const before = new Map(read(1));
  page.evaluate('{ const open = window.RaceFeatureFlags.isEnabled; window.RaceFeatureFlags = { ...window.RaceFeatureFlags, isEnabled: (flag) => flag !== "foreignHistory" && open(flag) }; lastParsedRaces.forEach((race) => scoreCache.delete(race)); }');
  const after = new Map(read(1));
  page.close();
  const first = races[0].no;
  assert.ok(after.get(first).every(([, probability]) => probability > 0));
  assert.notDeepEqual(after.get(first), before.get(first));
});
