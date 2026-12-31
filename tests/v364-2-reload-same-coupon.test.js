// v364.2 — F5 KUPONU DEĞİŞTİRMEZ: yenilenen sayfa kayıtlı bülteni yarış arşivi yüklenmeden puanlıyordu; aynı bülten ve
// aynı bütçe başka atlarla geri geliyor, bülten denetimi de çalışmadığı için kart "Kalkan: REDDEDİLDİ" yazıyordu.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness.js');
const raceHistory = require('../lib/serverless/race-history.js');
const { normalizeName } = require('../lib/workout.js');

const PROGRAM = read('fixtures/izmir-2026-12-27-tjk-program.csv');
const RESULT = read('fixtures/izmir-2026-12-27-tjk-sonuc.csv');

const FIELD = PROGRAM.split(/\r?\n/).filter((line) => /^\d+;/.test(line)).map((line) => line.split(';')[1].replace(/( (KG|DB|SK|SKG|K|BB|KB|GO|DS|YP|GKR))+$/, '').trim());

// Sunucunun gerçek arşiv yanıtı (yerleşik dosya), bu kartın atlarının koştuğu yarışlara indirilmiş. Başka her istek
// bağlantı yok gibi davranır.
let cardArchive = null;
async function archiveRows() {
  if (cardArchive) return cardArchive;
  const rows = [];
  const response = { setHeader: () => {}, status: () => response, json(body) { rows.push(...body); return response; } };
  await raceHistory({ method: 'GET', headers: {}, query: { scope: 'domestic', limit: '5000', compact: '1' } }, response);
  const field = new Set(FIELD.map(normalizeName));
  cardArchive = JSON.stringify(rows.filter((row) => row.program.runners.some((runner) => field.has(normalizeName(runner.name)))));
  return cardArchive;
}
async function archiveFetch(url) {
  if (!String(url).startsWith('/api/race-history')) throw new TypeError('Failed to fetch');
  const rows = JSON.parse(await archiveRows());
  const headers = { 'X-Archive-Source': 'file', 'X-Archive-Total': String(rows.length) };
  return { ok: true, status: 200, headers: { get: (key) => headers[key] ?? null }, json: async () => rows };
}
// Düzenek bütün beklemeleri 5 ms'ye indirir. Arşiv bekleme sınırları (8 sn bekleme, 10 sn istek) burada gerçek süresiyle
// çalışır; `realFrom` bu eşiği seçer.
async function open(t, storage, { online = true, realFrom = 8000, prepare = () => {} } = {}) {
  const app = session(storage);
  t.after(app.close);
  const short = app.sandbox.setTimeout;
  app.sandbox.setTimeout = (run, delay) => (delay >= realFrom ? setTimeout(run, delay).unref() : short(run, delay));
  if (online) { app.sandbox.fetch = archiveFetch; app.sandbox.navigator.onLine = true; }
  // Arşiv sonuçlarının arka planda yeniden puanlanması bu testin konusu değildir; yalnız süreyi uzatır.
  app.evaluate('scheduleArchiveProjection = () => Promise.resolve(true)');
  prepare(app);
  await app.boot();
  return app;
}
// Ekrandaki kart: kupon, özet ve analiz. Kimlik ve süre taşıyan nitelikler karşılaştırılmaz.
function screen(app) {
  app.evaluate('renderKurguCoupons()');
  const text = (id) => app.byId(id).innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return { coupons: text('kurguCoupons'), summary: text('strategySummaryKurgu'), analysis: text('kosuSonucAlani') };
}
const horses = (app) => screen(app) && app.json('Object.values(lastCoupons).map((coupon) => coupon.picks.map((pick) => pick.ranked.slice(0, pick.count).map((unit) => unit.number).join(",")))');
async function settle(app) {
  for (let turn = 0; turn < 400 && app.evaluate('!lastParsedRaces.length || document.getElementById("kosuSonucAlani").innerHTML.length < 1000'); turn += 1) await new Promise((resolve) => setTimeout(resolve, 5));
}

test('yenilenen sayfa aynı kuponu, özeti ve analizi gösterir; denetim "REDDEDİLDİ" yazmaz', async (t) => {
  const storage = new Map();
  const first = await open(t, storage);
  await first.analyze(PROGRAM);
  const before = screen(first);
  const picks = horses(first);
  assert.ok(first.json('syncedRaceHistoryRows.length') > 20, 'analiz arşivle yapıldı');
  assert.equal(picks.length, 2);
  await first.evaluate('persistStateLocally()');

  const second = await open(t, new Map(storage));
  await settle(second);
  assert.deepEqual(screen(second), before);
  assert.deepEqual(horses(second), picks);
  assert.equal(second.json('lastParserGuardReport.ok'), true);
  assert.doesNotMatch(second.byId('kurguCoupons').innerHTML, /REDDEDİLDİ|EKSİK/);

  // Çevrimdışı yenileme: süresi geçmiş önbellek de aynı kuponu verir ve taze arşiv sayılmaz.
  const rows = first.evaluate('JSON.stringify(syncedRaceHistoryRows)');
  const offline = await open(t, new Map(storage), { online: false, prepare: (app) => app.evaluate(`readArchiveCache = async ({ allowStale = false } = {}) => (allowStale ? { rows: JSON.parse(${JSON.stringify(rows)}), savedAt: 0 } : null)`) });
  await settle(offline);
  assert.deepEqual(horses(offline), picks);
  assert.equal(offline.evaluate('archiveCacheLoaded'), false);
  assert.doesNotMatch(offline.byId('bultenUyariAlani').innerHTML, /at geçmişi olmadan/);

  // Arşiv hiç yoksa bu söylenir. Kupon burada gerçekten değişir: yukarıdaki eşitlikler boşuna sınanmıyor.
  const bare = await open(t, new Map(storage), { online: false });
  await settle(bare);
  assert.match(bare.byId('bultenUyariAlani').innerHTML, /at geçmişi olmadan yeniden puanlandı/);
  assert.notDeepEqual(horses(bare), picks);
});

test('arşiv kart çizildikten sonra gelirse kupon bir kez de onunla kurulur', async (t) => {
  const storage = new Map();
  const first = await open(t, storage);
  await first.analyze(PROGRAM);
  const picks = horses(first);
  await first.evaluate('persistStateLocally()');
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const late = await open(t, new Map(storage), { realFrom: 10000, prepare: (app) => { app.sandbox.fetch = async (url) => { if (String(url).startsWith('/api/race-history')) await gate; return archiveFetch(url); }; } });
  await settle(late);
  assert.match(late.byId('bultenUyariAlani').innerHTML, /at geçmişi olmadan/);
  const pending = late.evaluate('archiveSyncPromise');
  release();
  await pending;
  await new Promise((resolve) => setTimeout(resolve, 50));
  await settle(late);
  assert.deepEqual(horses(late), picks);
});

test('bültenle aynı kutuya yapıştırılan sonuçların bitirdiği koşular yenilemeden sonra da bitmiş görünür', async (t) => {
  const storage = new Map();
  const first = await open(t, storage, { online: false });
  const firstTwo = RESULT.slice(0, RESULT.search(/^3\. Kosu/m));
  await first.analyze(`${PROGRAM}\n${firstTwo}`);
  const finished = (app) => app.json('lastParsedRaces.filter((race) => race.finished).map((race) => race.no)');
  const before = finished(first);
  await first.evaluate('persistStateLocally()');
  const second = await open(t, new Map(storage), { online: false });
  await settle(second);
  assert.deepEqual(finished(second), before);
});

test('TJK\'dan gelen idman yenilemeden sonra da atlara bağlıdır', async (t) => {
  const storage = new Map();
  const workouts = { rows: FIELD.slice(0, 2).map((name, index) => ({ name, key: normalizeName(name), date: '2026-12-22', type: 'Galop', jockey: 'M.KAYA', track: 'Kum', times: { 400: 25.1 + index, 800: 53.2 + index } })) };
  const answer = async (url) => { if (String(url).startsWith('/api/workouts')) return { ok: true, status: 200, json: async () => workouts }; throw new TypeError('Failed to fetch'); };
  const attached = (app) => app.json('lastParsedRaces.flatMap((race) => race.horses).filter((horse) => horse.workout).map((horse) => [horse.name, horse.workoutFit])');
  const first = await open(t, storage, { online: false, prepare: (app) => { app.sandbox.fetch = answer; } });
  await first.analyze(PROGRAM);
  assert.equal(attached(first).length, 2);
  await first.evaluate('persistStateLocally()');
  const second = await open(t, new Map(storage), { online: false });
  await settle(second);
  assert.deepEqual(attached(second), attached(first));
});

test('açılışta karelere bölünen indeks kurulumu tek seferlik kurulumla aynıdır; araya giren kurulum onu bırakır', async (t) => {
  const app = await open(t, new Map());
  app.sandbox.ROWS = await archiveRows();
  const indexes = '[raceContextArchive, classHistoryArchive, raceRelationArchive, pedigreeHistoryArchive, pedigreeDamIndex].map((index) => JSON.stringify([...index])).join("|") + JSON.stringify([...pedigreeSignalIndex.nick, ...pedigreeSignalIndex.dam])';
  app.evaluate('syncedRaceHistoryRows = JSON.parse(ROWS); rebuildHistoricalIndexes()');
  const whole = app.evaluate(indexes);
  assert.ok(whole.length > 10000);
  app.evaluate('raceContextArchive = new Map(); indexedRaceArchive = null');
  await app.evaluate('rebuildHistoricalIndexesSliced()');
  assert.equal(app.evaluate(indexes), whole);
  assert.ok(app.evaluate('indexedRaceArchive === state.raceArchive'));
  // Bölünmüş kurulum sürerken arşiv değişip yeniden kurulursa eski satırların indeksi yazılmaz.
  const sliced = app.evaluate('rebuildHistoricalIndexesSliced()');
  app.evaluate('syncedRaceHistoryRows = syncedRaceHistoryRows.slice(0, 5); rebuildHistoricalIndexes()');
  const fresh = app.evaluate(indexes);
  assert.notEqual(fresh, whole);
  await sliced;
  assert.equal(app.evaluate(indexes), fresh);
});
