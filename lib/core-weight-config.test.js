const test = require('node:test');
const assert = require('node:assert/strict');
const scoring = require('../scoring');

const sum = (values) => Object.values(values).reduce((total, value) => total + Number(value || 0), 0);

test('the main spine is frozen at a 70/30 primary-secondary split', () => {
  const config = scoring.CORE_WEIGHT_CONFIG;
  assert.ok(config, 'CORE_WEIGHT_CONFIG must be exported');
  assert.equal(Object.isFrozen(config), true);
  assert.equal(Object.isFrozen(config.primary), true);
  assert.equal(Object.isFrozen(config.secondary), true);
  assert.equal(config.total, 100);
  assert.ok(Math.abs(sum(config.primary) - 70) < 1e-9, `primary must sum to 70, got ${sum(config.primary)}`);
  assert.ok(Math.abs(sum(config.secondary) - 30) < 1e-9, `secondary must sum to 30, got ${sum(config.secondary)}`);
  assert.equal(sum(scoring.BASE_WEIGHT_POINTS), 100);
  assert.deepEqual(scoring.BASE_WEIGHT_POINTS, { ...config.primary, ...config.secondary });
});

test('s20Fit and drawFit are main-spine features and market is secondary', () => {
  const config = scoring.CORE_WEIGHT_CONFIG;
  assert.ok(Object.hasOwn(config.primary, 's20Fit'));
  assert.ok(Object.hasOwn(config.primary, 'drawFit'));
  assert.ok(Object.hasOwn(config.primary, 'weightFit'));
  assert.ok(Object.hasOwn(config.secondary, 'market'));
  assert.ok(Object.hasOwn(config.secondary, 'jockeyFit'));
  assert.equal(config.primary.s20Fit, 4);
  assert.equal(config.primary.drawFit, 4);
  assert.equal(config.primary.weightFit, 6);
  assert.equal(config.secondary.market, 10);
});

test('the frozen config cannot be mutated at runtime', () => {
  assert.equal(Object.isFrozen(scoring.CORE_WEIGHT_CONFIG), true);
  assert.equal(Object.isFrozen(scoring.CORE_WEIGHT_CONFIG.primary), true);
  assert.equal(Object.isFrozen(scoring.CORE_WEIGHT_CONFIG.secondary), true);
  scoring.CORE_WEIGHT_CONFIG.primary.rating = 99;
  scoring.CORE_WEIGHT_CONFIG.total = 99;
  assert.equal(scoring.CORE_WEIGHT_CONFIG.primary.rating, 16);
  assert.equal(scoring.CORE_WEIGHT_CONFIG.total, 100);
});
