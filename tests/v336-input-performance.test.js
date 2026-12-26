// v338.0 — GİRDİ/KAYIT GECİKMESİ REGRESYONU.
// Yalnız arayüz/performans katmanı: puanlama ağırlıkları, KURAL A bütçe dağıtımı, kupon
// matematiği, birim fiyat (1,25/1,00 TL) ve arşiv modülleri DEĞİŞMEDİ (frozen hash'ler ayrıca
// doğrulanır). Ölçüm: 323 KB TJK sayfa kopyası, Chromium CDP, 390×844.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const script = read('script.js');
const html = read('index.html');
const worker = read('service-worker.js');

function sliceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, `başlangıç bulunamadı: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.ok(end > start, `bitiş bulunamadı: ${endMarker}`);
  return source.slice(start, end);
}

test('bulletin split (OMNI + workout) is computed once per text', () => {
  // Aynı metin için ikinci çağrı memoize sonucu döndürür (300 KB kopyada ~190 ms tasarruf).
  const block = sliceBetween(script, '// v336 — TEK KUTU AYRIMI MEMOİZE', 'function programBulletinText(');
  const sandbox = {
    calls: 0,
    window: {
      RaceWorkoutBulletin: { splitWorkout: (program) => ({ bulletin: `GOVDE:${program}`, workoutText: 'IDMAN' }) }
    },
    omniAnalyze: () => ({ ok: false, programText: '' })
  };
  vm.createContext(sandbox);
  vm.runInContext(`${block}\nthis.__omni = omniSplitFor;`, sandbox);
  const first = sandbox.__omni('AYNI METİN');
  const second = sandbox.__omni('AYNI METİN');
  assert.equal(first, second, 'aynı metin aynı sonuç nesnesini döndürmeli');
  assert.equal(first.bulletin, 'GOVDE:AYNI METİN');
  const third = sandbox.__omni('BAŞKA METİN');
  assert.notEqual(third, first, 'farklı metin yeniden hesaplanır');
  // runAnalysis ayrımı HAM metinle yapar; şerit denetimi de ham metni kullandığı için memo tutar.
  const run = sliceBetween(script, 'async function runAnalysis(onProgress) {', 'const omni = workoutSplit.omni;');
  assert.match(run, /const bulletinRawInput = \$\("hamBultenInput"\)\.value;/);
  assert.match(run, /const input = bulletinRawInput\.trim\(\);/);
  assert.match(run, /const workoutSplit = omniSplitFor\(bulletinRawInput\);/);
});

test('parseRacesDetailed is memoized for the same text and stays read-only', () => {
  const block = sliceBetween(script, '// v336 — AYRIŞTIRMA MEMOİZE', '\nfunction parseRaces(');
  const sandbox = {
    parseCalls: 0,
    lastOptions: null,
    window: {
      RaceParser: {
        parseRacesDetailed: (text, options) => {
          sandbox.parseCalls += 1;
          sandbox.lastOptions = options;
          return { races: [{ no: 1 }], warnings: [], notes: [], text: text.slice(0, 4) };
        }
      }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(`${block}\nthis.__parse = parseBulletinDetailed;`, sandbox);
  const a = sandbox.__parse('BULTEN', { venue: { city: 'İzmir' }, alreadySplit: true });
  const b = sandbox.__parse('BULTEN', { venue: { city: 'Ankara' }, alreadySplit: true });
  assert.equal(sandbox.parseCalls, 1, 'aynı metin için ayrıştırma bir kez çalışır');
  assert.equal(a, b, 'memoize edilmiş ayrıntı paylaşılır (hipodrom alanları parseRaces içinde yazılır)');
  sandbox.__parse('BULTEN', { resultContext: true });
  assert.equal(sandbox.parseCalls, 2, 'sonuç bağlamı ayrı anahtar üretir');
  sandbox.__parse('IKINCI BULTEN');
  sandbox.__parse('UCUNCU BULTEN');
  assert.equal(sandbox.parseCalls, 4);
  sandbox.__parse('BULTEN');
  assert.equal(sandbox.parseCalls, 5, 'önbellek en fazla 2 kayıt tutar (LRU)');
  // parseRaces memoize yardımcısını kullanır ve paylaşılan `notes` dizisini kopyalar.
  assert.match(script, /const detailed = parseBulletinDetailed\(parseText, options\);/);
  assert.match(script, /const parserNotes = \[\.\.\.\(detailed\.notes \|\| \[\]\)\];/);
  assert.doesNotMatch(script, /const parserNotes = detailed\.notes \|\| \[\];/);
});

test('the heavy bulletin queue is split into paint-aware slices and paste keeps its own queue', () => {
  const queue = sliceBetween(script, 'const scheduleBulletinWork = (delay = 300) => {', 'const scheduleVenueDetection = (delay)');
  // Sıra korunur: taslak → hipodrom → (kare) → şerit → geçersizleştirme.
  const order = ['saveBulletinDraft("program", { text });', 'syncVenueFromBulletin(text);', 'await nextPaintSlice();', 'updateBulletinStatusStrip();', 'invalidateAnalyzedCoupon();'];
  let cursor = -1;
  for (const step of order) {
    const at = queue.indexOf(step);
    assert.ok(at > cursor, `adım sırası bozuk: ${step}`);
    cursor = at;
  }
  // Yapıştırma kendi 0 ms kuyruğunu kurar; ardından gelen input olayı onu ezmez.
  assert.match(script, /let pasteQueuePending = false;/);
  assert.match(script, /pasteQueuePending = true;\n    scheduleVenueDetection\(0\);/);
  assert.match(script, /if \(pasteQueuePending\) \{\n      pasteQueuePending = false;\n      return;\n    \}/);
  // Büyük kopyada kuyruk 700 ms'ye çekilir; eşik altında 300 ms korunur.
  assert.match(script, /const LARGE_BULLETIN_CHARS = 120000;/);
  assert.match(script, /if \(bulletinText\.length > LARGE_BULLETIN_CHARS\) scheduleBulletinWork\(700\);\n    else scheduleBulletinWork\(300\);/);
  // Yazma dinleyicisi hâlâ ağır iş yapmaz.
  const inputBlock = script.slice(script.indexOf('$("hamBultenInput")?.addEventListener("input", () => {'));
  const inputHandler = inputBlock.slice(0, inputBlock.indexOf('});'));
  assert.ok(!/saveBulletinDraft|syncVenueFromBulletin|updateBulletinStatusStrip|invalidateAnalyzedCoupon/.test(inputHandler));
  // Bekleyen taslak sekme kapanırken/gizlenirken yazılır.
  assert.match(script, /window\.addEventListener\("pagehide", \(\) => \{ flushPendingDrafts\(\); flushLocalWrite\(\); \}\);/);
  assert.match(script, /if \(document\.visibilityState === "hidden"\) \{\n    flushPendingDrafts\(\);\n    flushLocalWrite\(\);/);
  assert.match(script, /function flushPendingDrafts\(\) \{[\s\S]*?if \(venueDetectTimer\)[\s\S]*?flushBulletinDraft\(\);[\s\S]*?if \(resultDraftTimer\) flushResultDraft\(\);/);
});

test('the result textarea never saves a draft per keystroke', () => {
  const block = sliceBetween(script, '$("sonucluBultenInput")?.addEventListener("input", () => {', '$("manualCouponForm")');
  assert.doesNotMatch(block, /saveBulletinDraft\("result"/, 'tuş başına taslak yazımı yok');
  assert.match(block, /scheduleResultVenueSync\(\);\n      scheduleResultDraft\(\);/);
  assert.match(script, /function scheduleResultDraft\(delay = 200\) \{[\s\S]*?Math\.max\(60, delay\)/);
  // Tarih değişimi bekleyen taslağı hemen yazar (kaydet yolu güncel değeri okur).
  assert.match(block, /\$\("resultsDateInput"\)\?\.addEventListener\("change", \(\) => \{\n    flushResultDraft\(\);/);
});

test('cloud sync deep copy runs inside the queue, after a paint slice, not in the click frame', () => {
  const sync = sliceBetween(script, 'function queueDatabaseMemorySync(immediate = false) {', 'function firebasePasswordAuthMessage');
  const codeOnly = sync.split('\n').filter((line) => !line.trim().startsWith('//')).join('\n');
  const cloneAt = codeOnly.indexOf('let snapshot = JSON.parse(JSON.stringify(state));');
  const paintAt = codeOnly.indexOf('await nextPaintSlice();');
  assert.ok(paintAt > 0 && cloneAt > paintAt, 'kopya boyamadan sonra alınır');
  assert.doesNotMatch(codeOnly.slice(0, paintAt), /JSON\.parse\(JSON\.stringify/, 'çağıran karede derin kopya yok');
  // Tazelik denetimleri await'lerden sonra korunur.
  assert.match(codeOnly, /if \(firebaseAccount\?\.uid !== account\.uid \|\| snapshot\.localUpdatedAt !== state\.localUpdatedAt\) return false;/);
});

test('v336 ships with aligned version markers and an unchanged frozen core', () => {
  assert.match(script, /const APP_VERSION = "v350\.0";/);
  assert.match(html, /Sürüm v350\.0/);
  assert.match(worker, /const CACHE_NAME = "race-analysis-shell-v350\.0";/);
  // Tarayıcı kapısı: bütçe şeffaflık satırı TAM metinde aranır (300 karakterlik dilim yanlış
  // kırmızı üretiyordu) ve CLS penceresi her yeni görünümde sıfırlanır (gezinme eşdeğeri).
  const gate = fs.readFileSync(path.join(root, 'scripts/ui-browser-health.js'), 'utf8');
  assert.match(gate, /return \{ text, head: text\.slice\(0, 300\)/);
  assert.match(gate, /tüm ayaklar tam kapsamda\/i\.test\(budget\.text\)/);
  assert.ok((gate.match(/window\.__yrCls = 0;/g) || []).length >= 3, 'CLS penceresi sıfırlamaları');
  // Aynı performans sözleşmesi mobil CSS'te korunur (ağır efekt yok).
  assert.doesNotMatch(html, /backdrop-filter\s*:\s*blur/);
  assert.match(html, /\.race\{[^}]*content-visibility:auto/);
  const frozen = JSON.parse(read('lib/frozen-manifest.json'));
  const files = Object.keys(frozen.files || frozen);
  assert.ok(files.length >= 20, 'dondurulmuş çekirdek 20 dosya');
  for (const file of ['scoring.js', 'parser.js', 'lib/coupon-protection.js', 'lib/column-allocation.js', 'lib/pipeline.js']) {
    assert.ok(files.includes(file), `${file} çekirdekte kalır`);
  }
  assert.ok(!files.includes('script.js'), 'script.js çekirdek değil (arayüz katmanı)');
});
