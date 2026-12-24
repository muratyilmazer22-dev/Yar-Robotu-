// v332 — UI: kapalı <details> gövdeleri tembel kurulur + kupon çizimi kareden sonraya bırakılır.
// Motor (lib/, scoring, kupon matematiği, birim fiyat, arşiv) DEĞİŞMEDİ; yalnız arayüz.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const script = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');

test('lazy body helper: scope-separated caches, fill-on-open, delete after fill', () => {
  assert.match(script, /const lazyBodyCaches = \{ analysis: new Map\(\), coupon: new Map\(\) \};/);
  assert.match(script, /function lazyBodySlot\(markup, scope = "analysis"\) \{/);
  assert.match(script, /return `<div data-lazy-body="\$\{key\}"><\/div>`;/);
  assert.match(script, /function fillLazyBody\(slot\) \{[\s\S]*?slot\.innerHTML = markup;[\s\S]*?cache\.delete\(key\);/);
  assert.match(script, /document\.addEventListener\("toggle", \(event\) => fillLazyBodiesIn\(event\.target\), true\);/);
  // Kupon çizimi analiz panelinin bekleyen gövdelerini geçersiz kılmaz (ayrı kapsam).
  assert.match(script, /resetLazyBodies\("analysis"\)/);
  assert.match(script, /resetLazyBodies\("coupon"\)/);
});

test('the collapsed robot drawer builds its rows only when opened', () => {
  // Pinlenmiş açılış etiketi korunur (v309-ui sözleşmesi).
  assert.match(script, /class="v309-drawer"><summary>8 robot dökümü<\/summary>\$\{lazyBodySlot\(/);
  const drawer = script.slice(script.indexOf('class="v309-drawer"'));
  const line = drawer.slice(0, drawer.indexOf('\n'));
  assert.ok(line.includes('lazyBodySlot('), 'drawer body must be lazy');
  assert.ok(!/<ul>\$\{layers\.map/.test(line.split('lazyBodySlot(')[0]), 'no eager <ul> before the slot');
});

test('the collapsed coupon rationale block builds its body only when opened', () => {
  assert.match(script, /<details class="coupon-notes"><summary>Kupon gerekçesi, kapsam ve ek öneriler<\/summary>\$\{lazyBodySlot\(/);
  assert.match(script, /\$\{lazyBodySlot\(`\$\{detailNotes\}\$\{extraSuggestions\}`, "coupon"\)\}/);
  assert.ok(!/<details class="coupon-notes">[\s\S]{0,120}\$\{detailNotes\}\$\{extraSuggestions\}<\/details>/.test(script),
    'the coupon notes body must not be inserted eagerly');
});

test('a budget/unit change renders the coupon on the next frame, not inside the input frame', () => {
  assert.match(script, /let couponRenderFrame = 0;/);
  assert.match(script, /if \(couponRenderFrame\) cancelAnimationFrame\(couponRenderFrame\);/);
  assert.match(script, /couponRenderFrame = requestAnimationFrame\(\(\) => \{\n      couponRenderFrame = 0;\n      if \(analysisInProgress \|\| !lastAnalyzedBulletin \|\| !lastAnalysis\.length\) return;\n      renderKurguCoupons\(\);\n    \}\);/);
  // 400 ms debounce korunur (tuş başına çizim yok).
  assert.match(script, /couponRecalcTimer = setTimeout\(refreshKurgu, 400\);/);
});

test('the UI ships with an aligned cache name and badge (version bumped each release)', () => {
  assert.match(script, /const APP_VERSION = "v340\.0";/);
  assert.match(html, /Sürüm v340\.0/);
  assert.match(sw, /const CACHE_NAME = "race-analysis-shell-v340\.0";/);
});

test('the UI change does not touch the scoring or coupon core', () => {
  // Bu dosyalar çekirdek/kilitli; UI sürümünde hash'leri değişmez (freeze.test.js doğrular).
  const frozen = JSON.parse(fs.readFileSync(path.join(root, 'lib/frozen-manifest.json'), 'utf8'));
  const files = Object.keys(frozen.files || frozen).filter((key) => typeof (frozen.files || frozen)[key] === 'string');
  assert.ok(files.length >= 20, 'frozen manifest keeps the 20 core files');
  for (const file of ['scoring.js', 'parser.js', 'lib/coupon-protection.js', 'lib/column-allocation.js']) {
    assert.ok(files.includes(file), `${file} stays in the frozen manifest`);
  }
});
