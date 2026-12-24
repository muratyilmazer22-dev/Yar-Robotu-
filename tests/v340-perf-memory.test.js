// v340.0 — HIZ + HAFIZA/ÖĞRENME SAĞLAMLIĞI testleri.
//
// Kapsam:
//  1) `lib/tr-lower.js` çıktısı `toLocaleLowerCase('tr-TR')` ile BİREBİR aynı (gerçek kart +
//     Türkçe/Unicode uç durumlar) ve sıcak modüller onu kullanıyor (kablolama + ön önbellek).
//  2) Yapıştırma otomatik analizi 600 ms → 200 ms (ölçülen gecikme azaltması) kaynak pinleri.
//  3) Astra bulut önbelleği YAZMA yanıtını denetler (sessiz yazma hatası yok).
//  4) Öğrenme katsayısı: motorun ürettiği 1,175 değeri KAYIT/OKUMA turunda korunur; nihai bant
//     0,50–1,50; ±%15 adım sınırı yalnız güncelleme anında (regresyon: v340 ölçülmüş kusur).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const trLower = require('../lib/tr-lower.js');
const workbookBulletin = require('../lib/workout-bulletin.js');
const meshCommon = require('../lib/autonomous-mesh/common.js');
const astra = require('../lib/astra-orchestrator.js');
const storage = require('../lib/learning-storage.js');
const engine = require('../lib/learning-engine.js');
const core = require('../lib/local-astra-core.js');

// ---------------------------------------------------------------- 1) Türkçe küçük harf
test('v340: tr-lower çıktısı toLocaleLowerCase(tr-TR) ile birebir aynıdır (gerçek kart + Unicode)', () => {
  const text = read('fixtures/izmir-2026-09-12-r1-r6.txt');
  const cells = text.split(/\r?\n/).flatMap((line) => line.split(/[\t|;]/));
  for (const cell of cells) {
    assert.equal(trLower.trLower(cell), cell.toLocaleLowerCase('tr-TR'), `hücre: ${JSON.stringify(cell)}`);
  }
  const edge = ['İZMİR 12.09.2026 Cumartesi', 'IĞDIR', 'ığdır', 'ŞARTLI 1', 'ÇİÇEK', 'Ö.F.ÖZEN APApranti',
    'GÖKH.GÖKÇE', 'DS', '12,60', '%28(1)', 'I İ ı i', 'ẞ', 'ÉCOLE', 'ΣΟΦΙΑ', 'ǅ', ''];
  for (const value of edge) assert.equal(trLower.trLower(value), value.toLocaleLowerCase('tr-TR'), `uç: ${JSON.stringify(value)}`);
  // Dize olmayan girdi eski davranışı korur ('' döner); trLowerText dizeye çevirir.
  assert.equal(trLower.trLower(5), '');
  assert.equal(trLower.trLower(null), '');
  assert.equal(trLower.trLowerText(5), '5');
});

test('v340: sıcak modüller Türkçe küçük harfi tek kaynaktan kullanır (kablolama)', () => {
  const workout = read('lib/workout-bulletin.js');
  const common = read('lib/autonomous-mesh/common.js');
  assert.match(workout, /require\('\.\/tr-lower'\)/);
  assert.match(workout, /root\.RaceTrLower/);
  assert.match(workout, /trLowerModule\?\.trLower/);
  assert.match(common, /require\('\.\.\/tr-lower'\)/);
  assert.match(common, /trLowerModule\?\.trLowerText/);
  const html = read('index.html');
  const trIndex = html.indexOf('/lib/tr-lower.js');
  const workoutIndex = html.indexOf('/lib/workout-bulletin.js');
  assert.ok(trIndex > 0 && workoutIndex > trIndex, 'tr-lower workout-bulletin’den ÖNCE yüklenmeli');
  assert.ok(read('service-worker.js').includes('./lib/tr-lower.js'), 'tr-lower ön önbellekte olmalı');
  // Davranış aynı: fold ve lower gerçek Türkçe metinde değişmedi.
  assert.equal(meshCommon.fold('İZMİR IĞDIR ŞARTLI ÇİÇEK'), 'izmir igdir sartli cicek');
  // İdman ayrıştırıcı gerçek metinde hâlâ çalışıyor (lower() üzerinden tr-lower kullanılır).
  assert.equal(typeof workbookBulletin.splitWorkout, 'function');
  assert.equal(typeof workbookBulletin.attachToRaces, 'function');
});

// ---------------------------------------------------------------- 2) yapıştırma gecikmesi
test('v340: yapıştırma sonrası otomatik analiz 200 ms’de kurulur (600 ms değil)', () => {
  const script = read('script.js');
  const paste = script.slice(script.indexOf('addEventListener("paste"'), script.indexOf('addEventListener("paste"') + 1200);
  assert.match(paste, /setTimeout\(tryAutoAnalyze, 200\)/);
  assert.doesNotMatch(paste, /setTimeout\(tryAutoAnalyze, 600\)/);
  assert.match(script, /YAPIŞTIRMA TEK OLAYDIR/);
});

// ---------------------------------------------------------------- 3) bulut önbellek yazması
test('v340: Astra bulut önbelleği başarısız yazmayı gizlemez (HTTP/gövde denetimi)', async () => {
  const entry = { model: 'gpt-6.3-astra', report: { verdict: { status: 'onay', confidence: 60, summary: 'x' } } };
  const failing = astra.createCloudCache({ fetchImpl: async (url, init = {}) => (init.method === 'PUT'
    ? { ok: false, status: 400, json: async () => ({ ok: false, code: 'invalid_key' }) }
    : { ok: true, status: 200, json: async () => ({ value: { entries: {} } }) }) });
  assert.equal(await failing.set('k', entry), false, 'başarısız PUT false dönmeli');
  const notConfigured = astra.createCloudCache({ fetchImpl: async (url, init = {}) => (init.method === 'PUT'
    ? { ok: true, status: 200, json: async () => ({ ok: false, cloud: false }) }
    : { ok: true, status: 200, json: async () => ({ value: { entries: {} } }) }) });
  assert.equal(await notConfigured.set('k', entry), false, 'cloud:false yazma sayılmaz');
  const okCache = astra.createCloudCache({ fetchImpl: async (url, init = {}) => (init.method === 'PUT'
    ? { ok: true, status: 200, json: async () => ({ ok: true, cloud: true }) }
    : { ok: true, status: 200, json: async () => ({ value: { entries: {} } }) }) });
  assert.equal(await okCache.set('k', entry), true);
});

// ---------------------------------------------------------------- 4) öğrenme katsayısı
function telemetryRun(observations = 40) {
  let state = storage.normalizeLearningState({});
  for (let index = 1; index <= observations; index += 1) {
    const entry = {
      date: '2026-12-01',
      city: 'İzmir',
      raceNo: index,
      surface: 'Kum',
      raceType: 'Handikap 15',
      horses: [{ number: 1, score: 80 }, { number: 2, score: 60 }],
      bots: { 'form-momentum': { byHorse: { 1: 2 } } }
    };
    const coupons = [{ date: '2026-12-01', city: 'İzmir', picks: [{ raceNo: index, horses: [1], count: 1 }] }];
    state = engine.learnFromTelemetry({
      ledger: { entries: [entry], coupons },
      outcomes: [{ date: '2026-12-01', city: 'İzmir', raceNo: index, winner: 1 }],
      previousState: state
    }).state;
  }
  return state;
}

test('v340: motorun ürettiği 1,175 katsayısı kayıt/okuma turunda korunur (eski kod 1,15’e kırpıyordu)', () => {
  const state = telemetryRun(40);
  const produced = state.robotScorecards['form-momentum'].overall.factor;
  assert.ok(produced > 1.15, `motor 1,15 üstünde üretmeli; üretilen ${produced}`);
  const saved = storage.normalizeLearningState(state);
  assert.equal(saved.robotScorecards['form-momentum'].overall.factor, produced, 'kayıt katsayıyı değiştirmemeli');
  const reloaded = storage.normalizeLearningState(JSON.parse(JSON.stringify(saved)));
  assert.equal(reloaded.robotScorecards['form-momentum'].overall.factor, produced, 'yeniden yükleme değiştirmemeli');
});

test('v340: saklanan katsayı nihai bantla sınırlanır (0,50–1,50), adım sınırı güncellemede kalır', () => {
  assert.equal(storage.finalFactor(9), 1.5);
  assert.equal(storage.finalFactor(0.2), 0.5);
  assert.equal(storage.finalFactor(1.175), 1.175);
  assert.equal(storage.finalFactor(0.8), 0.8);
  // ±%15 adım sınırı SADECE güncelleme yolunda: clampFactor ve engine.stepFactor korunur.
  assert.equal(storage.clampFactor(2), 1.15);
  assert.equal(engine.stepFactor(1, 2), 1.15);
  const broadened = storage.normalizeLearningState({
    robotScorecards: { 'form-momentum': { botId: 'form-momentum', overall: { samples: 20, hits: 18, factor: 1.28 } } },
    orchestrator: { contexts: {}, overall: { samples: 20, hits: 4, factor: 0.7 } }
  });
  assert.equal(broadened.robotScorecards['form-momentum'].overall.factor, 1.28);
  assert.equal(broadened.orchestrator.overall.factor, 0.7);
  // Yerel uzman bu geniş bandı gerçekten kullanır (çarpan 1,28 > eski 1,15 tavanı).
  const adaptive = core.adaptiveWeights(broadened);
  assert.equal(adaptive.factors.sleeper, 1.28);
});
