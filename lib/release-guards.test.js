const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

function workerFiles() {
  const worker = read('service-worker.js');
  const match = worker.match(/const APP_FILES = (\[[\s\S]*?\]);/);
  assert.ok(match, 'service-worker.js must declare APP_FILES');
  return { worker, files: JSON.parse(match[1]) };
}

// Lesson from the Kurgu Studio removal (33a4946): a linked page/asset must exist and be
// cached, otherwise the app advertises something that returns 404 offline and online.
test('every asset advertised by index.html exists and is cached by the worker', () => {
  const html = read('index.html');
  const { files } = workerFiles();
  const cached = new Set(files);
  const refs = [...html.matchAll(/(?:src|href)="((?:\.?\/)[^"]*)"/g)].map((match) => match[1]);
  assert.ok(refs.length > 0, 'index.html must reference local assets');
  for (const ref of new Set(refs)) {
    const normalized = ref.replace(/^\.?\//, '');
    const isDirectory = normalized.endsWith('/') || normalized === '';
    const localFile = isDirectory ? `${normalized}index.html` : normalized;
    const cacheEntry = isDirectory ? `./${normalized}` : `./${normalized}`;
    assert.ok(fs.existsSync(path.join(ROOT, localFile)), `${ref} must resolve to ${localFile}`);
    assert.ok(cached.has(cacheEntry), `${ref} must be cached as ${cacheEntry}`);
  }
  for (const asset of ['kurgu/index.html', 'kurgu/app.js', 'kurgu/styles.css', 'api/fiction-documents.js']) {
    assert.ok(fs.existsSync(path.join(ROOT, asset)), `${asset} must exist while the app links to /kurgu/`);
  }
});

// Lesson from the temporary vercel-build step (2523445): production builds must never
// run archive repair, TJK backfill, or model training.
test('the deploy path stays database-free', () => {
  const pkg = require('../package.json');
  for (const script of ['vercel-build', 'postinstall', 'predeploy']) {
    assert.equal(pkg.scripts?.[script], undefined, `${script} must not exist; deploys must not touch the database`);
  }
  const vercel = JSON.parse(read('vercel.json'));
  assert.equal(vercel.buildCommand, undefined, 'vercel.json must not define a database-writing buildCommand');
  assert.equal(fs.existsSync(path.join(ROOT, '.github/workflows/archive-maintenance.yml')), false);
  assert.match(read('AGENTS.md'), /Deploys never write to the database/);
});

// Lesson from the service worker being cache-first: one version literal, and the release
// note must name it so a deploy cannot silently serve the previous script.js.
test('the service worker cache version is single and documented', () => {
  const { worker } = workerFiles();
  const versions = [...worker.matchAll(/CACHE_NAME = "([^"]+)"/g)].map((match) => match[1]);
  assert.equal(versions.length, 1, 'service-worker.js must declare CACHE_NAME once');
  const documented = read('AGENTS.md').match(/- Cache: `([^`]+)`/);
  assert.ok(documented, 'AGENTS.md must record the current cache version');
  assert.equal(documented[1], versions[0], 'AGENTS.md and service-worker.js must agree on the cache version');
});

// Lessons from bestTimeFit, marketResidual, and jockeyVenueFit: a feature may ship as a
// weight-0 diagnostic, but it may not be promoted without 5-fold walk-forward evidence.
test('experimental features stay at weight 0 until validated', () => {
  const { BASE_WEIGHTS, BASE_WEIGHT_POINTS } = require('../scoring');
  const { EXPERIMENTAL_FEATURE_KEYS } = require('./advanced-model-evaluation');
  assert.equal(BASE_WEIGHTS.bestTimeFit, 0);
  assert.equal(BASE_WEIGHT_POINTS.bestTimeFit, 0);
  assert.equal('marketResidual' in BASE_WEIGHTS, false);
  assert.equal('jockeyVenueFit' in BASE_WEIGHTS, false);
  assert.ok(EXPERIMENTAL_FEATURE_KEYS.includes('jockeyVenueFit'));
  for (const key of EXPERIMENTAL_FEATURE_KEYS) {
    if (key in BASE_WEIGHTS) assert.equal(BASE_WEIGHTS[key], 0, `${key} must stay 0 until walk-forward proves a positive contribution`);
  }
});

// Lesson from the TJK automation removal (7338f6e): keep automation, but never train on
// result-only or context-only rows.
test('result-only and context-only archive rows never become training examples', () => {
  const { raceToTrainingExample } = require('./automatic-learning');
  assert.equal(raceToTrainingExample({ resultOnly: true }), null);
  assert.equal(raceToTrainingExample({ contextOnly: true }), null);
  assert.equal(raceToTrainingExample({ personalArchive: true }), null);
});

// Lesson from the model-vs-market audit: the model has never beaten the market, so the
// report must keep a comparable model sample and a separate market baseline.
test('model and market metrics stay separately reported', () => {
  const evaluation = read('lib/advanced-model-evaluation.js');
  assert.match(evaluation, /byModelComparable/);
  assert.match(evaluation, /comparableRaces/);
  assert.match(read('api/backtest.js'), /evaluateWalkForward/);
  const script = read('script.js');
  assert.match(script, /Piyasa/);
  assert.match(script, /Karşılaştırma ortak örneklemde/);
});
