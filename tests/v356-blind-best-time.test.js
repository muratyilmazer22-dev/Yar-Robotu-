// Kör test, bültendeki En İyi Derece'yi canlıdaki gibi kullanır; boş derece boş kalır, başka mesafeden tahmin edilmez.
// Kanıt: aynı resmî gün gerçek uygulamaya yapıştırılır, derece ölçütü at at karşılaştırılır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { read, session } = require('./app-harness.js');
const gate = require('../scripts/blind-gate');
const { normalizeArchiveRows } = require('../lib/archive-normalization');

const DAY = '2026-12-02';
const CITY = 'İstanbul';
const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '../fixtures/blind/domestic-rows.json.gz'))));
const meeting = (rows) => gate.domesticPools({ ...data, rows }, '', (date, city) => date === DAY && city === CITY).races;
const numberOf = (horse) => Number(horse.number ?? horse.horseNumber ?? horse.no);
const signals = (races) => new Map(races.flatMap((race) => race.ranked.map((horse) => [`${race.key.split('|')[2]}|${numberOf(horse)}`, [horse.features?.timeFit ?? null, horse.v301?.estimatedTime ?? null]])));
const measured = signals(meeting(data.rows));

test('derece ölçütü canlı uygulamadakiyle at at aynı; eksik dereceye tahmin yazılmaz', async (t) => {
  const app = session(new Map());
  t.after(() => app.close());
  await app.boot();
  app.sandbox.ROWS = JSON.stringify(normalizeArchiveRows(data.rows.filter((row) => row.race_date < DAY)).map((row) => ({ ...row, sourceUrls: { tjk: 'https://www.tjk.org/' } })));
  app.evaluate('syncedRaceHistoryRows = JSON.parse(ROWS); rebuildHistoricalIndexes()');
  // TJK sayfası dereceyi "1.17.88" yazar; resmî dosya "1:17.88".
  await app.analyze(read('fixtures/days/2026-12-02-istanbul.csv').replace(/;(\d):(\d\d\.\d\d)(?=\s*$)/gm, ';$1.$2'));
  const live = app.json('lastParsedRaces.flatMap((race) => scoreRace(race).map((horse) => [`${race.no}|${Number(horse.number)}`, horse.features.timeFit ?? null, horse.v301?.estimatedTime ?? null]))');
  let compared = 0;
  for (const [key, timeFit] of live) {
    if (!measured.has(key)) continue;
    compared += 1;
    assert.equal(measured.get(key)[0], timeFit, `${key} derece ölçütü`);
    assert.equal(measured.get(key)[1], null, `${key} tahmin`);
  }
  assert.ok(compared > 80, `karşılaştırılan at: ${compared}`);
  assert.ok(live.every(([, , estimate]) => estimate === null), 'tahmini derece yazılmaz');
});

test('bültendeki derece ölçüme girer', () => {
  const without = signals(meeting(data.rows.map((row) => (row.race_date !== DAY ? row : { ...row, program: { ...row.program, runners: row.program.runners.map((horse) => ({ ...horse, bestTime: '' })) } }))));
  assert.ok([...measured].some(([key, [timeFit]]) => timeFit !== null && without.get(key)[0] === null), 'yalnız derecesiyle ölçüt alan at olmalı');
});

test('o günün ve sonrasının dereceleri ölçüme sızmaz', () => {
  const hidden = data.rows.map((row) => (row.race_date < DAY ? row : {
    ...row, program: { ...row.program, runners: row.program.runners.map((horse) => ({ ...horse, time: '0:59.00' })) }, results: { ...row.results, runners: row.results.runners.map((horse) => ({ ...horse, time: '0:59.00' })) }
  }));
  assert.deepEqual(signals(meeting(hidden)), measured);
});
