// v350 — kör test kapısının sızıntı denetimi. Tam ölçüm v350-blind-foreign/-domestic dosyalarındadır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const gate = require('../scripts/blind-gate');

const read = (name) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'blind', name))));

test('sızıntı yok: kazananlar silinince veya değişince sıralama aynı kalır', () => {
  const sample = read('foreign-cards.json.gz').filter((_, index) => index % 60 === 0);
  const names = (cards) => gate.foreignPools(cards, 1).races.map((race) => race.ranked.map((horse) => [horse.number, horse.score]));
  const blank = sample.map((card) => ({ ...card, winners: {}, payouts: {} }));
  assert.deepEqual(names(sample), names(blank));

  const data = read('domestic-rows.json.gz');
  // Son günün sonuçları ters çevrilir: o günün sıralaması değişmemelidir (yalnız date < koşu günü okunur).
  const last = data.rows.reduce((day, row) => (row.race_date > day ? row.race_date : day), '');
  const flipped = data.rows.map((row) => (row.race_date !== last ? row : {
    ...row, results: { ...row.results, runners: row.results.runners.map((runner, index, all) => ({ ...runner, finishPosition: all.length - index })) }
  }));
  const lastOnly = (rows) => gate.domesticPools({ rows, payouts: {} }, last).races.map((race) => race.ranked.map((horse) => [horse.number, horse.score]));
  assert.ok(lastOnly(data.rows).length > 0);
  assert.deepEqual(lastOnly(flipped), lastOnly(data.rows));
});
