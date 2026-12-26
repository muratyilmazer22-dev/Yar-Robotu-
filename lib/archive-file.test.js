const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const {
  PAGE_LIMIT,
  loadArchiveData,
  loadArchiveRows,
  filterArchiveRows,
  summarizeArchiveRows,
  loadBacktestRows,
  resolveArchiveFilePath
} = require('./archive-file');

test('the committed snapshot is a domestic archive with quality metadata', () => {
  const file = resolveArchiveFilePath();
  assert.ok(file && file.endsWith(path.join('data', 'archive-domestic.json.gz')));
  const data = loadArchiveData();
  assert.ok(data && data.rows.length >= 1000);
  assert.equal(data.meta.rows, data.rows.length);
  // v351: bütün satırlar TJK'nın resmî sonuç + program CSV'lerinden yeniden kuruldu.
  assert.equal(data.meta.complete, true);
  assert.equal(data.meta.eligible, data.rows.length, 'doğrulanamayan koşu dosyaya girmez');
  assert.ok(data.rows.length >= 2000, `${data.rows.length}`);
  assert.equal(PAGE_LIMIT, 500);
});

test('scope, city and country filters mirror the archive API', () => {
  const rows = loadArchiveRows();
  assert.equal(filterArchiveRows(rows, { scope: 'domestic' }).length, rows.length);
  const adana = filterArchiveRows(rows, { city: 'adana' });
  assert.ok(adana.length > 0);
  assert.ok(adana.every((row) => row.city.toLocaleLowerCase('tr-TR') === 'adana'));
  assert.equal(filterArchiveRows(rows, { scope: 'foreign' }).length, 0);
  assert.equal(filterArchiveRows(rows, { country: 'Türkiye' }).length, rows.length);
  assert.equal(filterArchiveRows(rows, { date: '2026-12-06' }).length > 0, true);
});

test('no committed race names the wrong winner (v351: 105 kaymış koşu temizlendi)', () => {
  const seconds = (value) => {
    const match = String(value || '').match(/^(\d+)[.:](\d{2})[.:](\d{2})$/);
    return match ? Number(match[1]) * 60 + Number(match[2]) + Number(match[3]) / 100 : null;
  };
  const wrong = loadArchiveRows().filter((row) => {
    const timed = row.results.runners.map((runner) => ({ runner, time: seconds(runner.time) })).filter((item) => item.time);
    if (!timed.length) return false;
    const winner = timed.find((item) => Number(item.runner.finishPosition) === 1);
    return winner && winner.time > Math.min(...timed.map((item) => item.time));
  });
  // İki koşuda TJK'nın kendi derece yazımı terstir; GANYAN(5) ödemesi kazananı doğruluyor.
  assert.deepEqual(wrong.map((row) => `${row.race_date} ${row.city} ${row.race_no}`).sort(), ['2026-10-17 Diyarbakır 6', '2026-10-24 İzmir 9']);
  for (const row of loadArchiveRows()) {
    const names = new Map(row.program.runners.map((runner) => [Number(runner.horseNumber), runner.name]));
    for (const runner of row.results.runners) assert.equal(names.get(Number(runner.horseNumber)), runner.name, `${row.race_date} ${row.city} ${row.race_no}`);
  }
});

test('the summary counts the same rows and reports the date range', () => {
  const rows = loadArchiveRows();
  const summary = summarizeArchiveRows(rows);
  assert.equal(summary.total, rows.length);
  assert.equal(summary.domesticCount, rows.length);
  assert.equal(summary.foreignCount, 0);
  assert.match(summary.firstDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(summary.lastDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(summary.venues.length > 0);
});

test('a complete snapshot now feeds the backtest (the numbering repair replaced the partial seed)', () => {
  const rows = loadBacktestRows({ from: '2026-09-01', to: '2026-12-06', scope: 'domestic', limit: 10 });
  assert.ok(Array.isArray(rows) && rows.length === 10, 'tam dosya geri testi beslemeli');
  assert.ok(rows.every((row) => row.city && row.race_date && row.race_no), 'satırlar gerçek arşiv alanları taşımalı');
});

test('a complete export feeds the backtest in chronological order', () => {
  const row = (date, no) => ({
    city: 'Adana',
    race_date: date,
    race_no: no,
    program: {
      countryCode: 'TR',
      country: 'Türkiye',
      runners: [
        { horseNumber: 1, name: 'ALFA', weight: 55 },
        { horseNumber: 2, name: 'BETA', weight: 56 }
      ]
    },
    results: {
      runners: [
        { horseNumber: 1, name: 'ALFA', finishPosition: 1 },
        { horseNumber: 2, name: 'BETA', finishPosition: 2 }
      ]
    },
    sourceUrls: { tjk: 'https://www.tjk.org/' }
  });
  const file = path.join(os.tmpdir(), `archive-complete-${process.pid}.json.gz`);
  const rows = [row('2026-12-01', 1), row('2026-12-02', 1)];
  fs.writeFileSync(file, zlib.gzipSync(JSON.stringify({ meta: { complete: true, rows: 2 }, rows })));
  try {
    const backtest = loadBacktestRows({ from: '2026-12-01', to: '2026-12-02', scope: 'domestic', limit: 10, filePath: file });
    assert.equal(backtest.length, 2);
    assert.equal(backtest[0].race_date, '2026-12-01');
    assert.equal(backtest[1].race_date, '2026-12-02');
  } finally {
    fs.rmSync(file, { force: true });
  }
});
