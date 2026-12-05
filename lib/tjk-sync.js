function dateInTurkey(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  return Object.fromEntries(parts.filter((part) => part.type !== 'literal').map(({ type, value }) => [type, value]));
}

function shiftDate(isoDate, days) {
  const date = new Date(`${isoDate}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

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
