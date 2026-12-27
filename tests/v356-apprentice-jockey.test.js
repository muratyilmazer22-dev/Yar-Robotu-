// Çırak eki: TJK sayfası "E.AKPINAR AP", resmî arşiv "E.AKPINAR" yazar. İkisi aynı jokeydir.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { read, session } = require('./app-harness.js');
const gate = require('../scripts/blind-gate');
const context = require('../lib/race-context');
const support = require('../lib/intelligence/support');
const relations = require('../lib/race-relations');
const engine = require('../lib/v309-engine');
const { normalizeArchiveRows } = require('../lib/archive-normalization');

const DAY = '2026-12-02';
const open = (name) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '../fixtures/blind', name))));
const data = open('domestic-rows.json.gz');
const apprentices = open('apprentices.json.gz');
const history = normalizeArchiveRows(data.rows.filter((row) => row.race_date < DAY)).map((row) => ({ ...row, sourceUrls: { tjk: 'https://www.tjk.org/' } }));

test('ek yalnız adın sonundaysa atılır, adın kendisi değişmez', () => {
  for (const [name, expected] of [['E.AKPINAR AP', 'e akpinar'], ['E.AKPINAR', 'e akpinar'], ['M.ÇELİK APApranti', 'm celik'], ['K.ÇIRAK', 'k cirak'], ['AP.KAYA', 'ap kaya'], ['AP', 'ap'], [null, '']]) {
    assert.equal(context.jockeyKey(name), expected);
    assert.equal(support.jockeyKey(name).toLowerCase(), expected);
  }
});

test('dört arama yeri de çırağın geçmişini ekli ve eksiz aynı bulur', () => {
  const index = context.createIndex(history);
  const stats = support.createArchiveStats(history);
  const v309 = engine.buildIndex(history);
  const starts = relations.createIndex(history);
  const plain = 'E.AKPINAR';
  const marked = `${plain} AP`;
  const fit = (jockey) => context.scoreForHorse(index, 'YOK', { city: 'İstanbul', jockey }, DAY).jockeyFit;
  assert.ok(Number.isFinite(fit(plain)));
  assert.equal(fit(marked), fit(plain));
  const rate = (jockey) => v309.rateOf('jockey', jockey, DAY, engine.configFor?.({}) ?? {});
  assert.ok(rate(plain).starts > 0);
  assert.deepEqual(rate(marked), rate(plain));
  assert.ok(stats.jockeyStats.get(support.jockeyKey(marked)));
  const row = history.find((item) => item.program.runners.some((runner) => runner.jockey === plain));
  const name = row.program.runners.find((runner) => runner.jockey === plain).name;
  const pair = (jockey) => relations.scoreHorseJockeyPair(starts, { name, jockey }, row.program.raceType, DAY);
  assert.ok(pair(plain).starts > 0);
  assert.deepEqual(pair(marked), pair(plain));
});

test('gerçek bülten yapıştırılınca çırak jokeyin geçmişi puana girer ve kör testle aynıdır', async (t) => {
  const app = session(new Map());
  t.after(() => app.close());
  await app.boot();
  app.sandbox.ROWS = JSON.stringify(history);
  app.evaluate('syncedRaceHistoryRows = JSON.parse(ROWS); rebuildHistoricalIndexes()');
  await app.analyze(read('fixtures/days/2026-12-02-istanbul.csv').replace(/;(\d):(\d\d\.\d\d)(?=\s*$)/gm, ';$1.$2'));
  const live = app.json('lastParsedRaces.flatMap((race) => scoreRace(race).map((horse) => [`${race.no}|${Number(horse.number)}`, horse.jockey, horse.features.jockeyFit ?? null]))');
  const measured = new Map(gate.domesticPools(data, '', (date, city) => date === DAY && city === 'İstanbul').races
    .flatMap((race) => race.ranked.map((horse) => [`${race.key.split('|')[2]}|${Number(horse.number ?? horse.horseNumber ?? horse.no)}`, [horse.jockey, horse.features?.jockeyFit ?? null]])));
  const riders = live.filter(([key, jockey]) => measured.has(key) && / AP$/.test(jockey));
  assert.ok(riders.length >= 15, `çırak binişi: ${riders.length}`);
  assert.ok(riders.filter(([, , fit]) => fit !== null).length >= riders.length * 0.8, 'çırakların geçmişi bulunmalı');
  for (const [key, jockey, fit] of live) if (measured.has(key)) assert.deepEqual(measured.get(key), [jockey, fit], key);
});

test('kör testin çırak listesi resmî programla sınırlı ve arşivdeki atlara bağlı', () => {
  const known = new Set(data.rows.flatMap((row) => row.program.runners.map((horse) => `${row.race_date}|${row.city}|${row.race_no}|${Number(horse.horseNumber)}`)));
  const marked = Object.entries(apprentices).flatMap(([card, races]) => Object.entries(races).flatMap(([no, horses]) => horses.map((horse) => `${card}|${no}|${horse}`)));
  assert.equal(marked.length, 5551);
  assert.ok(marked.every((key) => known.has(key)));
});
