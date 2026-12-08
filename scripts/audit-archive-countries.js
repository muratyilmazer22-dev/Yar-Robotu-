// Read-only audit: what is actually stored in the Neon archive, and is any of it foreign?
// Usage: node scripts/audit-archive-countries.js
const { pool } = require('../lib/db');

const VENUE_COLUMN = /^(hipodrom|city|sehir|şehir|venue|track|racetrack|ulke|ülke|country|country_code|countrycode)$/i;

async function tableCounts() {
  const { rows: tables } = await pool.query(`
    select table_schema, table_name
    from information_schema.tables
    where table_schema in ('public')
    order by table_name
  `);
  const counts = [];
  for (const table of tables) {
    const { rows } = await pool.query(`select count(*)::int as rows from "${table.table_schema}"."${table.table_name}"`);
    counts.push({ table: `${table.table_schema}.${table.table_name}`, rows: rows[0].rows });
  }
  return { tables, counts };
}

async function venueColumns(tables) {
  const report = [];
  for (const table of tables) {
    const { rows: columns } = await pool.query(`
      select column_name, data_type
      from information_schema.columns
      where table_schema = $1 and table_name = $2 and data_type in ('text', 'character varying')
      order by ordinal_position
    `, [table.table_schema, table.table_name]);
    const venueColumn = columns.find((column) => VENUE_COLUMN.test(column.column_name));
    if (!venueColumn) continue;
    const name = venueColumn.column_name;
    const { rows } = await pool.query(`
      select "${name}"::text as value, count(*)::int as rows
      from "${table.table_schema}"."${table.table_name}"
      group by 1
      order by rows desc
      limit 40
    `);
    report.push({ table: `${table.table_schema}.${table.table_name}`, column: name, values: rows });
  }
  return report;
}

async function raceHistoryBreakdown() {
  const summary = await pool.query(`
    select count(*)::int as races,
           count(distinct city)::int as cities,
           count(distinct race_date)::int as race_days,
           min(race_date)::text as first_date,
           max(race_date)::text as last_date,
           count(*) filter (where upper(coalesce(program->>'countryCode', '')) = 'TR')::int as turkish_rows
    from public.race_history
  `);
  const byCountry = await pool.query(`
    select coalesce(nullif(program->>'countryCode', ''), '(yok)') as country_code,
           coalesce(nullif(program->>'country', ''), '(yok)') as country,
           count(*)::int as races
    from public.race_history
    group by 1, 2
    order by races desc
  `);
  const byCity = await pool.query(`
    select city,
           coalesce(nullif(program->>'countryCode', ''), '(yok)') as country_code,
           count(*)::int as races
    from public.race_history
    group by 1, 2
    order by races desc
  `);
  return { summary: summary.rows[0], byCountry: byCountry.rows, byCity: byCity.rows };
}

async function main() {
  const { tables, counts } = await tableCounts();
  const report = {
    tables: counts,
    raceHistory: await raceHistoryBreakdown(),
    venueColumns: await venueColumns(tables)
  };
  console.log(JSON.stringify(report, null, 2));
}

main()
  .then(() => pool.end())
  .catch((error) => {
    console.error(error);
    pool.end().finally(() => process.exit(1));
  });
