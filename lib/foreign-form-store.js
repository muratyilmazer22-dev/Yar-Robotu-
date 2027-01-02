// YABANCI AT DEFTERİNİN SUNUCU TARAFI (v382). Defter = yerleşik dosya (data/foreign-form.json.gz, eğitimle yenilenir) + günlük
// görevin Supabase'e yazdığı günler (`foreign:<gün>`, lib/foreign-form.js `packRace` biçiminde).
//   collectForeignResults() günlük görev: resmî yabancı program ve sonuç CSV'lerini okur, günü yazar. Yerli arşive dokunmaz.
//   recordsFor()            istenen atların, istenen günden ÖNCEKİ kayıtları (api/foreign-form)
// Gün tam okunamadıysa `complete: false` kalır ve sonraki çalışmada yeniden istenir.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const form = require('./foreign-form');
const { readCard } = require('./foreign-results');
const { createCloudStore } = require('./cloud-store');
const { shiftDate, todayInTurkey } = require('./race-dates');
const VENUES = require('./foreign-venues.json');

const PREFIX = 'foreign:';
const FILE = path.join('data', 'foreign-form.json.gz');
// Son günler her çalışmada yeniden okunur: geç biten kartın sonucu ertesi sabah düşer.
const REGULAR_DAYS = 2;
const RETRY_DAYS = 7;
const MAX_DAYS = 14;
const PARALLEL = 8;
const CACHE_MS = 5 * 60 * 1000;
const STALE_DAYS = 5;

let builtIn = null;
function readFile() {
  if (!builtIn) {
    const file = [path.join(process.cwd(), FILE), path.join(__dirname, '..', FILE)].find((candidate) => fs.existsSync(candidate));
    builtIn = file ? JSON.parse(zlib.gunzipSync(fs.readFileSync(file))) : { to: '', book: '' };
  }
  return builtIn;
}

// ---------------------------------------------------------------- günlük görev
const daysOf = (records) => records.map(({ key, value }) => ({ date: key.slice(PREFIX.length), complete: value?.complete === true, races: Object.keys(value?.races || {}).sort().map((name) => value.races[name]), value }));

async function collectForeignResults({ now = new Date(), store = createCloudStore(), fetchText = null, file = readFile, venues = VENUES, deadlineMs = 90_000, clock = Date.now } = {}) {
  if (!store) throw Object.assign(new Error('Supabase yapılandırılmadı.'), { code: 'cloud_not_configured' });
  const { csvUrl, fetchCsv } = require('../import-tjk-history');
  const read = fetchText || ((url) => fetchCsv(url, { attempts: 2, timeoutMs: 15_000 }));
  const today = todayInTurkey(now);
  const first = [shiftDate(file().to || shiftDate(today, -MAX_DAYS), 1), shiftDate(today, -90)].sort().at(-1);
  const saved = new Map(daysOf(await store.list(PREFIX, { since: `${PREFIX}${first}` })).map((day) => [day.date, day]));
  const wanted = [];
  for (let date = today; date >= first && wanted.length < MAX_DAYS; date = shiftDate(date, -1)) {
    const known = saved.get(date);
    if (date >= shiftDate(today, -REGULAR_DAYS) || !known || (!known.complete && date >= shiftDate(today, -RETRY_DAYS))) wanted.push(date);
  }
  const stopAt = clock() + deadlineMs;
  const report = { days: 0, races: 0, failedMeetings: 0, remainingDays: wanted.length, error: null };
  for (const date of wanted) {
    if (clock() > stopAt) { report.error = 'FOREIGN_TIME_BUDGET'; break; }
    const queue = [...venues];
    const races = {};
    let [failed, waiting] = [0, 0];
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      for (let venue = queue.shift(); venue; venue = queue.shift()) {
        try {
          const program = await read(csvUrl('GunlukYarisProgrami', date, venue));
          if (!program) continue;
          const result = await read(csvUrl('GunlukYarisSonuclari', date, venue));
          if (!result) { waiting += 1; continue; }
          for (const entry of readCard(date, program, result)) {
            const packed = form.packRace(entry.race, entry.horses, entry.order, entry.winners, entry.odds);
            if (packed) races[`${venue}|${entry.race.no}`] = packed; else waiting += 1;
          }
        } catch (error) {
          failed += 1;
          console.error(`[foreign-form] ${date} ${venue}:`, error?.code || error?.message);
        }
      }
    }));
    const before = saved.get(date)?.value;
    // Bir toplantı bu kez okunamadıysa önceki kaydı durur.
    const value = { complete: failed === 0 && waiting === 0 && date < today, races: { ...before?.races, ...races } };
    if (Object.keys(value.races).length || date < today) if (JSON.stringify(value) !== JSON.stringify(before)) await store.put([{ key: `${PREFIX}${date}`, value }]);
    report.days += 1;
    report.remainingDays -= 1;
    report.races += Object.keys(races).length;
    report.failedMeetings += failed;
  }
  if (report.failedMeetings) report.error = 'FOREIGN_SYNC_INCOMPLETE';
  return report;
}

// ---------------------------------------------------------------- okuma
let cache = null;
async function recordsFor({ date, names, store = createCloudStore(), file = readFile, clock = Date.now } = {}) {
  const data = file();
  let fresh = false;
  let days = [];
  if (store) {
    if (cache && clock() - cache.at < CACHE_MS) { days = cache.days; fresh = true; }
    else {
      try {
        days = daysOf(await store.list(PREFIX, { since: `${PREFIX}${data.to}` })).map(({ date: day, races }) => ({ date: day, races }));
        cache = { at: clock(), days };
        fresh = true;
      } catch (error) { console.error('[foreign-form] günler okunamadı:', error?.code || error?.message); }
    }
  }
  // Defterin son gününden önceki kart geçmişsiz kalır: defter o kartın sonucunu bilir.
  if (!(date > data.to)) return { date, through: null, fresh: false, horses: {} };
  const book = form.openBook(data.book);
  const through = form.learnDays(book, days, data.to, date);
  // Günlük görev günlerdir yazmadıysa atların son koşuları eksiktir; eksik geçmiş tam gibi sunulmaz.
  if (!fresh || through < shiftDate(date, -STALE_DAYS)) return { date, through, fresh: false, horses: {} };
  const horses = {};
  for (const name of names) { const record = book.get(name); if (record) horses[name] = record; }
  return { date, through, fresh: true, horses };
}
const clearCache = () => { cache = null; };

module.exports = { PREFIX, FILE, collectForeignResults, recordsFor, clearCache };
