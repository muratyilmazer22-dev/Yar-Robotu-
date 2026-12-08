// Read-only inspection of the shared archive tables that the app itself does not read.
// Usage: node scripts/inspect-bulletin-memory.js [fixture]
const { pool } = require('../lib/db');

async function fixtures() {
  const { rows } = await pool.query(`
    select hipodrom, race_date::text as race_date, race_count, runner_count,
           canonical_text, raw_csv, source_url, csv_url, bulletin_key
    from public.tjk_result_bulletins
    where is_domestic is false
      and hipodrom in ('MAHONING VALLEY ABD', 'LINGFIELD BIRLESIK KRALLIK')
    order by hipodrom, race_date desc
  `);
  const picked = [];
  const seen = new Set();
  for (const row of rows) {
    if (seen.has(row.hipodrom)) continue;
    seen.add(row.hipodrom);
    picked.push(row);
  }
  console.log(JSON.stringify(picked, null, 2));
}

async function summary() {
  const out = {};
  const q = async (label, sql) => {
    const { rows } = await pool.query(sql);
    out[label] = rows;
  };
  await q('counts', `select is_domestic, count(*)::int rows from public.tjk_result_bulletins group by 1`);
  await q('dateRange', `select min(race_date)::text first_date, max(race_date)::text last_date, count(distinct race_date)::int race_days from public.tjk_result_bulletins where is_domestic is false`);
  await q('sample', `select bulletin_key, hipodrom, race_date::text, race_count, runner_count from public.tjk_result_bulletins where is_domestic is false order by race_date desc limit 3`);
  console.log(JSON.stringify(out, null, 2));
}

(process.argv[2] === 'fixture' ? fixtures() : summary())
  .then(() => pool.end())
  .catch((error) => {
    console.error(error);
    pool.end().finally(() => process.exit(1));
  });
