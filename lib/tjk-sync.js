const { dateInTurkey, shiftDate } = require('./race-dates');

async function archiveDateCount() {
  const { db } = require('../lib/db');
  const { raceHistory } = require('../lib/db/schema');
  const { sql } = require('drizzle-orm');
  const [row] = await db.select({ count: sql`count(distinct ${raceHistory.raceDate})::int` }).from(raceHistory);
  return Number(row?.count) || 0;
}

async function syncRecentTjkResults({
  now = new Date(),
  days = 3,
  bootstrapDays = Number(process.env.TJK_BOOTSTRAP_DAYS) || 14,
  minimumDates = 18,
  importer = null,
  coverage = null
} = {}) {
  const current = dateInTurkey(now);
  const today = `${current.year}-${current.month}-${current.day}`;
  const checkCoverage = coverage || (importer ? null : archiveDateCount);
  let windowDays = days;
  let bootstrap = false;
  if (checkCoverage) {
    try {
      const dateCount = Number(await checkCoverage());
      if (Number.isFinite(dateCount) && dateCount < minimumDates) {
        windowDays = Math.max(days, Math.min(30, bootstrapDays));
        bootstrap = true;
      }
    } catch {
      // The regular three-day sync still runs when the archive check is unavailable.
    }
  }
  const from = shiftDate(today, -windowDays);
  const run = importer || require('../import-tjk-history').importArchive;
  const result = await run({ startDate: from, endDate: today, refreshModel: false });
  return {
    ...(result && typeof result === 'object' ? result : {}),
    syncWindowDays: windowDays,
    bootstrap
  };
}

module.exports = { dateInTurkey, shiftDate, archiveDateCount, syncRecentTjkResults };
