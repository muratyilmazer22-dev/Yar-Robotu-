const test = require('node:test');
const assert = require('node:assert/strict');
const {
  snapshotKey,
  snapshotRow,
  insertSql,
  selectSql,
  storeProgramSnapshot,
  readProgramSnapshot
} = require('./program-snapshot');

function fakeQuery() {
  const calls = [];
  const store = new Map();
  const query = async (sql, params) => {
    calls.push({ sql, params });
    if (/^insert/i.test(sql.trim())) { store.set(params[0], params[4]); return { rows: [] }; }
    if (/^select/i.test(sql.trim())) return { rows: store.has(params[0]) ? [{ raw_csv: store.get(params[0]) }] : [] };
    return { rows: [] };
  };
  return { query, calls, store };
}

test('the snapshot key is date + venue, independent of letter case and padding', () => {
  assert.equal(snapshotKey('2026-12-11', 'İzmir'), snapshotKey('2026-12-11T00:00:00Z', ' izmir '));
  assert.equal(snapshotKey('2026-12-11', 'Bursa'), 'program:2026-12-11:BURSA');
});

test('a captured program is stored and read back for the same meeting', async () => {
  const { query, calls } = fakeQuery();
  const row = snapshotRow({ date: '2026-12-11', city: 'Bursa', csvUrl: 'https://cdn/x.csv', csv: 'At No;At İsmi\n1;TEST\n' });
  assert.equal(await storeProgramSnapshot(query, row), true);
  assert.match(calls[0].sql, /on conflict \(snapshot_key\) do update/);
  assert.equal(calls[0].params[0], 'program:2026-12-11:BURSA');
  assert.equal(calls[0].params[4], 'At No;At İsmi\n1;TEST\n');
  assert.equal(await readProgramSnapshot(query, '2026-12-11', 'Bursa'), 'At No;At İsmi\n1;TEST\n');
});

test('an empty capture is refused and a missing snapshot reads as empty', async () => {
  const { query, calls } = fakeQuery();
  assert.equal(await storeProgramSnapshot(query, snapshotRow({ date: '2026-12-11', city: 'Bursa', csv: '' })), false);
  assert.equal(calls.length, 0);
  assert.equal(await readProgramSnapshot(query, '2026-12-12', 'Bursa'), '');
});

test('the SQL targets the snapshot table and never interpolates values', () => {
  assert.match(insertSql(), /public\.tjk_program_snapshots/);
  assert.match(insertSql(), /\$1, \$2, \$3, \$4, \$5/);
  assert.match(selectSql(), /where snapshot_key = \$1/);
});

const { loadProgramCsv } = require('./program-snapshot');
const { parseCsvLink } = require('./tjk-csv');

test('a live program page is used and captured for the later result run', async () => {
  const { query, store } = fakeQuery();
  const html = '<a href="/x/GunlukYarisProgrami/11.12.2026-Bursa-GunlukYarisProgrami-TR.csv">CSV</a>';
  const csv = 'At No;At İsmi\n1;DRAGON VICTORY\n';
  const fetchText = async (url) => (url.endsWith('.csv') ? csv : html);
  const loaded = await loadProgramCsv({ fetchText, parseCsvLink, query }, { date: '2026-12-11', city: 'Bursa', cityId: '4', url: 'https://www.tjk.org/program' });
  assert.equal(loaded.source, 'live');
  assert.equal(loaded.csv, csv);
  assert.equal(store.get('program:2026-12-11:BURSA'), csv);
});

test('a past-date program page (empty shell) falls back to the stored capture', async () => {
  const { query, store } = fakeQuery();
  store.set('program:2026-12-11:BURSA', 'At No;At İsmi\n1;ESKİ KAYIT\n');
  const fetchText = async () => '<html>Yarış Programı</html>';
  const loaded = await loadProgramCsv({ fetchText, parseCsvLink, query }, { date: '2026-12-11', city: 'Bursa', cityId: '4', url: 'https://www.tjk.org/program' });
  assert.equal(loaded.source, 'snapshot');
  assert.match(loaded.csv, /ESKİ KAYIT/);
});

test('without a live page or a capture the loader returns null and records why', async () => {
  const { query } = fakeQuery();
  const warnings = [];
  const fetchText = async () => { throw new Error('HTTP 500'); };
  const loaded = await loadProgramCsv({ fetchText, parseCsvLink, query, warnings }, { date: '2026-12-11', city: 'Bursa', cityId: '4', url: 'https://www.tjk.org/program' });
  assert.equal(loaded, null);
  assert.match(warnings.join(' '), /program page unavailable/);
});
