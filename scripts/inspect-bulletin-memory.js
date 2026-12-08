// Read-only inspection of the shared archive tables that the app itself does not read.
// Usage: node scripts/inspect-bulletin-memory.js
const { pool } = require('../lib/db');

const FORMAT_REPORT = {};

async function q(label, sql, params = []) {
  try {
    const { rows } = await pool.query(sql, params);
    FORMAT_REPORT[label] = rows;
  } catch (error) {
    FORMAT_REPORT[label] = `ERROR: ${error.message}`;
  }
}

async function main() {
  await q('bulletinMemoryBySourceType', `select source_type, count(*)::int rows, count(distinct hipodrom)::int venues from public.bulletin_memory group by 1 order by 2 desc`);
  await q('bulletinMemoryVenues', `select hipodrom, count(*)::int rows, min(race_date) first_date, max(race_date) last_date from public.bulletin_memory group by 1 order by 2 desc limit 80`);
  await q('tjkResultBulletinsByDomestic', `select is_domestic, count(*)::int rows, count(distinct hipodrom)::int venues, min(race_date)::text first_date, max(race_date)::text last_date from public.tjk_result_bulletins group by 1`);
  await q('tjkResultBulletinsForeignVenues', `select hipodrom, sehir_id, count(*)::int rows from public.tjk_result_bulletins where is_domestic is false group by 1,2 order by 3 desc limit 40`);
  await q('tjkResultBulletinsSample', `select bulletin_key, race_date::text, hipodrom, race_count, runner_count, source_url, csv_url, left(canonical_text, 1200) canonical_sample, left(raw_csv, 600) csv_sample from public.tjk_result_bulletins where is_domestic is false order by race_date desc limit 1`);
  await q('memoryArchiveByCategory', `select category, source, count(*)::int rows from public.memory_archive group by 1,2 order by 3 desc limit 12`);
  await q('memoryArchivePayloadKeys', `select key, count(*)::int rows from public.memory_archive, jsonb_object_keys(payload) as key group by 1 order by 2 desc limit 30`);
  await q('memoryArchiveVenues', `select payload->>'hipodrom' as venue, count(distinct (payload->>'date')||'|'||(payload->>'race_no'))::int as races, count(*)::int as horses from public.memory_archive where category = 'historical_races' group by 1 order by 2 desc limit 40`);
  await q('bulletinMemoryForeignSample', `select hipodrom, race_date, left(source_text, 1500) sample from public.bulletin_memory where hipodrom like '%ABD' order by race_date desc limit 1`);
  await q('bulletinMemoryDomesticSample', `select hipodrom, race_date, left(source_text, 900) sample from public.bulletin_memory where hipodrom in ('ISTANBUL','IZMIR','ADANA') order by race_date desc limit 1`);
  console.log(JSON.stringify(FORMAT_REPORT, null, 2));
}

main()
  .then(() => pool.end())
  .catch((error) => {
    console.error(error);
    pool.end().finally(() => process.exit(1));
  });
