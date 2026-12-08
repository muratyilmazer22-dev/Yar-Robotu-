// Imports the foreign meetings TJK publishes into race_history. The shared TJK importer only
// follows the ten domestic races (city ids 1-10), so the foreign bulletins TJK already stored
// never reached the archive. This script reads those stored bulletins, rebuilds the race with
// real program numbers and finish order, and upserts them next to the domestic rows.
//
// Usage:
//   node scripts/import-foreign-bulletins.js                 (dry run, stored bulletins then bridge)
//   node scripts/import-foreign-bulletins.js --apply
//   node scripts/import-foreign-bulletins.js --from=2026-11-01 --to=2026-11-30 --apply
//   node scripts/import-foreign-bulletins.js --venue="MAHONING VALLEY ABD"
//   node scripts/import-foreign-bulletins.js --source=bridge   (AI Studio read-only bridge)
const { db, pool } = require('../lib/db');
const { raceHistory } = require('../lib/db/schema');
const { and, inArray, sql } = require('drizzle-orm');
const { bulletinToArchiveRaces } = require('../lib/foreign-bulletins');
const { archiveScopeOf, normalizeArchiveRows, TURKISH_COURSE_NAMES } = require('../lib/archive-normalization');
const { assessRaceQuality } = require('../lib/archive-quality');
const { mergeArchiveRecord, partitionRecordsForUpsert, raceKey } = require('../lib/archive-enrichment');
const bridge = require('../lib/bridge-client');
const { bridgeBulletinColumns } = require('../lib/bridge-archive');

function readOption(name, fallback = '') {
  const prefix = `--${name}=`;
  const arg = process.argv.find((value) => value.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : fallback;
}

const APPLY = process.argv.includes('--apply');
const FROM = readOption('from');
const TO = readOption('to');
const VENUE = readOption('venue');
const LIMIT = Number.parseInt(readOption('limit', '0'), 10) || 0;
const SOURCE = (readOption('source', 'auto') || 'auto').toLowerCase();
if (!['auto', 'neon', 'bridge'].includes(SOURCE)) {
  console.error('--source must be auto, neon or bridge.');
  process.exit(1);
}

async function loadNeonBulletins() {
  const clauses = ['is_domestic is false'];
  const params = [];
  if (/^\d{4}-\d{2}-\d{2}$/.test(FROM)) { params.push(FROM); clauses.push(`race_date >= $${params.length}`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(TO)) { params.push(TO); clauses.push(`race_date <= $${params.length}`); }
  if (VENUE) { params.push(VENUE); clauses.push(`hipodrom = $${params.length}`); }
  const limit = LIMIT > 0 ? ` limit ${LIMIT}` : '';
  const { rows } = await pool.query(`
    select id, bulletin_key, hipodrom, race_date::text as race_date, canonical_text, raw_csv, source_url, csv_url
    from public.tjk_result_bulletins
    where ${clauses.join(' and ')}
    order by race_date asc, id asc${limit}
  `, params);
  return rows;
}

// The AI Studio bridge is read-only and pages its bulletins. The rows are mapped to the same
// columns the stored table returns so the rest of the script is source-agnostic.
async function loadBridgeBulletins() {
  const cap = LIMIT > 0 ? LIMIT : Math.min(2000, Number.parseInt(process.env.OPENHANDS_BRIDGE_MAX_BULLETINS, 10) || 1000);
  const pageSize = Math.min(100, cap);
  const rows = [];
  for (let offset = 0; rows.length < cap; offset += pageSize) {
    const page = await bridge.listBulletins({
      isDomestic: false,
      from: FROM || undefined,
      to: TO || undefined,
      limit: pageSize,
      offset
    });
    for (const bulletin of page.bulletins) {
      if (VENUE && bulletin.hipodrom !== VENUE) continue;
      rows.push(bridgeBulletinColumns(bulletin));
      if (rows.length >= cap) break;
    }
    if (page.bulletins.length < pageSize) break;
  }
  return rows;
}

async function loadBulletins() {
  if (SOURCE === 'bridge') return { source: 'bridge', rows: await loadBridgeBulletins() };
  if (SOURCE === 'neon') return { source: 'neon', rows: await loadNeonBulletins() };
  try {
    const rows = await loadNeonBulletins();
    if (rows.length) return { source: 'neon', rows };
  } catch {
    // A missing or unreachable bulletin table falls through to the bridge.
  }
  return { source: 'bridge', rows: await loadBridgeBulletins() };
}

async function loadExistingRows(records) {
  const dates = [...new Set(records.map((record) => record.raceDate))];
  const cities = [...new Set(records.map((record) => record.city))];
  if (!dates.length || !cities.length) return [];
  return db.select({
    raceDate: raceHistory.raceDate,
    city: raceHistory.city,
    raceNo: raceHistory.raceNo,
    program: raceHistory.program,
    results: raceHistory.results,
    sourceUrls: raceHistory.sourceUrls
  }).from(raceHistory)
    .where(and(inArray(raceHistory.raceDate, dates), inArray(raceHistory.city, cities)));
}

async function writeRecords(toWrite) {
  const written = [];
  for (let offset = 0; offset < toWrite.length; offset += 100) {
    const batch = toWrite.slice(offset, offset + 100);
    const saved = await db.insert(raceHistory).values(batch)
      .onConflictDoUpdate({
        target: [raceHistory.raceDate, raceHistory.city, raceHistory.raceNo],
        set: {
          program: sql.raw('excluded.program'),
          results: sql.raw('excluded.results'),
          sourceUrls: sql.raw('excluded.source_urls'),
          importedAt: new Date()
        }
      })
      .returning({ raceDate: raceHistory.raceDate, city: raceHistory.city, raceNo: raceHistory.raceNo });
    written.push(...saved);
  }
  return written;
}

(async () => {
  const { source: bulletinSource, rows: bulletins } = await loadBulletins();
  const report = {
    mode: APPLY ? 'apply' : 'dry-run',
    source: bulletinSource,
    range: { from: FROM || null, to: TO || null, venue: VENUE || null },
    bulletinsRead: bulletins.length,
    bulletinsParsed: 0,
    racesBuilt: 0,
    runnersBuilt: 0,
    unresolved: {},
    qualitySkipped: [],
    inserts: 0,
    updates: 0,
    cities: [],
    foreignRacesInArchive: null
  };

  const records = [];
  for (const bulletin of bulletins) {
    const parsed = bulletinToArchiveRaces(bulletin);
    if (parsed.error) {
      report.unresolved[parsed.error] = (report.unresolved[parsed.error] || 0) + 1;
      const venue = String(bulletin.hipodrom || "?");
      report.unresolvedVenues = report.unresolvedVenues || {};
      report.unresolvedVenues[venue] = (report.unresolvedVenues[venue] || 0) + 1;
      continue;
    }
    report.bulletinsParsed += 1;
    for (const record of parsed.races) {
      const scope = archiveScopeOf(record);
      if (scope !== 'foreign') {
        throw new Error(`${bulletin.bulletin_key} produced a ${scope} record; the foreign import never writes domestic rows`);
      }
      records.push(record);
      report.runnersBuilt += record.program.runners.length;
    }
  }
  report.racesBuilt = records.length;

  const normalized = normalizeArchiveRows(records);
  const existingRows = APPLY ? await loadExistingRows(normalized) : [];
  const { inserts, updates, skipped } = partitionRecordsForUpsert(normalized, existingRows);
  report.inserts = inserts.length;
  report.updates = updates.length;
  report.qualitySkipped = skipped.map((record) => ({
    key: raceKey(record),
    issues: assessRaceQuality(record).issues
  })).slice(0, 20);
  report.qualitySkippedCount = skipped.length;
  report.cities = [...new Set(normalized.map((record) => record.city))].sort().slice(0, 40);

  if (APPLY) {
    const existingByKey = new Map(existingRows.map((row) => [raceKey(row), row]));
    const mergedUpdates = updates.map((record) => mergeArchiveRecord(record, existingByKey.get(raceKey(record))));
    const written = await writeRecords([...inserts, ...mergedUpdates]);
    report.written = written.length;
  }

  const { rows: totals } = await pool.query(`
    select count(*) filter (
             where upper(coalesce(program->>'countryCode', '')) = 'TR'
                or lower(coalesce(program->>'country', '')) in ('türkiye', 'turkiye', 'turkey', 'tr')
                or (coalesce(program->>'country', '') = '' and city = any($1::text[]))
           )::int as domestic,
           count(*)::int as total
    from public.race_history
  `, [TURKISH_COURSE_NAMES]);
  report.domesticRacesInArchive = totals[0].domestic;
  report.foreignRacesInArchive = totals[0].total - totals[0].domestic;

  console.log(JSON.stringify(report, null, 2));
  await pool.end();
})().catch(async (error) => {
  console.error(error);
  await pool.end().catch(() => {});
  process.exit(1);
});
