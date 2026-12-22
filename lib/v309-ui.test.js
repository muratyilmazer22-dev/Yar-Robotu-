// v309 — arayüz kablolama sözleşmesi: motor anahtarı, strict memoization, çapraz kupon
// sigortası, bütçe doldurma, yarış sonrası karne/otopsi ve hafif mobil rozetler.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('index.html');
const script = read('script.js');
const worker = read('service-worker.js');

test('the top panel offers a v309 / v308 engine switch, v309 is the default', () => {
  assert.match(html, /class="engine-switch"/);
  assert.match(html, /id="engineV309"[^>]*data-engine="v309"[^>]*aria-pressed="true"[^>]*>v309</);
  assert.match(html, /id="engineV308"[^>]*data-engine="v308"[^>]*aria-pressed="false"[^>]*>v308</);
  assert.match(html, /8 robot \+ kalkan/);

  // Arayüz sadeleştirme: motor anahtarı DOM'da kalır (v308 geri dönüş yolu) ama CSS ile gizlenir.
  assert.match(html, /\.engine-row\{display:none\}/);
  assert.doesNotMatch(html, /\.engine-row\{display:flex/);
  assert.match(script, /const ENGINE_SWITCH_VISIBLE = false;/);
  assert.match(script, /if \(ENGINE_SWITCH_VISIBLE && \(stored === "v308" \|\| stored === "v309"\)\) return stored;/);
  assert.match(script, /let engineMode = "v309";/);
  assert.match(script, /function setEngineMode\(mode\)/);
  assert.match(script, /window\.localStorage\?\.setItem\(ENGINE_MODE_KEY, next\)/);
  assert.match(script, /scoreCache = new WeakMap\(\);\s*\n\s*resetV309Memo\(\);/);
});

test('the engine bundle is loaded before script.js and precached by the service worker', () => {
  const bundleIndex = html.indexOf('/lib/v309-engine.js');
  const scriptIndex = html.indexOf('/script.js');
  assert.ok(bundleIndex > 0, 'v309 paketi index.html içinde yüklenmiyor');
  assert.ok(bundleIndex < scriptIndex, 'v309 paketi script.js’ten ÖNCE yüklenmeli');
  assert.match(worker, /"\.\/lib\/v309-engine\.js"/);
  assert.match(worker, /race-analysis-shell-v\d+/);
});

test('the 10.000-draw simulation is memoized by the bulletin fingerprint only', () => {
  assert.match(script, /let v309Memo = \{ key: null, results: new Map\(\)/);
  assert.match(script, /function v309BulletinKey\(\)/);
  assert.match(script, /hash = Math\.imul\(hash, 16777619\)/);
  // v330 — memo anahtarına aktif AGF/havuz imzası eklendi (1. ve 2. Altılı birbirinin v309
  // çıktısını kullanmasın).
  assert.match(script, /const memoKey = `\$\{v309Memo\.key\}\|\$\{Number\(race\.no\)\}\|\$\{agfSignature\}`/);
  assert.match(script, /poolAgfSignature\(ranked\)/);
  assert.match(script, /if \(cached\) return cached;/);
  // v309 yalnız scoreRace içinde çalışır; scoreRace WeakMap ile önbelleklenir ⇒ bütçe/sekme
  // değişimi simülasyonu yeniden çalıştıramaz.
  assert.match(script, /const engineRanked = applyV309Stage\(race, cappedRanked\)/);
  assert.equal((script.match(/applyV309Stage\(/g) || []).length, 2, 'yalnız tanım + tek çağrı');
  assert.match(script, /function resetV309Memo\(\)/);
});

test('the two altılı coupons are hedged on their shared legs before planning', () => {
  assert.match(script, /function buildCouponPicks\(races, poolOrdinal = 0\)/);
  assert.match(script, /window\.RaceV309\.hedgeCrossCoupon\(/);
  assert.match(script, /const completePools = recommendation\.pools\.filter\(\(pool\) => pool\.complete\)/);
  assert.match(script, /preparedPicks\.get\(firstPool\.poolKey\)\.picks = hedge\.first/);
  assert.match(script, /preparedPicks\.get\(secondPool\.poolKey\)\.picks = hedge\.second/);
  assert.match(script, /prepared\?\.picks \? \{ picks: prepared\.picks \} : \{\}/);
  assert.match(script, /function insuranceMarkup\(\)/);
  assert.match(script, /Çapraz Kupon Sigortası/);
});

test('the 300 TL plan is filled by the DP without shrinking any leg', () => {
  assert.match(script, /function applyV309BudgetFill\(picks, planned, budget, unit, fillAll = false\)/);
  // v309 dolguyu sahiplenir: v300 fillAllocate devre dışı, hedef %90 (tam dolgu anahtarı %99,9).
  assert.match(script, /const planOptions = \{ smallSix: smallSixMode, surpriseCount, fullFill: v309Filling \? false : fullFill \};/);
  assert.match(script, /const effectiveConfig = fillAll \? \{ \.\.\.config, budgetFillTarget: 0\.999 \} : config;/);
  assert.match(script, /window\.RaceV309\.fillBudget\(/);
  assert.match(script, /if \(!filled \|\| filled\.overBudget \|\| filled\.columns < Number\(plan\.columns\)\) return planned;/);
  assert.match(script, /pick\.count = filled\.counts\[index\];/);
  assert.match(script, /pick\.label = window\.RaceV290Locks\?\.labelForCount\?\.\(pick\.count\)/);
});

test('the post-race scorecard and failure log run on saved results', () => {
  assert.match(html, /id="postRaceAudit"/);
  assert.match(script, /function runPostRaceAudit\(\{ rankings, results, coupons, date, city \}\)/);
  assert.match(script, /window\.RaceV309\.auditPostRace\(/);
  assert.match(script, /state\.lastPostRaceAudit = \{ \.\.\.audit/);
  assert.match(script, /Doğruluk Karnesi ve Hata Otopsisi/);
  assert.match(script, /1\.349 koşuluk kör referans bandı/);
  assert.match(script, /Hata Otopsisi \(\$\{audit\.failures\.length\}\)/);
  // Karne, kayıtlı tahmin sırası + gerçek kazananlar + bu günün kuponlarıyla çalışır.
  assert.match(script, /runPostRaceAudit\(\{\s*\n\s*rankings: latestRankings\.map/);
});

test('horse rows show at most two v309 badges and hide the 8-robot dump in an accordion', () => {
  assert.match(script, /const V309_BADGE_ORDER = \[/);
  assert.match(script, /\.filter\(\(\[flag\]\) => payload\.flags\.includes\(flag\)\)\.slice\(0, 2\)/);
  assert.match(script, /class="v309-drawer"><summary>8 robot dökümü<\/summary>/);
  assert.match(script, /\$\{v309Badges\(horse\)\}\$\{v309DetailMarkup\(horse\)\}/);
  assert.match(html, /\.v309-badge\{/);
  assert.match(html, /\.v309-drawer\{/);
});

test('every leg carries the orchestrator strategy note in Kurgu and Analiz', () => {
  assert.match(script, /function v309StrategyMarkup\(ranked\)/);
  assert.match(script, /Baş Orkestratör:/);
  assert.match(script, /\$\{v309StrategyMarkup\(ranked\)\}/);
  assert.match(script, /function v309LegStrategyMarkup\(pick, legIndex\)/);
  assert.match(script, /\$\{v309LegStrategyMarkup\(pick, legIndex\)\}/);
});

test('the version badge, cache name and app version all agree', () => {
  const cacheName = (worker.match(/const CACHE_NAME = "([^"]+)"/) || [])[1];
  const version = String(cacheName || '').replace('race-analysis-shell-', '');
  assert.ok(version, 'the service worker must declare a cache name');
  assert.match(html, new RegExp(`Sürüm ${version}`));
  assert.match(worker, new RegExp(`const CACHE_NAME = "race-analysis-shell-${version}";`));
  assert.match(script, new RegExp(`const APP_VERSION = "${version}";`));
});
