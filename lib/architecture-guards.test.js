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

test('model version and cloud table access have one production definition', () => {
  const files = productionFiles();
  assert.deepEqual(files.filter((file) => /monte-carlo-analysis-v\d+/.test(read(file))), ['lib/model-version.js']);
  assert.deepEqual(files.filter((file) => /\/rest\/v1\//.test(read(file))), ['lib/cloud-store.js'], 'Supabase tablosuna tek kapıdan erişilir');
  assert.deepEqual(files.filter((file) => /require\(["'](pg|drizzle-orm[^"']*)["']\)/.test(read(file))), []);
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
  // The dead browser TJK importer was removed in v229; if it ever returns it must stay bounded.
  assert.doesNotMatch(script, /MAX_IMPORT_DAYS|importHistoryButton|historyFrom/);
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

function stripComments(source) {
  return String(source)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').filter((line) => !/^\s*\/\//.test(line)).join('\n');
}

test('generative model calls stay isolated to the OCR adapter, never the deterministic pipeline', () => {
  // v340.0 — YORUMLAR ayıklanır: "OpenAI yoksa ..." gibi açıklama cümlesi bir ÇAĞRI değildir.
  // Kural kod üzerinde aynen sürer: SDK importu veya üretici model çağrısı yalnız iki adaptörde.
  const generative = /import\(\s*["']ai["']\s*\)|require\(\s*["']ai["']\s*\)|from\s+["']ai["']|generateText\s*\(|streamText\s*\(|generateObject\s*\(|google\/gemini|\bopenai\b|\banthropic\b/i;
  const callers = productionFiles()
    .filter((file) => file !== 'lib/local-astra-core.js') // saf deterministik uzman: SDK/ağ YOK
    .filter((file) => generative.test(stripComments(read(file))));
  // Yerel uzman kopyası hiçbir ağ/SDK kullanmaz — kaynak düzeyinde kanıt:
  assert.doesNotMatch(read('lib/local-astra-core.js'), /require\(\s*["']ai["']\s*\)|from\s+["']ai["']|fetch\(/);
  // v338.0 — iki ve YALNIZ iki sınırlı adaptör: OCR (metin doğrulamalı) ve Baş Orkestratör Şef
  // (`/api/astra-orchestrator`, yalnız danışmanlık raporu; puanlama/kupon hattına GİRMEZ).
  assert.deepEqual(
    callers,
    // v360.0 — üçüncü sınırlı adaptör: AI Laboratuvarı'nın bulut katmanı (gölge; kupona bağlı değildir).
    ['ai-strategist/engine.js', 'api/astra-orchestrator.js', 'api/result-image-ocr.js'],
    'only the bounded OCR, advisory Astra and shadow lab adapters may call a generative model'
  );
  // Şef katmanı puanlama/kupon matematiğine hiç dokunamaz.
  const advisory = read('lib/astra-orchestrator.js');
  // Yorumlar ayıklanır (yorumda "OpenAI" geçmesi çağrı değildir); KOD üzerinde kural aynen sürer.
  assert.doesNotMatch(stripComments(advisory), generative, 'the client Astra layer must not call a model directly');
  assert.doesNotMatch(advisory, /buildCoupon\(|planCoupon\(|planProtected\(|legsToPicks\(|bankoLockOf\(/,
    'the Astra layer must not compose coupons');
  // Hiçbir puanlama/kupon modülü Astra ucunu import etmez.
  for (const file of ['scoring.js', 'parser.js', 'lib/coupon-protection.js', 'lib/pipeline.js', 'lib/coupon-optimizer.js']) {
    assert.doesNotMatch(read(file), /RaceAstraOrchestrator|api\/astra-orchestrator|\bAstra\b/, `${file} must stay independent of the Astra layer`);
  }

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

test('the backtest shares the live scoring builder', () => {
  const backtest = read('api/backtest.js');
  assert.match(backtest, /buildScoringRace/);
  assert.match(backtest, /buildCouponLeg/, 'the backtest must build legs with the live coupon builder');
  assert.doesNotMatch(backtest, /prioritizeCoverageCandidate/, 'the backtest must not keep the pre-union coupon order');
  assert.doesNotMatch(backtest, /raceContext\.scoreForHorse/, 'backtest must not re-implement archive feature derivation');
});

test('ranking and coupon composition live in one module each, never in script.js', () => {
  const script = read('script.js');
  for (const call of ['prioritizeCoverageCandidate', 'buildMarketModelUnion', 'classifyRaceDifficulty', 'selectCouponMode', 'getFlexibleCouponPlan', 'getSixHunterPlan', 'verifyCouponPlan']) {
    assert.doesNotMatch(script, new RegExp(`\\.${call}\\b`), `script.js must delegate ${call}`);
  }
  assert.match(script, /window\.RaceLiveChain\.rank\(/);
  assert.match(script, /window\.RaceLiveChain\.picks\(/);
  assert.match(script, /window\.RaceValueLadder\.plan\(/);
  // Ölçüm kapısı kullanıcının gördüğü zinciri ölçer.
  const gate = read('scripts/coupon-gate.js');
  assert.match(gate, /liveChain\.rank\(/);
  assert.match(gate, /liveChain\.picks\(/);
  assert.match(gate, /ladder\.plan\(/);
});
