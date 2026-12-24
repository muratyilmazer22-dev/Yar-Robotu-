const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'script.js'), 'utf8');

test('v326.2 viewport dışı kartlar content-visibility ile atlanır, ölçü hatırlanır', () => {
  for (const selector of ['.race', '.coupon-detail', '.coupon-record', '.coupon-leg', '.kurgu-pool']) {
    const escaped = selector.replace('.', '\\.');
    assert.match(html, new RegExp(`${escaped}[^{]*\\{[^}]*content-visibility:auto`), `${selector} content-visibility`);
  }
  assert.match(html, /contain-intrinsic-size:auto 420px/);
  assert.match(html, /contain-intrinsic-size:auto 180px/);
  assert.match(html, /contain-intrinsic-size:auto 72px/);
  assert.match(html, /#learningRobotTable[^{]*\{[^}]*content-visibility:auto/);
  assert.match(html, /\.audit-report \.analysis-table-wrap[^{]*\{[^}]*content-visibility:auto/);
});

test('v326.2 ağır blur ve çok katmanlı gölge yok; kaydırma kapsayıcıları sınırlı', () => {
  assert.doesNotMatch(html, /backdrop-filter\s*:/);
  assert.doesNotMatch(html, /box-shadow\s*:[^;}]*,[^;}]*box-shadow/);
  assert.match(html, /body\{[^}]*overscroll-behavior-y:contain/);
  assert.match(html, /\.analysis-table-wrap\{[^}]*overscroll-behavior-y:contain/);
  assert.match(html, /\.coupon-record-list\{overscroll-behavior-y:contain\}/);
  assert.match(html, /\.section-nav\{[^}]*will-change:transform/);
  assert.doesNotMatch(html, /\.analysis-table-wrap\{[^}]*contain:paint/);
});

test('v326.2 analiz listesi parçalı çizilir; küçük liste tek yazımda kalır', () => {
  assert.match(script, /async function appendMarkupInChunks/);
  assert.match(script, /document\.createDocumentFragment\(\)/);
  assert.match(script, /window\.requestAnimationFrame/);
  assert.match(script, /chunkSize:\s*8/);
  assert.match(script, /if \(markup\.length > 12\)/);
  assert.match(script, /target\.insertAdjacentHTML\("beforeend", markup\.join\(""\)\)/);
});

test('v326.2/v341 öğrenme/IndexedDB okuması ilk boyamadan sonraya bırakılır', () => {
  // v341: sabit 150 ms zamanlayıcı yerine boşta çalışan planlayıcı (ilk dokunuşla çakışmaz).
  assert.match(script, /scheduleIdleTask\(\(\) => \{ void hydrateLearningState\(\); \}, 2500\)/);
  assert.doesNotMatch(script, /setTimeout\(\(\) => void hydrateLearningState\(\), 150\)/);
});

test('v326.2 kaydırma yolunda zorunlu düzen okuması ve bloklayan dinleyici yok', () => {
  assert.doesNotMatch(script, /getBoundingClientRect\(|offsetHeight|clientHeight|scrollHeight/);
  for (const match of script.matchAll(/addEventListener\(\s*["'](scroll|touchmove|wheel)["']\s*,\s*([^)]*)\)/g)) {
    assert.match(match[2], /passive:\s*true/, `${match[1]} listener must be passive`);
  }
});
