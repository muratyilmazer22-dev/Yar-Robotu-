// v326.2 — Kablolama ve sürüm testleri.
// Kapsam: index script/rozet, service worker ön önbelleği, script.js APP_VERSION,
// Öğrenme Merkezi arayüzü, bulut API'si ve Vercel fonksiyon bütçesi.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const VERSION = 'v351.0';
const NEW_CLIENT_FILES = ['lib/learning-storage.js', 'lib/robot-telemetry.js', 'lib/learning-engine.js', 'lib/learning-diagnostics.js'];

test('v326.2 sürümü index rozeti, service worker ve script.js içinde aynıdır', () => {
  const index = read('index.html');
  const worker = read('service-worker.js');
  const script = read('script.js');
  assert.match(index, new RegExp(`Sürüm ${VERSION}`));
  assert.match(worker, new RegExp(`const CACHE_NAME = "race-analysis-shell-${VERSION}"`));
  assert.match(script, new RegExp(`const APP_VERSION = "${VERSION}"`));
});

test('v326.2 öğrenme modülleri index.html içinde script.js öncesinde yüklenir ve ön önbellekte', () => {
  const index = read('index.html');
  const worker = read('service-worker.js');
  const scriptIndex = index.indexOf('<script src="/script.js"');
  for (const file of NEW_CLIENT_FILES) {
    const tag = `<script src="/${file}"></script>`;
    assert.equal(index.includes(tag), true, `${file} index.html içinde yok`);
    assert.equal(index.indexOf(tag) < scriptIndex, true, `${file} script.js'ten sonra yükleniyor`);
    assert.equal(worker.includes(`"./${file}"`), true, `${file} service worker ön önbelleğinde yok`);
  }
});

test('v326.2 Öğrenme Merkezi kartı ve teşhis butonu Sonuç panelindedir', () => {
  const index = read('index.html');
  for (const id of ['learningCenterCard', 'learningCenterStatus', 'learningCenterStats', 'runLearningDiagnosticsBtn', 'learningDiagnosticsResult', 'learningRobotTable', 'exportLearningBtn', 'importLearningInput']) {
    assert.equal(index.includes(`id="${id}"`), true, `${id} yok`);
  }
  assert.match(index, /Öğrenme Merkezi, Hafıza Durumu &amp; Doğruluk Testi/);
  assert.match(index, /Hafıza &amp; Doğruluk Testini Çalıştır/);
});

test('v326.2 script.js telemetri, öğrenme ve teşhis çağrılarını kablolar', () => {
  const script = read('script.js');
  assert.match(script, /RaceRobotTelemetry\.recordAnalysis/);
  assert.match(script, /RaceRobotTelemetry\.recordCoupons/);
  assert.match(script, /engine\.learnFromArchive/);
  assert.match(script, /engine\.learnFromTelemetry/);
  assert.match(script, /RaceLearningDiagnostics\.runAll/);
  assert.match(script, /scheduleLearningUpdate/);
  assert.match(script, /hydrateLearningState/);
  assert.match(script, /learningState/);
  assert.match(script, /robotLedger/);
  assert.match(script, /persistLearningState/);
});

test('v326.2 bulut senkron API’si tek bulut kapısı olan Supabase deposunu kullanır', () => {
  const api = read('api/learning-sync.js');
  assert.match(api, /createCloudStore/);
  assert.match(read('lib/learning-storage.js'), /SUPABASE_URL/);
  assert.match(read('lib/cloud-store.js'), /learning_state/);
  assert.doesNotMatch(api, /POSTGRES|postgres|\bpg\b/);
  assert.match(api, /cloud: false/);
});

test('v326.2 Vercel fonksiyon sayısı 12 sınırının altında ve learning-sync kayıtlıdır', () => {
  const vercel = JSON.parse(read('vercel.json'));
  const functions = Object.keys(vercel.functions || {});
  const apiFiles = fs.readdirSync(path.join(root, 'api')).filter((file) => file.endsWith('.js'));
  assert.equal(apiFiles.length <= 12, true, `api dosyası ${apiFiles.length}`);
  assert.equal(functions.includes('api/learning-sync.js'), true);
  assert.equal(apiFiles.includes('learning-sync.js'), true);
});

test('v326.2 öğrenme katmanı çekirdek dosyalara yazmaz', () => {
  for (const file of NEW_CLIENT_FILES) {
    const source = read(file);
    assert.doesNotMatch(source, /writeFileSync\(|createWriteStream\(/, `${file} dosya yazıyor`);
    assert.doesNotMatch(source, /require\(['"]\.\.\/(?:scoring|parser)\.js['"]\)/, `${file} çekirdeği require ediyor`);
  }
});
