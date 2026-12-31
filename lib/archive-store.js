// Resmî yarış arşivinin TEK okuma ve yazma kapısı.
//   okuma = yerleşik dosya (data/archive-domestic.json.gz) + Supabase'e sonradan eklenen günler
//   yazma = Supabase (toplantı başına bir kayıt: archive:<gün>:<hipodrom>)
// Aynı koşu iki yerde varsa Supabase kaydı geçerlidir. Supabase'e ulaşılamazsa dosya tek başına
// yeterlidir; durum `cloud.error` alanında açıkça bildirilir.
const { loadArchiveData } = require('./archive-file');
const { normalizeArchiveRows } = require('./archive-normalization');
const { raceKey } = require('./archive-enrichment');
const { createCloudStore } = require('./cloud-store');
const { shiftDate } = require('./race-dates');

const PREFIX = 'archive:';
// Güvenlik sınırı: aşılırsa arşiv sessizce kırpılmaz, okuma hata verir.
const MAX_MEETINGS = 5000;
const CACHE_MS = 5 * 60 * 1000;
// Dosyanın son günleri yayımlandığında yarım olabilir; bu kadar gün Supabase'ten yeniden okunur.
const OVERLAP_DAYS = 4;
let cache = null;

const dateOf = (row) => String(row?.race_date || row?.raceDate || '').slice(0, 10);
const meetingKey = (row) => `${PREFIX}${dateOf(row)}:${String(row?.city || '').trim()}`;

// Uç noktalar snake_case, içe aktarma camelCase okur; satır ikisini de taşır.
function bothSpellings(row) {
  const raceDate = dateOf(row);
  const raceNo = Number(row.race_no ?? row.raceNo);
  return { ...row, race_date: raceDate, race_no: raceNo, raceDate, raceNo };
}

async function readCloudRows(store, sinceDate) {
  const meetings = await store.list(PREFIX, { limit: MAX_MEETINGS + 1, since: sinceDate ? `${PREFIX}${sinceDate}` : '' });
  if (meetings.length > MAX_MEETINGS) throw Object.assign(new Error(`Arşivde ${MAX_MEETINGS} toplantıdan fazlası var; sınır büyütülmeden okunamaz.`), { code: 'archive_limit_exceeded' });
  return normalizeArchiveRows(meetings.flatMap((meeting) => (Array.isArray(meeting.value?.races) ? meeting.value.races : [])));
}

function withinTime(promise, ms) {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('Supabase zamanında yanıt vermedi'), { code: 'cloud_timeout' })), ms); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

// `cloudWaitMs`: yalnız tarayıcıya yanıt veren uç kullanır; arşive yazan görevler bulutu sonuna kadar bekler.
// `full`: dosyanın kapsadığı günler dahil bütün bulut kaydını okur (dışa aktarma ve denetim).
async function loadArchive({ store = createCloudStore(), maxAgeMs = CACHE_MS, file = loadArchiveData, full = false, cloudWaitMs = 0 } = {}) {
  if (maxAgeMs > 0 && !full && cache && Date.now() - cache.at < maxAgeMs) return cache.value;
  const data = file();
  const cloud = { configured: Boolean(store), ok: false, races: 0, error: store ? null : 'cloud_not_configured' };
  let cloudRows = [];
  if (store) {
    try {
      const lastDate = String(data?.meta?.lastDate || '').slice(0, 10);
      const reading = readCloudRows(store, full || !lastDate ? '' : shiftDate(lastDate, -OVERLAP_DAYS));
      cloudRows = cloudWaitMs > 0 && data ? await withinTime(reading, cloudWaitMs) : await reading;
      cloud.ok = true;
      cloud.races = cloudRows.length;
    } catch (error) {
      cloud.error = error?.code || 'cloud_unavailable';
      console.error('[archive] Supabase arşivi okunamadı:', cloud.error);
    }
  }
  const merged = new Map();
  for (const row of [...(data?.rows || []), ...cloudRows]) {
    const mapped = bothSpellings(row);
    merged.set(raceKey(mapped), mapped);
  }
  const value = {
    rows: [...merged.values()].sort((a, b) => b.race_date.localeCompare(a.race_date) || String(a.city).localeCompare(String(b.city), 'tr') || a.race_no - b.race_no),
    source: [data ? 'file' : null, cloudRows.length ? 'supabase' : null].filter(Boolean).join('+') || 'none',
    fileLastDate: data?.meta?.lastDate || null,
    complete: data ? data.meta?.complete === true : cloud.ok,
    cloud
  };
  // Hatalı okuma saklanmaz: bir sonraki istek Supabase'i yeniden dener.
  if (maxAgeMs > 0 && !full && (cloud.ok || !store)) cache = { at: Date.now(), value };
  return value;
}

// Koşuları toplantı kaydına işler; aynı toplantının diğer koşuları korunur.
async function saveRaces(records, { store = createCloudStore() } = {}) {
  if (!records.length) return 0;
  if (!store) throw Object.assign(new Error('Supabase yapılandırılmadı.'), { code: 'cloud_not_configured' });
  const meetings = new Map();
  for (const record of records) {
    const key = meetingKey(record);
    if (!meetings.has(key)) meetings.set(key, []);
    meetings.get(key).push(record);
  }
  for (const [key, races] of meetings) {
    const current = await store.get(key);
    const byNumber = new Map((current?.value?.races || []).map((race) => [Number(race.raceNo ?? race.race_no), race]));
    for (const race of races) byNumber.set(Number(race.raceNo ?? race.race_no), race);
    await store.put([{ key, value: { races: [...byNumber.values()].sort((a, b) => Number(a.raceNo ?? a.race_no) - Number(b.raceNo ?? b.race_no)) } }]);
  }
  cache = null;
  return records.length;
}

function clearArchiveCache() {
  cache = null;
}

module.exports = { PREFIX, meetingKey, loadArchive, saveRaces, clearArchiveCache };
