// v309 — tarayıcı paketi tazelik ve sözleşme testi.
// `lib/v309-engine.js` OTOMATİK üretilir; kaynaktan (src/engine/v309/*.ts) sapamaz.
// Ağır 1.349 koşuluk döngü burada ÇALIŞMAZ (yalnız tip sıyırma + paketleme).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const bundlePath = path.join(root, 'lib', 'v309-engine.js');
const builder = require('../scripts/build-v309-browser.js');

function loadEngine() {
  const sandbox = { window: {}, console, module: undefined, globalThis: null };
  sandbox.window.RaceScoring = require('../scoring.js');
  sandbox.window.RaceContextPerformance = require('../lib/race-context.js');
  sandbox.window.RaceFormParser = require('../lib/form-parser.js');
  sandbox.globalThis = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(bundlePath, 'utf8'), sandbox, { filename: 'v309-engine.js' });
  return sandbox.window.RaceV309;
}

test('the committed bundle is byte-identical to a fresh build from the sources', () => {
  const committed = fs.readFileSync(bundlePath, 'utf8');
  assert.equal(committed, builder.build(), 'lib/v309-engine.js bayat: node scripts/build-v309-browser.js');
});

test('the bundle ships the union API the UI relies on', () => {
  const engine = loadEngine();
  for (const name of [
    'orchestrateRace', 'buildIndex', 'configFor', 'fillBudget',
    'hedgeCrossCoupon', 'legConfidence', 'isSurpriseCandidate',
    'auditPostRace', 'attributeFailure', 'modelOrder', 'REFERENCE_BAND'
  ]) {
    assert.equal(typeof engine[name] !== 'undefined', true, `${name} pakette yok`);
  }
  assert.equal(engine.VERSION, 'v309.1');
  assert.equal(engine.REFERENCE_BAND.top1, 30.99);
  assert.equal(engine.REFERENCE_BAND.top3, 62.79);
});

test('the shipped engine has no randomness, no wall clock and no hard-coded names', () => {
  const source = fs.readFileSync(bundlePath, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(source, /Math\.random/);
  assert.doesNotMatch(source, /Date\.now|new Date\(/);
  assert.doesNotMatch(source, /'20\d\d-\d\d-\d\d'/);
  for (const venue of ['İzmir', 'Istanbul', 'İstanbul', 'Ankara', 'Bursa', 'Adana', 'Gulfstream', 'Ascot']) {
    assert.equal(source.includes(`'${venue}'`), false, `gömülü hipodrom adı: ${venue}`);
  }
});

test('the engine resolves its v308 dependencies from the browser globals', () => {
  const source = fs.readFileSync(bundlePath, 'utf8');
  assert.match(source, /root\.RaceScoring/);
  assert.match(source, /root\.RaceContextPerformance/);
  assert.doesNotMatch(source, /^import\s/m);
  assert.doesNotMatch(source, /from '\.\.\/\.\.\//);
});

test('the orchestrator stays deterministic through the bundle', () => {
  const engine = loadEngine();
  const config = engine.configFor('v309.1');
  const horses = [1, 2, 3, 4].map((number) => ({
    number,
    name: `AT ${number}`,
    agf: 30 - number * 5,
    odds: 3 + number,
    weight: 57,
    jockey: `J${number}`,
    trainer: `T${number}`,
    form: '123',
    hp: 60,
    score: 60 - number,
    modelShare: 0.25,
    coverage: 60,
    features: {
      market: 50, rating: 60, form: 55, speed: 50, pedigree: 50, jockeyFit: 50,
      distanceFit: 50, weightFit: 50, restFit: 50, timeFit: 50, classHistory: 50,
      groupFit: 50, venueFit: 50, trackFit: 50, weatherFit: 50, tackFit: 50,
      rivalFit: 50, workoutFit: 50, bestTimeFit: 50, dosageDistanceFit: 50,
      jockeyPairFit: 50, marketMovementFit: 50
    }
  }));
  const race = { no: 1, date: '2026-12-17', city: 'Test', distance: 1400, surface: 'Kum', type: 'Handikap 15', horses };
  const index = engine.buildIndex([]);
  const first = engine.orchestrateRace({ horses, race, index, config });
  const second = engine.orchestrateRace({ horses, race, index, config });
  assert.deepEqual(JSON.parse(JSON.stringify(first)), JSON.parse(JSON.stringify(second)));
  assert.equal(first.diagnostics.draws, 10000);
  const total = first.horses.reduce((sum, horse) => sum + horse.modelShare, 0);
  assert.ok(Math.abs(total - 1) < 1e-9, `olasılık toplamı ${total}`);
});
