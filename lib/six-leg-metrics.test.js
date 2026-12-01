const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeSixLegPools } = require('./six-leg-metrics');

test('six-leg proxy reports per-leg and perfect-pool hits without mixing venues or dates', () => {
  const races = Array.from({ length: 6 }, (_, index) => ({ date: '2026-11-20', city: 'İzmir', raceNo: index + 1, winnerRank: index < 3 ? 1 : index + 2 }));
  races.push({ date: '2026-11-20', city: 'Ankara', raceNo: 1, winnerRank: 1 });
  races.push({ date: '2026-11-21', city: 'İzmir', raceNo: 1, winnerRank: 1 });

  const report = summarizeSixLegPools(races);

  assert.equal(report.completePools, 1);
  assert.equal(report.incompleteGroups, 2);
  assert.equal(report.totalLegs, 6);
  assert.equal(report.leaderLegHitRate, 50);
  assert.equal(report.topThreeLegHitRate, 50);
  assert.equal(report.perfectLeaderPools, 0);
  assert.equal(report.perfectTopThreePools, 0);
  assert.deepEqual(report.pools[0].leaderMisses, [4, 5, 6]);
  assert.deepEqual(report.pools[0].topThreeMisses, [4, 5, 6]);
  assert.match(report.basis, /proxy/);
});

test('six-leg proxy rejects duplicate or invalid legs instead of claiming a complete pool', () => {
  const races = Array.from({ length: 6 }, (_, index) => ({ date: '2026-11-20', city: 'Bursa', raceNo: index + 1, winnerRank: 1 }));
  races.push({ date: '2026-11-20', city: 'Bursa', raceNo: 6, winnerRank: 2 });
  races.push({ date: 'bad-date', city: 'Bursa', raceNo: 1, winnerRank: 1 });

  const report = summarizeSixLegPools(races);

  assert.equal(report.completePools, 0);
  assert.equal(report.perfectLeaderPoolRate, null);
  assert.equal(report.incompleteGroups, 1);
});
