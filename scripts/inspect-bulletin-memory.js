// Read-only inspection of the shared bulletin tables that the app itself does not read.
// Usage: node scripts/inspect-bulletin-memory.js
const { pool } = require('../lib/db');

async function columns(table) {
  const { rows } = await pool.query(`
    select column_name, data_type
    from information_schema.columns
    where table_schema = 'public' and table_name = $1
    order by ordinal_position
  `, [table]);
  return rows;
}

async function sample(table, where = '', limit = 2) {
  const { rows } = await pool.query(`select * from public."${table}" ${where} limit ${limit}`);
  return rows.map((row) => {
    const copy = {};
    for (const [key, value] of Object.entries(row)) {
      if (value === null) { copy[key] = null; continue; }
      if (typeof value === 'object') { copy[key] = JSON.stringify(value).slice(0, 600); continue; }
      const text = String(value);
      copy[key] = text.length > 600 ? `${text.slice(0, 600)}… (${text.length} chars)` : text;
    }
    return copy;
  });
}

async function main() {
  const report = {};
  for (const table of ['bulletin_memory', 'memory_archive', 'tjk_result_bulletins']) {
    report[table] = { columns: await columns(table) };
    report[table].sample = await sample(table, '', 1).catch((error) => String(error.message));
  }
  const foreign = await pool.query(`
    select distinct hipodrom from public.bulletin_memory
    where hipodrom ilike '%ABD%' or hipodrom ilike '%FRANSA%' or hipodrom ilike '%KANADA%'
       or hipodrom ilike '%MALEZYA%' or hipodrom ilike '%HONG KONG%' or hipodrom ilike '%DUBAI%'
    order by 1 limit 12
  `).catch(() => ({ rows: [] }));
  report.foreignVenues = foreign.rows;
  if (foreign.rows.length) {
    const venue = foreign.rows[0].hipodrom;
    report.foreignSampleVenue = venue;
    report.foreignSample = await sample('bulletin_memory', `where hipodrom = '${String(venue).replace(/'/g, "''")}'`, 1);
  }
  console.log(JSON.stringify(report, null, 2));
}

main()
  .then(() => pool.end())
  .catch((error) => {
    console.error(error);
    pool.end().finally(() => process.exit(1));
  });
