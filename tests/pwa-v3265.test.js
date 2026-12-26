// v328.0 — PWA (ana ekran uygulaması) güncelleme, önbellek temizliği ve dokunma gecikmesi sözleşmesi.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('v328.0 manifest her zaman temiz üretim kökünü açar', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.start_url, '/?source=pwa');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.match(read('index.html'), /rel="manifest" href="\.\/manifest\.webmanifest"/);
});

test('v328.0 service worker hemen devralır ve eski kabuk önbelleklerini siler', () => {
  const sw = read('service-worker.js');
  assert.match(sw, /const CACHE_NAME = "race-analysis-shell-v348\.0"/);
  assert.match(sw, /self\.skipWaiting\(\)/);
  assert.match(sw, /self\.clients\.claim\(\)/);
  assert.match(sw, /event\.data\?\.type === "SKIP_WAITING"/);
  assert.match(sw, /key\.startsWith\("race-analysis-shell-"\)/);
  assert.match(sw, /caches\.delete\(key\)/);
  assert.doesNotMatch(sw, /&& complete\)\s*\.map/);
});

test('v328.0 standalone ön plana dönünce bekleyen worker devreye alınır', () => {
  const script = read('script.js');
  assert.match(script, /const APP_VERSION = "v348\.0"/);
  assert.match(script, /function isStandalonePwa\(\)/);
  assert.match(script, /display-mode: standalone/);
  assert.match(script, /registration\.waiting/);
  assert.match(script, /postMessage\(\{ type: "SKIP_WAITING" \}\)/);
  assert.match(script, /document\.addEventListener\("visibilitychange"/);
});

test('v328.0 standalone sekme geçişinde ağır önbellekleri bırakır ve dokunma gecikmesini kaldırır', () => {
  const script = read('script.js');
  const html = read('index.html');
  assert.match(script, /function releaseStandalonePanelMemory\(\)/);
  assert.match(script, /releaseStandalonePanelMemory\(\);/);
  assert.match(script, /analysisReasoningCache\.clear\(\)/);
  assert.match(script, /analysisTableCache\.clear\(\)/);
  assert.match(html, /html\{[^}]*touch-action:manipulation/);
  assert.match(html, /body\{[^}]*touch-action:manipulation/);
  assert.match(html, /button,\.btn,\.section-tab,a,summary,input,select,textarea\{touch-action:manipulation\}/);
  assert.match(html, /#kosuSonucAlani,#kurguCoupons,#historyArea,#statsArea,#learningRobotTable\{content-visibility:auto/);
});
