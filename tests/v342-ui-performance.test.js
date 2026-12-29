// v345.0 — SADECE ARAYÜZ (UI) AKICILIĞI: anında etkileşim, hazır durumu gecikmesi, sekme geçişi
// ve girdi/zamanlayıcı hijyeni. Bu dosya YALNIZ arayüz sözleşmelerini pinler; puanlama ağırlıkları,
// KURAL A/B bütçe dağıtımı, kupon matematiği, parser ve birim fiyat kararı DEĞİŞMEDİ
// (CORE_LOCK 25 dosya hash birebir testi bunu kanıtlar).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const script = read('script.js');
const html = read('index.html');
const worker = read('service-worker.js');
const agents = read('AGENTS.md');

function sliceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, `başlangıç bulunamadı: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.ok(end > start, `bitiş bulunamadı: ${endMarker}`);
  return source.slice(start, end);
}

test('v342 açılışta arayüz ANINDA etkileşime açılır (inert erken kalkar, ağır iş sonra)', () => {
  const boot = sliceBetween(script, 'document.addEventListener("DOMContentLoaded"', 'if ("serviceWorker" in navigator');
  const inertIndex = boot.indexOf('removeAttribute("inert")');
  assert.ok(inertIndex > 0, 'inert kaldırma yeri bulunmalı');
  const beforeInert = boot.slice(0, inertIndex);
  // Kabuk açılmadan önce ağır iş çalışmaz (v337 sözleşmesi korunur).
  assert.doesNotMatch(beforeInert, /rebuildHistoricalIndexes\(\)/, 'arşiv indeksi kabuk açılmadan kurulmamalı');
  assert.doesNotMatch(beforeInert, /^\s*updateMemory\(\);$/m, 'updateMemory kabuk açılmadan çalışmamalı');
  assert.doesNotMatch(beforeInert, /^\s*renderTrainingReport\(\);$/m, 'eğitim raporu kabuk açılmadan çalışmamalı');
  // İnert kaldırıldıktan hemen sonra ertelenmiş boru hattı planlanır ve kabuk bir daha kilitlenmez.
  assert.match(boot.slice(inertIndex, inertIndex + 400), /scheduleStartupHeavyWork\(\)/, 'açılış sonrası ağır iş planlanmalı');
  assert.equal((boot.match(/removeAttribute\("inert"\)/g) || []).length, 1, 'inert yalnız bir yerde kaldırılmalı');
  // İnert, işleyicinin ilk yarısında (teller bağlanmadan) kalkar: "Hazır" beklemek gerekmez.
  assert.ok(inertIndex < boot.indexOf('initializeMemoryNotes()'), 'inert teller bağlanmadan önce kalkmalı');
});

test('v342 hazır durumu GECİKMEZ ve geri düşmez (arka plan eşitlemesi metni ezmez)', () => {
  const boot = sliceBetween(script, 'document.addEventListener("DOMContentLoaded"', 'if ("serviceWorker" in navigator');
  // Durum metni/progress geri çekilmez: yalnız tooltip (title) yazılır.
  assert.doesNotMatch(boot, /setBootStep\("● Yerel hafıza · arka plan eşitleniyor"/, 'hazır durumu geri çekilmemeli');
  assert.match(boot, /status\.title = "Yerel hafıza arka planda eşitleniyor; arayüz kullanılabilir\."/, 'yavaş disk bilgisi ipucu olarak yazılır');
  // Geç hafıza birleşmesi de durum metnini değiştirmez.
  const mark = sliceBetween(script, 'function markLateStartupRestoreStatus()', 'let state = normalizeState(null);');
  assert.doesNotMatch(mark, /textContent = "● Yerel hafıza yüklendi"/, 'geç birleşme hazır metnini ezmemeli');
  assert.match(mark, /appStatus\.title = "Yerel hafıza arka planda yüklendi; arayüz hazır\."/, 'bilgi ipucunda kalır');
  // IndexedDB/Supabase hafıza okuması ilk etkileşimden sonra, boşta planlanır.
  assert.match(boot, /const startBackgroundMemoryRestore = \(\) => \{/, 'arka plan okuması adlandırılmış olmalı');
  assert.match(boot, /scheduleIdleTask\(startBackgroundMemoryRestore, 600\);/, 'hafıza taraması boşta başlar');
  assert.match(boot, /if \(restoredState\) void applyLateStartupRestore\(restoredState, revisionAtFallback\);/, 'asenkron çağrı await edilmez');
  // Öğrenme hidrasyonu geç birleşmede de boşta çalışır (ilk dokunuşla yarışmaz).
  const late = sliceBetween(script, 'async function applyLateStartupRestore(', 'function markLateStartupRestoreStatus()');
  assert.doesNotMatch(late, /^\s*void hydrateLearningState\(\);$/m, 'hidrasyon doğrudan çağrılmamalı');
  assert.match(late, /scheduleIdleTask\(\(\) => \{ void hydrateLearningState\(\); \}, 1500\);/, 'hidrasyon boşta');
});

test('v342 sekme geçişi kuponu MÜKERRER çizmez (aynı girdi ikinci kez kurulmaz)', () => {
  // Gerçek fonksiyon VM'de çalıştırılır: çizim sayısı ve imza kapısı davranışı ölçülür.
  const source = sliceBetween(script, 'let couponViewRenderedSignature = "";', 'function marketPendingNote()');
  const target = { childElementCount: 0, dataset: {}, innerHTML: "" };
  const calls = { renders: 0, reasoning: 0 };
  const inputs = {
    butceInput: { value: "300" },
    birimInput: { value: "1.25" },
    smallSixMode: { value: "form" },
    fullFillToggle: { checked: false }
  };
  const sandbox = {
    window: { __yrCouponRenders: 0 },
    console: { error() {} },
    activeBulletinId: "24-12-2026-IZMIR",
    lastAnalyzedBulletin: "bülten metni",
    lastAnalysis: [{ runId: "run-1" }],
    lastParsedRaces: [{}, {}, {}, {}, {}, {}],
    astraView: { status: "done" },
    activeEngineMode: () => "v309",
    $: (id) => (id === "kurguCoupons" ? target : inputs[id] || null),
    // v359: muhakeme notu yalnız kupon gerçekten çizilince yeniden istenir.
    scheduleReasoning: () => { calls.reasoning += 1; },
    renderKurguCouponsSafe: () => {
      calls.renders += 1;
      target.childElementCount = 2;
      target.innerHTML = "<section class=\"kurgu-pool\">kupon</section>";
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  const render = sandbox.renderKurguCoupons;

  render();
  assert.equal(calls.renders, 1, 'ilk çizim yapılır');
  assert.equal(sandbox.window.__yrCouponRenders, 1, 'teşhis sayacı artar');
  render();
  assert.equal(calls.reasoning, 1, 'aynı kupon için muhakeme ikinci kez çalışmaz');
  render();
  assert.equal(calls.renders, 1, 'aynı imza ikinci kez çizilmez (sekme geçişi)');
  // Girdi değişince (bütçe) yeniden çizilir.
  inputs.butceInput.value = "600";
  render();
  assert.equal(calls.renders, 2, 'bütçe değişince kupon yeniden kurulur');
  // DOM boşaltılırsa (bülten değişti) imza kapısı çizimi zorunlu kılar.
  target.childElementCount = 0;
  render();
  assert.equal(calls.renders, 3, 'boş hedef yeniden çizilir');
  // Panel/sekme çağrısı kupon matematiğine dokunmaz: fonksiyon planlama yapmaz.
  assert.doesNotMatch(source, /buildCoupon|planCoupon|legsToPicks|scoreRace/, 'çizim kapısı planlama/kupon matematiği çağırmaz');
});

test('v342 sekme geçişi panel DOM ağacını ATMAZ (unmount/remount yalnız gerçek bellek baskısında)', () => {
  const source = sliceBetween(script, 'function panelMemoryTight() {', 'function pruneInactivePanelDom(activePanel)');
  const run = (deviceMemory, usedHeap, heapLimit) => {
    const sandbox = {
      window: { navigator: { deviceMemory }, performance: { memory: { usedJSHeapSize: usedHeap, jsHeapSizeLimit: heapLimit } } },
      isStandalonePwa: () => false
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox);
    return sandbox.panelMemoryTight();
  };
  // Mobil sınıfı cihaz (4 GB) + normal yığın: DOM korunur (sekme geçişi anlık).
  assert.equal(run(4, 20 * 1024 * 1024, 2048 * 1024 * 1024), false, '4 GB cihazda panel DOM korunur');
  // Gerçek yığın baskısı: DOM atılır (bellek güvenliği korunur).
  assert.equal(run(8, 1700 * 1024 * 1024, 2048 * 1024 * 1024), true, 'yığın sınırın %75\'ini geçince budanır');
  // Çok düşük cihaz belleği standalone PWA'da budanır.
  const standalone = {
    window: { navigator: { deviceMemory: 2 }, performance: { memory: { usedJSHeapSize: 20 * 1024 * 1024, jsHeapSizeLimit: 2048 * 1024 * 1024 } } },
    isStandalonePwa: () => true
  };
  vm.createContext(standalone);
  vm.runInContext(source, standalone);
  assert.equal(standalone.panelMemoryTight(), true, 'standalone + 2 GB cihazda budanır');
  // setTab sırası korunur (budama → standalone temizliği → yeniden üretim).
  assert.match(script, /pruneInactivePanelDom\(target\);\s*\n\s*releaseStandalonePanelMemory\(\);\s*\n\s*rehydratePanel\(name\);/);
});

test('v342 girdi/mobil: bekleyen çizim zamanlayıcıları sekme kapanırken temizlenir', () => {
  const cleanup = sliceBetween(script, 'window.addEventListener("pagehide", () => {\n    clearTimeout(autoAnalyzeTimer);', 'const onPoolValueInput');
  for (const timer of ['autoAnalyzeTimer', 'invalidateTimer', 'couponRecalcTimer', 'venueDetectTimer']) {
    assert.match(cleanup, new RegExp(`clearTimeout\\(${timer}\\)`), `${timer} temizlenmeli`);
  }
  assert.match(cleanup, /cancelAnimationFrame\(couponRenderFrame\)/, 'bekleyen kupon çerçevesi iptal edilir');
  assert.match(cleanup, /\{ once: true \}\)/, 'dinleyici tek seferlik');
  // Tuş başına ağır iş yok (v331 sözleşmesi korunur): tek 300 ms kuyruk.
  const inputHandler = sliceBetween(script, 'addEventListener("input", () => {', '});');
  assert.doesNotMatch(inputHandler, /parseRaces|updateBulletinStatusStrip|saveState/, 'tuş başına ayrıştırma/kayıt yok');
  // Yapıştırma akışı korunur (tek olay → 200 ms otomatik analiz).
  const paste = script.slice(script.indexOf('addEventListener("paste", () => {'));
  assert.match(paste.slice(0, 900), /setTimeout\(tryAutoAnalyze, 200\)/, 'yapıştırma→analiz gecikmesi 200 ms');
});

test('v342 sürüm hizası ve çekirdek dokunulmadı: CORE_LOCK 25 dosya hash birebir', () => {
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'CORE_LOCK.json'), 'utf8'));
  const files = lock.files || {};
  assert.equal(Object.keys(files).length, 25, '25 çekirdek dosya');
  for (const [file, expected] of Object.entries(files)) {
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex');
    assert.equal(actual, expected, `${file} çekirdek hash birebir olmalı (v342 yalnız arayüz)`);
  }
  const cache = worker.match(/CACHE_NAME\s*=\s*"race-analysis-shell-(v[0-9.]+)"/);
  assert.ok(cache, 'CACHE_NAME okunmalı');
  assert.equal(cache[1], 'v360.0', 'sürüm v345.0');
  assert.match(html, /Sürüm v360\.0/, 'rozet sürümü');
  assert.match(script, /const APP_VERSION = "v360\.0";/, 'APP_VERSION');
  assert.match(agents, /- Cache: `race-analysis-shell-v360\.0`/, 'AGENTS cache satırı');
});
