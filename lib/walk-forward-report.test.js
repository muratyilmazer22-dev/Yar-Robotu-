const test = require('node:test');
const assert = require('node:assert/strict');
const { loadArchiveRows } = require('./archive-file');
const { computeWalkForwardReport, buildWalkForwardRaces, walkForwardFingerprint } = require('./walk-forward-report');
const { MODEL_VERSION } = require('./model-version');

test('walk-forward report is built from the same eligible archive rows and is fingerprinted', () => {
  const rows = loadArchiveRows().slice(0, 60);
  const result = computeWalkForwardReport(rows);
  assert.equal(typeof result.fingerprint, 'string');
  assert.match(result.fingerprint, new RegExp(`^${MODEL_VERSION}:`));
  assert.equal(result.fingerprint, walkForwardFingerprint(buildWalkForwardRaces(rows).eligible));
  assert.ok(result.races >= 0);
  assert.equal(typeof result.report, 'object');
  assert.ok(result.report && typeof result.report === 'object');
});
