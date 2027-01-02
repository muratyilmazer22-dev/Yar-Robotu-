// v366 — uzun geçmiş katmanı (yalnız yerli): sızıntı yok, uydurma yok, eğitim = canlı, kapalı devre, güvenli geri dönüş.
const test = require('node:test');
const assert = require('node:assert/strict');
const history = require('../lib/long-history');
const sequence = require('../lib/form-sequence');
const overlooked = require('../lib/overlooked-horse');
const optimizer = require('../lib/coupon-optimizer');
const parser = require('../parser');
const data = require('../lib/long-history-data');
const chain = require('../lib/live-chain');
const model = require('../lib/win-model');
const flags = require('../lib/feature-flags');
const gate = require('../scripts/blind-gate');
const { entryOf, walk } = require('../scripts/long-history/data');
const { loadBacktestRows } = require('../lib/archive-file');
const { normalizeArchiveRows } = require('../lib/archive-normalization');
const { readMeeting } = require('../scripts/domestic-meetings');
const { read, session } = require('./app-harness');

const rows = normalizeArchiveRows(loadBacktestRows({ scope: 'domestic' }));
const entries = rows.map(entryOf).sort((a, b) => a.date.localeCompare(b.date) || a.race.city.localeCompare(b.race.city, 'tr') || a.race.no - b.race.no);
const days = [...new Set(entries.map((entry) => entry.date))].sort();
const later = (date, list) => list.map((row) => ({ ...row, race_date: date }));
const lastCard = rows.filter((row) => row.race_date === days.at(-1) && row.city === rows.at(-1).city);
const raceOf = (entry, date) => ({ ...entry.race, date });
const total = (list) => list.reduce((sum, value) => sum + value, 0);

test('olasılıklar toplam 1 eder; sonuç, derece ve model puanı girdi değildir', () => {
  const state = history.open(data, []).at('2027-01-03');
  for (const entry of lastCard.map(entryOf)) {
    const first = history.predict(raceOf(entry, '2027-01-03'), entry.horses, state).probabilities;
    assert.ok(Math.abs(total(first) - 1) < 1e-9 && first.every((value) => value > 0));
    const noisy = entry.horses.map((horse, index) => ({ ...horse, finish: index + 1, time: '9.99.99', score: 99, winProbability: 0.9, finishPosition: 1 }));
    assert.deepEqual(history.predict(raceOf(entry, '2027-01-03'), noisy, state).probabilities, first);
  }
});

test('hesaplanamayan yerde uydurmaz: AGF yok, tarih yok ya da kart eğitim döneminde → null, v364 olasılığı kalır', () => {
  const state = history.open(data, []).at('2027-01-03');
  const entry = entryOf(lastCard[0]);
  const race = raceOf(entry, '2027-01-03');
  assert.equal(history.predict(race, entry.horses.map((horse) => ({ ...horse, agf: null, agfValues: [], odds: null })), state), null);
  assert.equal(history.predict({ ...race, date: '' }, entry.horses, state), null);
  assert.equal(history.predict({ ...race, date: data.to }, entry.horses, state), null, 'eğitim günü');
  assert.equal(history.predict(race, entry.horses, null), null);
  assert.equal(history.open(null, []), null, 'veri dosyası inmedi');
  const plain = chain.applyWinModel(race, entry.horses, model.domestic);
  assert.deepEqual(chain.applyWinModel(race, entry.horses, model.domestic, null, null), plain);
});

test('hiç bilinmeyen at ve isimler ortalama sayılır: olasılık AGF sırasını bozmaz', () => {
  const state = history.open(data, []).at('2027-01-03');
  const horses = [40, 25, 15, 12, 8].map((agf, index) => ({ number: index + 1, name: `BİLİNMEYEN ${index}`, agf }));
  const { probabilities } = history.predict({ no: 1, city: 'İzmir', date: '2027-01-03', surface: 'Kum', distance: 1400, raceType: 'Maiden' }, horses, state);
  assert.ok(probabilities.every((value, index) => !index || value < probabilities[index - 1]), probabilities.join(' '));
  probabilities.forEach((value, index) => assert.ok(Math.abs(value - horses[index].agf / 100) < 0.08, `${index}: ${value}`));
});

test('sızıntı yok: gelecek silinince ve günün sonucu tersine çevrilince tek hane değişmez', () => {
  const day = days[Math.floor(days.length * 0.6)];
  const start = days[Math.floor(days.length * 0.3)];
  const falsified = (entry) => ({ ...entry, winners: [entry.horses.at(-1).number], horses: entry.horses.map((horse, index) => ({ ...horse, finish: index + 1, time: '9.99.99' })) });
  const features = (list) => { const found = []; walk(list, [], (entry, built) => { if (entry.date === day) found.push([entry.key, built.rows]); }); return found; };
  const known = entries.filter((entry) => entry.date >= start);
  const honest = features(known.filter((entry) => entry.date <= day).map((entry) => (entry.date === day ? falsified(entry) : entry)));
  assert.ok(honest.length >= 5);
  assert.deepEqual(features(known), honest);
});

test('eğitim ile canlı aynı satırı kurar: yayınlanıp geri açılan durum + sonraki sonuçlar = kesintisiz sayım', () => {
  const [cut, exam] = [days[Math.floor(days.length * 0.7)], days.at(-1)];
  const direct = new Map();
  const [taken] = walk(entries, [{ day: cut, to: days[days.indexOf(cut) - 1], since: '2026-01-01' }], (entry, built) => { if (entry.date === exam) direct.set(entry.key, built.rows); });
  const published = { ...taken.tables, to: taken.to, ratings: '', model: data.model };
  const state = history.open(JSON.parse(JSON.stringify(published)), rows).at(exam);
  assert.ok(direct.size >= 5);
  // Hız sütunları pist standart süresini ister; o yalnız eğitimle yenilendiği için kıyas dışıdır.
  const skipped = new Set(history.COLUMNS.flatMap((name, index) => (/^speed/.test(name) ? [index] : [])));
  let compared = 0;
  for (const entry of entries.filter((item) => item.date === exam)) {
    const restored = history.rowsOf(state, entry.race, entry.horses, exam)?.rows;
    direct.get(entry.key)?.forEach((row, horse) => row.forEach((value, column) => {
      if (skipped.has(column)) return;
      compared += 1;
      const other = restored[horse][column];
      assert.ok(Object.is(value, other) || Math.abs(value - other) < 0.01 || (Number.isNaN(value) && Number.isNaN(other)), `${entry.key} at ${horse} ${history.COLUMNS[column]}: ${value} ≠ ${other}`);
    }));
  }
  assert.ok(compared > 1000);
});

test('kapalı devre: yalnız önceki günün sonuçları eklenir, tekrar kayıt ve yabancı koşu sayılmaz, taban değişmez', () => {
  const foreign = later('2027-01-03', lastCard).map((row) => ({ ...row, countryCode: 'US' }));
  const opened = history.open(data, [...rows, ...later('2027-01-03', lastCard), ...later('2027-01-03', lastCard), ...later('2027-01-10', lastCard), ...foreign]);
  assert.deepEqual(['2027-01-03', '2027-01-04', '2027-01-10', '2027-01-11'].map((day) => opened.at(day).added), [0, 1, 1, 2].map((count) => count * lastCard.length));
  const entry = entryOf(lastCard[0]);
  const at = (day, state) => history.predict(raceOf(entry, day), entry.horses, state).probabilities;
  const before = at('2027-01-03', history.open(data, []).at('2027-01-03'));
  assert.notDeepEqual(at('2027-01-10', opened.at('2027-01-10')), at('2027-01-10', history.open(data, []).at('2027-01-10')), 'öğrenilen sonuç etki eder');
  assert.deepEqual(at('2027-01-03', opened.at('2027-01-03')), before, 'geçmiş gün değişmez');
  assert.equal(history.open(data, later('2027-01-03', lastCard).map((row) => ({ ...row, resultOnly: true }))).at('2027-01-04').added, 0);
});

test('zincir: yalnız yerlide çalışır, bayrak kapanınca v364 olasılığına döner', () => {
  const opened = history.open(data, []).at('2027-01-03');
  const entry = entryOf(lastCard[0]);
  const race = { ...raceOf(entry, '2027-01-03'), countryCode: 'TR' };
  const core = entry.horses.map((horse) => ({ ...horse, score: 50, reasons: [], features: {} }));
  const chances = (options) => new Map(chain.rank(race, core, options).ranked.map((horse) => [horse.number, horse.winProbability]));
  const expected = history.predict(race, entry.horses, opened).probabilities;
  const deep = chances({ longHistory: opened });
  entry.horses.forEach((horse, index) => assert.ok(Math.abs(deep.get(horse.number) - expected[index]) < 1e-9, `at ${horse.number}`));
  const old = chances({});
  assert.notDeepEqual(deep, old);
  assert.deepEqual(chances({ longHistory: opened, enabled: (flag) => flag !== 'longHistory' }), old);
  assert.deepEqual(chances({ longHistory: opened, foreign: true }), chances({ foreign: true }));
  assert.equal(flags.isEnabled('longHistory'), true);
});

test('kör kapının verisi sınavdan önce biter; canlı veri o günlerden sonradır', () => {
  const exam = JSON.parse(require('node:zlib').gunzipSync(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'fixtures', 'blind', 'long-history-exam.json.gz'))));
  assert.ok(exam.to < gate.EXAM_FROM && exam.from < '2022-01-01');
  assert.ok(data.to >= gate.EXAM_FROM && data.model.races > exam.model.races && exam.model.races > 29000);
  assert.equal(exam.model.net.center.length, history.COLUMNS.length + sequence.EXTRAS.length);
});

test('uygulama: gerçek İzmir kartında ekrandaki Model % eğitim satırından gelen sayının aynısıdır; yenileme değiştirmez', async () => {
  const PROGRAM = read('fixtures/izmir-2026-12-27-tjk-program.csv');
  const on = (day) => PROGRAM.replace('27/12/2026', day.split('-').reverse().join('/'));
  const storage = new Map();
  const app = session(storage);
  await app.boot();
  await app.analyze(on('2027-01-03'));
  const printed = app.json('lastParsedRaces.map((race) => race.horses.map((horse) => [horse.number, horse.agf]))');
  const shown = app.json('lastAnalysis.map((race) => race.horses.map((horse) => [horse.number, horse.modelShare]))');
  const meeting = readMeeting({ programCsv: PROGRAM, resultCsv: read('fixtures/izmir-2026-12-27-tjk-sonuc.csv'), date: '2026-12-27', city: 'İzmir' });
  const state = history.open(data, []).at('2027-01-03');
  // v379: altılının öteki ayakları da girdidir; başlangıçlar programdan, AGF ekrandan, burada ayrıca hesaplanır.
  const starts = optimizer.getPoolPlan(parser.parseRacesDetailed(PROGRAM).races.sort((x, y) => x.no - y.no), PROGRAM).map(({ start }) => start);
  const difficulties = overlooked.difficultiesOf(printed.map((horses, index) => ({ no: index + 1, horses: horses.map(([number, agf]) => ({ number, agf })) })), starts);
  assert.ok(starts.length && difficulties.size, 'altılı bulunur');
  let checked = 0;
  for (const entry of normalizeArchiveRows(meeting.rows).map(entryOf)) {
    // İki altılıya giren ayakta ekran ikinci havuzun AGF'sini, arşiv dosyası birincininkini okur: AGF ekrandan alınır.
    const agf = new Map(printed[entry.race.no - 1]);
    const chances = history.predict({ ...raceOf(entry, '2027-01-03'), poolDifficulty: difficulties.get(entry.race.no) ?? null }, entry.horses.map((horse) => ({ ...horse, agf: agf.get(horse.number) })), state).probabilities;
    const race = new Map(shown[entry.race.no - 1]);
    if (race.size !== entry.horses.length) continue;
    entry.horses.forEach((horse, index) => { checked += 1; assert.ok(Math.abs(race.get(horse.number) - chances[index]) < 1e-6, `${entry.race.no}. koşu #${horse.number}: ${race.get(horse.number)} ≠ ${chances[index]}`); });
  }
  assert.ok(checked >= 50, `${checked} at`);
  assert.match(app.byId('strategySummaryAnaliz').innerHTML, /Yerli olasılık modeli 25\.08\.2021 – \d{2}\.\d{2}\.\d{4}/);
  await app.evaluate('persistStateLocally()');
  app.close();
  const reopened = session(storage);
  await reopened.boot();
  assert.deepEqual(reopened.json('lastAnalysis.map((race) => race.horses.map((horse) => [horse.number, horse.modelShare]))'), shown);
  reopened.close();
});

test('uygulama: girilen sonuç uzun geçmişe de eklenir, aynı günün kartını değiştirmez', async () => {
  const [PROGRAM, RESULT] = ['fixtures/izmir-2026-12-27-tjk-program.csv', 'fixtures/izmir-2026-12-27-tjk-sonuc.csv'].map(read);
  const on = (text, day) => text.replace('27/12/2026', day.split('-').reverse().join('/'));
  const app = session(new Map());
  await app.boot();
  const chances = () => app.json('lastAnalysis.map((race) => race.horses.map((horse) => [horse.number, horse.modelShare]))');
  const added = (day) => app.json(`raceLongHistory.at('${day}').added`);
  await app.analyze(on(PROGRAM, '2027-01-03'));
  const before = chances();
  assert.equal(added('2027-01-10'), 0);
  for (let turn = 0; turn < 2; turn += 1) {
    await app.learn(on(RESULT, '2027-01-03'));
    assert.deepEqual([added('2027-01-03'), added('2027-01-10')], [0, 8], 'sekiz koşu bir kez sayılır');
  }
  await app.analyze(on(PROGRAM, '2027-01-03'));
  assert.deepEqual(chances(), before);
  app.close();
});
