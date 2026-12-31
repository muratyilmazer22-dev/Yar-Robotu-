// v364.2 — canlı stres testinde kalan kusurlar: hemen yenilenen bütçe, koşulmamış bültenin sonuç diye kaydı, karışık
// CSV'de sahte kazanan, yanlış "eklendi" sayısı, idman cümlesi ve TJK reddinde 502.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness.js');
const adapter = require('../lib/result-format-adapter.js');

const PROGRAM = read('fixtures/izmir-2026-12-27-tjk-program.csv');
const RESULT = read('fixtures/izmir-2026-12-27-tjk-sonuc.csv');
const from = (csv, race) => csv.slice(csv.search(new RegExp(`^${race}\\. Kosu`, 'm')));
const before = (csv, race) => csv.slice(0, csv.search(new RegExp(`^${race}\\. Kosu`, 'm')));
const text = (app, id) => app.byId(id).innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

async function open(t, storage = new Map()) {
  const app = session(storage);
  t.after(app.close);
  await app.boot();
  return app;
}
async function resultRecords(app, pasted) {
  await app.learn(pasted);
  return app.json(`({
    winners: state.outcomes.map((item) => [Number(item.raceNo), Number(item.winner)]),
    archived: state.raceArchive.map((row) => Number(row.n)).sort((a, b) => a - b),
    saved: state.bulletins.filter((item) => item.kind === 'result' && item.status === 'saved').length,
    box: document.getElementById('sonucluBultenInput').value.length
  })`);
}

test('bütçe yazılıp kayıt diske inmeden yenilenirse yazılan bütçe gelir', async (t) => {
  const storage = new Map();
  const app = await open(t, storage);
  await app.analyze(PROGRAM);
  await app.evaluate('persistStateLocally()');
  const saved = new Map(storage);
  const typeAndReload = async (value) => {
    const page = await open(t, new Map(saved));
    page.byId('butceInput').value = value;
    page.evaluate('rememberTypedBudget()');
    // Taslak ve hafıza yazımı hiç gerçekleşmedi: yalnız anında yazılan kopya kaldı.
    const crashed = new Map([...saved, ...[...page.storage].filter(([key]) => /typed-budget/.test(key))]);
    return open(t, crashed);
  };
  const reloaded = await typeAndReload('150');
  assert.equal(reloaded.byId('butceInput').value, '150');
  // Ardından yazılan bülten taslağı da eski bütçeyi geri getirmez.
  reloaded.evaluate('saveBulletinDraft("program", { text: "yeni metin" })');
  assert.equal(reloaded.json('state.bulletins.find((item) => item.id === "draft-program").budget'), '150');
  assert.equal((await typeAndReload('')).byId('butceInput').value, '', 'silinen bütçe geri gelmez');
  // Kayıt yazılan değerden yeniyse (ör. başka cihazdan eşitlenen analiz) kayıt geçerlidir.
  const stale = new Map(saved);
  stale.set('yaris-robotu:typed-budget:v1', JSON.stringify({ budget: '80', at: '2020-01-01T00:00:00.000Z' }));
  assert.equal((await open(t, stale)).byId('butceInput').value, '300');
  stale.set('yaris-robotu:typed-budget:v1', '{bozuk');
  assert.equal((await open(t, stale)).byId('butceInput').value, '300');
});

test('sayfa kapanırken bekleyen taslak kaydı hemen başlatılır', async (t) => {
  const app = await open(t);
  app.evaluate('saveBulletinDraft("program", { budget: "150" })');
  assert.ok(app.evaluate('bulletinSaveTimer !== null'));
  const revision = app.json('localStateRevision');
  app.evaluate('flushPendingDrafts()');
  assert.equal(app.evaluate('bulletinSaveTimer'), null);
  assert.ok(app.json('localStateRevision') > revision);
  assert.equal(app.evaluate('localWriteDirty || Boolean(localWriteInFlight)'), true);
});

test('koşulmamış bülten sonuç olarak reddedilir: kayıt açılmaz, kazanan yazılmaz, metin kutuda kalır', async (t) => {
  const valparaiso = read('fixtures/valparaiso-2026-12-23-real.txt');
  const forms = {
    'resmî CSV': PROGRAM,
    'yerli sayfa kopyası': read('fixtures/bursa-2026-12-14-excerpt.txt'),
    'yabancı sayfa kopyası': read('fixtures/turfway-park-2026-12-18-tjk-copy.txt'),
    'yabancı sayfanın koşulmamış ayakları': valparaiso.slice(valparaiso.indexOf('2. Koşu'))
  };
  for (const [form, pasted] of Object.entries(forms)) {
    const app = await open(t);
    const records = await resultRecords(app, pasted);
    assert.deepEqual([records.winners, records.archived, records.saved], [[], [], 0], form);
    assert.equal(records.box, pasted.length, `${form}: metin kutuda`);
    assert.match(text(app, 'ogrenmeLogAlani'), /koşulmamış bir bülten: \d+ koşunun hiçbirinde bitiş sırası yok/, form);
    assert.doesNotMatch(text(app, 'ogrenmeLogAlani'), /kaydedildi/, form);
  }
  // Sırası okunamayan gerçek sonuç tablosu bu kurala girmez; düzeltme için eskisi gibi saklanır.
  const unread = '1. Koşu\nS\tAt İsmi\tDerece\tGny\tAGF\n?\tKIR AT(3)\t1.35.20\t2,10\t%12(3)\n?\tKARA AT(5)\t1.35.90\t4,10\t%8(4)';
  assert.equal(adapter.isUnrunProgram(unread, [{ horses: [{ name: 'KIR AT' }] }]), false);
  assert.equal(adapter.isUnrunProgram(PROGRAM, []), false, 'koşu okunamadıysa ham metin arşivi eskisi gibi çalışır');
});

test('biten ve koşulmamış koşular aynı CSV\'deyken yalnız bitenlerin sonucu yazılır', async (t) => {
  const truth = [...RESULT.matchAll(/^(\d+)\. Kosu/gm)].length;
  assert.ok(truth > 4);
  const reference = await open(t);
  await reference.analyze(PROGRAM);
  const full = await resultRecords(reference, RESULT);
  const firstThree = full.winners.filter(([no]) => no <= 3);
  assert.equal(firstThree.length, 3);
  const mixes = {
    'ilk 3 sonuç + kalan program': before(RESULT, 4) + from(PROGRAM, 4),
    'bütün program + ilk 3 sonuç': `${PROGRAM}\n${before(RESULT, 4)}`,
    'ilk 3 sonuç + bütün program': `${before(RESULT, 4)}\n${PROGRAM}`
  };
  for (const [form, pasted] of Object.entries(mixes)) {
    const app = await open(t);
    await app.analyze(PROGRAM);
    const records = await resultRecords(app, pasted);
    assert.deepEqual([records.winners, records.archived], [firstThree, [1, 2, 3]], form);
    const message = text(app, 'ogrenmeLogAlani');
    assert.match(message, new RegExp(`Bitiş sırası olmayan ${truth - 3} koşu \\(4, 5`), form);
    assert.doesNotMatch(message, /koşu kişisel arşive ve at\/jokey geçmişine eklendi/, form);
    if (form !== 'ilk 3 sonuç + kalan program') continue;
    assert.deepEqual((await resultRecords(app, RESULT)).winners.sort((a, b) => a[0] - b[0]), full.winners, 'tam sonuç sonradan eksiksiz işlenir');
  }
  // Yalnız sonuç içeren dosyanın okunuşu değişmedi.
  assert.equal(adapter.officialResultText(PROGRAM), PROGRAM);
});

test('idman cümlesi ne yaptığını söyler: AGF varken sırayı değiştirdiğini iddia etmez', async (t) => {
  const app = await open(t);
  await app.analyze(PROGRAM);
  assert.match(app.evaluate('workoutEffectNote()'), /^galop arşivine yazıldı; .*idman bunları değiştirmedi\.$/);
  const noMarket = await open(t);
  await noMarket.analyze(PROGRAM.replace(/%[\d.]+\(\d+\)(?:\s+%[\d.]+\(\d+\))?/g, ''));
  assert.match(noMarket.evaluate('workoutEffectNote()'), /sınırlı puanla kullanıldı\.$/);
});

test('TJK idman isteğini reddedince servis 502 yerine açık "alınamadı" yanıtı verir ve ekran bunu söyler', async (t) => {
  const handler = require('../lib/serverless/workouts.js');
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const call = async (answer) => {
    globalThis.fetch = async () => answer;
    const headers = {};
    const response = { setHeader: (key, value) => { headers[key] = value; }, status(code) { response.code = code; return response; }, json(body) { response.body = body; return response; } };
    await handler({ method: 'GET', query: { date: '2026-12-31', city: 'İzmir' } }, response);
    return { code: response.code, body: response.body, headers };
  };
  const refused = await call({ ok: false, status: 429, text: async () => '' });
  assert.equal(refused.code, 200);
  assert.equal(refused.body.status, 'unavailable');
  assert.deepEqual(refused.body.rows, []);
  assert.match(refused.body.detail, /429/);
  assert.match(refused.headers['Cache-Control'], /s-maxage=300/);

  const app = await open(t);
  app.sandbox.fetch = async (url) => { if (String(url).startsWith('/api/workouts')) return { ok: true, status: 200, json: async () => refused.body }; throw new TypeError('Failed to fetch'); };
  await app.analyze(PROGRAM);
  assert.equal(app.json('lastWorkoutFetch.status'), 'failed');
  assert.match(text(app, 'dogrulamaRaporuAlani'), /İdman verisi TJK'dan alınamadı|İdman verisi TJK&#39;dan alınamadı/);
});
