const test = require('node:test');
const assert = require('node:assert/strict');
const optimizer = require('./coupon-optimizer');

function unit(name, agf, odds) {
  return { name, number: Number(name.length), agf, odds, modelShare: 0.2 };
}

test('the union order is market top2, model top2, then the market order', () => {
  const units = [unit('ALFA', 10, 9), unit('BETA', 30, 3), unit('GAMA', 25, 4), unit('DELTA', 20, 5)];
  const union = optimizer.buildMarketModelUnion(units);
  assert.equal(union.ranked[0].name, 'BETA');
  assert.equal(union.ranked[1].name, 'GAMA');
  assert.deepEqual(union.ranked.map((item) => item.name).slice(0, 2), ['BETA', 'GAMA']);
  assert.equal(union.marketFavorite.name, 'BETA');
  assert.equal(union.listFirst, undefined);
});

test('the union order is deterministic and keeps the model order inside equal market ranks', () => {
  const units = [unit('ALFA', 20, 5), unit('BETA', 20, 5), unit('GAMA', 20, 5)];
  const first = optimizer.buildMarketModelUnion(units).ranked.map((item) => item.name);
  const second = optimizer.buildMarketModelUnion(units).ranked.map((item) => item.name);
  assert.deepEqual(first, second);
  assert.deepEqual(first, ['ALFA', 'BETA', 'GAMA']);
});

test('a unit with no market data is not marked as the protected favourite', () => {
  const union = optimizer.buildMarketModelUnion([{ name: 'ALFA', number: 1, modelShare: 0.5 }]);
  assert.equal(union.marketFavorite, null);
  assert.equal(union.marketFavoriteIndex, -1);
});
