const test = require('node:test');
const assert = require('node:assert/strict');
const health = require('../scripts/v290-health-check');

// v290 BÖLÜM 4: beş bozulma kapısı. Bu testler kırmızıysa sürüm yayına alınmaz.

test('v290 health · price and column math is locked (72 cols = 90.00 TL domestic / 72.00 TL foreign)', () => {
  assert.doesNotThrow(() => health.checkPriceAndColumns());
});

test('v290 health · coupon plan consistency: no Kaos ayak < 4, no unvalidated banko, budget respected, monotone', () => {
  assert.doesNotThrow(() => health.checkPlanConsistency());
});

test('v290 health · end-to-end pipeline is verified, deterministic and exposes all 6 engines', () => {
  assert.doesNotThrow(() => health.checkEndToEnd());
});

test('v290 health · the aggregate runner reports green', () => {
  const logs = [];
  const failed = health.runHealthCheck({ log: (line) => logs.push(line), error: (line) => logs.push(line) });
  assert.equal(failed, false, logs.join('\n'));
});

test('v290 health · localStorage migration resets only transient state on app-version change', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const script = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
  // Sürüm sabit bir değere pinlenmez; service worker önbelleğiyle AYNI olmalı (tek kaynak kuralı).
  const worker = fs.readFileSync(path.join(__dirname, '..', 'service-worker.js'), 'utf8');
  const cacheVersion = (worker.match(/const CACHE_NAME = "race-analysis-shell-(v\d+(?:\.\d+)*)"/) || [])[1];
  assert.ok(cacheVersion, 'CACHE_NAME sürümü okunmalı');
  assert.match(script, new RegExp(`const APP_VERSION = "${cacheVersion}"`));
  assert.match(script, /TRANSIENT_STATE_KEYS/);
  assert.match(script, /appVersionChanged/);
  // Kalıcı koleksiyonlar migration sırasında SİLİNMEZ.
  for (const durable of ['predictions', 'outcomes', 'coupons', 'bulletins', 'modelWeights']) {
    assert.doesNotMatch(script, new RegExp(`TRANSIENT_STATE_KEYS[^;]*${durable}`), `${durable} transient olmamalı`);
  }
  assert.match(script, /appVersion: APP_VERSION/);
});
