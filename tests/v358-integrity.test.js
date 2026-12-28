'use strict';
// v358 — tam denetimde kapatılan açıkların regresyon kilidi. Her test eski davranışta kırmızıdır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const boundary = require('../lib/error-boundary');
const chain = require('../lib/live-chain');
const foreignEngine = require('../lib/foreign-engine');
const astraCore = require('../lib/local-astra-core');
const timeEstimate = require('../lib/distance-time-estimate');
const { buildMeeting } = require('../import-tjk-history');
const { loadArchive } = require('../lib/archive-store');

function response() {
  return { headers: {}, statusCode: 200, body: null, setHeader(name, value) { this.headers[name] = value; }, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}
const sixHorses = (extra = () => ({})) => [1, 2, 3, 4, 5, 6].map((number) => ({ number, name: `AT ${number}`, score: 60 - number, modelShare: 16, agf: 30 - number * 3, features: { market: 60, form: 50 }, ...extra(number) }));

test('okunamayan tek at satırı koşunun tamamını reddeder ve nedeni bildirilir', () => {
  const programCsv = read('fixtures/izmir-2026-12-27-tjk-program.csv');
  const resultCsv = read('fixtures/izmir-2026-12-27-tjk-sonuc.csv');
  const meeting = (csv) => { const warnings = []; return { races: buildMeeting({ resultCsv: csv, programCsv, date: '2026-12-27', city: 'İzmir', warnings }), warnings }; };
  const clean = meeting(resultCsv);
  assert.ok(clean.races.length > 0);
  const lines = resultCsv.split('\n');
  const second = lines.findIndex((line) => /^2;/.test(line));
  lines[second] = '2;BOZUK';
  const broken = meeting(lines.join('\n'));
  assert.equal(broken.races.length, clean.races.length - 1, 'bozuk koşu yarım yazılmaz, ötekiler kalır');
  assert.ok(broken.warnings.some((text) => /1 at satırı okunamadı/.test(text)), broken.warnings.join(' | '));
});

test('resmî CSV derecesi sayfa biçimine çevrilir; canlı kart da aynı dönüşümü kullanır', () => {
  assert.equal(timeEstimate.pageTime('1:17.88'), '1.17.88');
  assert.equal(timeEstimate.pageTime('1.17.88'), '1.17.88');
  assert.match(read('script.js'), /bestTime: window\.RaceDistanceEstimate\.pageTime\(horse\.bestTime\)/);
});

test('null ölçüt "veri var" sayılmaz: yabancı motor kapsaması gerçek oranı verir', () => {
  const list = sixHorses((number) => ({ features: { market: 60, trackFit: null, speed: number <= 3 ? 55 : null } }));
  // Ağırlık, hiçbir atta verisi olmayan ölçütten alınıp verisi olana aktarılmalıdır.
  const weights = foreignEngine.adjustedWeights({ market: 30, trackFit: 20, speed: 10, form: 10 }, { coverage: foreignEngine.featureCoverage(list) });
  assert.equal(foreignEngine.featureCoverage(list).trackFit, 0);
  assert.equal(foreignEngine.featureCoverage(list).speed, 50);
  assert.ok(weights.trackFit === 0 || weights.trackFit === undefined, `trackFit=${weights.trackFit}`);
});

test('s20 yazılmamış ata "son 200m daha hızlı" kanıtı uydurulmaz', () => {
  const horses = sixHorses((number) => ({ form: number === 1 ? '123467' : '123412', s20: number === 1 ? null : 20 + number, bestTime: '', features: number === 1 ? { distanceFit: 70, trackFit: 70, speed: 70 } : {} }));
  const report = JSON.stringify(astraCore.hiddenFormRadar({ leg: 1, no: 1, horses }, { stats: {} }));
  assert.match(report, /mesafe uyumu/, 'ölçülen kanıt yazılmaya devam eder');
  assert.doesNotMatch(report, /son 200m daha hızlı/);
});

test('çöken katman gizlenmez: hata sayılır, adı okunur ve temizlenebilir', async () => {
  boundary.clearFailures();
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(boundary.guard('deneme', () => { throw new Error('kırık'); }, 7), 7);
    assert.equal(await Promise.reject(new Error('ağ')).catch(boundary.reported('bulut', null)), null);
  } finally { console.warn = warn; }
  assert.deepEqual(boundary.failures(), [{ name: 'deneme', count: 1, message: 'kırık' }, { name: 'bulut', count: 1, message: 'ağ' }]);
  boundary.clearFailures();
  assert.deepEqual(boundary.failures(), []);
  assert.match(read('script.js'), /data-failed-layers/);
});

test('ölçüm kapısı çöken robotu görür: koruma verilmezse hata yükselir', () => {
  const bomb = sixHorses();
  Object.defineProperty(bomb[2], 'features', { enumerable: true, get() { throw new Error('robot çöktü'); } });
  assert.throws(() => chain.rank({ no: 1, horses: bomb }, bomb, {}), /robot çöktü/);
});

test('Şef önbelleği istemcinin verdiği anahtarla başka bültenin raporunu döndürmez', async () => {
  const api = require('../api/astra-orchestrator');
  let calls = 0;
  const handler = api.createAstraOrchestratorHandler({
    env: { OPENAI_API_KEY: 'k' },
    fetchImpl: async () => { calls += 1; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ verdict: { status: 'dikkat', confidence: 50, summary: 'özet' }, notes: [] }) } }] }) }; }
  });
  const ask = (city) => { const res = response(); return handler({ method: 'POST', headers: {}, body: { cacheKey: 'aynı-anahtar', input: { meta: { city }, legs: [{ leg: 1, horses: sixHorses() }] } } }, res).then(() => res); };
  await ask('İzmir');
  const first = calls;
  await ask('Adana');
  assert.ok(calls > first, 'farklı özet modele yeniden sorulmalı');
  const before = calls;
  await ask('Adana');
  assert.equal(calls, before, 'aynı özet önbellekten gelmeli');
});

test('Şef özetinde ölçülemeyen değer 0 değil null gider', () => {
  const { promptPayload } = require('../api/astra-orchestrator');
  const text = JSON.stringify(promptPayload({ legs: [{ leg: 1, race: 1, horses: [{ n: 1, name: 'A', agf: null, score: 0, kgs: 0, features: { trackFit: null, form: 0 } }] }] }));
  assert.match(text, /"agf":null/);
  assert.match(text, /"score":0/, 'gerçek 0 korunur');
  assert.match(text, /"kgs":0/);
  assert.match(text, /"trackFit":null,"form":0/);
});

test('Gemini anahtarı adrese yazılmaz ve model isteği süresiz beklemez', () => {
  const source = read('api/result-image-ocr.js');
  assert.doesNotMatch(source, /[?&]key=/);
  assert.match(source, /"x-goog-api-key": apiKey/);
  assert.equal(source.match(/AbortSignal\.timeout\(MODEL_TIMEOUT_MS\)/g).length, 2);
});

test('arşiv sınırı aşılınca okuma sessizce kırpılmaz, hata bildirir', async () => {
  const errors = [];
  const error = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  try {
    const store = { list: async (prefix, { limit }) => Array.from({ length: limit }, (_, index) => ({ key: `archive:${index}`, value: { races: [] } })) };
    const archive = await loadArchive({ store, maxAgeMs: 0, full: true, file: () => null });
    assert.equal(archive.cloud.ok, false);
    assert.equal(archive.cloud.error, 'archive_limit_exceeded');
  } finally { console.error = error; }
  assert.equal(errors.length, 1);
});

// Tarayıcı kodu script.js içinde durur; işlev kaynaktan alınıp yalıtılmış ortamda çalıştırılır.
function browserFunction(name, globals) {
  const source = read('script.js');
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf('\n}\n', start) + 2;
  return vm.runInNewContext(`(${source.slice(start, end)})`, { console, String, ...globals });
}

test('IndexedDB yazamayınca yedeğe düşen yeni öğrenme kaydı eskisiyle ezilmez', async () => {
  const idb = new Map([['state', { updatedAt: '2026-12-01', n: 1 }]]);
  const local = new Map();
  let full = true;
  const adapter = (map, fails) => ({ available: true, get: async (key) => map.get(key) ?? null, set: async (key, value) => { if (fails()) throw new Error('kota doldu'); map.set(key, value); return true; }, del: async (key) => map.delete(key) || true });
  const reports = [];
  const store = browserFunction('resilientLearningLocalAdapter', { window: {
    RaceErrorBoundary: { report: (name) => reports.push(name) },
    RaceLearningStorage: { createIndexedDbAdapter: () => adapter(idb, () => full), createLocalStorageAdapter: () => adapter(local, () => false) }
  } })();
  assert.equal(await store.set('state', { updatedAt: '2026-12-20', n: 2 }), true);
  assert.equal((await store.get('state')).n, 2);
  assert.deepEqual(reports, ['learningIdbWrite']);
  full = false;
  await store.set('state', { updatedAt: '2026-12-21', n: 3 });
  assert.equal((await store.get('state')).n, 3);
  assert.equal(local.size, 0, 'bayat yedek silinir');
});

test('bozuk tarayıcı kaydı sessizce ezilmez, ham hâli kenara alınır', () => {
  const values = new Map([['anahtar', '{"predictions":[1,2']]);
  const reports = [];
  const load = browserFunction('loadLegacyState', {
    STORAGE_KEY: 'anahtar', JSON, normalizeState: (value) => ({ from: value }),
    localStorage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    window: { RaceErrorBoundary: { report: (name) => reports.push(name) } }
  });
  assert.equal(load().from, null);
  assert.equal(values.get('anahtar:okunamadi'), '{"predictions":[1,2');
  assert.deepEqual(reports, ['legacyStateRead']);
});

test('yayın hattı: birleşik ağaç sınanmadan main olmaz, kilit ve belirlenimcilik kapıları koşar', () => {
  const deploy = read('.github/workflows/auto-deploy.yml');
  for (const gate of ['npm test', 'npm run verify:engine', 'npm run lock:verify', 'npm run core:verify', 'npm run build']) assert.ok(deploy.includes(gate), gate);
  const merge = deploy.indexOf('git merge --no-ff');
  const retest = deploy.indexOf("HEAD^{tree}");
  const push = deploy.indexOf('git push origin main');
  assert.ok(merge > 0 && merge < retest && retest < push, 'sıra: birleştir → farklıysa yeniden sına → gönder');
  assert.doesNotMatch(deploy, /shell-v\[0-9\]\*/, 'sürüm ondalığı düşürülmez');
  const suites = fs.readdirSync(path.join(ROOT, '.github/workflows')).filter((file) => /^\s+run: npm test$/m.test(read(`.github/workflows/${file}`)));
  assert.deepEqual(suites.sort(), ['auto-deploy.yml', 'test.yml'], 'tam paket push başına bir kez koşar');
});
