const { getPage, parseCityLinks, parseRacePage, dateToTjk } = require('../import-tjk-history');
const { assessRaceQuality } = require('../lib/archive-quality');
const { partitionRecordsForUpsert, raceKey } = require('../lib/archive-enrichment');
const { db, pool } = require('../lib/db');
const { raceHistory } = require('../lib/db/schema');
const { and, gte, lte } = require('drizzle-orm');

const ORIGIN = 'https://www.tjk.org';

(async () => {
  const date = process.argv[2] || '2026-12-06';
  const cityName = process.argv[3] || 'Adana';
  const indexUrl = `${ORIGIN}/TR/YarisSever/Info/Page/GunlukYarisSonuclari?QueryParameter_Tarih=${dateToTjk(date)}`;
  const index = await getPage(indexUrl);
  const links = parseCityLinks(index);
  const link = links.find((entry) => entry.city.toLocaleLowerCase('tr-TR').includes(cityName.toLocaleLowerCase('tr-TR'))) || links[0];
  if (!link) {
    console.log('no city link', links);
    return;
  }
  const html = await getPage(link.url);
  const table = html.match(/<table\b[^>]*summary="Kosular"[^>]*>[\s\S]*?<\/table>/i)?.[0] || '';
  console.log('city', link.city, 'url', link.url, 'tableLength', table.length);
  const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map((row) => [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => cell[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()))
    .filter((row) => row.length >= 12);
  for (const row of rows.slice(0, 4)) {
    console.log('ROW', JSON.stringify(row.slice(0, 16)));
  }
  const races = parseRacePage(html, date, link.city, link.url);
  for (const race of races.slice(0, 2)) {
    console.log('PARSED', race.raceNo, assessRaceQuality(race).issues, JSON.stringify(race.program.runners.map((runner) => ({ no: runner.no, name: runner.name }))));
    console.log('RESULT', JSON.stringify(race.results.runners.map((runner) => ({ no: runner.no, place: runner.finishPosition, name: runner.name }))));
  }
  const existingRows = await db.select({
    raceDate: raceHistory.raceDate,
    city: raceHistory.city,
    raceNo: raceHistory.raceNo,
    program: raceHistory.program,
    results: raceHistory.results
  }).from(raceHistory).where(and(gte(raceHistory.raceDate, date), lte(raceHistory.raceDate, date)));
  const partition = partitionRecordsForUpsert(races, existingRows);
  console.log('PARTITION', { inserts: partition.inserts.length, updates: partition.updates.length, skipped: partition.skipped.length });
  for (const record of partition.skipped.slice(0, 3)) {
    const old = existingRows.find((row) => raceKey(row) === raceKey(record));
    console.log('SKIP', raceKey(record), 'new', assessRaceQuality(record).issues, 'old', old ? assessRaceQuality(old).issues : null);
  }
  await pool.end();
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
