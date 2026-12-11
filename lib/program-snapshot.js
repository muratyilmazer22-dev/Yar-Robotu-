// TJK publishes the program CSV (form, KGS, s20, best time, extra kilos) only on race day: the
// program page for a past date is an empty shell. The daily archive import runs after the races,
// so it must read the program captured earlier that day. This module stores that capture.
const TABLE = 'tjk_program_snapshots';

function snapshotKey(date, city) {
  return `program:${String(date || '').slice(0, 10)}:${String(city || '').trim().toLocaleUpperCase('tr-TR')}`;
}

function snapshotRow({ date, city, csvUrl = '', csv = '' }) {
  const isoDate = String(date || '').slice(0, 10);
  return {
    snapshotKey: snapshotKey(isoDate, city),
    raceDate: isoDate,
    city: String(city || '').trim(),
    csvUrl: String(csvUrl || ''),
    rawCsv: String(csv || ''),
    byteLength: String(csv || '').length
  };
}

function insertSql() {
  return `insert into public.${TABLE} (snapshot_key, race_date, city, csv_url, raw_csv, fetched_at)
values ($1, $2, $3, $4, $5, now())
on conflict (snapshot_key) do update set
  csv_url = excluded.csv_url,
  raw_csv = excluded.raw_csv,
  fetched_at = now()`;
}

function selectSql() {
  return `select raw_csv from public.${TABLE} where snapshot_key = $1`;
}

async function storeProgramSnapshot(query, row) {
  if (typeof query !== 'function' || !row?.snapshotKey || !row.rawCsv) return false;
  await query(insertSql(), [row.snapshotKey, row.raceDate, row.city, row.csvUrl, row.rawCsv]);
  return true;
}

async function readProgramSnapshot(query, date, city) {
  if (typeof query !== 'function') return '';
  const { rows } = await query(selectSql(), [snapshotKey(date, city)]);
  return rows?.[0]?.raw_csv || '';
}

// Live program page first (it only exists on race day); the stored capture is the fallback for a
// result run that happens later. Every successful live read refreshes the capture.
async function loadProgramCsv(deps, { date, city, cityId, url }) {
  const { fetchText, parseCsvLink, query, warnings = [] } = deps || {};
  if (typeof fetchText === 'function' && url) {
    try {
      const html = await fetchText(url);
      const csvUrl = typeof parseCsvLink === 'function' ? parseCsvLink(html) : '';
      if (csvUrl) {
        const csv = await fetchText(csvUrl, 'text/csv,text/plain,*/*');
        if (csv) {
          try {
            await storeProgramSnapshot(query, snapshotRow({ date, city, csvUrl, csv }));
          } catch (error) {
            warnings.push(`${date} ${city}: program snapshot not stored (${error.message}).`);
          }
          return { csv, source: 'live' };
        }
      }
    } catch (error) {
      warnings.push(`${date} ${city}: TJK program page unavailable (${error.message}).`);
    }
  }
  try {
    const csv = await readProgramSnapshot(query, date, city);
    if (csv) return { csv, source: 'snapshot' };
  } catch (error) {
    warnings.push(`${date} ${city}: program snapshot unreadable (${error.message}).`);
  }
  return null;
}

module.exports = { TABLE, snapshotKey, snapshotRow, insertSql, selectSql, storeProgramSnapshot, readProgramSnapshot, loadProgramCsv };
