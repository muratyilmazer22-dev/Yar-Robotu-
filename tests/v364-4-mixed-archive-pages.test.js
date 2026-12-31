// v364.4 — KARIŞIK ARŞİV SAYFALARI: arşiv beş sayfada, farklı sunuculardan okunur. Biri Supabase'e ulaşıp öbürü ulaşamayınca
// sayfa sınırları kayıyor ve sınırdaki koşular hiçbir sayfada gelmiyordu (canlıda 2.008 yerine 1.949 koşu).
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness.js');
const { createRaceHistoryHandler } = require('../lib/serverless/race-history.js');

const runners = [{ no: 1, name: 'Bir', jockey: 'A' }, { no: 2, name: 'İki', jockey: 'B' }];
const raceAt = (day, raceNo) => ({ race_date: `2026-${day}`, city: 'Adana', race_no: raceNo, program: { runners }, result: { finishOrder: [1, 2] } });
const FILE = Array.from({ length: 1100 }, (_, index) => raceAt(`${String(11 - Math.floor(index / 280)).padStart(2, '0')}-${String(28 - Math.floor((index % 280) / 10)).padStart(2, '0')}`, (index % 10) + 1));
const FRESH = Array.from({ length: 59 }, (_, index) => raceAt(`12-${String(30 - Math.floor(index / 10)).padStart(2, '0')}`, (index % 10) + 1));
const keyOf = (row) => `${row.race_date || row.raceDate}|${row.city}|${row.race_no ?? row.raceNo}`;

// Gerçek uç: `reaches(offset)` o sayfayı okuyan sunucunun Supabase'e ulaşıp ulaşmadığını söyler.
async function sync(t, reaches) {
  const app = session(new Map());
  t.after(app.close);
  const short = app.sandbox.setTimeout;
  app.sandbox.setTimeout = (run, delay) => (delay >= 10000 ? setTimeout(run, delay).unref() : short(run, delay));
  app.sandbox.navigator.onLine = true;
  const asked = [];
  app.sandbox.fetch = async (url) => {
    if (!String(url).startsWith('/api/race-history')) throw new TypeError('Failed to fetch');
    const query = Object.fromEntries(new URL(url, 'https://x').searchParams);
    asked.push(`${query.offset}${query.cloud === '0' ? ' dosya' : ''}`);
    const headers = {};
    let body = null;
    const response = { setHeader: (key, value) => { headers[key] = value; }, status: () => response, json(value) { body = value; return response; } };
    const archive = async ({ fileOnly = false } = {}) => {
      const ok = !fileOnly && reaches(Number(query.offset));
      return { rows: ok ? [...FRESH, ...FILE] : FILE, source: ok ? 'file+supabase' : 'file', complete: true, cloud: { configured: !fileOnly, ok, races: 0, error: ok ? null : fileOnly ? 'cloud_not_configured' : 'cloud_timeout' } };
    };
    await createRaceHistoryHandler({ archive })({ method: 'GET', headers: {}, query }, response);
    return { ok: true, status: 200, headers: { get: (key) => (headers[key] == null ? null : String(headers[key])) }, json: async () => JSON.parse(JSON.stringify(body)) };
  };
  app.evaluate('scheduleArchiveProjection = () => Promise.resolve(true); globalThis.WRITES = []; writeArchiveCache = (entry) => { WRITES.push(entry); return Promise.resolve(true); }');
  await app.boot();
  asked.length = 0;
  app.evaluate('WRITES.length = 0');
  await app.evaluate('requestHistoricalArchiveSync({ deferOutcomes: true, force: true })');
  return { asked, keys: app.json('WRITES[0].rows').map(keyOf), partial: app.evaluate('WRITES[0].partial') };
}

test('ilk sayfa Supabase\'li, sonrakiler Supabase\'siz dönerse hiçbir koşu kaybolmaz ve sıra bozulmaz', async (t) => {
  const { keys, partial, asked } = await sync(t, (offset) => offset === 0);
  assert.equal(keys.length, FRESH.length + FILE.length);
  assert.equal(new Set(keys).size, keys.length, 'aynı koşu iki kez sayılmaz');
  assert.deepEqual(keys, [...FRESH, ...FILE].map(keyOf), 'tam arşivle aynı sıra');
  assert.equal(partial, true, 'eksik okunan arşiv yeni analizde yeniden istenir');
  assert.deepEqual(asked.filter((item) => item.endsWith('dosya')), ['0 dosya', '500 dosya', '1000 dosya']);
});

test('ilk sayfa Supabase\'siz dönerse kalan sayfalar Supabase\'i beklemeden dosyadan okunur', async (t) => {
  const { keys, partial, asked } = await sync(t, (offset) => offset !== 0);
  assert.deepEqual(keys, FILE.map(keyOf));
  assert.equal(partial, true);
  assert.deepEqual(asked, ['0', '500 dosya', '1000 dosya']);
});

test('Supabase sağlamken fazladan istek yapılmaz', async (t) => {
  const { keys, partial, asked } = await sync(t, () => true);
  assert.equal(keys.length, FRESH.length + FILE.length);
  assert.equal(partial, false);
  assert.deepEqual(asked, ['0', '500', '1000']);
});

test('cloud=0 yerleşik dosyayı verir; kart hazırlanırken Kurgu açıksa kupon bekletilmez', async () => {
  const headers = {};
  const response = { setHeader: (key, value) => { headers[key] = value; }, status: () => response, json: () => response };
  await require('../lib/serverless/race-history.js')({ method: 'GET', headers: {}, query: { scope: 'domestic', limit: '1', cloud: '0' } }, response);
  assert.equal(headers['X-Archive-Source'], 'file');
  assert.match(read('script.js'), /startupPendingCouponRender = true;[\s\S]{0,200}panel-kurgu"\)\?\.classList\.contains\("active"\)\) flushStartupCouponRender\(\)/);
});
