'use strict';
// v341.0 — GÜVENLİ PERFORMANS: açılış dilimleme, boşta zamanlama, tek uçuş hafıza hidrasyonu,
// mükerrer çizim kilidi ve esnek muhakeme/kapsam danışmanlığının yerinde olduğunu pinler.
// ÇEKİRDEK DEĞİŞMEDİ: bu dosya ayrıca 25 çekirdek dosyanın SHA-256'sını CORE_LOCK.json ile
// karşılaştırır (derin denetim kanıtı) — puanlama/kupon matematiği tek bayt değişmedi.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const script = fs.readFileSync(path.join(ROOT, 'script.js'), 'utf8');
const core = fs.readFileSync(path.join(ROOT, 'lib/local-astra-core.js'), 'utf8');
const api = fs.readFileSync(path.join(ROOT, 'api/astra-orchestrator.js'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'service-worker.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const agents = fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8');

function sliceBetween(source, start, end) {
  const from = source.indexOf(start);
  assert.ok(from >= 0, `başlangıç bulunamadı: ${start}`);
  const to = source.indexOf(end, from);
  assert.ok(to > from, `bitiş bulunamadı: ${end}`);
  return source.slice(from, to);
}

test('v341 açılışta tek uzun görev yok: analiz koşu başına dilimlenir (çıktı birebir)', () => {
  const block = sliceBetween(script, 'const markupBatch = races.length', 'await yieldToBrowser();');
  assert.match(block, /races\.length > 1 \? 1 : 0/, 'her koşu ayrı görev (2+ koşu)');
  assert.match(block, /markup\.push\(buildRaceMarkup\(race, repeatedJockeyCount\)\)/, 'aynı iş, aynı sıra');
  assert.match(block, /await nextPaintSlice\(\);/, 'koşular arasında kare bırakılır');
  assert.match(block, /if \(renderToken !== analysisRenderToken\) return;/, 'eskiyen çizim iptal edilir');
  // Tek DOM yazımı korunur (v265/v326.1 sözleşmesi): dilimleme yalnız hesaplama sırasını böler.
  assert.match(script, /target\.insertAdjacentHTML\("beforeend", markup\.join\(""\)\)/);
});

test('v341 ağır açılış kuyruğu gerçek tamamlanma sözü verir (mükerrer çizim yok)', () => {
  assert.match(script, /let startupHeavyPromise = Promise\.resolve\(\);/);
  assert.match(script, /let resolveStartupHeavy = null;/);
  assert.match(script, /let startupHeavyRunning = false;/);
  const schedule = sliceBetween(script, 'function scheduleStartupHeavyWork()', 'function initializeMemoryBroadcastChannel()');
  assert.match(schedule, /startupHeavyPromise = new Promise\(\(resolve\) => \{ resolveStartupHeavy = resolve; \}\);/);
  const run = sliceBetween(script, 'async function runStartupHeavyWork()', 'function flushStartupCouponRender()');
  assert.match(run, /if \(startupHeavyRunning \|\| startupHeavyDone\) return;/, 'giriş koruması ayrı bayrak');
  assert.doesNotMatch(run, /\n  startupHeavyDone = true;\n/, 'done bayrağı başta true olmamalı (v341 kusuru)');
  assert.match(run, /finally \{[\s\S]*startupHeavyDone = true;[\s\S]*resolveStartupHeavy\?\.\(\);/, 'bitişte söz çözülür');
  const late = sliceBetween(script, 'async function applyLateStartupRestore(', 'function markLateStartupRestoreStatus()');
  assert.match(late, /const heavyPending = startupHeavyScheduled && !startupHeavyDone;/);
  assert.match(late, /if \(heavyPending\) await startupHeavyPromise;/, 'geç birleşme ağır işi bekler');
});

test('v341 açılışta kayıtlı taslak iki kez ayrıştırılmaz (şerit/hipodrom kuyruğa taşınır)', () => {
  assert.match(script, /let startupStripRefresh = null;/);
  const boot = sliceBetween(script, 'if (startupDraftText) {', 'let invalidateTimer = null;');
  assert.match(boot, /startupStripRefresh = \(\) => updateBulletinStatusStrip\(\);/, 'taslak varsa senkron ayrıştırma yok');
  assert.match(boot, /} else \{\n    syncVenueFromBulletin\(\$\("hamBultenInput"\)\?\.value \|\| ""\);\n    updateBulletinStatusStrip\(\);\n  \}/, 'boş kutu davranışı aynı');
  const run = sliceBetween(script, 'async function runStartupHeavyWork()', 'function flushStartupCouponRender()');
  assert.match(run, /await nextPaintSlice\(\);\n        const refreshStrip = startupStripRefresh;/, 'şerit ayrı görevde tazelenir');
  assert.match(run, /window\.__yrStages\.push\(\{ stage: "strip"/, 'teşhis izi');
});

test('v341 kayıttan geri yükleme dilimlidir ve await edilebilir', () => {
  assert.match(script, /async function restoreStoredAnalysis\(options = \{\}\) \{/);
  const block = sliceBetween(script, 'async function restoreStoredAnalysis(options = {}) {', 'function compactResultsTools()');
  const omni = block.indexOf('if (startup) await nextPaintSlice();');
  const parse = block.indexOf('const parsed = parseRaces(programBulletinText(source.text));');
  const render = block.indexOf('const renderPromise = renderAnalysis(parsed.races);');
  assert.ok(omni > 0 && parse > omni, 'omni ayrımı ile ayrıştırma arasında kare');
  assert.ok(render > parse, 'çizim ayrıştırmadan sonra');
  assert.match(block, /if \(startup\) await nextPaintSlice\(\);\n  const renderPromise = renderAnalysis\(parsed\.races\);/, 'çizimden önce kare');
  assert.match(block, /return renderPromise;/, 'çizim sözü döner (kuyruk bekler)');
  const refresh = sliceBetween(script, 'async function refreshMemoryViews()', '// v337 — AÇILIŞ KİLİDİ');
  assert.match(refresh, /await \(restoreStoredAnalysis\(\) \|\| undefined\);/, 'hafıza panelleri çizimden sonra');
});

test('v341 ağır yan işler boşta çalışır: eğitim raporu ve öğrenme hidrasyonu', () => {
  assert.match(script, /function scheduleIdleTask\(fn, timeout = 800\) \{/);
  assert.match(script, /window\.requestIdleCallback\(\(\) => \{ try \{ fn\(\); \} catch/, 'idle + timeout');
  const run = sliceBetween(script, 'async function runStartupHeavyWork()', 'function flushStartupCouponRender()');
  assert.match(run, /scheduleIdleTask\(\(\) => \{\n      renderTrainingReport\(\);/, 'eğitim raporu boşta');
  assert.match(script, /scheduleIdleTask\(\(\) => \{ void hydrateLearningState\(\); \}, 2500\)/, 'hidrasyon boşta');
  // Öğrenme güncellemesi (arşiv taraması) analizden sonra boşta çalışır; eskiyen plan iptal edilir.
  assert.match(script, /scheduleIdleTask\(\(\) => \{\n    if \(token !== learningUpdateToken\) return;\n    void runLearningUpdate\(\);\n  \}, Math\.max\(delay, 1500\)\)/, 'öğrenme güncellemesi boşta');
  const learn = sliceBetween(script, 'async function runLearningUpdate() {', 'function percentText(value)');
  assert.match(learn, /await nextPaintSlice\(\);\n    const ledger = engine\.learnFromTelemetry/, 'iki motor arasında kare');
  assert.match(learn, /await nextPaintSlice\(\);\n    await saveState\(\{ updateViews: false \}\);/, 'kayıttan önce kare');
  assert.doesNotMatch(script, /setTimeout\(\(\) => void hydrateLearningState\(\), 150\)/, 'sabit 150 ms zamanlayıcı kaldırıldı');
});

test('v341 hafıza hidrasyonu tek uçuş ve öğrenme merkezi imza kapılı', () => {
  assert.match(script, /let learningHydrationPromise = null;/);
  const hydrate = sliceBetween(script, 'async function hydrateLearningState() {', 'async function persistLearningState()');
  assert.match(hydrate, /if \(learningHydrationPromise\) return learningHydrationPromise;/, 'aynı okuma paylaşılır');
  assert.match(hydrate, /learningHydrationPromise = \(async \(\) => \{/, 'tek uçuş sarmalı');
  assert.match(hydrate, /finally \{\n    learningHydrationPromise = null;/, 'uçuş bitince temizlenir');
  assert.match(script, /let learningCenterSignature = "";/);
  const center = sliceBetween(script, 'function renderLearningCenter() {', 'function learningDiagnosticsMarkup(report)');
  assert.match(center, /if \(signature === learningCenterSignature && \(status\?\.innerHTML \|\| stats\?\.innerHTML \|\| table\?\.innerHTML\)\) return;/, 'değişmeyen girdi yeniden çizilmez');
  assert.match(center, /learningCenterSignature = signature;/, 'imza çizim sonunda yazılır');
});

test('v341 esnek muhakeme ve ayak kapsamı danışmanlığı yerinde (gpt-6.3-astra + localAstraCore)', () => {
  // Yerel uzman kopyası: aile birleşimi (kilo/tempo/sınıf/pist) + inisiyatif + kapsam planı.
  assert.match(core, /function flexibleWeighing\(leg, context\)/);
  assert.match(core, /INITIATIVE_MIN_FAMILIES/, 'inisiyatif için en az üç aile');
  assert.match(core, /'güçlü birleşim'/, 'güçlü kanıt birleşimi etiketi');
  assert.match(core, /row\.initiative = true;/, 'inisiyatif işareti');
  assert.match(core, /function coveragePlan\(legInputs, analyses, input\)/);
  assert.match(core, /daralt \(banko\)/, 'temiz ayakta banko daraltması');
  assert.match(core, /daralt \(çatı\)/, 'temiz ayakta çatı daraltması');
  assert.match(core, /genişlet \(büyük kurgu · sürpriz\)/, 'riskli ayakta büyük kurguda sürpriz adayı');
  assert.match(core, /genişlet \(küçük kurgu · güvenli\)/, 'riskli ayakta küçük kurguda güvenli alternatif');
  // Canlı Şef istemi: esnek muhakeme + kapsam denetimi kuralları.
  assert.match(api, /10\. ESNEK MUHAKEME/, 'canlı istemde esnek muhakeme kuralı');
  assert.match(api, /11\. AYAK KAPSAMI/, 'canlı istemde ayak kapsamı kuralı');
  assert.match(api, /local_core\.coverage/, 'yerel kapsam önerisi isteme verilir');
  const summary = api.slice(api.indexOf('function localCoreSummary('));
  assert.match(summary, /flexible: report\.flexible/, 'inisiyatif sayısı özete girer');
  assert.match(summary, /rows: \(coverage\.rows \|\| \[\]\)\.slice\(0, 8\)/, 'kapsam satırları özete girer');
  // Arayüz: canlı raporda yerel kapsam ölçümü gösterilir.
  assert.match(script, /function withLocalCoverage\(/, 'canlı rapor yerel kapsamla etiketlenir');
});

test('v341 çekirdek dokunulmadı: CORE_LOCK 25 dosya hash birebir (derin denetim kanıtı)', () => {
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'CORE_LOCK.json'), 'utf8'));
  const files = lock.files || {};
  assert.equal(Object.keys(files).length, 25, '25 çekirdek dosya');
  for (const [file, expected] of Object.entries(files)) {
    const buffer = fs.readFileSync(path.join(ROOT, file));
    const actual = crypto.createHash('sha256').update(buffer).digest('hex');
    assert.equal(actual, expected, `${file} çekirdek hash birebir olmalı (v341 değiştirmedi)`);
  }
  // Onay defteri: bilinen tek istisna bulut yazma onarımı (v338) — başka onay eklenmedi.
  const approvals = lock.approvals || [];
  assert.ok(Array.isArray(approvals));
  for (const entry of approvals) {
    assert.ok(entry.file && entry.sha256 && entry.reason, 'onay kaydı dosya+hash+gerekçe taşır');
    assert.equal(files[entry.file], entry.sha256, 'onay hash dosyayla aynı');
  }
});

test('v341 sürüm hizası: service worker, rozet, APP_VERSION ve AGENTS aynı sürümde', () => {
  const cache = sw.match(/CACHE_NAME\s*=\s*"race-analysis-shell-(v[0-9.]+)"/);
  assert.ok(cache, 'CACHE_NAME okunmalı');
  const version = cache[1];
  assert.match(html, new RegExp(`Sürüm ${version.replace(/\./g, '\\.')}`), 'rozet sürümü');
  assert.match(script, new RegExp(`APP_VERSION\\s*=\\s*"${version.replace(/\./g, '\\.')}"`), 'APP_VERSION');
  assert.match(agents, new RegExp(`- Cache: \`race-analysis-shell-${version.replace(/\./g, '\\.')}\``), 'AGENTS cache satırı');
});
