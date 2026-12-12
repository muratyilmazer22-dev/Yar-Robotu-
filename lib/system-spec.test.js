const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const spec = require('./system-spec');
const scoring = require('../scoring');
const coupon = require('./coupon-optimizer');
const calibration = require('./probability-calibration');
const pipeline = require('./pipeline');

test('the deterministic core matches the system specification', () => {
  const result = spec.verify({ scoring, coupon, calibration, pipeline });
  assert.deepEqual(result.checks.filter((check) => !check.ok), []);
  assert.equal(result.ok, true);
});

test('the specification names the frozen core and the measured constants', () => {
  assert.equal(spec.CONTRACT.featureCount, 22);
  assert.equal(spec.CONTRACT.marketWeights.agf, 0.35);
  assert.equal(spec.CONTRACT.marketWeights.odds, 0.65);
  assert.equal(spec.CONTRACT.stakeTakeout, 0.525);
  assert.ok(spec.CONTRACT.coreModules.includes('lib/coupon-optimizer.js'));
  assert.match(spec.describe(), /deterministik/);
});

test('the core modules never use random sampling', () => {
  for (const file of spec.CONTRACT.coreModules) {
    assert.doesNotMatch(read(file), /Math\.random/, `${file} must stay deterministic`);
  }
});

test('the spec is documented and visible in the app', () => {
  assert.match(read('index.html'), /id="systemSpec"/);
  assert.match(read('index.html'), /Sistem şartnamesi/);
  const doc = read('docs/SISTEM-SARTNAMESI.md');
  assert.match(doc, /Kırılma/);
  assert.match(doc, /isValidatedSingle/);
  assert.match(read('service-worker.js'), /docs\/SISTEM-SARTNAMESI\.md/);
});
