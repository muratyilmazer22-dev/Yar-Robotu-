const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SKIP = new Set(['node_modules', '.git', '.vercel', '.agent_tmp']);

function productionFiles(directory = ROOT) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (SKIP.has(entry.name)) return [];
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return productionFiles(fullPath);
    if (!entry.name.endsWith('.js') || entry.name.endsWith('.test.js')) return [];
    return [path.relative(ROOT, fullPath)];
  });
}

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

test('model version and table schema have one production definition', () => {
  const files = productionFiles();
  assert.deepEqual(files.filter((file) => /monte-carlo-analysis-v\d+/.test(read(file))), ['lib/model-version.js']);
  assert.deepEqual(files.filter((file) => /pgTable\(\s*["']race_history["']/.test(read(file))), ['lib/db/schema.js']);
});

test('model scoring helpers live only in scoring.js', () => {
  const files = productionFiles();
  for (const name of ['projectWeights', 'brierScore', 'rankForWeights']) {
    const owners = files.filter((file) => new RegExp(`function ${name}\\b`).test(read(file)));
    assert.deepEqual(owners, ['scoring.js'], `${name} must have one implementation`);
  }
});

test('browser import and model paths stay bounded and shared', () => {
  const script = read('script.js');
  assert.match(script, /const MAX_IMPORT_DAYS = 366;/);
  assert.match(script, /dates\.length <= MAX_IMPORT_DAYS/);
  assert.match(script, /window\.RaceScoring\.projectWeights/);
  assert.match(script, /window\.RaceScoring\.brierScore/);
  assert.doesNotMatch(script, /function projectWeights/);
  assert.doesNotMatch(script, /function brierScore/);
  assert.doesNotMatch(script, /for \(let attempt = 0; ;/);
});

test('retry and OCR paths reject unbounded or unverifiable output', () => {
  assert.match(read('lib/recovery.js'), /for \(let attempt = 0; attempt <= retries;/);
  assert.doesNotMatch(read('lib/recovery.js'), /for \(let attempt = 0; ;/);
  assert.match(read('api/result-image-ocr.js'), /function validateRecognizedText/);
  assert.match(read('api/result-image-ocr.js'), /no-result-order/);
});
