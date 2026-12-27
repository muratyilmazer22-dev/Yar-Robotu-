// v353.1 — GÜNLÜK GALOP TOPLAYICISI (sunucu). Arşivdeki toplantılardan galobu eksik olanları
// yeniden eskiye sırayla sorar ve `workout:<gün>:<hipodrom>` kaydına yazar. Puanlamaya girmez.
//
// TJK'nın idman sayfası sunucu isteklerini sık sık 429 ile reddeder. Ret gelince o günkü iş durur
// (aynı sayfa zorlanmaz) ve açıkça bildirilir; ertesi gün kaldığı yerden yeniden dener.
const { loadArchive } = require('./archive-store');
const { createCloudStore } = require('./cloud-store');
const { shiftDate, todayInTurkey } = require('./race-dates');
const workout = require('./workout');
const { pack } = require('./workout-archive');

const PREFIX = 'workout:';
const LOOKBACK_DAYS = 120;
const MAX_MEETINGS = 6;
const DELAY_MS = 2000;
// Yeni günün tablosu geç dolabilir; boş gelen kayıt bu kadar gün yeniden sorulur.
const RETRY_EMPTY_DAYS = 3;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function meetingsOf(rows, since) {
  const meetings = new Map();
  for (const row of rows) {
    const date = String(row.raceDate || row.race_date || '').slice(0, 10);
    const city = String(row.city || '').trim();
    if (date < since || !workout.cityIdFor(city)) continue;
    const key = `${PREFIX}${date}:${city}`;
    if (!meetings.has(key)) meetings.set(key, { key, date, city, horses: [] });
    meetings.get(key).horses.push(...(row.program?.runners || []).map((runner) => runner.name));
  }
  return [...meetings.values()].sort((a, b) => b.date.localeCompare(a.date) || a.city.localeCompare(b.city, 'tr'));
}

function failureCode(error) {
  if (error?.status === 429) return 'TJK_RATE_LIMITED';
  if (error?.status) return `TJK_HTTP_${error.status}`;
  return error?.code && typeof error.code === 'string' ? error.code : 'TJK_UNREACHABLE';
}

async function collectWorkouts({ now = new Date(), store = createCloudStore(), archive = loadArchive, fetchRows = workout.fetchWorkoutRows, maxMeetings = MAX_MEETINGS, delayMs = DELAY_MS } = {}) {
  if (!store) throw Object.assign(new Error('Supabase yapılandırılmadı.'), { code: 'cloud_not_configured' });
  const today = todayInTurkey(now);
  const since = shiftDate(today, -LOOKBACK_DAYS);
  const saved = new Map((await store.list(PREFIX, { since: `${PREFIX}${since}` })).map((record) => [record.key, record.value]));
  const retryAfter = shiftDate(today, -RETRY_EMPTY_DAYS);
  const missing = meetingsOf((await archive({ store })).rows, since)
    .filter(({ key, date }) => !saved.has(key) || (!saved.get(key)?.w?.length && date >= retryAfter));

  const report = { requested: 0, savedMeetings: 0, savedWorkouts: 0, emptyMeetings: 0, remainingMeetings: missing.length, error: null };
  for (const meeting of missing.slice(0, maxMeetings)) {
    if (report.requested) await wait(delayMs);
    report.requested += 1;
    let rows;
    try {
      rows = await fetchRows(meeting.date, meeting.city);
      // Hiç satır yoksa sayfa biçimi değişmiş ya da boş dönmüş olabilir; "idman yok" diye yazılmaz.
      if (!rows.length) throw Object.assign(new Error('İdman tablosu okunamadı.'), { code: 'TJK_WORKOUT_TABLE_EMPTY' });
    } catch (error) {
      report.error = failureCode(error);
      break;
    }
    const record = pack(rows, { ...meeting, source: 'tjk' });
    await store.put([{ key: meeting.key, value: record || { d: meeting.date, c: meeting.city, s: 'tjk', w: [] } }]);
    report.remainingMeetings -= 1;
    if (record) { report.savedMeetings += 1; report.savedWorkouts += record.w.length; } else report.emptyMeetings += 1;
  }
  return report;
}

module.exports = { PREFIX, MAX_MEETINGS, collectWorkouts };
