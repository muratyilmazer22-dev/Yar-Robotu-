function dateInTurkey(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  return Object.fromEntries(parts.filter((part) => part.type !== 'literal').map(({ type, value }) => [type, value]));
}

function shiftDate(isoDate, days) {
  const date = new Date(`${isoDate}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function syncRecentTjkResults({ now = new Date(), days = 3, importer = null } = {}) {
  const current = dateInTurkey(now);
  const today = `${current.year}-${current.month}-${current.day}`;
  const from = shiftDate(today, -days);
  const run = importer || require('../import-tjk-history').importArchive;
  return run({ startDate: from, endDate: today, refreshModel: false });
}

module.exports = { dateInTurkey, shiftDate, syncRecentTjkResults };
