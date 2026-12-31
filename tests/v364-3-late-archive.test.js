// v364.3 — YAVAŞ YA DA EKSİK ARŞİV: arşiv 8 saniyede gelmezse kupon at geçmişi olmadan kuruluyor, arşiv sonradan
// gelince ekranda öyle kalıyor ve yenilenen sayfa aynı bülteni başka atlarla açıyordu (canlı denetimde bulundu).
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness.js');
const raceHistory = require('../lib/serverless/race-history.js');
const { normalizeName } = require('../lib/workout.js');

const PROGRAM = read('fixtures/izmir-2026-12-27-tjk-program.csv');
const FIELD = new Set(PROGRAM.split(/\r?\n/).filter((line) => /^\d+;/.test(line))
  .map((line) => normalizeName(line.split(';')[1].replace(/( (KG|DB|SK|SKG|K|BB|KB|GO|DS|YP|GKR))+$/, '').trim())));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function serve(handler, query) {
  const answer = { headers: {}, body: null };
  const response = { setHeader: (key, value) => { answer.headers[key] = value; }, status: () => response, json(body) { answer.body = body; return response; } };
  await handler({ method: 'GET', headers: {}, query }, response);
  return answer;
}
let cardRows = null;
async function archiveRows() {
  cardRows ||= JSON.stringify((await serve(raceHistory, { scope: 'domestic', limit: '5000', compact: '1' })).body
    .filter((row) => row.program.runners.some((runner) => FIELD.has(normalizeName(runner.name)))));
  return JSON.parse(cardRows);
}
const reply = (rows, headers = {}) => {
  const all = { 'X-Archive-Source': 'file+supabase', 'X-Archive-Total': String(rows.length), ...headers };
  return { ok: true, status: 200, headers: { get: (key) => all[key] ?? null }, json: async () => rows };
};
// 8 saniyelik arşiv beklemesi 5 ms'ye iner; istek zaman aşımı gerçek kalır.
async function open(t, storage, answer) {
  const app = session(storage);
  t.after(app.close);
  const short = app.sandbox.setTimeout;
  app.sandbox.setTimeout = (run, delay) => (delay >= 10000 ? setTimeout(run, delay).unref() : short(run, delay));
  app.sandbox.navigator.onLine = true;
  app.sandbox.fetch = async (url) => {
    if (!String(url).startsWith('/api/race-history')) throw new TypeError('Failed to fetch');
    return answer(new URL(url, 'https://x').searchParams);
  };
  app.evaluate('scheduleArchiveProjection = () => Promise.resolve(true)');
  await app.boot();
  return app;
}
const horses = (app) => app.evaluate('renderKurguCoupons()') ?? app.json('Object.values(lastCoupons).map((coupon) => coupon.picks.map((pick) => pick.ranked.slice(0, pick.count).map((unit) => unit.number).join(",")))');
const alerts = (app) => app.byId('bultenUyariAlani').innerHTML;
async function idle(app) {
  await wait(40);
  for (let turn = 0; turn < 600 && app.evaluate('analysisInProgress || !lastParsedRaces.length || document.getElementById("kosuSonucAlani").innerHTML.length < 1000'); turn += 1) await wait(5);
}
function gated() {
  const gate = {};
  gate.opened = new Promise((resolve) => { gate.open = resolve; });
  gate.answer = async () => { await gate.opened; return reply(await archiveRows()); };
  return gate;
}

test('arşiv analizden sonra gelirse kupon at geçmişiyle yeniden kurulur ve yenilemede değişmez', async (t) => {
  const reference = await open(t, new Map(), async () => reply(await archiveRows()));
  await reference.analyze(PROGRAM);
  const picks = horses(reference);

  const storage = new Map();
  const gate = gated();
  const app = await open(t, storage, gate.answer);
  await app.analyze(PROGRAM);
  assert.match(alerts(app), /at geçmişi olmadan yapıldı\. Arşiv gelirse analiz kendiliğinden yenilenir/);
  assert.notDeepEqual(horses(app), picks, 'at geçmişi olmadan kupon gerçekten başka');
  assert.equal(app.json('state.bulletins.find((item) => item.kind === "program" && item.status === "saved").withoutArchive'), true);
  await app.evaluate('persistStateLocally()');
  const early = new Map(storage);

  const pending = app.evaluate('archiveSyncPromise');
  gate.open();
  await pending;
  await idle(app);
  await wait(30);
  assert.deepEqual(horses(app), picks);
  assert.match(alerts(app), /at geçmişiyle yeniden kuruldu/);
  assert.doesNotMatch(alerts(app), /at geçmişi olmadan/);
  assert.equal(app.json('state.bulletins.filter((item) => item.kind === "program" && item.status === "saved").length'), 1, 'aynı bülten ikinci kayıt açmaz');
  assert.equal(app.json('state.bulletins.find((item) => item.kind === "program").withoutArchive'), false);
  await app.evaluate('persistStateLocally()');

  const reloaded = await open(t, new Map(storage), async () => reply(await archiveRows()));
  await idle(reloaded);
  assert.deepEqual(horses(reloaded), picks);
  assert.doesNotMatch(alerts(reloaded), /ilk kupondan farklı/);
  // Arşiv gelmeden yenilenirse kupon değişir; bu sessizce olmaz.
  const interrupted = await open(t, early, async () => reply(await archiveRows()));
  await idle(interrupted);
  assert.deepEqual(horses(interrupted), picks);
  assert.match(alerts(interrupted), /yarış arşivi gelmeden yapılmıştı; .* ilk kupondan farklı olabilir/);
});

test('arşiv analiz sürerken gelirse kupon yine at geçmişiyle yeniden kurulur; hemen yenilenen sayfa değişimi söyler', async (t) => {
  const reference = await open(t, new Map(), async () => reply(await archiveRows()));
  await reference.analyze(PROGRAM);
  const picks = horses(reference);

  const storage = new Map();
  const gate = gated();
  const app = await open(t, storage, gate.answer);
  // Puanlama arşivsiz başlar, eşitleme analiz bitmeden tamamlanır.
  app.sandbox.OPEN_GATE = gate.open;
  app.evaluate(`{
    const capture = captureAnalysisSnapshot;
    captureAnalysisSnapshot = () => { const snapshot = capture(); OPEN_GATE(); return snapshot; };
    const learn = reanalyzeWhenArchiveArrives;
    globalThis.AT_END = [];
    reanalyzeWhenArchiveArrives = (text) => { AT_END.push({ syncing: Boolean(archiveSyncPromise), rows: syncedRaceHistoryRows.length, record: state.bulletins.find((item) => item.kind === "program").withoutArchive }); return learn(text); };
    const run = runAnalysis;
    runAnalysis = async (progress) => { const pending = archiveSyncPromise; await run(progress); await pending; };
  }`);
  await app.analyze(PROGRAM);
  await idle(app);
  await wait(30);
  const [atEnd] = app.json('AT_END');
  assert.equal(atEnd.syncing, false, 'eşitleme analizden önce bitmişti');
  assert.ok(atEnd.rows > 0);
  assert.equal(atEnd.record, true, 'arşivsiz puanlanan kayıt öyle işaretlenir');
  assert.equal(app.json('AT_END.length'), 1, 'yenileme bir kez yapılır');
  assert.deepEqual(horses(app), picks);
  assert.match(alerts(app), /at geçmişiyle yeniden kuruldu/);
  assert.doesNotMatch(alerts(app), /at geçmişi olmadan/);
  assert.equal(app.json('state.bulletins.find((item) => item.kind === "program").withoutArchive'), false);
});

test('arşiv geç geldiğinde bülten değişmiş ya da sonucu girilmişse analiz kendiliğinden yenilenmez', async (t) => {
  for (const change of ['document.getElementById("hamBultenInput").value += "\\nyeni"', 'state.outcomes.push({ raceNo: 1, winner: 1, predictionRunId: lastAnalysis[0].runId })']) {
    const gate = gated();
    const app = await open(t, new Map(), gate.answer);
    await app.analyze(PROGRAM);
    const run = app.json('lastAnalysis[0].runId');
    app.evaluate(change);
    const pending = app.evaluate('archiveSyncPromise');
    gate.open();
    await pending;
    await wait(40);
    assert.equal(app.evaluate('analysisInProgress'), false, change);
    assert.equal(app.json('lastAnalysis[0].runId'), run, change);
  }
});

test('Supabase\'siz dönen eksik arşiv dağıtılmaz, cihazda taze sayılmaz; çift gelen koşu bir kez sayılır', async (t) => {
  const { createRaceHistoryHandler } = raceHistory;
  const rows = await archiveRows();
  const stored = (error) => async () => ({ rows, source: 'file', complete: true, cloud: { configured: true, ok: !error, races: 0, error } });
  assert.match((await serve(createRaceHistoryHandler({ archive: stored('cloud_unavailable') }), { scope: 'domestic' })).headers['Cache-Control'], /max-age=0, s-maxage=30/);
  assert.match((await serve(createRaceHistoryHandler({ archive: stored(null) }), { scope: 'domestic' })).headers['Cache-Control'], /s-maxage=300/);

  const app = await open(t, new Map(), async (query) => (Number(query.get('offset'))
    ? reply(rows.slice(5), { 'X-Archive-Total': '501', 'X-Archive-Cloud-Error': 'cloud_unavailable' })
    : reply(rows.slice(0, 10), { 'X-Archive-Total': '501' })));
  app.evaluate('globalThis.WRITES = []; writeArchiveCache = (entry) => { WRITES.push(entry); return Promise.resolve(true); }');
  await app.evaluate('requestHistoricalArchiveSync({ deferOutcomes: true })');
  assert.equal(app.json('syncedRaceHistoryRows.length'), rows.length);
  assert.equal(app.json('WRITES.length'), 1);
  assert.equal(app.evaluate('WRITES[0].partial'), true);
  assert.match(read('script.js'), /savedAt: partial \? 0 : Date\.now\(\)/);
});

test('Supabase yanıt vermezse sunucu yerleşik dosyayı tarayıcı isteği bırakmadan döndürür', async () => {
  const { loadArchive } = require('../lib/archive-store.js');
  const hung = { list: () => new Promise(() => {}) };
  const file = () => ({ rows: [{ race_date: '2026-12-01', city: 'Adana', race_no: 1 }], meta: { lastDate: '2026-12-01', complete: true } });
  const answer = await loadArchive({ store: hung, maxAgeMs: 0, file, cloudWaitMs: 20 });
  assert.equal(answer.rows.length, 1);
  assert.deepEqual([answer.cloud.ok, answer.cloud.configured, answer.cloud.error], [false, true, 'cloud_timeout']);
  // Geç gelen hata sunucuyu düşürmez.
  const failing = { list: () => new Promise((_, reject) => setTimeout(() => reject(new Error('geç')), 30)) };
  await loadArchive({ store: failing, maxAgeMs: 0, file, cloudWaitMs: 5 });
  await wait(60);
  const limit = Number(read('lib/serverless/race-history.js').match(/CLOUD_WAIT_MS = (\d+)/)[1]);
  assert.ok(limit >= 4500 && limit <= 6000, 'soğuk okumaya yeter, tarayıcıdaki 8 saniyelik beklemenin altında kalır');
});
