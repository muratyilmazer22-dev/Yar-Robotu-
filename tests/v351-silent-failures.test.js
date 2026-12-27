// v351.1 — Sessiz hatalar: sonuç kişisel geçmişe girmiyordu, gelmeyen idman ekranda yazmıyordu,
// TJK'ya hiç ulaşılamayan günlük görev "başarılı" dönüyordu.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness.js');
const parser = require('../parser.js');
const { loadBacktestRows } = require('../lib/archive-file');
const { importArchive } = require('../import-tjk-history');
const { createModelRefreshHandler } = require('../api/model-refresh');

const PROGRAM = `İstanbul 15.11.2026 Pazar\n${read('fixtures/istanbul-2026-11-15-r1-r6.txt')}`;
const programRaces = parser.parseRacesDetailed(PROGRAM).races;
const bare = (name) => name.replace(/ \([A-Z]+\)$/, '');
// Gerçek arşiv sonuçları; at numarası bültendeki numaradır.
const races = loadBacktestRows({ scope: 'domestic' })
  .filter((row) => String(row.race_date).slice(0, 10) === '2026-11-15' && row.city === 'İstanbul' && Number(row.race_no) <= 6)
  .map((row) => ({
    no: Number(row.race_no),
    title: row.program.title,
    runners: row.results.runners.slice().sort((a, b) => a.finishPosition - b.finishPosition).map((runner) => {
      const horse = programRaces.find((race) => Number(race.no) === Number(row.race_no)).horses.find((item) => bare(item.name) === bare(runner.name));
      return { place: runner.finishPosition, name: horse.name, number: horse.horseNumber, time: runner.time || '' };
    })
  }));
const LAYOUTS = {
  'TJK sonuç sayfası (S, At İsmi, Derece)': ['S\tAt İsmi\tDerece', (row) => `${row.place}\t${row.name}(${row.number})\t${row.time}`],
  'ayrı numara sütunu (S, No, At İsmi, Derece)': ['S\tNo\tAt İsmi\tDerece', (row) => `${row.place}\t${row.number}\t${row.name}\t${row.time}`],
  'kutudaki örnek (No, At İsmi, Bitiriş Sırası)': ['No\tAt İsmi\tBitiriş Sırası', (row) => `${row.number}\t${row.name}\t${row.place}`]
};
const resultText = ([header, line]) => ['İstanbul 15.11.2026 Pazar',
  ...races.map((race) => [`${race.no}. Koşu 14.00`, race.title, header, ...race.runners.map(line)].join('\n'))].join('\n');
const durable = (app) => app.json('state.learningState.memory.domestic');

for (const [name, layout] of Object.entries(LAYOUTS)) {
  test(`sonuç kişisel geçmişe ve kalıcı özete işlenir: ${name}`, async (t) => {
    const app = session(new Map());
    t.after(app.close);
    await app.analyze(PROGRAM);
    await app.learn(resultText(layout));
    const memory = durable(app);
    assert.equal(memory.races, races.length);
    assert.equal(app.json('personalArchiveRaceCount'), races.length);
    const wins = Object.values(memory.horses).reduce((sum, row) => sum + row[1], 0);
    assert.equal(wins, races.length, 'her koşunun tek kazananı');
    assert.ok(Object.keys(memory.jockeys).length > 0, 'jokey bültenden gelir');
    await app.learn(resultText(layout));
    assert.equal(durable(app).races, races.length, 'aynı sonuç iki kez sayılmaz');
  });
}

test('önceki sürümde kaydedilmiş sonuç, sayfa yenilenince geçmişe kendiliğinden işlenir', async (t) => {
  const storage = new Map();
  const before = session(storage);
  await before.analyze(PROGRAM);
  await before.learn(resultText(Object.values(LAYOUTS)[0]));
  await before.evaluate('state.learningState.memory = window.RaceLearningRotation.normalizeMemory(null); persistStateLocally()');
  await before.evaluate('persistLearningState()');
  before.close();
  const after = session(storage);
  t.after(after.close);
  await after.boot();
  await after.evaluate('rebuildHistoricalIndexes(); runLearningUpdate()');
  assert.equal(durable(after).races, races.length);
});

test('idman gelmezse ekran bunu ve çözümünü yazar; gelirse yazmaz', async (t) => {
  const app = session(new Map());
  t.after(app.close);
  const card = () => app.byId('dogrulamaRaporuAlani').innerHTML;
  const offline = app.sandbox.fetch;
  const workouts = (answer) => { app.sandbox.fetch = async (url) => (String(url).startsWith('/api/workouts') ? answer : offline(url)); };

  workouts({ ok: false, status: 502 });
  await app.analyze(PROGRAM);
  assert.match(card(), /data-workout-missing="1">İdman verisi TJK[^<]*alınamadı/);
  assert.match(app.byId('bultenUyariAlani').innerHTML, /İdman tablosunu bülten kutusuna yapıştırıp/);

  workouts({ ok: true, status: 200, json: async () => ({ rows: [] }) });
  await app.analyze(PROGRAM);
  assert.match(card(), /idman kaydı döndürmedi/);

  await app.evaluate('lastWorkoutFetch = { status: "ok", horses: 5 }');
  assert.equal(app.evaluate('workoutFetchNotice()'), '');
});

const store = { select: async () => [], upsert: async () => 0 };
const day = { startDate: '2026-12-26', endDate: '2026-12-26', dryRun: true, store, cities: ['Adana', 'İzmir'] };

test('TJK hiç yanıt vermezse içe aktarma başarı bildirmez; yarış olmayan gün hata değildir', async () => {
  await assert.rejects(importArchive({ ...day, fetchText: async () => { throw new Error('HTTP 429'); } }), { code: 'TJK_UNREACHABLE', message: /2 istek.*HTTP 429/ });
  const quiet = await importArchive({ ...day, fetchText: async () => null });
  assert.equal(quiet.failedMeetings, 0);
  const partial = await importArchive({ ...day, fetchText: async (url) => { if (url.includes('Adana')) throw new Error('HTTP 500'); return null; } });
  assert.equal(partial.failedMeetings, 1);
});

test('günlük arşiv görevi başarısız veya eksik eşitlemeyi 502 ile bildirir', async () => {
  const run = async (sync) => {
    const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await createModelRefreshHandler({ sync, getSecret: () => 's' })({ method: 'GET', headers: { authorization: 'Bearer s' }, query: { step: 'prepare' } }, res);
    return res;
  };
  const down = await run(async () => { throw Object.assign(new Error('x'), { code: 'TJK_UNREACHABLE' }); });
  assert.deepEqual([down.code, down.body.ok, down.body.syncError], [502, false, 'TJK_UNREACHABLE']);
  const partial = await run(async () => ({ failedMeetings: 1, writtenRaces: 8 }));
  assert.deepEqual([partial.code, partial.body.syncError, partial.body.steps.sync.writtenRaces], [502, 'TJK_SYNC_INCOMPLETE', 8]);
  const fine = await run(async () => ({ failedMeetings: 0, writtenRaces: 0 }));
  assert.deepEqual([fine.code, fine.body.ok], [200, true]);
});
