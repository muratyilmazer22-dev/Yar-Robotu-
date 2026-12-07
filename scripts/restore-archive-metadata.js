const fs = require('node:fs');
const { db, pool } = require('../lib/db');
const { raceHistory } = require('../lib/db/schema');
const { mergeArchiveRecord, raceKey } = require('../lib/archive-enrichment');
const { and, gte, lte, sql } = require('drizzle-orm');

function readRows(path) {
  const raw = JSON.parse(fs.readFileSync(path, 'utf8'));
  return Array.isArray(raw) ? raw : Array.isArray(raw.rows) ? raw.rows : [];
}

(async () => {
  const path = process.argv[2];
  if (!path) throw new Error('Usage: node scripts/restore-archive-metadata.js <snapshot.json>');
  const oldRows = readRows(path);
  const dates = oldRows
    .map((row) => String(row.race_date || row.raceDate || '').slice(0, 10))
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    .sort();
  if (!dates.length) throw new Error('Snapshot has no dated races.');
  const from = dates[0];
  const to = dates[dates.length - 1];
  const current = await db.select({
    raceDate: raceHistory.raceDate,
    city: raceHistory.city,
    raceNo: raceHistory.raceNo,
    program: raceHistory.program,
    results: raceHistory.results,
    sourceUrls: raceHistory.sourceUrls
  }).from(raceHistory).where(and(gte(raceHistory.raceDate, from), lte(raceHistory.raceDate, to)));
  const byKey = new Map(current.map((row) => [raceKey(row), row]));
  const updates = [];
  let matched = 0;
  let missing = 0;
  for (const old of oldRows) {
    const row = byKey.get(raceKey(old));
    if (!row) {
      missing += 1;
      continue;
    }
    matched += 1;
    const merged = mergeArchiveRecord(row, old);
    if (JSON.stringify(merged.program) !== JSON.stringify(row.program)
      || JSON.stringify(merged.results) !== JSON.stringify(row.results)) {
      updates.push(merged);
    }
  }
  for (let offset = 0; offset < updates.length; offset += 100) {
    const batch = updates.slice(offset, offset + 100);
    await db.insert(raceHistory).values(batch).onConflictDoUpdate({
      target: [raceHistory.raceDate, raceHistory.city, raceHistory.raceNo],
      set: {
        program: sql.raw('excluded.program'),
        results: sql.raw('excluded.results'),
        importedAt: new Date()
      }
    });
  }
  const after = await db.select({ program: raceHistory.program }).from(raceHistory)
    .where(and(gte(raceHistory.raceDate, from), lte(raceHistory.raceDate, to)));
  const coverage = after.reduce((acc, row) => {
    if (row.program?.weather) acc.weather += 1;
    if (row.program?.trackCondition) acc.track += 1;
    return acc;
  }, { weather: 0, track: 0 });
  console.log(JSON.stringify({
    from,
    to,
    snapshotRows: oldRows.length,
    matched,
    missing,
    updated: updates.length,
    archiveRows: after.length,
    weatherCoverage: coverage.weather,
    trackCoverage: coverage.track
  }, null, 2));
  await pool.end();
})().catch(async (error) => {
  console.error(error);
  await pool.end().catch(() => {});
  process.exitCode = 1;
});
