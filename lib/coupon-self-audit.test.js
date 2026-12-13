const test = require('node:test');
const assert = require('node:assert/strict');
const audit = require('./coupon-self-audit');

function pick(no, numbers) {
  return {
    no,
    count: numbers.length,
    ranked: numbers.map((number, index) => ({ number, name: `AT ${number}`, members: [] }))
  };
}

test('detects a structural miss when the model rank-1 winner was dropped by the coupon', () => {
  const report = audit.evaluate({
    rankings: [{ no: 3, horses: [{ number: 2 }, { number: 6 }, { number: 3 }] }],
    coupons: [{ id: 'c1', date: '2026-12-13', city: 'İzmir', picks: [pick(1, [1]), pick(2, [1]), pick(3, [6, 3]), pick(4, [1]), pick(5, [1]), pick(6, [1])] }],
    results: [{ no: 3, winner: 2, winnerName: 'BLUE REFLECTION' }],
    date: '2026-12-13',
    city: 'İzmir'
  });
  assert.equal(report.summary.legs, 1);
  assert.equal(report.summary.rawTop1Hits, 1);
  assert.equal(report.summary.rawTop3Hits, 1);
  assert.equal(report.summary.couponHits, 0);
  assert.equal(report.summary.structuralMisses, 1);
  assert.equal(report.summary.modelMisses, 0);
  assert.match(report.logLines[0], /kurgu kaynaklı kayıp/);
  assert.match(audit.formatMarkup(report), /Kurgu kaynaklı kayıp: <strong>1<\/strong>/);
});

test('a winner outside the model top three is a model/data miss, not a coupon miss', () => {
  const report = audit.evaluate({
    rankings: [{ no: 3, horses: [{ number: 6 }, { number: 3 }, { number: 9 }, { number: 10 }, { number: 2 }] }],
    coupons: [{ id: 'c1', date: '2026-12-13', city: 'İzmir', picks: [pick(1, [1]), pick(2, [1]), pick(3, [6, 3]), pick(4, [1]), pick(5, [1]), pick(6, [1])] }],
    results: [{ no: 3, winner: 2, winnerName: 'BLUE REFLECTION' }],
    date: '2026-12-13',
    city: 'İzmir'
  });
  assert.equal(report.summary.structuralMisses, 0);
  assert.equal(report.summary.modelMisses, 1);
});

test('an included winner is a coupon hit and produces no warning', () => {
  const report = audit.evaluate({
    rankings: [{ no: 3, horses: [{ number: 2 }, { number: 6 }] }],
    coupons: [{ id: 'c1', date: '2026-12-13', city: 'İzmir', picks: [pick(1, [1]), pick(2, [1]), pick(3, [2, 6]), pick(4, [1]), pick(5, [1]), pick(6, [1])] }],
    results: [{ no: 3, winner: 2, winnerName: 'BLUE REFLECTION' }],
    date: '2026-12-13',
    city: 'İzmir'
  });
  assert.equal(report.summary.couponHits, 1);
  assert.equal(report.summary.structuralMisses, 0);
  assert.equal(report.logLines.length, 0);
});

test('coupons from another date or city are ignored', () => {
  const report = audit.evaluate({
    rankings: [{ no: 3, horses: [{ number: 2 }] }],
    coupons: [{ id: 'c1', date: '2026-12-12', city: 'İzmir', picks: [pick(1, [1]), pick(2, [1]), pick(3, [6]), pick(4, [1]), pick(5, [1]), pick(6, [1])] }],
    results: [{ no: 3, winner: 2 }],
    date: '2026-12-13',
    city: 'İzmir'
  });
  assert.equal(report.summary.coupons, 0);
  assert.equal(report.summary.legs, 0);
});
