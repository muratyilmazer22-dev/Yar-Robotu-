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
  // Hikâye yazma sayfası v348'de kaldırıldı: ne dosyası ne bağlantısı kalır.
  for (const asset of ['kurgu', 'api/fiction-documents.js']) assert.ok(!fs.existsSync(path.join(ROOT, asset)), `${asset} kaldırıldı`);
  assert.doesNotMatch(html, /\/kurgu\//);
});

// Lesson from "No more than 12 Serverless Functions can be added to a Deployment on the
// Hobby plan": every file under api/ becomes a function, so the count must stay inside
// the plan limit and every rewrite must point at a function that really exists.
function serverlessFunctionFiles(directory = 'api') {
  const absolute = path.join(ROOT, directory);
  if (!fs.existsSync(absolute)) return [];
  return fs.readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('_') || entry.name.startsWith('.')) return [];
    const relative = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return serverlessFunctionFiles(relative);
    if (entry.name.endsWith('.d.ts')) return [];
    return /\.(?:js|mjs|cjs|ts|mts|cts)$/.test(entry.name) ? [relative] : [];
  });
}

test('the deployment stays within the Hobby serverless function limit', () => {
  const functions = serverlessFunctionFiles();
  assert.ok(
    functions.length <= 12,
    `Vercel Hobby allows 12 Serverless Functions per deployment, found ${functions.length}: ${functions.join(', ')}`
  );
  const vercel = JSON.parse(read('vercel.json'));
  for (const file of Object.keys(vercel.functions || {})) {
    assert.ok(functions.includes(file), `${file} is configured in vercel.json but is not a Serverless Function`);
  }
  for (const rewrite of vercel.rewrites || []) {
    const destination = String(rewrite.destination || '').split('?')[0];
    if (!destination.startsWith('/api/')) continue;
    const file = `api/${destination.slice('/api/'.length)}.js`;
    assert.ok(functions.includes(file), `rewrite ${rewrite.source} points at ${destination}, which is not a Serverless Function`);
  }
});

test('every consolidated route is served by the gateway and keeps its public URL', () => {
  const { GATEWAY_ROUTES } = require('./serverless/gateway');
  const vercel = JSON.parse(read('vercel.json'));
  const rewritten = (vercel.rewrites || [])
    .filter((rewrite) => String(rewrite.destination).startsWith('/api/gateway'))
    .map((rewrite) => new URL(rewrite.destination, 'https://example.test').searchParams.get('route'));
  assert.deepEqual([...new Set(rewritten)].sort(), [...GATEWAY_ROUTES].sort());
  for (const route of GATEWAY_ROUTES) {
    assert.equal(
      fs.existsSync(path.join(ROOT, 'api', `${route}.js`)),
      false,
      `api/${route}.js must not exist next to the gateway route; that would deploy two functions for one URL`
    );
  }
});

test('every client API call resolves to a function or a rewrite', () => {
  const vercel = JSON.parse(read('vercel.json'));
  const functions = new Set(serverlessFunctionFiles().map((file) => file.replace(/^api\//, '').replace(/\.js$/, '')));
  const rewrites = new Map((vercel.rewrites || []).map((rewrite) => [
    String(rewrite.source).replace(/\/$/, ''),
    String(rewrite.destination).split('?')[0]
  ]));
  const calls = new Set();
  for (const file of ['script.js', 'firebase-memory-loader.js']) {
    for (const match of read(file).matchAll(/["'`](\/api\/[a-z-]+)/g)) calls.add(match[1]);
  }
  assert.ok(calls.size > 5, 'client API calls must be discoverable');
  for (const call of calls) {
    const name = call.slice('/api/'.length);
    assert.ok(
      functions.has(name) || rewrites.has(call),
      `${call} must resolve to a Serverless Function or a vercel.json rewrite`
    );
  }
});

// Lesson from the 2026-12-07 deploy: /api/backtest needs ~59 s, the function was capped at 60 s
// and the client gave up at 55 s, so the request could never finish. The browser must always
// outlast the function cap, and a minute-long job must not be retried on top of that.
test('the backtest client waits longer than the function is allowed to run', () => {
  const vercel = JSON.parse(read('vercel.json'));
  const maxDuration = Number(vercel.functions?.['api/backtest.js']?.maxDuration);
  assert.ok(Number.isFinite(maxDuration) && maxDuration > 0, 'api/backtest.js must declare maxDuration');
  const match = read('script.js').match(/createRecoveryFetch\(\{ timeoutMs: (\d+), maxRetries: 0 \}\)\(`\/api\/backtest/);
  assert.ok(match, 'the backtest request must set an explicit timeout and skip retries');
  assert.ok(
    Number(match[1]) > maxDuration * 1000,
    `the backtest client timeout (${match[1]} ms) must exceed the function cap (${maxDuration} s)`
  );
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
  // AGENTS.md her oturumun bağlamına yüklenir; 879 KB'a çıkmıştı (v351'de geçmiş docs/ altına taşındı).
  assert.ok(Buffer.byteLength(read('AGENTS.md')) <= 16 * 1024, 'AGENTS.md en çok 16 KB; eski sürümleri docs/SURUM-GECMISI.md dosyasına taşıyın');
  assert.equal(documented[1], versions[0], 'AGENTS.md and service-worker.js must agree on the cache version');
  const buildVersion = versions[0].replace('race-analysis-shell-', '');
  assert.match(read('index.html'), new RegExp(`id="buildVersion"[^>]*>Sürüm ${buildVersion}(?: \\(FROZEN\\))?<`), 'index.html must show the same build version in the fixed badge');
  assert.match(read('index.html'), /\.build-badge\{position:fixed/, 'the build version badge must stay fixed in the bottom corner');
  // The localStorage migration gate compares the stored version with APP_VERSION. If the two
  // literals drift apart, the migration silently never runs again (measured: v291..v300 kept
  // APP_VERSION at v290, so TRANSIENT_STATE_KEYS was never reset).
  const appVersion = read('script.js').match(/const APP_VERSION = "([^"]+)"/);
  assert.ok(appVersion, 'script.js must declare APP_VERSION once');
  assert.equal(appVersion[1], buildVersion, 'script.js APP_VERSION must equal the service worker cache version');
  assert.match(read('script.js'), /const TRANSIENT_STATE_KEYS = \[[^\]]+\]/, 'the transient state keys used by the migration must stay declared');
});

// Lessons from bestTimeFit, marketResidual, and jockeyVenueFit: a feature may ship as a
// weight-0 diagnostic, but it may not be promoted without 5-fold walk-forward evidence.
test('experimental features stay at weight 0 until validated', () => {
  const { BASE_WEIGHTS, BASE_WEIGHT_POINTS } = require('../scoring');
  const { EXPERIMENTAL_FEATURE_KEYS } = require('./advanced-model-evaluation');
  // v262: bestTimeFit (ağırlık 0, hiç doğrulanmadı) tamamen kaldırıldı.
  assert.equal(BASE_WEIGHT_POINTS.bestTimeFit, undefined);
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

test('result saving keeps working when the memory write is slow', () => {
  const script = read('script.js');
  // The old write path deep-cloned the whole memory twice, failed after five seconds and
  // threw away the record the user had just pasted.
  const writeLocalState = script.match(/function writeLocalState\([\s\S]*?\n}\n/);
  assert.ok(writeLocalState, 'script.js must keep the local write function');
  assert.doesNotMatch(writeLocalState[0], /JSON\.parse\(JSON\.stringify\(state\)\)/, 'the local write must not deep-clone the whole state');
  assert.match(writeLocalState[0], /store\.put\(\{ id: "current", value: mergedState, token \}\)/, 'the write must store the state directly with a write token');
  assert.doesNotMatch(script, /Tarayıcı hafızasına yazma zaman aşımına uğradı/, 'a slow write is not a timeout');
  assert.match(script, /const MEMORY_WRITE_GIVE_UP_MS = \d{5,}/, 'the write deadline must allow a slow device');
  assert.match(script, /if \(localWriteInFlight \|\| !localWriteDirty\) return;/, 'only one full-memory write may run at a time');
  assert.match(script, /localWriteDirty = true/, 'saves requested during a write must fold into one follow-up write');
  assert.match(script, /normalizeState\(compactStateForStorage\(state\)\)/, 'the stored memory must be compacted before it is cloned');
  assert.match(script, /lastLocalWriteToken/, 'own writes must be recognised so the merge is skipped');
  assert.doesNotMatch(script, /state\.bulletins = previousBulletins/, 'a failed write must not drop the archived record');
  assert.match(script, /function scheduleMemoryRetry/, 'a failed write must be retried');
  assert.match(script, /if \(persistence\.localSaved\) clearResultForm\(\);\s*else scheduleMemoryRetry\(\);/);
});

test('result verification keeps every race that carries a winner', () => {
  const script = read('script.js');
  const html = read('index.html');
  const { files } = workerFiles();
  assert.match(html, /lib\/result-verification\.js/, 'the page must load the verification module');
  assert.ok(files.includes('./lib/result-verification.js'), 'the verification module must be precached');
  assert.match(script, /window\.RaceResultVerification\.verifyParsedRaces/, 'the result save must use the shared verification');
  assert.doesNotMatch(script, /doğrulanabilir koşu bulunamadı/, 'the all-or-nothing rejection message must stay removed');
  assert.doesNotMatch(script, /raceCounts\.get\(no\) !== 1/, 'a repeated race number must not drop every copy');
});

test('a single failed asset no longer blocks the service worker update', () => {
  const { worker } = workerFiles();
  // cache.addAll() is all-or-nothing: one flaky request kept the old worker active forever,
  // which made a deployed fix invisible to the client.
  assert.doesNotMatch(worker, /cache\.addAll\(/, 'install must cache files one by one');
  assert.match(worker, /for \(const file of APP_FILES\)/, 'install must loop over every file');
  assert.match(worker, /retry/i, 'a failed file must be retried before the update is accepted');
  assert.match(worker, /await self\.skipWaiting\(\)/, 'the new worker must always take over');
  assert.match(worker, /await self\.clients\.claim\(\)/, 'the new worker must control open pages');
  assert.match(worker, /request\.mode === "navigate"/, 'navigation must bypass the stale cache');
  assert.match(worker, /await caches\.match\(request\)/, 'a missing asset must fall back to older caches');
});

test('a result winner whose name is a shortened program name still trains', () => {
  const script = read('script.js');
  const match = script.match(/const winnerNameMismatch = Boolean\([\s\S]*?\);/);
  assert.ok(match, 'the winner identity guard must stay in compareResults');
  assert.match(match[0], /PersonalRaceArchive\.namesCompatible/, 'the guard must accept a prefix/suffix name variant');
  assert.match(match[0], /normalize\(winningPredictionHorse\.name\) !== normalize\(winner\.name\)/, 'an exact name must still pass');
  assert.match(script, /window\.RaceMemoryCompact\.compactOutcomeHorses\(prediction\.horses\)/, 'a stored outcome must not keep the reasoning text');
  assert.match(script, /PersonalRaceArchive\?\.parseBulletinCached/, 'the result context select must reuse the bulletin parse cache');
});
