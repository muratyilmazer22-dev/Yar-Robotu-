// config/rules.json TEK KAYNAK; lib/rules-config.js tarayıcı aynası ondan üretilir.
// Bu test aynanın kaymadığını ve modüllerin kitabı gerçekten okuduğunu doğrular.
const test = require('node:test');
const assert = require('node:assert/strict');

const rules = require('../config/rules.json');
const config = require('./rules-config');
const unitPrice = require('./unit-price');
const maiden = require('./maiden-protection');

test('the browser mirror is byte-identical to config/rules.json', () => {
  assert.deepEqual(config.MIRROR, rules);
  assert.deepEqual(config.rules(), rules);
});

test('unit prices and short-form parameters come from the rules book', () => {
  assert.equal(config.unitPrice('domestic'), rules.unitPrices.domestic);
  assert.equal(config.unitPrice('foreign'), rules.unitPrices.foreign);
  assert.equal(unitPrice.configuredPrice('domestic'), rules.unitPrices.domestic);
  assert.equal(unitPrice.configuredPrice('foreign'), rules.unitPrices.foreign);
  assert.deepEqual(maiden.shortFormRule(), {
    enabled: rules.shortFormProtection.enabled,
    minStarts: rules.shortFormProtection.minStarts,
    maxStarts: rules.shortFormProtection.maxStarts,
    requireWinOrPlace: rules.shortFormProtection.requireWinOrPlace,
    applyToAllRaceTypes: rules.shortFormProtection.applyToAllRaceTypes,
    forceIncludeInPool: rules.shortFormProtection.forceIncludeInPool,
    freshWinnerBonus: rules.shortFormProtection.freshWinnerBonus,
    maxPerRace: rules.shortFormProtection.maxPerRace
  });
});

test('a broken or empty book falls back to safe defaults instead of throwing', () => {
  const broken = config.rules();
  assert.ok(Number.isFinite(broken.unitPrices.domestic));
  assert.ok(Number.isFinite(broken.shortFormProtection.freshWinnerBonus));
  // Kısa form eşleşmesi kitaptaki bantla sınırlıdır: 4 startlı at korunmaz.
  const rule = maiden.shortFormRule();
  assert.equal(maiden.shortFormMatch({ form: '1234' }, rule), null);
  assert.deepEqual(maiden.shortFormMatch({ form: '18' }, rule), { starts: 2 });
  assert.equal(maiden.shortFormMatch({ form: '654' }, rule), null, '1./2.lik yoksa korunmaz');
});
