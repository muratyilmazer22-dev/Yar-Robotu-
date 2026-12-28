// v357.1 — açılışta arşivin yeniden puanlanması, hipodromsuz yabancı kart ve kaybolan geriye dönük kayıt.
const test = require('node:test');
const assert = require('node:assert/strict');
const { session } = require('./app-harness.js');
const cache = require('../lib/archive-outcome-cache');
const fifo = require('../lib/memory-fifo');
const contextual = require('../lib/contextual-learning');
const { loadBacktestRows } = require('../lib/archive-file');

const rows = loadBacktestRows({ scope: 'domestic' }).slice(-60);
const days = [...new Set(rows.map((row) => String(row.race_date).slice(0, 10)))].sort();
const changed = (before, after, list) => new Set(list.filter((row, index) => before[index] !== after[index]).map((row) => String(row.race_date).slice(0, 10)));

test('anahtar: yeni gün eskiyi bozmaz; geçmiş bir satır değişince o gün ve sonrası değişir', async () => {
  assert.ok(days.length >= 3);
  const full = await cache.keysFor({ rows, salt: 's' });
  assert.equal(new Set(full).size, rows.length);
  const older = rows.filter((row) => String(row.race_date).slice(0, 10) < days.at(-1));
  assert.deepEqual(await cache.keysFor({ rows: older, salt: 's' }), full.filter((key, index) => older.includes(rows[index])));

  const target = rows.findIndex((row) => String(row.race_date).slice(0, 10) === days[1]);
  const edited = rows.map((row, index) => (index === target ? { ...row, city: `${row.city}*` } : row));
  assert.deepEqual([...changed(full, await cache.keysFor({ rows: edited, salt: 's' }), rows)].sort(), days.slice(1));
  const personal = await cache.keysFor({ rows, extraRows: [{ race_date: days[1], city: 'X' }], salt: 's' });
  assert.deepEqual([...changed(full, personal, rows)].sort(), days.slice(1), 'kişisel arşiv de geçmiştir');
  assert.equal(changed(full, await cache.keysFor({ rows, salt: 't' }), rows).size, days.length, 'ayar değişince hepsi');
  assert.deepEqual(await cache.keysFor({ rows: [...rows].reverse(), salt: 's' }), [...full].reverse(), 'sıra önemsiz');
});

test('önbellekli sonuç sıfırdan hesaplananla aynıdır ve yalnız yeni gün puanlanır', async (t) => {
  const store = new Map();
  const open = async () => {
    const app = session(new Map());
    t.after(app.close);
    app.sandbox.STORE = store;
    app.sandbox.SCORED = 0;
    app.evaluate(`{
      readArchiveOutcomeMonth = async (month) => new Map(JSON.parse(STORE.get(month) || '[]'));
      writeArchiveOutcomeMonth = async (month, entries) => { STORE.set(month, JSON.stringify(entries)); return true; };
      const real = archiveRowToOutcome; archiveRowToOutcome = (row) => { SCORED += 1; return real(row); };
    }`);
    return app;
  };
  const project = async (app, list) => {
    app.sandbox.ROWS = JSON.stringify(list);
    app.sandbox.SCORED = 0;
    await app.evaluate('{ const list = JSON.parse(ROWS); const scoped = [...list]; projectArchiveOutcomes({ usableArchive: scoped, archiveSource: "file", suspectedCount: 0 }); }');
    return { scored: app.sandbox.SCORED, outcomes: app.evaluate('JSON.stringify(state.outcomes)') };
  };
  const sample = rows.slice(-24);
  const lastDay = String(sample.at(-1).race_date).slice(0, 10);
  const before = sample.filter((row) => String(row.race_date).slice(0, 10) < lastDay);
  assert.ok(before.length && before.length < sample.length);

  const first = await project(await open(), before);
  assert.equal(first.scored, before.length);
  const grown = await project(await open(), sample);
  assert.equal(grown.scored, sample.length - before.length, 'yalnız yeni gün');
  const again = await project(await open(), sample);
  assert.equal(again.scored, 0, 'hiçbiri yeniden puanlanmaz');
  store.clear();
  const fresh = await project(await open(), sample);
  assert.equal(fresh.scored, sample.length);
  assert.equal(grown.outcomes, fresh.outcomes);
  assert.equal(again.outcomes, fresh.outcomes);
});

test('resmî arşiv kopyası geriye dönük kaydı silmez; kullanıcının gerçek sonucu yerini alır', () => {
  const retro = { retrospective: true, date: '2026-12-25', city: 'İzmir', raceNo: 1, sourceKey: 'x:retro' };
  const official = { date: '2026-12-25', city: 'İzmir', raceNo: 1, sourceKey: 'tjk:2026-12-25:izmir:1' };
  const real = { date: '2026-12-25', city: 'İzmir', raceNo: 1, sourceKey: 'x:run' };
  assert.deepEqual(fifo.dropSupersededRetro([retro, official]), [retro, official]);
  assert.deepEqual(fifo.dropSupersededRetro([retro, official, real]), [official, real]);
});

test('hipodromu okunamayan yabancı kart yerli sayılmaz', (t) => {
  const contextualRow = { signals: [{ id: contextual.SIGNALS[0].id, numbers: [1] }] };
  const learned = (outcome) => contextual.recordOutcome(null, { winner: 1, contextual: contextualRow, ...outcome });
  const total = (memory, scope) => Object.values(memory.signals).reduce((sum, bucket) => sum + bucket[scope].samples, 0);
  const abroad = learned({ foreign: true });
  assert.ok(abroad.recorded > 0);
  assert.deepEqual([total(abroad.memory, 'domestic'), total(abroad.memory, 'foreign')], [0, abroad.recorded]);
  assert.equal(total(learned({ countryCode: 'TR' }).memory, 'foreign'), 0);
  const app = session(new Map());
  t.after(app.close);
  const foreign = (prediction, text = '') => {
    app.sandbox.P = JSON.stringify(prediction);
    app.sandbox.T = text;
    return app.evaluate('{ state.bulletins = T ? [{ id: "b", text: T }] : []; predictionIsForeign(JSON.parse(P)); }');
  };
  const card = '1. Koşu 21.30\nMaiden, 1200 m Sentetik, $ 45.000\n1 FAST HORSE 4y 57 J.SMITH';
  assert.equal(foreign({ bulletinRecordId: 'b' }, card), true, 'işaretsiz eski kayıt metinden tanınır');
  assert.equal(foreign({ foreign: true }), true);
  assert.equal(foreign({ countryCode: 'TR', city: 'İzmir', bulletinRecordId: 'b' }, card), false, 'bilinen yerli kart metinle değişmez');
  assert.equal(foreign({}), false, 'kanıt yoksa yabancı denmez');
});

test('ölçüm betikleri numaraları kaymış eski arşivi okumaz', () => {
  const { read } = require('./app-harness.js');
  for (const file of ['blind-backtest', 'pace-ablation', 'domestic-weight-audit']) {
    const source = read(`scripts/${file}.js`).replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(source, /archive-before-import/, file);
    assert.match(source, /loadBacktestRows\(/, file);
  }
});
