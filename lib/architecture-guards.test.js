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

test('generative model calls stay isolated to the OCR adapter, never the deterministic pipeline', () => {
  const generative = /import\(\s*["']ai["']\s*\)|require\(\s*["']ai["']\s*\)|from\s+["']ai["']|generateText\s*\(|streamText\s*\(|generateObject\s*\(|google\/gemini|\bopenai\b|\banthropic\b/i;
  const callers = productionFiles().filter((file) => generative.test(read(file)));
  assert.deepEqual(callers, ['api/result-image-ocr.js'], 'only the OCR adapter may call a generative model');

  const deterministicModules = [
    'scoring.js',
    'parser.js',
    'lib/coupon-optimizer.js',
    'lib/automatic-learning.js',
    'lib/race-context.js',
    'class-history.js',
    'lib/race-relations.js',
    'lib/pedigree-history.js',
    'lib/pedigree-dosage.js',
    'lib/sire-profiles.js',
    'lib/model-selection.js'
  ];
  for (const file of deterministicModules) {
    assert.doesNotMatch(read(file), generative, `${file} must stay a deterministic module, not an agent`);
  }
});

test('the archive experiment and the backtest share one scoring builder', () => {
  const backtest = read('api/backtest.js');
  assert.match(backtest, /buildScoringRace/);
  assert.match(backtest, /buildCouponLeg/, 'the backtest must build legs with the live coupon builder');
  assert.doesNotMatch(backtest, /prioritizeCoverageCandidate/, 'the backtest must not keep the pre-union coupon order');
  assert.doesNotMatch(backtest, /raceContext\.scoreForHorse/, 'backtest must not re-implement archive feature derivation');
  const experiment = read('scripts/top-five-experiment.js');
  assert.match(experiment, /lib\/archive-scoring/);
  assert.match(experiment, /lib\/top-five-stage/);
  assert.match(read('lib/top-five-stage.js'), /function selectTopPool\b/);
});

test('the end-to-end analysis pipeline is composed only in lib/pipeline.js', () => {
  const pipeline = read('lib/pipeline.js');
  for (const name of ['buildCouponLeg', 'legsToPicks', 'planCoupon', 'runAnalysisPipeline']) {
    assert.match(pipeline, new RegExp(`function ${name}\\b`), `${name} must live in lib/pipeline.js`);
  }
  const script = read('script.js');
  for (const call of ['prioritizeCoverageCandidate', 'buildMarketModelUnion', 'classifyRaceDifficulty', 'selectCouponMode', 'getFlexibleCouponPlan', 'getSixHunterPlan', 'verifyCouponPlan']) {
    assert.doesNotMatch(script, new RegExp(`\\.${call}\\b`), `script.js must delegate ${call} to lib/pipeline.js`);
  }
  assert.match(script, /window\.RacePipeline\.buildCouponLeg/);
  assert.match(script, /window\.RacePipeline\.planCoupon/);
});
