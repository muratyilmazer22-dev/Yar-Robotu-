// Read-only audit: what is actually stored in the Neon archive, and is any of it foreign?
// Usage: node scripts/audit-archive-countries.js
const { pool } = require('../lib/db');

async function main() {
  const tables = await pool.query(`
    select table_schema, table_name
    from information_schema.tables
    where table_schema not in ('pg_catalog', 'information_schema')
    order by table_schema, table_name
  `);

  const counts = [];
  for (const table of tables.rows) {
    try {
      const { rows } = await pool.query(`select count(*)::int as rows from "${table.table_schema}"."${table.table_name}"`);
      counts.push(`${table.table_schema}.${table.table_name}: ${rows[0].rows}`);
    } catch (error) {
      counts.push(`${table.table_schema}.${table.table_name}: unreadable (${error.message})`);
    }
  }

  const country = await pool.query(`
    select coalesce(nullif(program->>'countryCode', ''), '(yok)') as country_code,
           coalesce(nullif(program->>'country', ''), '(yok)') as country,
           count(*)::int as races,
           min(race_date)::text as first_date,
           max(race_date)::text as last_date
    from public.race_history
    group by 1, 2
    order by races desc
  `);

  const cities = await pool.query(`
    select city,
           coalesce(nullif(program->>'countryCode', ''), '(yok)') as country_code,
           count(*)::int as races
    from public.race_history
    group by 1, 2
    order by races desc
    limit 60
  `);

  const summary = await pool.query(`
    select count(*)::int as races,
           count(distinct city)::int as cities,
           count(distinct race_date)::int as race_days,
           min(race_date)::text as first_date,
           max(race_date)::text as last_date,
           count(*) filter (where upper(coalesce(program->>'countryCode', '')) = 'TR')::int as turkish_rows
    from public.race_history
  `);

  console.log(JSON.stringify({
    tables: counts,
    raceHistorySummary: summary.rows[0],
    byCountry: country.rows,
    byCity: cities.rows
  }, null, 2));
}

main()
  .then(() => pool.end())
  .catch((error) => {
    console.error(error);
    pool.end().finally(() => process.exit(1));
  });
