// v372 — KART KİLİDİ: 01.01.2027 Antalya kartında uygulama yarış günü ortasında sürüm değiştirince aynı bülten ve aynı
// bütçe 3. ayağa önce 1 ve 2'yi, sonra yalnız 1'i yazdı; 2 kazandı. Kart artık ilk puanlayan sürümün hesabıyla kalır,
// kupon yine de değişirse fark ekranda yazar, analiz telefonu kilitlemez, açık kart varken sayfa kendiliğinden yenilenmez.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness.js');
const raceHistory = require('../lib/serverless/race-history.js');
const { normalizeName } = require('../lib/workout.js');
const lock = require('../lib/card-lock.js');
const couponArchive = require('../lib/coupon-archive.js');
const flags = require('../lib/feature-flags.js');

// Eğitim döneminden sonraki gün: uzun geçmiş katmanı yalnız orada çalışır.
const PROGRAM = read('fixtures/izmir-2026-12-27-tjk-program.csv').replace('27/12/2026', '03/01/2027');
const FIELD = new Set(PROGRAM.split(/\r?\n/).filter((line) => /^\d+;/.test(line))
  .map((line) => normalizeName(line.split(';')[1].replace(/( (KG|DB|SK|SKG|K|BB|KB|GO|DS|YP|GKR))+$/, '').trim())));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ------------------------------------------------------------------------------------------------ modül
const horse = (number, agf, extra = {}) => ({ number, name: `AT ${number}`, jockey: `J${number}`, weight: 57, agf, ...extra });
const saved = (number, chance, market, extra = {}) => ({ number, name: `AT ${number}`, jockey: `J${number}`, weight: 57, winProbability: chance, marketProbability: market, ...extra });
const row = (extra = {}) => ({ runId: 'r1', date: '2027-01-01', city: 'Antalya', no: 3, distance: 1500, surface: 'Kum', appVersion: 'v369.0', lockable: true, predictionCreatedAt: '2027-01-01T12:20:00.000Z', horses: [saved(1, 0.3, 0.27), saved(2, 0.3, 0.24), saved(3, 0.4, 0.49)], ...extra });
const CARD = { date: '2027-01-01', city: 'ANTALYA', version: 'v370.0' };
const close = (actual, expected, text) => actual.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) < 1e-12, `${text}: ${value} / ${expected[index]}`));

test('kilit yalnız başka sürümün ilk tam analizinden doğar', () => {
  assert.equal(flags.isEnabled('cardLock'), true);
  assert.equal(lock.find([], CARD), null);
  assert.equal(lock.find([row()], { ...CARD, version: 'v369.0' }), null, 'aynı sürüm kendini kilitlemez');
  assert.equal(lock.find([row()], { ...CARD, date: '2027-01-02' }), null);
  assert.equal(lock.find([row()], { ...CARD, city: 'İzmir' }), null);
  assert.equal(lock.find([row({ lockable: false })], CARD), null, 'arşivsiz ya da eksik katmanlı analiz');
  assert.equal(lock.find([row({ appVersion: undefined })], CARD), null, 'sürümü bilinmeyen eski kayıt');
  assert.equal(lock.find([row({ horses: [saved(1, null, null), saved(2, null, null)] })], CARD), null, 'AGF\'siz koşu');
  const pins = lock.find([row({ runId: 'r2', appVersion: 'v370.0', predictionCreatedAt: '2027-01-01T12:30:00.000Z' }), row(), row({ no: 4, lockable: false }), row({ runId: 'r2', no: 4, appVersion: 'v370.0', predictionCreatedAt: '2027-01-01T12:30:00.000Z' })], CARD);
  assert.deepEqual([...pins].map(([no, pin]) => [no, pin.version, pin.race.runId]), [[3, 'v369.0', 'r1']], 'ilk analiz geçerlidir; 4. koşunun ilk tam analizi zaten bu sürümün');
  // Kullanıcı kilidi açtıysa önceki analizler sayılmaz.
  assert.equal(lock.find([row(), row({ runId: 'r2', appVersion: 'v370.0', lockReleased: true, predictionCreatedAt: '2027-01-01T12:30:00.000Z' })], CARD), null);
});

test('AGF değişmediyse olasılık birebir korunur, değiştiyse yalnız AGF farkı işlenir, çekilen at düşer', () => {
  const pin = { version: 'v369.0', race: row() };
  const race = { no: 3, distance: 1500, surface: 'kum' };
  const field = (shares) => shares.map((agf, index) => horse(index + 1, agf));
  const input = field([27, 24, 49]);
  const before = JSON.stringify([pin, input]);
  close(lock.probabilities(pin, race, input), [0.3, 0.3, 0.4], 'aynı AGF');
  assert.equal(JSON.stringify([pin, input]), before, 'girdi değişmez');
  const moved = lock.probabilities(pin, race, field([20, 31, 49]));
  const raw = [0.3 * 20 / 27, 0.3 * 31 / 24, 0.4];
  close(moved, raw.map((value) => value / (raw[0] + raw[1] + raw[2])), 'AGF farkı');
  const foreign = lock.probabilities(pin, race, field([20, 31, 49]), 0.8);
  assert.ok(foreign[1] < moved[1] && foreign[1] > 0.3, 'yabancıda fark modelin AGF üssü kadar geçer');
  const scratched = lock.probabilities(pin, race, [horse(1, 27), horse(3, 49)]);
  assert.ok(Math.abs(scratched[0] + scratched[1] - 1) < 1e-12 && scratched.length === 2);
});

test('koşusu değişen kart kilitlenmez: jokey, kilo, mesafe, pist, yeni at, yayınlanmamış AGF', () => {
  const pin = { version: 'v369.0', race: row() };
  const race = { no: 3, distance: 1500, surface: 'Kum' };
  const field = (extra = {}) => [horse(1, 27), horse(2, 24, extra), horse(3, 49)];
  assert.ok(lock.probabilities(pin, race, field()));
  for (const extra of [{ jockey: 'BAŞKA' }, { weight: 55 }, { name: 'BAŞKA AT' }]) assert.equal(lock.probabilities(pin, race, field(extra)), null, JSON.stringify(extra));
  assert.equal(lock.probabilities(pin, { ...race, distance: 1600 }, field()), null);
  assert.equal(lock.probabilities(pin, { ...race, surface: 'Çim' }, field()), null);
  assert.equal(lock.probabilities(pin, race, [...field(), horse(4, 5)]), null);
  assert.equal(lock.probabilities(pin, race, field().map((item) => ({ ...item, agf: null }))), null, 'AGF yayından kalktı');
  assert.equal(lock.probabilities(null, race, field()), null);
});

test('kupon farkı: çıkan ve giren at, olasılığı, nedeni ve önceki kupon; fark yoksa söylenmez', () => {
  const coupon = (horses, run, version, at) => couponArchive.record({ coupon: { total: 180, columns: 144, picks: [{ no: 3, count: horses.length, ranked: horses.map((number) => ({ number, name: `AT ${number}` })) }] }, date: '2027-01-01', venue: 'Antalya', range: '3-8', budget: 180, unit: 1.25, ordinal: 2, run, version, createdAt: at });
  const old = coupon([1, 2], 'r1', 'v369.0', '2027-01-01T12:22:04.000Z');
  const fresh = coupon([1], 'r2', 'v370.0', '2027-01-01T12:32:34.000Z');
  const chances = (run) => new Map(run === 'r1' ? [[1, { chance: 0.297, market: 0.27 }], [2, { chance: 0.224, market: 0.22 }], [9, { chance: 0.1, market: 0.1 }]] : [[1, { chance: 0.332, market: 0.27 }], [2, { chance: 0.206, market: 0.24 }]]);
  const change = lock.couponChange(old, fresh, chances);
  assert.deepEqual(change.moved, [{ raceNo: 3, removed: [{ number: 2, name: 'AT 2', from: 0.224, to: 0.206 }], added: [] }]);
  assert.deepEqual(change.reasons, ['koşmaz at', 'AGF güncellemesi', 'uygulama sürümü (v369.0 → v370.0)']);
  assert.deepEqual([change.at, change.version, change.total], ['2027-01-01T12:22:04.000Z', 'v369.0', 180]);
  assert.equal(lock.couponChange(old, { ...fresh, legs: old.legs }, chances), null);
  assert.equal(lock.couponChange(null, fresh), null);
  // Kurgu arşivi önceki kuponu silmez; aynı kuponun tekrar yazılması onu unutturmaz.
  const [kept] = couponArchive.upsert([old], fresh);
  assert.deepEqual([kept.surum, kept.onceki.surum, kept.onceki.legs], ['v370.0', 'v369.0', old.legs]);
  const [again] = couponArchive.upsert([kept], { ...fresh, olusturuldu: 'sonra' });
  assert.deepEqual([again.olusturuldu, again.onceki.surum], ['sonra', 'v369.0']);
  assert.equal(couponArchive.upsert([old], { ...old })[0].onceki, undefined);
});

// ------------------------------------------------------------------------------------------------ uygulama
let cardRows = null;
async function archiveRows() {
  if (cardRows) return cardRows;
  const rows = [];
  const response = { setHeader: () => {}, status: () => response, json(body) { rows.push(...body); return response; } };
  await raceHistory({ method: 'GET', headers: {}, query: { scope: 'domestic', limit: '5000', compact: '1' } }, response);
  cardRows = JSON.stringify(rows.filter((item) => item.program.runners.some((runner) => FIELD.has(normalizeName(runner.name)))));
  return cardRows;
}
async function open(t, storage, prepare = () => {}) {
  const app = session(storage);
  t.after(app.close);
  const short = app.sandbox.setTimeout;
  app.sandbox.setTimeout = (run, delay) => (delay >= 8000 ? setTimeout(run, delay).unref() : short(run, delay));
  app.sandbox.navigator.onLine = true;
  app.sandbox.fetch = async (url) => {
    if (!String(url).startsWith('/api/race-history')) throw new TypeError('Failed to fetch');
    const rows = JSON.parse(await archiveRows());
    const headers = { 'X-Archive-Source': 'file+supabase', 'X-Archive-Total': String(rows.length) };
    return { ok: true, status: 200, headers: { get: (key) => headers[key] ?? null }, json: async () => rows };
  };
  app.evaluate('scheduleArchiveProjection = () => Promise.resolve(true)');
  prepare(app);
  await app.boot();
  return app;
}
const picks = (app) => { app.evaluate('renderKurguCoupons()'); return app.json('Object.values(lastCoupons).map((coupon) => coupon.picks.map((pick) => `${pick.no}:${pick.ranked.slice(0, pick.count).map((unit) => unit.number).join(",")}`))'); };
const chances = (app) => app.json('lastAnalysis.map((race) => race.horses.map((item) => [item.number, item.winProbability]))');
const kurgu = (app) => app.byId('kurguCoupons').innerHTML;
async function settle(app) {
  for (let turn = 0; turn < 600 && app.evaluate('analysisInProgress || !lastParsedRaces.length || document.getElementById("kosuSonucAlani").innerHTML.length < 1000'); turn += 1) await wait(5);
}
// Eski sürümün gerçek oturumu: uzun geçmiş katmanı olmayan uygulama kartı analiz eder ve kaydeder. Kayıt sonra eski
// sürümün damgasını taşır; yeni oturum aynı hafızayla, bütün katmanlarla açılır.
async function oldVersion(t) {
  const storage = new Map();
  const app = await open(t, storage, (item) => item.evaluate('RaceFeatureFlags.setFlag("longHistory", false)'));
  await app.analyze(PROGRAM);
  const result = { picks: picks(app), chances: chances(app), storage };
  app.evaluate('for (const item of state.predictions) item.appVersion = "v000.1"; for (const item of state.couponArchiveDomestic) item.surum = "v000.1"; RaceFeatureFlags.setFlag("longHistory", true)');
  await app.evaluate('persistStateLocally()');
  return result;
}
const near = (actual, expected) => actual.forEach((race, index) => {
  const other = new Map(expected[index]);
  for (const [number, value] of race) assert.ok(Math.abs(value - other.get(number)) < 1e-9, `${index + 1}. koşu ${number}: ${value} / ${other.get(number)}`);
});

test('sürüm gün içinde değişince ne yenileme ne yeniden analiz kuponu değiştirir; düğme yeni sürümle hesaplar', async (t) => {
  const old = await oldVersion(t);
  const fresh = await open(t, new Map());
  await fresh.analyze(PROGRAM);
  const latest = { picks: picks(fresh), chances: chances(fresh) };
  assert.notDeepEqual(latest.picks, old.picks, 'iki sürüm gerçekten başka kupon yazar');
  assert.doesNotMatch(kurgu(fresh), /data-card-lock|data-coupon-change/, 'ilk analizde kilit ve fark yoktur');

  // Uygulamadan çıkıp yeniden girmek.
  const reopened = await open(t, new Map(old.storage));
  await settle(reopened);
  assert.deepEqual(picks(reopened), old.picks);
  near(chances(reopened), old.chances);
  assert.match(kurgu(reopened), /data-card-lock="1"[\s\S]*v000\.1[\s\S]*data-card-unlock/);

  // Aynı bülteni yeniden yapıştırıp analiz etmek.
  const storage = new Map(old.storage);
  const again = await open(t, storage);
  await again.analyze(PROGRAM);
  assert.deepEqual(picks(again), old.picks);
  near(chances(again), old.chances);
  assert.match(kurgu(again), /data-card-lock="1"/);
  assert.doesNotMatch(kurgu(again), /data-coupon-change/);

  // Kilit, sonraki yenilemede ve üçüncü analizde de durur.
  await again.evaluate('persistStateLocally()');
  const third = await open(t, new Map(storage));
  await third.analyze(PROGRAM);
  assert.deepEqual(picks(third), old.picks);

  // Kullanıcı isterse yeni sürüm hesaplar; fark ve önceki kupon yazar, kilit bir daha kurulmaz.
  await third.evaluate('releaseCardLock()');
  assert.deepEqual(picks(third), latest.picks);
  near(chances(third), latest.chances);
  assert.doesNotMatch(kurgu(third), /data-card-lock/);
  assert.match(kurgu(third), /data-coupon-change="1"[\s\S]*(çıkan|giren)<\/strong> \d+ [^<]*olasılık %[\s\S]*uygulama sürümü \(v000\.1 → v377\.0\)[\s\S]*Önceki kupon:/);
  await third.evaluate('persistStateLocally()');
  const after = await open(t, new Map(third.storage));
  await settle(after);
  assert.deepEqual(picks(after), latest.picks);
  assert.doesNotMatch(kurgu(after), /data-card-lock/);
});

test('bayrak ilk analize dokunmaz; kapalıyken eski davranış geri gelir', async (t) => {
  const on = await open(t, new Map());
  await on.analyze(PROGRAM);
  const off = await open(t, new Map(), (app) => app.evaluate('RaceFeatureFlags.setFlag("cardLock", false)'));
  await off.analyze(PROGRAM);
  assert.deepEqual(picks(on), picks(off));
  assert.deepEqual(chances(on), chances(off));
  const old = await oldVersion(t);
  const unlocked = await open(t, new Map(old.storage), (app) => app.evaluate('RaceFeatureFlags.setFlag("cardLock", false)'));
  await unlocked.analyze(PROGRAM);
  assert.deepEqual(picks(unlocked), picks(on));
});

test('analiz at geçmişi indeksini aynı veriyle yeniden kurmaz; veri değişince kurar', async (t) => {
  const app = await open(t, new Map(), (item) => item.evaluate('globalThis.builds = 0; { const source = window.RaceRelations; window.RaceRelations = { ...source, createIndex: (...args) => { builds += 1; return source.createIndex(...args); } }; }'));
  await app.analyze(PROGRAM);
  const built = app.evaluate('builds');
  assert.equal(built, 2, 'açılışta bir, arşiv gelince bir');
  await app.analyze(PROGRAM);
  await app.evaluate('persistStateLocally()');
  app.evaluate('rebuildHistoricalIndexes()');
  assert.equal(app.evaluate('builds'), built, 'analiz ve kayıtlar indeksi yeniden kurmadı');
  app.evaluate('syncedRaceHistoryRows = syncedRaceHistoryRows.slice(0, 5); rebuildHistoricalIndexes()');
  assert.ok(app.evaluate('builds') > built, 'arşiv değişince kurulur');
  const changed = app.evaluate('builds');
  app.evaluate('state.memoryNotes = [...(state.memoryNotes || []), { id: "x", text: "deneme" }]; rebuildHistoricalIndexes()');
  assert.ok(app.evaluate('builds') > changed, 'hafıza değişince kurulur');
});

test('yeni sürüm gelince açık kart ekrandayken sayfa yenilenmez; uygulama arkaya alınınca yenilenir ve aynı sekme açılır', async (t) => {
  const listeners = {};
  let reloads = 0;
  const storage = new Map();
  const app = await open(t, storage, (item) => {
    item.sandbox.navigator.serviceWorker = { controller: {}, addEventListener: (type, run) => { listeners[type] = run; }, register: () => new Promise(() => {}) };
    item.sandbox.location.reload = () => { reloads += 1; };
  });
  await app.analyze(PROGRAM);
  app.evaluate('currentLocalDate = () => "2027-01-03"');
  app.sandbox.document.querySelector = (selector) => (selector.includes('aria-selected="true"') ? { id: 'tab-kurgu' } : null);
  listeners.controllerchange();
  await wait(60);
  assert.equal(reloads, 0);
  assert.match(app.byId('appStatus').textContent, /Yeni sürüm hazır/);
  app.sandbox.document.visibilityState = 'hidden';
  for (const run of app.documentListeners.visibilitychange) run();
  await wait(30);
  assert.ok(reloads >= 1);
  const opened = [];
  await open(t, new Map(storage), (item) => { item.sandbox.opened = opened; item.evaluate('{ const run = setTab; setTab = (name, options) => { opened.push(name); return run(name, options); }; }'); });
  assert.equal(opened.at(-1), 'kurgu');
  assert.equal(storage.get('race-reload-tab'), 'kurgu');

  // Dünün kartı ya da boş ekran beklemeye neden olmaz.
  const idle = [];
  const empty = await open(t, new Map(), (item) => {
    item.sandbox.navigator.serviceWorker = { controller: {}, addEventListener: (type, run) => { idle.push(run); }, register: () => new Promise(() => {}) };
    item.sandbox.location.reload = () => { idle.reloaded = true; };
  });
  idle[0]();
  await wait(20);
  assert.equal(idle.reloaded, true);
  void empty;
});
