// Yarış sonrası karne + hata otopsisi testleri (deterministik, ağsız).

import test from 'node:test';
import assert from 'node:assert/strict';
import { auditPostRace, attributeFailure, modelOrder, REFERENCE_BAND } from './postRaceAudit.ts';

function horse(number: number, share: number, extra: Record<string, any> = {}) {
  return {
    number,
    name: `At ${number}`,
    modelShare: share,
    score: 50 + share * 100,
    agf: 20,
    features: { market: 50, speed: 50, pedigree: 50, jockeyFit: 50 },
    v309: { flags: [] },
    ...extra
  };
}

const rankings = [
  { no: 1, horses: [horse(1, 0.4), horse(2, 0.2), horse(3, 0.15), horse(4, 0.1)] },
  { no: 2, horses: [horse(5, 0.3), horse(6, 0.25), horse(7, 0.2), horse(8, 0.05)] },
  { no: 3, horses: [horse(9, 0.3), horse(10, 0.2), horse(11, 0.18), horse(12, 0.1)] }
];
const results = [
  { no: 1, winner: 1, winnerName: 'At 1' }, // Top-1
  { no: 2, winner: 7, winnerName: 'At 7' }, // Top-3
  { no: 3, winner: 12, winnerName: 'At 12' } // Top-5 dışı
];
const coupons = [
  {
    poolType: 'first',
    columns: 64,
    total: 80,
    picks: [
      { no: 1, ranked: [horse(1, 0.4), horse(2, 0.2)], count: 1 },
      { no: 2, ranked: [horse(5, 0.3), horse(6, 0.25), horse(7, 0.2)], count: 3 },
      { no: 3, ranked: [horse(9, 0.3), horse(10, 0.2)], count: 2 }
    ]
  }
];

test('the scorecard counts Top-1 / Top-3 / Top-5 from the model order', () => {
  const audit = auditPostRace({ rankings, results, coupons, date: '2026-12-17', city: 'İzmir' });
  assert.equal(audit.ok, true);
  assert.equal(audit.races, 3);
  assert.equal(audit.scorecard.top1Count, 1);
  assert.equal(audit.scorecard.top3Count, 2);
  assert.equal(audit.scorecard.top5Count, 3);
  assert.equal(audit.scorecard.top1, 33.33);
  assert.equal(audit.scorecard.top3, 66.67);
  assert.equal(audit.scorecard.top5, 100);
});

test('coupon hits are counted per leg and 6/6 only when all six legs land', () => {
  const audit = auditPostRace({ rankings, results, coupons });
  assert.equal(audit.scorecard.coupon.length, 1);
  assert.equal(audit.scorecard.coupon[0].hits, 2);
  assert.equal(audit.scorecard.coupon[0].legs, 3);
  assert.equal(audit.scorecard.coupon[0].hit6, false);
  assert.equal(audit.scorecard.couponHitRate, 66.67);
});

test('a losing solid favourite is logged with a deterministic robot attribution', () => {
  const audit = auditPostRace({
    rankings: [
      {
        no: 4,
        horses: [
          horse(21, 0.45, { v309: { flags: ['SOLID_FAVORITE'] } }),
          horse(22, 0.2),
          horse(23, 0.15),
          horse(24, 0.1, { agf: 18 })
        ]
      }
    ],
    results: [{ no: 4, winner: 24, winnerName: 'At 24' }],
    coupons: [{ poolType: 'first', picks: [{ no: 4, ranked: [horse(21, 0.45)], count: 1 }] }]
  });
  const failure = audit.failures.find((item) => item.code === 'SOLID_FAVORITE_LOST');
  assert.ok(failure, 'yüksek güvenli favori kaybı kayda geçmeli');
  assert.equal(failure.severity, 'high');
  assert.equal(failure.winner, 24);
  assert.equal(failure.modelRank, 4);
  assert.equal(failure.coveredByCoupon, false);
  assert.ok(failure.robots.length >= 1);
  assert.equal(typeof failure.robots[0].verdict, 'string');
});

test('an uncovered low-AGF surprise winner is logged', () => {
  const audit = auditPostRace({
    rankings: [{ no: 5, horses: [horse(31, 0.3), horse(32, 0.2), horse(33, 0.15), horse(34, 0.05, { agf: 6 })] }],
    results: [{ no: 5, winner: 34, winnerName: 'At 34' }],
    coupons: [{ poolType: 'first', picks: [{ no: 5, ranked: [horse(31, 0.3), horse(32, 0.2)], count: 2 }] }]
  });
  const failure = audit.failures.find((item) => item.code === 'SURPRISE_OUTSIDE_COUPON');
  assert.ok(failure);
  assert.equal(failure.winnerAgf, 6);
  assert.equal(failure.coveredByCoupon, false);
});

test('a winner inside the model top-5 but outside the coupon is a coverage gap', () => {
  const audit = auditPostRace({
    rankings: [{ no: 6, horses: [horse(41, 0.3), horse(42, 0.2), horse(43, 0.18), horse(44, 0.12, { agf: 22 })] }],
    results: [{ no: 6, winner: 43, winnerName: 'At 43' }],
    coupons: [{ poolType: 'first', picks: [{ no: 6, ranked: [horse(41, 0.3), horse(42, 0.2)], count: 2 }] }]
  });
  const failure = audit.failures.find((item) => item.code === 'COVERAGE_GAP');
  assert.ok(failure);
  assert.equal(failure.modelRank, 3);
  assert.equal(failure.robots[0].key, 'budget');
});

test('attribution points at the missing speed data first', () => {
  const robots = attributeFailure({
    winner: { number: 7, agf: 5, features: { speed: null }, v309: { flags: [] } },
    winnerRank: 6,
    coveredByCoupon: false
  });
  assert.equal(robots[0].key, 'speed');
  assert.ok(robots.some((robot) => robot.key === 'ambush' || robot.key === 'benter'));
});

test('attribution reports a tempo meltdown for a closer', () => {
  const robots = attributeFailure({
    winner: { number: 8, agf: 25, features: { speed: 60 }, v309: { flags: ['CLOSER'] } },
    winnerRank: 4,
    coveredByCoupon: false,
    raceFlags: { earlyPaceMeltdown: true, frontRunnerCount: 4 }
  });
  assert.equal(robots.some((robot) => robot.key === 'pace'), true);
});

test('the reference band is the verified 1.349-race card', () => {
  assert.equal(REFERENCE_BAND.races, 1349);
  assert.equal(REFERENCE_BAND.top1, 30.99);
  assert.equal(REFERENCE_BAND.top3, 62.79);
  assert.equal(REFERENCE_BAND.hit6At96, 2.41);
  assert.equal(REFERENCE_BAND.hit6At180, 3.45);
  const audit = auditPostRace({ rankings, results, coupons });
  assert.equal(audit.reference.top1, 30.99);
  assert.equal(audit.delta.top1, Math.round((audit.scorecard.top1 - 30.99) * 100) / 100);
});

test('the audit is deterministic and modelOrder matches the coupon contract', () => {
  const a = auditPostRace({ rankings, results, coupons });
  const b = auditPostRace({ rankings, results, coupons });
  assert.deepEqual(a, b);
  const ordered = modelOrder([horse(3, 0.1), horse(1, 0.4), horse(2, 0.2)]);
  assert.deepEqual(ordered.map((item) => item.number), [1, 2, 3]);
  // Eşit payda ad (tr-TR) sonra numara.
  const tie = modelOrder([horse(9, 0.2), horse(7, 0.2)]);
  assert.deepEqual(tie.map((item) => item.number), [7, 9]);
});

test('an empty result set returns ok:false with a note instead of a fake score', () => {
  const audit = auditPostRace({ rankings, results: [], coupons: [] });
  assert.equal(audit.ok, false);
  assert.equal(audit.scorecard.top1, null);
  assert.equal(audit.failures.length, 0);
  assert.equal(audit.notes.some((note) => note.includes('Karşılaştırılabilir koşu yok')), true);
});
