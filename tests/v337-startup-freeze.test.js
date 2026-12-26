// v338.0 — AÇILIŞ KİLİTLENMESİ (STARTUP FREEZE) REGRESYONU.
// Kök neden: `DOMContentLoaded` işleyicisi kabuğu `inert` bırakırken kayıtlı bülteni yeniden
// ayrıştırıp TÜM koşuları tek görevde puanlıyordu (buildRaceMarkup → v309 10.000 çekiliş) ve
// kardeş analizi her koşu için bültenin tamamını yeniden tarıyordu → 40 koşuluk kartta tek
// 46 s'lik görev (4×CPU ölçümü). Bu dosya onarımın sözleşmelerini pinler. Puanlama ağırlıkları,
// KURAL A bütçe dağıtımı, kupon matematiği, birim fiyat ve arşiv modülleri DEĞİŞMEDİ.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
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

test('boot releases the shell before the heavy startup pipeline and never blocks it', () => {
  const boot = sliceBetween(script, 'document.addEventListener("DOMContentLoaded"', 'if ("serviceWorker" in navigator');
  // Hafif faz: yalnız taslak METNİ yazılır, türetilmiş ipucu ertelenir.
  assert.match(boot, /restoreBulletinDraftInputs\(\{ deferDerived: true \}\)/, 'açılışta türetilmiş iş ertelenmeli');
  assert.doesNotMatch(boot, /^\s*restoreStoredAnalysis\(\);$/m, 'DOMContentLoaded kayıtlı analizi senkron geri yüklememeli');
  // Ağır işler (arşiv indeksi + hafıza panelleri) kabuk açılmadan ÖNCE çalışmamalı.
  const inertIndex = boot.indexOf('removeAttribute("inert")');
  assert.ok(inertIndex > 0, 'inert kaldırma yeri bulunmalı');
  const beforeInert = boot.slice(0, inertIndex);
  assert.doesNotMatch(beforeInert, /rebuildHistoricalIndexes\(\)/, 'arşiv indeksi kabuk açılmadan kurulmamalı');
  assert.doesNotMatch(beforeInert, /^\s*updateMemory\(\);$/m, 'updateMemory kabuk açılmadan çalışmamalı');
  assert.doesNotMatch(beforeInert, /^\s*renderTrainingReport\(\);$/m, 'eğitim raporu kabuk açılmadan çalışmamalı');
  // İnert kaldırıldıktan hemen sonra ertelenmiş boru hattı planlanır.
  assert.match(boot.slice(inertIndex, inertIndex + 400), /scheduleStartupHeavyWork\(\)/, 'açılış sonrası ağır iş planlanmalı');
});

test('the deferred pipeline keeps the original order and yields between steps', () => {
  const block = sliceBetween(script, 'async function runStartupHeavyWork()', 'function flushStartupCouponRender()');
  const order = ['syncVenueFromBulletin(draftText)', 'restoreStoredAnalysis({ startup: true })', 'rebuildHistoricalIndexes()', 'updateMemory()', 'renderTrainingReport()'];
  let last = -1;
  for (const step of order) {
    const index = block.indexOf(step);
    assert.ok(index > last, `adım sırası korunmalı: ${step}`);
    last = index;
  }
  // Her ağır adım arasında ana iş parçacığı bırakılır (dokunma/sekme yanıtlanır).
  const yields = (block.match(/await nextPaintSlice\(\);/g) || []).length;
  assert.ok(yields >= 4, `adımlar arasında en az 4 kare bırakılmalı (bulunan ${yields})`);
  // Türetilmiş ipucu yalnız metin kullanıcı tarafından değiştirilmediyse hesaplanır.
  assert.match(block, /if \(draftText && \$\("hamBultenInput"\)\?\.value === draftText\)/, 'metin korunmalı: kullanıcı yazdıysa ezilmez');
  // Teşhis izi (tarayıcı doğrulaması bu alanı okur).
  assert.match(block, /window\.__yrStartup = \{ stage: "done"/);
  // İlk kare iki rAF (boya) sonrası, boşta kalan zamanda başlar.
  const schedule = sliceBetween(script, 'function scheduleStartupHeavyWork()', 'function initializeMemoryBroadcastChannel()');
  assert.match(schedule, /requestAnimationFrame\(\(\) => window\.requestAnimationFrame\(/, 'iki kare beklenmeli');
  assert.match(schedule, /requestIdleCallback\(run, \{ timeout: 1200 \}\)/, 'idle çağrısı zaman aşımıyla sınırlı olmalı');
});

test('renderAnalysis scores races in slices without changing the output', () => {
  const block = sliceBetween(script, 'const markupBatch = races.length', 'await yieldToBrowser();');
  // v341: 3-6 koşuluk kart da dilimlenir (tek uzun görev donması); tek/iki koşu tek görevde kalır.
  assert.match(block, /races\.length > 1 \? 1 : 0/, 'dilim boyutu: koşu başına bir görev (v341)');
  assert.match(block, /markup\.push\(buildRaceMarkup\(race, repeatedJockeyCount\)\)/, 'aynı iş, aynı sıra (çıktı birebir)');
  assert.match(block, /await nextPaintSlice\(\);/, 'koşular arasında kare bırakılmalı');
  assert.match(block, /if \(renderToken !== analysisRenderToken\) return;/, 'eskiyen çizim iptal edilmeli');
  // Küçük liste tek DOM yazımıyla basılır (v265/v326.1 sözleşmesi korunur).
  assert.match(script, /target\.insertAdjacentHTML\("beforeend", markup\.join\(""\)\)/);
});

test('an oversized stored bulletin is not auto-analysed at boot (note, no fake data)', () => {
  const block = sliceBetween(script, 'async function restoreStoredAnalysis(options = {})', 'function compactResultsTools()');
  assert.match(script, /const STARTUP_DEFERRED_RESTORE_MAX_RACES = 24;/, 'eşik: 24 koşu');
  assert.match(block, /if \(startup && parsed\.races\.length > STARTUP_DEFERRED_RESTORE_MAX_RACES\)/, 'yalnız açılış yolunda sınır');
  assert.match(block, /data-startup-restore-skipped="1"/, 'kullanıcıya dürüst not gösterilmeli');
  const guardIndex = block.indexOf('STARTUP_DEFERRED_RESTORE_MAX_RACES');
  const renderIndex = block.indexOf('renderAnalysis(parsed.races)');
  assert.ok(guardIndex > 0 && renderIndex > guardIndex, 'sınır, çizimden ÖNCE dönmeli (analiz yapılmaz)');
  // Kullanıcı akışı (analizi başlat / kayıt sonrası tazeleme) değişmez: `startup` yoksa eski yol.
  assert.match(block, /if \(startup\) \{\n[\s\S]*?startupPendingCouponRender = true;\n[\s\S]*?\} else \{\n\s*renderKurguCoupons\(\);\n\s*\}/, 'açılışta kupon çizimi ertelenir, diğer yollarda aynı');
});

test('the coupon card is drawn when the Kurgu tab opens, not on the boot frame', () => {
  assert.match(script, /let startupPendingCouponRender = false;/);
  assert.match(script, /function flushStartupCouponRender\(\) \{\n  if \(!startupPendingCouponRender\) return;\n  startupPendingCouponRender = false;\n  renderKurguCoupons\(\);/);
  const setTab = sliceBetween(script, 'function setTab(name, { focus = false, scroll = true } = {})', 'function normalize(text)');
  assert.match(setTab, /if \(name === "kurgu" && startupPendingCouponRender\) flushStartupCouponRender\(\);/, 'Kurgu sekmesi bekleyen çizimi tamamlar');
  assert.match(script, /window\.requestIdleCallback\(\(\) => flushStartupCouponRender\(\), \{ timeout: 4000 \}\)/, 'sekme hiç açılmazsa boşta çizilir');
});

test('the late IndexedDB merge does not redraw identical content (second block removed)', () => {
  const block = sliceBetween(script, 'async function applyLateStartupRestore(', 'function markLateStartupRestoreStatus()');
  assert.match(block, /if \(startupHeavyScheduled && !startupHeavyDone\) \{/, 'ağır kuyruk çalışırken ikinci kez çizilmez');
  assert.match(block, /if \(bootRenderedSignature && stateContentSignature\(\) === bootRenderedSignature && !localChangesExist\) \{/, 'içerik imzası aynıysa yeniden çizim yok');
  assert.match(block, /restoreStoredAnalysis\(\{ startup: true \}\)/, 'geç birleşme de açılış sınırına uyar');
  const yields = (block.match(/await nextPaintSlice\(\);/g) || []).length;
  assert.ok(yields >= 4, `geç birleşme de dilimlenmeli (bulunan ${yields})`);
  assert.match(script, /if \(restoredState\) void applyLateStartupRestore\(restoredState, revisionAtFallback\);/, 'asenkron çağrı await edilmemeli');
  // İçerik imzası hafif ve deterministik olmalı (koleksiyon sayıları + son kayıt anahtarları).
  const signature = sliceBetween(script, 'function stateContentSignature()', 'async function runStartupHeavyWork()');
  assert.match(signature, /state\.predictions\.length, state\.outcomes\.length, state\.coupons\.length, state\.bulletins\.length/);
  assert.doesNotMatch(signature, /JSON\.stringify/, 'imza kopya üretmemeli');
});

test('bulletin-wide sibling analysis is computed once per bulletin (and invalidates)', () => {
  const bloodline = read('lib/intelligence/bloodline.js');
  const factory = (() => {
    const support = require('../lib/intelligence/support.js');
    const sandbox = { module: { exports: {} }, require: (id) => (id === './support' ? support : require(id)), globalThis: {} };
    sandbox.exports = sandbox.module.exports;
    vm.createContext(sandbox);
    vm.runInContext(bloodline, sandbox);
    return sandbox.module.exports;
  })();
  const races = [
    { no: 1, horses: [{ number: 1, name: 'AT BIR', sire: 'KANEKO', dam: 'COPY CAT', handicapPoints: 70 }, { number: 2, name: 'AT IKI', sire: 'KANEKO', dam: 'DIGER' }] },
    { no: 2, horses: [{ number: 1, name: 'AT UC', sire: 'KANEKO', dam: 'COPY CAT', handicapPoints: 66 }] }
  ];
  const first = factory.siblings(races[0], { allRaces: races });
  const second = factory.siblings(races[1], { allRaces: races });
  assert.deepEqual(JSON.parse(JSON.stringify(first)), JSON.parse(JSON.stringify(second)), 'aynı bülten → aynı sonuç');
  const fullPair = first.pairs.find((pair) => pair.name === 'AT BIR');
  assert.equal(fullPair.type, 'full', 'öz kardeş grubu korunmalı');
  assert.equal(fullPair.siblings.length, 1, 'öz kardeş sayısı korunmalı');
  const proven = first.horses.find((horse) => horse.name === 'AT BIR');
  assert.equal(proven.provenDamLine, true, 'kanıtlanmış anne hattı (HP 66) korunmalı');
  // Girdi değişirse memo geçersiz olur (uydurma/ bayat sonuç yok).
  races[0].horses[1].dam = 'COPY CAT';
  const updated = factory.siblings(races[0], { allRaces: races });
  const updatedPair = updated.pairs.find((pair) => pair.name === 'AT IKI');
  assert.equal(updatedPair.type, 'full', 'değişen soy bilgisi yeniden hesaplanmalı');
  // allRaces verilmezse memo kullanılmaz (tek koşu yolu aynı davranır).
  const single = factory.siblings(races[0]);
  assert.equal(single.horses.length, 2);
});

test('v338.0 ships with aligned version markers and an unchanged frozen core', () => {
  assert.match(script, /const APP_VERSION = "v346\.2";/);
  assert.match(html, /Sürüm v346\.2/);
  assert.match(worker, /const CACHE_NAME = "race-analysis-shell-v346\.2";/);
  const frozen = JSON.parse(read('lib/frozen-manifest.json'));
  const files = frozen.files || frozen;
  assert.ok(Object.keys(files).length >= 20, 'dondurulmuş çekirdek 20 dosya');
  for (const file of ['scoring.js', 'parser.js', 'lib/coupon-protection.js', 'lib/column-allocation.js', 'lib/coupon-optimizer.js', 'lib/pipeline.js', 'lib/chaos-legs.js', 'lib/ekuri.js']) {
    assert.ok(files[file], `${file} çekirdek listede olmalı`);
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');
    assert.equal(hash, files[file], `${file} hash birebir (çekirdek dokunulmadı)`);
  }
  // Açılış onarımı kupon matematiğine dokunmaz: yalnız arayüz/akış dosyaları değişir.
  assert.doesNotMatch(script, /coupon-protection'\)\.\s*planCoupon\s*=/, 'kupon planlayıcı yeniden tanımlanmamalı');
});
