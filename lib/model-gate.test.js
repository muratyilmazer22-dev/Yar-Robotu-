const test = require('node:test');
const assert = require('node:assert/strict');
const gate = require('../scripts/model-gate');

test('the model-vs-market gate reports both sides and a paired test', () => {
  const report = gate.evaluate(60);
  assert.ok(report.archive.races >= 20, 'en az 20 koşu değerlendirilmeli');
  assert.ok(report.model.top1 >= 0 && report.model.top1 <= 100);
  assert.ok(report.market.top3 >= 0 && report.market.top3 <= 100);
  assert.ok(report.paired.top1.p >= 0 && report.paired.top1.p <= 1);
  assert.equal(typeof report.verdict.beatsMarketTop1, 'boolean');
  // Kapı yalnız kanıt varsa "geçiyor" der: iki oran da yüksek ve p < 0,05.
  if (report.verdict.beatsMarketTop1) {
    assert.ok(report.model.top1 > report.market.top1);
    assert.ok(report.paired.top1.p < 0.05);
  }
  assert.match(gate.format(report), /Model/);
});

test('McNemar exact p is 1 for a balanced split and small for a lopsided one', () => {
  assert.equal(gate.mcnemarExact(0, 0), 1);
  assert.ok(gate.mcnemarExact(30, 30) > 0.9);
  assert.ok(gate.mcnemarExact(40, 5) < 0.001);
});
