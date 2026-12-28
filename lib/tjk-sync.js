const { dateInTurkey, shiftDate, todayInTurkey } = require('./race-dates');
const { loadArchive } = require('./archive-store');

const REGULAR_DAYS = 3;
const MAX_DAYS = 21;

async function lastArchivedDate() {
  return (await loadArchive({ maxAgeMs: 0 })).rows[0]?.raceDate || null;
}

// Günlük eşitleme son üç günü okur. Görev birkaç gün çalışmadıysa pencere, arşivin kaldığı
// günden başlar; böylece kesinti arşivde boşluk bırakmaz.
async function syncRecentTjkResults({ now = new Date(), importer = null, lastDate = importer ? null : lastArchivedDate } = {}) {
  const today = todayInTurkey(now);
  let from = shiftDate(today, -REGULAR_DAYS);
  // Son gün okunamazsa pencere olağan üç güne iner; kesinti boşluğu varsa bir sonraki çalışma kapatır.
  const last = lastDate ? await Promise.resolve(lastDate()).catch((error) => {
    console.error('[tjk-sync] Arşivin son günü okunamadı:', error?.code || error?.message);
    return null;
  }) : null;
  if (last && last < from) from = [last, shiftDate(today, -MAX_DAYS)].sort().at(-1);
  const result = await (importer || require('../import-tjk-history').importArchive)({ startDate: from, endDate: today });
  return { ...result, from, to: today };
}

module.exports = { dateInTurkey, shiftDate, syncRecentTjkResults };
