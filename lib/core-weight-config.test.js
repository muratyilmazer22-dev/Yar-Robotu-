const test = require('node:test');
const assert = require('node:assert/strict');
const scoring = require('../scoring');

const sum = (values) => Object.values(values).reduce((total, value) => total + Number(value || 0), 0);

test('the main spine is frozen: primary dominates, 9 noise criteria are explicitly 0', () => {
  // v292 gürültü temizliği: 9 ölçüt (groupFit, pedigree, dosageDistanceFit, restFit, weatherFit,
  // venueFit, rivalFit, tackFit, marketMovementFit) ağırlık 0'a alındı; kalan aktif ölçütler
  // 100 puana ölçeklendi. Ölçüm (1.341 koşu): top-3 %60,48 → %60,70, Brier 0,8510 → 0,8478.
  const config = scoring.CORE_WEIGHT_CONFIG;
  assert.ok(config, 'CORE_WEIGHT_CONFIG must be exported');
  assert.equal(Object.isFrozen(config), true);
  assert.equal(Object.isFrozen(config.primary), true);
  assert.equal(Object.isFrozen(config.secondary), true);
  assert.equal(config.total, 100);
  const active = sum(config.primary) + sum(config.secondary);
  assert.ok(Math.abs(active - 100) < 1e-6, `aktif ağırlıklar 100 olmalı, ${active}`);
  assert.ok(sum(config.primary) >= 75, `birincil omurga baskın olmalı, ${sum(config.primary)}`);
  const noise = ['groupFit', 'pedigree', 'dosageDistanceFit', 'restFit', 'weatherFit', 'venueFit', 'rivalFit', 'tackFit', 'marketMovementFit'];
  for (const key of noise) assert.equal(config.primary[key] ?? config.secondary[key], 0, `${key} 0 olmalı`);
  assert.ok(Math.abs(sum(scoring.BASE_WEIGHT_POINTS) - 100) < 1e-9);
  assert.deepEqual(scoring.BASE_WEIGHT_POINTS, { ...config.primary, ...config.secondary });
});

test('s20Fit and drawFit are main-spine features and market is secondary', () => {
  const config = scoring.CORE_WEIGHT_CONFIG;
  assert.ok(Object.hasOwn(config.primary, 's20Fit'));
  assert.ok(Object.hasOwn(config.primary, 'drawFit'));
  assert.ok(Object.hasOwn(config.primary, 'weightFit'));
  assert.ok(Object.hasOwn(config.secondary, 'market'));
  assert.ok(Object.hasOwn(config.secondary, 'jockeyFit'));
  // v292: aktif ölçütler 100 puana ölçeklendi (oranlar aynı, yalnız sunum).
  assert.equal(config.primary.s20Fit, 4.7);
  assert.equal(config.primary.drawFit, 4.7);
  assert.equal(config.primary.weightFit, 7);
  assert.equal(config.secondary.market, 11.7);
});

test('the frozen config cannot be mutated at runtime', () => {
  assert.equal(Object.isFrozen(scoring.CORE_WEIGHT_CONFIG), true);
  assert.equal(Object.isFrozen(scoring.CORE_WEIGHT_CONFIG.primary), true);
  assert.equal(Object.isFrozen(scoring.CORE_WEIGHT_CONFIG.secondary), true);
  scoring.CORE_WEIGHT_CONFIG.primary.rating = 99;
  scoring.CORE_WEIGHT_CONFIG.total = 99;
  assert.equal(scoring.CORE_WEIGHT_CONFIG.primary.rating, 18.7);
  assert.equal(scoring.CORE_WEIGHT_CONFIG.total, 100);
});
