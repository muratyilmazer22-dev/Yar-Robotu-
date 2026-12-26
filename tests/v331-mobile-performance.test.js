// v331.0 — MOBİL DONMA / BOŞ SAYFA / PWA sözleşmesi.
// Bu testler YALNIZ arayüz/performans katmanını pinler: puanlama ağırlıkları, KURAL A bütçe
// dağıtımı, kupon matematiği ve birim fiyat DEĞİŞMEZ (frozen çekirdek hash'leri ayrıca doğrulanır).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const script = read('script.js');
const html = read('index.html');
const worker = read('service-worker.js');
const manifest = JSON.parse(read('manifest.webmanifest'));

test('bulletin input is debounced once (300 ms) and never saves/parses per keystroke', () => {
  // Tek kuyruk: taslak yazımı + hipodrom + şerit + geçersizleştirme aynı 300 ms debounce içinde.
  assert.match(script, /const scheduleBulletinWork = \(delay = 300\) => \{[\s\S]*?saveBulletinDraft\("program", \{ text \}\);[\s\S]*?syncVenueFromBulletin\(text\);[\s\S]*?updateBulletinStatusStrip\(\);[\s\S]*?invalidateAnalyzedCoupon\(\);/);
  assert.match(script, /Math\.max\(60, delay\)/);
  // Eski yardımcılar aynı kuyruğa delege eder (iki ayrı timer yok).
  assert.match(script, /const scheduleVenueDetection = \(delay\) => scheduleBulletinWork\(delay\);/);
  assert.match(script, /const scheduleBulletinStatus = \(delay\) => scheduleBulletinWork\(delay\);/);
  // `input` dinleyicisi yalnız iki ucuz kontrol + kuyruk çağrısı yapar; ağır iş yok.
  const inputBlock = script.slice(script.indexOf('$("hamBultenInput")?.addEventListener("input", () => {'));
  const inputHandler = inputBlock.slice(0, inputBlock.indexOf('});'));
  assert.ok(!/saveBulletinDraft/.test(inputHandler), 'input handler must not persist the draft synchronously');
  assert.ok(!/invalidateAnalyzedCoupon/.test(inputHandler), 'input handler must not invalidate the DOM synchronously');
  assert.ok(!/syncVenueFromBulletin|updateBulletinStatusStrip/.test(inputHandler), 'input handler must not parse the bulletin');
  assert.match(inputHandler, /scheduleBulletinWork\(300\)/);
  // Tuş başına invalidate bağı kaldırıldı.
  assert.doesNotMatch(script, /addEventListener\("input", \(\) => invalidateAnalyzedCoupon\(\)\)/);
  // Yapıştırma akışı korunur: elle fiyat kilidi sıfırlanır, otomatik analiz 600 ms'de tetiklenir.
  const paste = script.slice(script.indexOf('addEventListener("paste", () => {'));
  assert.ok(paste.indexOf('resetUnitPriceAuto();') > -1 && paste.indexOf('resetUnitPriceAuto();') < paste.indexOf('scheduleVenueDetection(0);'));
  assert.match(paste.slice(0, 900), /setTimeout\(tryAutoAnalyze, 200\)/);
});

test('analysis loop yields per race with a paint-aware slice and a real progress meter', () => {
  assert.match(script, /function nextPaintSlice\(\) \{[\s\S]*?visibilityState === "hidden"[\s\S]*?setTimeout\(resolve, 0\)[\s\S]*?nextAnimationFrame\(\)/);
  assert.match(script, /onProgress\?\.\(index \+ 1, races\.length\);[\s\S]{0,400}await nextPaintSlice\(\);/);
  // İlerleme: yüzde hem DOM'a (dataset + CSS değişkeni) hem buton metnine yazılır.
  assert.match(script, /document\.body\.dataset\.analysisProgress = String\(percent\);/);
  assert.match(script, /setProperty\("--yr-analysis-progress", `\$\{percent\}%`\)/);
  assert.match(script, /Koşular analiz ediliyor… \$\{completed\}\/\$\{total\} · %\$\{percent\}/);
  // finally: gösterge temizlenir (takılı kalan ilerleme çubuğu yok).
  assert.match(script, /analysisInProgress = false;\s*\n\s*delete document\.body\.dataset\.analysisProgress;/);
  // CSS: animasyonsuz, genişliği yüzdeye bağlı çubuk (sürekli kare üretmez).
  assert.match(html, /body\[data-analysis-progress\]::before\{[^}]*width:var\(--yr-analysis-progress,10%\)[^}]*animation:none/);
});

test('only the active tab keeps heavy DOM: prune on switch, re-render on return', () => {
  assert.match(script, /const PRUNABLE_PANELS = \{[\s\S]*?analiz: \["kosuSonucAlani"\][\s\S]*?kurgu: \["kurguCoupons"\][\s\S]*?ogrenme: \["learningCenterStatus", "learningCenterStats"\]/);
  assert.match(script, /function panelMemoryTight\(\) \{[\s\S]*?deviceMemory[\s\S]*?jsHeapSizeLimit/);
  assert.match(script, /function pruneInactivePanelDom\(activePanel\) \{[\s\S]*?replaceChildren\(\)[\s\S]*?stalePanels\.add\(name\)/);
  assert.match(script, /function rehydratePanel\(name\) \{[\s\S]*?renderAnalysis\(lastParsedRaces\)[\s\S]*?renderKurguCoupons\(\)[\s\S]*?renderLearningCenter\(\)/);
  // setTab: budama + yeniden üretim birlikte çağrılır.
  assert.match(script, /pruneInactivePanelDom\(target\);\s*\n\s*releaseStandalonePanelMemory\(\);\s*\n\s*rehydratePanel\(name\);/);
  // Budama puanlama/kupon nesnelerine dokunmaz: yalnız DOM ve açık <details> kapatılır.
  const prune = script.slice(script.indexOf('function pruneInactivePanelDom'), script.indexOf('function rehydratePanel'));
  assert.doesNotMatch(prune, /lastAnalysis\s*=|lastCoupons\s*=|scoreRace\(/);
});

test('mobile CSS drops blur, heavy shadows and endless animations; cards stay lazily painted', () => {
  const media = html.slice(html.indexOf('@media(max-width:768px){'));
  const block = media.slice(0, media.indexOf('\n    }'));
  // Dosyada blur hiç yok (v331 öncesi de yoktu); mobil blok ağır efekt bırakmaz.
  assert.doesNotMatch(html, /backdrop-filter\s*:\s*blur/);
  assert.match(block, /box-shadow:none!important/);
  assert.match(block, /animation-duration:1ms!important/);
  assert.match(block, /content-visibility:auto;contain-intrinsic-size:auto 320px/);
  // Masaüstü sözleşmesi korunur: kartlar yine content-visibility ile atlanır.
  assert.match(html, /\.race\{[^}]*content-visibility:auto/);
  assert.match(html, /\.coupon-detail,\.kurgu-pool\{content-visibility:auto/);
});

test('PWA installs full screen: manifest + iOS metas + relative service worker scope', () => {
  assert.equal(manifest.display, 'standalone');
  assert.deepEqual(manifest.display_override, ['standalone', 'fullscreen']);
  assert.equal(manifest.start_url, '/?source=pwa');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.theme_color, '#0b1220');
  assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512'));
  assert.match(html, /<meta name="mobile-web-app-capable" content="yes">/);
  assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/);
  assert.match(html, /<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">/);
  assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest">/);
  // SW göreli kayıt: GitHub Pages alt dizininde de aynı kapsamla çalışır.
  assert.match(script, /navigator\.serviceWorker\.register\("\.\/service-worker\.js"/);
  assert.match(worker, /const CACHE_NAME = "race-analysis-shell-v347\.0";/);
});

test('version stamps agree and the scoring/coupon core is untouched', () => {
  assert.match(script, /const APP_VERSION = "v347\.0";/);
  assert.match(worker, /const CACHE_NAME = "race-analysis-shell-v347\.0";/);
  assert.match(html, /id="buildVersion"[^>]*>Sürüm v347\.0(?: \(FROZEN\))?</);
  assert.match(read('AGENTS.md'), /- Cache: `race-analysis-shell-v347\.0`/);
  // Frozen çekirdek hash'leri manifestle birebir: puanlama/kupon dosyaları bu sürümde değişmedi.
  const frozen = JSON.parse(read('lib/frozen-manifest.json'));
  const entries = Array.isArray(frozen) ? frozen : Object.entries(frozen.files || frozen);
  const hashes = new Map(entries.map((entry) => (Array.isArray(entry) ? entry : [entry.file, entry.sha256])));
  for (const file of ['scoring.js', 'lib/coupon-optimizer.js', 'lib/coupon-protection.js', 'lib/column-allocation.js']) {
    const expected = hashes.get(file);
    assert.ok(expected, `${file} must be listed in the frozen manifest`);
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');
    assert.equal(actual, expected, `${file} must match its frozen hash (scoring/coupon math unchanged)`);
  }
});
