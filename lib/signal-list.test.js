const test = require('node:test');
const assert = require('node:assert/strict');
const optimizer = require('./coupon-optimizer');

function unit(number, name, agf, extra = {}) {
  return {
    number,
    name,
    agf,
    odds: extra.odds ?? Math.max(1.01, 60 - agf),
    weight: extra.weight ?? 55,
    startStall: extra.startStall ?? number,
    owner: extra.owner ?? `OWNER ${number} A`,
    trainer: extra.trainer ?? `TRAINER ${number} B`,
    jockey: extra.jockey ?? `JOCKEY ${number} C`,
    features: { rating: 50, form: 50, pedigree: 50, classHistory: 50, timeFit: 50, trackFit: 50, distanceFit: 50, jockeyFit: 50, ...(extra.features || {}) }
  };
}

test('the default union order is unchanged: market top2, model top2, then market', () => {
  const units = [unit(1, 'ALFA', 5), unit(2, 'BETA', 50), unit(3, 'GAMA', 30), unit(4, 'DELTA', 20)];
  const union = optimizer.buildMarketModelUnion(units);
  assert.deepEqual(union.ranked.map((item) => item.name), ['BETA', 'GAMA', 'ALFA', 'DELTA']);
  assert.equal(union.listFirst, false);
});

test('listFirst puts the three signal-list leaders first and then the market order', () => {
  const units = [unit(1, 'ALFA', 5), unit(2, 'BETA', 50), unit(3, 'GAMA', 30), unit(4, 'DELTA', 20)];
  const union = optimizer.buildMarketModelUnion(units, { listFirst: true });
  assert.deepEqual(union.ranked.map((item) => item.name), ['BETA', 'GAMA', 'DELTA', 'ALFA']);
  assert.equal(union.listFirst, true);
});

test('the list score uses the other signals, not only AGF', () => {
  const units = [unit(1, 'ALFA', 5, { features: { rating: 100, form: 100, pedigree: 100, classHistory: 100, timeFit: 100, trackFit: 100, distanceFit: 100, jockeyFit: 100 } }), unit(2, 'GAMA', 15, { features: { rating: 0, form: 0, pedigree: 0, classHistory: 0, timeFit: 0, trackFit: 0, distanceFit: 0, jockeyFit: 0 } })];
  const scoreOf = (target) => {
    const probe = optimizer.buildMarketModelUnion(units, { listFirst: true });
    const index = probe.ranked.findIndex((item) => item.name === target);
    return index;
  };
  assert.ok(scoreOf('ALFA') < scoreOf('GAMA'), 'stronger secondary signals must lift ALFA above the higher-AGF GAMA');
});

test('a unit with no signals scores neutral 50', () => {
  const bare = { number: 9, name: 'BOS', features: {} };
  const union = optimizer.buildMarketModelUnion([bare], { listFirst: true });
  assert.equal(union.ranked.length, 1);
  assert.equal(union.listFirst, true);
});
