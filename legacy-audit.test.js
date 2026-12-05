const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = __dirname;
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const appFiles = [
  'index.html',
  'script.js',
  'parser.js',
  'scoring.js',
  'service-worker.js',
  ...fs.readdirSync(path.join(root, 'lib')).filter((file) => file.endsWith('.js')).map((file) => `lib/${file}`),
  ...fs.readdirSync(path.join(root, 'kurgu')).filter((file) => file.endsWith('.js')).map((file) => `kurgu/${file}`)
];

test('abandoned scoring labels and legacy marketing claims stay out of the app', () => {
  const forbidden = [
    /Kurgu Kalite/i,
    /Monte Carlo/i,
    /Beklenen Değer/i,
    /\bAHP\b/,
    /\b20\/20\b/,
    /\b48 kolon\b/i,
    /\b48 TL\b/i,
    /nihai 6\/6/i,
    /bankaları ve sürprizleri/i
  ];
  for (const file of appFiles) {
    const content = read(file);
    for (const pattern of forbidden) {
      assert.doesNotMatch(content, pattern, `${file} contains a retired label: ${pattern}`);
    }
  }
});

test('every local asset loaded by the app is present in the service worker cache list', () => {
  const serviceWorker = read('service-worker.js');
  const cached = new Set([...serviceWorker.matchAll(/"\.\/([^"]+)"/g)].map((match) => match[1].replace(/\/$/, '')));
  for (const htmlFile of ['index.html', 'kurgu/index.html']) {
    const html = read(htmlFile);
    const references = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
      .map((match) => match[1])
      .filter((reference) => !/^(https?:|data:|#|api\/)/.test(reference))
      .map((reference) => reference.replace(/^\//, '').replace(/^\.\//, ''))
      .filter((reference) => reference && !reference.endsWith('/'));
    for (const reference of new Set(references)) {
      assert.ok(cached.has(reference), `${htmlFile} loads ${reference}, but APP_FILES does not cache it`);
    }
  }
});

test('deterministic scoring and coupon modules do not use random sampling', () => {
  const deterministicFiles = [
    'scoring.js',
    'lib/coupon-optimizer.js',
    'lib/pedigree-dosage.js',
    'lib/ekuri.js',
    'lib/learning-evaluation.js',
    'lib/model-selection.js',
    'lib/automatic-learning.js'
  ];
  for (const file of deterministicFiles) {
    assert.doesNotMatch(read(file), /Math\.random/, `${file} must stay deterministic`);
  }
});

test('retired coupon flag and abandoned UI helpers stay removed', () => {
  assert.doesNotMatch(read('lib/coupon-optimizer.js'), /_legacyAllowUnvalidatedSingles/);
  assert.doesNotMatch(read('script.js'), /function matchingMemoryNotesMarkup/);
  assert.doesNotMatch(read('script.js'), /function predictionKey/);
});
