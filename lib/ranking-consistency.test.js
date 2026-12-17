const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { analyzeRace } = require('../scoring');
const { createArchiveIndexes, buildScoringRace } = require('./archive-scoring');
const { normalizeArchiveRows } = require('./archive-normalization');
const { loadBacktestRows } = require('./archive-file');
const { selectionUnits } = require('./ekuri');
const protection = require('./coupon-protection');

const ROOT = path.join(__dirname, '..');

// P0-3: kupon sırası `modelShare` azalan sırada olmalı ki kartta gösterilen "Model %" ile
// kuponun seçtiği at sırası çelişmesin. Test gerçek arşiv koşularıyla çalışır (uydurma veri yok).
function archiveRaces(limit = 50) {
  const raw = loadBacktestRows();
  const rows = normalizeArchiveRows(Array.isArray(raw) ? raw : (raw.rows || []));
  const indexes = createArchiveIndexes(rows);
  const races = [];
  for (const row of rows) {
    if (races.length >= limit) break;
    let scoring;
    try {
      scoring = buildScoringRace(row, indexes);
    } catch (error) {
      continue;
    }
    if (!scoring) continue;
    const ranked = analyzeRace(scoring);
    const list = Array.isArray(ranked) ? ranked : (ranked?.ranked || []);
    if (list.length < 4) continue;
    races.push({ row, ranked: list });
  }
  return races;
}

test('the coupon order is the model-share order on 50 real archive races', () => {
  const races = archiveRaces(50);
  assert.ok(races.length >= 40, `beklenen en az 40 koşu, bulunan ${races.length}`);
  let checked = 0;
  for (const { row, ranked } of races) {
    const ordered = protection.rankUnits(selectionUnits(ranked));
    if (ordered.length < 2) continue;
    checked += 1;
    for (let index = 1; index < ordered.length; index += 1) {
      const previous = Number(ordered[index - 1].modelShare) || 0;
      const current = Number(ordered[index].modelShare) || 0;
      assert.ok(
        previous >= current,
        `${row.race_date} ${row.city} R${row.race_no}: kupon sırası modelShare ile çelişiyor (#${ordered[index - 1].number} %${(previous * 100).toFixed(2)} < #${ordered[index].number} %${(current * 100).toFixed(2)})`
      );
    }
  }
  assert.ok(checked >= 40, `sıralama karşılaştırılan koşu sayısı ${checked}`);
});

test('a higher displayed model share is never placed behind a lower one by the coupon', () => {
  const races = archiveRaces(50);
  let pairs = 0;
  for (const { row, ranked } of races) {
    const ordered = protection.rankUnits(selectionUnits(ranked));
    const position = new Map(ordered.map((unit, index) => [unit.number, index]));
    for (const unit of ordered) {
      for (const other of ordered) {
        if (unit === other) continue;
        const shareA = Number(unit.modelShare) || 0;
        const shareB = Number(other.modelShare) || 0;
        if (shareA <= shareB) continue;
        pairs += 1;
        assert.ok(
          position.get(unit.number) < position.get(other.number),
          `${row.race_date} ${row.city} R${row.race_no}: %${(shareA * 100).toFixed(2)} olan #${unit.number}, %${(shareB * 100).toFixed(2)} olan #${other.number} arkasında`
        );
      }
    }
  }
  assert.ok(pairs > 0, 'en az bir karşılaştırma çifti olmalı');
});

test('rankUnits keeps score and modelShare as deterministic tie-breakers', () => {
  const units = [
    { number: 1, name: 'A', score: 70, modelShare: 0.2 },
    { number: 2, name: 'B', score: 60, modelShare: 0.3 },
    { number: 3, name: 'C', score: 60, modelShare: 0.3 },
    { number: 4, name: 'D', score: 90, modelShare: 0.1 }
  ];
  const ordered = protection.rankUnits(units);
  assert.deepEqual(ordered.map((unit) => unit.number), [2, 3, 1, 4]);
  // Eşit pay + eşit puan → ada göre; girdi sırası değişse de sonuç aynı.
  const shuffled = protection.rankUnits([units[2], units[0], units[3], units[1]]);
  assert.deepEqual(shuffled.map((unit) => unit.number), [2, 3, 1, 4]);
  assert.deepEqual(ordered.map((unit) => unit.modelRank), [1, 2, 3, 4]);
});

test('the model-share order is what the coupon plan actually slices (first N)', () => {
  const races = archiveRaces(6);
  assert.ok(races.length >= 4, `beklenen en az 4 koşu, bulunan ${races.length}`);
  const legs = races.map(({ row, ranked }) => protection.buildLeg(
    { no: Number(row.race_no), distance: Number(row.program?.distance) || 0, surface: row.program?.surface || '' },
    selectionUnits(ranked),
    { foreignContext: false }
  ));
  const picks = protection.legsToPicks(legs);
  for (const pick of picks) {
    const shares = pick.ranked.map((unit) => Number(unit.modelShare) || 0);
    for (let index = 1; index < shares.length; index += 1) {
      assert.ok(shares[index - 1] >= shares[index], `${pick.no}. koşu kupon sırası modelShare ile çelişiyor`);
    }
  }
  assert.ok(path.isAbsolute(ROOT));
});
