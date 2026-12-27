// v353.1 — galop arşivi: toplama, sızıntı koruması, TJK reddi ve puanlamadan bağımsızlık.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const archive = require('../lib/workout-archive');
const workout = require('../lib/workout');
const { collectWorkouts } = require('../lib/workout-collector');
const { createModelRefreshHandler } = require('../api/model-refresh');
const { cleanMemory } = require('../api/user-memory');
const { cloudPayload } = require('../lib/memory-compact');
const { read, session } = require('./app-harness');

const row = (name, date, times, extra = {}) => ({ name, key: workout.normalizeName(name), date, type: 'Galop', jockey: 'ALİ', track: 'Kum', times, ...extra });
const race = (raceDate, city, names) => ({ raceDate, city, program: { runners: names.map((name) => ({ name })) } });
const memoryStore = () => {
  const data = new Map();
  return {
    data,
    async list(prefix, { since = '' } = {}) { return [...data].filter(([key]) => key.startsWith(prefix) && key >= since).map(([key, value]) => ({ key, value })); },
    async put(entries) { for (const { key, value } of entries) data.set(key, value); }
  };
};

test('yarıştan sonraki, tarihsiz ve kartta olmayan idman arşive yazılmaz', () => {
  const rows = [
    row('ADENYA', '2026-12-24', { 800: 52, 400: 25.5 }),
    row('ADENYA', '2026-12-28', { 800: 50 }),
    row('ADENYA', '', { 800: 50 }),
    row('BAŞKA AT', '2026-12-24', { 800: 51 }),
    row('KINIK', '2026-12-23', {})
  ];
  const record = archive.pack(rows, { date: '2026-12-27', city: 'İzmir', horses: ['ADENYA (IRE)', 'KINIK'] });
  assert.deepEqual(record.w, [['ADENYA', '2026-12-24', 'Galop', 'ALİ', 'Kum', [800, 52, 400, 25.5]]]);
  assert.equal(archive.pack(rows, { date: '', city: 'İzmir' }), null);
});

test('aynı idman iki kez sayılmaz, açılan satır mevcut galop puanlayıcısıyla okunur, dolunca en eski çıkar', () => {
  const a = archive.pack([row('A', '2026-12-20', { 800: 52 }), row('B', '2026-12-20', { 800: 56 })], { date: '2026-12-27', city: 'İzmir', source: 'yapistirma' });
  const b = archive.pack([row('A', '2026-12-20', { 800: 52 }), row('A', '2026-12-10', { 600: 39 })], { date: '2026-12-27', city: 'IZMIR' });
  const [merged, ...rest] = archive.combine([[a], [b], null, [{ d: 'bozuk', w: [] }]]);
  assert.equal(rest.length, 0);
  assert.equal(merged.w.length, 3);
  const card = { date: '2026-12-27', distance: 1400, horses: [{ name: 'A' }, { name: 'B' }] };
  assert.equal(workout.enrichRace(card, archive.unpack(merged)), 2);
  assert.ok(card.horses[0].workoutFit > card.horses[1].workoutFit);
  const many = Array.from({ length: 5 }, (_, index) => ({ ...a, d: `2026-12-0${index + 1}` }));
  assert.deepEqual(archive.combine([many], 2).map((item) => item.d), ['2026-12-04', '2026-12-05']);
  const covered = archive.coverage([race('2026-12-27', 'İzmir', ['A', 'B', 'C']), race('2026-12-26', 'İzmir', ['A'])], [merged]);
  assert.deepEqual([covered.races, covered.racesWithAny, covered.racesWithHalf, covered.runnersWithWorkout, covered.days], [2, 1, 1, 2, 1]);
});

test('toplayıcı eksik toplantıları yeniden eskiye yazar, kayıtlı olanı yeniden sormaz', async () => {
  const store = memoryStore();
  const asked = [];
  const options = {
    now: new Date('2026-12-28T04:00:00Z'), store, delayMs: 0, maxMeetings: 2,
    archive: async () => ({ rows: [race('2026-12-25', 'Adana', ['C']), race('2026-12-27', 'İzmir', ['A']), race('2026-12-27', 'İzmir', ['B']), race('2026-12-26', 'Bursa', ['D']), race('2026-01-01', 'Adana', ['E']), race('2026-12-27', 'Aqueduct', ['F'])] }),
    fetchRows: async (date, city) => { asked.push(`${date} ${city}`); return ['A', 'B', 'C'].map((name) => row(name, '2026-12-20', { 800: 52 })); }
  };
  const first = await collectWorkouts(options);
  assert.deepEqual(asked, ['2026-12-27 İzmir', '2026-12-26 Bursa']);
  assert.deepEqual([first.savedMeetings, first.savedWorkouts, first.emptyMeetings, first.remainingMeetings, first.error], [1, 2, 1, 1, null]);
  assert.deepEqual(store.data.get('workout:2026-12-27:İzmir').w.map((item) => item[0]), ['A', 'B'], 'yalnız karttaki atlar');
  asked.length = 0;
  await collectWorkouts(options);
  assert.deepEqual(asked, ['2026-12-26 Bursa', '2026-12-25 Adana'], 'boş gelen yeni gün yeniden sorulur, dolu gün sorulmaz');
});

test('TJK reddedince iş durur, hiçbir şey yazmaz ve nedeni bildirir', async () => {
  const run = async (fetchRows) => {
    const store = memoryStore();
    let calls = 0;
    const report = await collectWorkouts({
      now: new Date('2026-12-28T04:00:00Z'), store, delayMs: 0,
      archive: async () => ({ rows: [race('2026-12-27', 'İzmir', ['A']), race('2026-12-26', 'Bursa', ['D'])] }),
      fetchRows: async () => { calls += 1; return fetchRows(); }
    });
    return [report.error, calls, store.data.size];
  };
  assert.deepEqual(await run(() => { throw Object.assign(new Error('x'), { status: 429 }); }), ['TJK_RATE_LIMITED', 1, 0]);
  assert.deepEqual(await run(() => []), ['TJK_WORKOUT_TABLE_EMPTY', 1, 0], 'okunamayan tablo "idman yok" sayılmaz');
  await assert.rejects(collectWorkouts({ store: null }), { code: 'cloud_not_configured' });
});

test('günlük görev galop reddini bildirir ama sonuç eşitlemesini başarısız saymaz', async () => {
  const run = async (sync, collect) => {
    const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    const original = console.error;
    console.error = () => {};
    try { await createModelRefreshHandler({ sync, collect, getSecret: () => 's' })({ method: 'GET', headers: { authorization: 'Bearer s' }, query: { step: 'prepare' } }, res); } finally { console.error = original; }
    return res;
  };
  const fine = async () => ({ failedMeetings: 0, writtenRaces: 3 });
  const limited = await run(fine, async () => ({ error: 'TJK_RATE_LIMITED', savedMeetings: 0 }));
  assert.deepEqual([limited.code, limited.body.ok, limited.body.steps.workouts.ok, limited.body.steps.workouts.error], [200, true, false, 'TJK_RATE_LIMITED']);
  const broken = await run(fine, async () => { throw new Error('x'); });
  assert.deepEqual([broken.code, broken.body.steps.workouts.ok], [200, false]);
  const syncDown = await run(async () => { throw new Error('x'); }, async () => ({ error: null, savedMeetings: 1 }));
  assert.deepEqual([syncDown.code, syncDown.body.steps.workouts.ok], [502, true]);
});

test('galop arşivi hesap eşitlemesinde kalır ve bulut sınırını aşmaz', () => {
  const record = archive.pack([row('A', '2026-12-20', { 800: 52 })], { date: '2026-12-27', city: 'İzmir' });
  assert.deepEqual(cleanMemory({ outcomes: [], workoutArchive: [record] }).workoutArchive, [record]);
  assert.equal(cleanMemory({ workoutArchive: 'x' }), null);
  const big = Array.from({ length: 200 }, (_, index) => ({ ...record, d: `2026-${String(1 + Math.floor(index / 28)).padStart(2, '0')}-${String(1 + index % 28).padStart(2, '0')}`, w: Array.from({ length: 60 }, () => record.w[0]) }));
  const payload = cloudPayload({ workoutArchive: big, bulletins: [{ id: 'b', text: 'x'.repeat(200_000) }] }, 500_000);
  assert.ok(new TextEncoder().encode(JSON.stringify(payload)).length <= 500_000);
  assert.ok(payload.workoutArchive.length > 0 && payload.workoutArchive.length < 200);
  assert.equal(payload.workoutArchive.at(-1).d, big.at(-1).d, 'en yeni toplantı kalır');
});

// ---- gerçek uygulama
const csv = () => fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'izmir-2026-09-12-r1-r6.txt'), 'utf8');
const names = (app) => app.json('lastParsedRaces[0].horses.slice(0, 3).map((horse) => horse.name)');
const table = (horses) => ['At Adı\t1000m\t800m\t600m\t400m\tİ. Tarihi\tİ. Hip.\tPist\tİ. Türü\tİ. Jokeyi',
  ...horses.map((name, index) => `${name}\t1.0${6 + index}.00\t0.5${2 + index}.00\t0.39.00\t0.25.50\t09.09.2026\tİzmir\tKum\tGalop\tALİ`),
  `${horses[0]}\t1.02.00\t\t\t\t20.09.2026\tİzmir\tKum\tGalop\tALİ`].join('\n');
const scores = (app) => app.json('lastAnalysis.map((race) => race.horses.map((horse) => [horse.number, horse.score]))');

test('yapıştırılan İdman tablosu kalıcı arşive girer; arşiv dolu ya da boş, puanlar aynıdır', async (t) => {
  const storage = new Map();
  const app = session(storage);
  t.after(app.close);
  await app.analyze(csv());
  assert.equal(app.json('state.workoutArchive.length'), 0);
  const plain = scores(app);
  const horses = names(app);
  await app.analyze(`${csv()}\n\n${table(horses)}`);
  const [record] = app.json('state.workoutArchive');
  assert.equal(record.d, '2026-09-12');
  assert.deepEqual(record.w.map((item) => item[0]), horses, 'yarıştan sonraki idman alınmadı');
  await app.analyze(csv());
  assert.equal(app.json('state.workoutArchive.length'), 1);
  assert.deepEqual(scores(app), plain, 'arşiv puana girmez');
  // Sayfa yenilenince durur.
  const next = session(storage);
  t.after(next.close);
  await next.boot();
  assert.equal(next.json('state.workoutArchive[0].w.length'), 3);
  assert.match(next.evaluate('memoryTotals().map((entry) => entry.join(": ")).join("\\n")'), /Galop arşivi.*1 toplantı · 3 at · 3 idman/);
});

test('TJK İdman İstatistikleri sayfasının tam başlığı (Irk, Cins., Yaş) aynı kutuda tanınır', async (t) => {
  const app = session(new Map());
  t.after(app.close);
  await app.analyze(csv());
  const horses = names(app);
  const page = ['At Adı\tIrk\tCins.\tYaş\t1400m\t1200m\t1000m\t800m\t600m\t400m\t200m\tDurum\tİ. Tarihi\tİ. Hip.\tP.Dur\tPist\tİ. Türü\tİ. Jokeyi',
    ...horses.map((name, index) => `${name}\tİngiliz\tErkek\t3\t\t\t\t0.5${2 + index}.20\t0.39.00\t0.25.50\t\tR\t09.09.2026\tİzmir\t\tKum\tSprint\tA.KURT`)].join('\n');
  for (const text of [`${csv()}\n\n${page}`, `${csv()}\n\nİdman Bilgileri\n${page}`]) {
    app.evaluate('state.workoutArchive = []');
    await app.analyze(text);
    assert.equal(app.json('lastParsedRaces.reduce((total, race) => total + race.horses.length, 0)'), 61, 'idman satırı at sayılmaz');
    assert.equal(app.json('lastWorkoutSummary.horses'), 3);
    assert.deepEqual(app.json('state.workoutArchive[0].w[0]'), [horses[0], '2026-09-09', 'Sprint', 'A.KURT', 'Kum', [800, 52.2, 600, 39, 400, 25.5]]);
  }
});

test('Yaş sütunlu program başlığı idman tablosu sanılmaz', () => {
  const bulletin = require('../lib/workout-bulletin');
  assert.equal(bulletin.isWorkoutHeader('At Adı\tYaş\tSıklet\tJokey\t1400m\t1200m\tİ. Tarihi'), false);
  assert.equal(bulletin.isWorkoutHeader('At İsmi\tYaş\tOrijin\tSıklet\tJokey\tAGF'), false);
});

test('önceki sürümde kaydedilmiş bültenin idman tablosu bir kez geriye dönük okunur', async (t) => {
  const app = session(new Map());
  t.after(app.close);
  await app.analyze(csv());
  const horses = names(app);
  await app.analyze(`${csv()}\n\n${table(horses)}`);
  app.evaluate('state.workoutArchive = []; state.bulletins = state.bulletins.map(({ workoutArchived, ...item }) => item);');
  await app.evaluate('backfillWorkoutArchive()');
  assert.deepEqual(app.json('state.workoutArchive[0].w.map((item) => item[0])'), horses);
  assert.equal(app.json('state.bulletins.filter((item) => item.kind === "program" && item.status === "saved" && !item.workoutArchived).length'), 0);
  assert.equal(await app.evaluate('backfillWorkoutArchive()'), 0);
});

test('sayfa ve çevrimdışı kabuk modülü yükler; puanlama zinciri arşivi okumaz', () => {
  assert.match(read('index.html'), /\/lib\/workout-archive\.js/);
  assert.match(read('service-worker.js'), /\.\/lib\/workout-archive\.js/);
  for (const file of ['scoring.js', 'lib/live-chain.js', 'lib/coupon-ladder.js', 'scripts/blind-gate.js']) assert.doesNotMatch(read(file), /workoutArchive|workout-archive/i);
});
