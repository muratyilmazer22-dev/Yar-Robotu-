const test = require('node:test');
const assert = require('node:assert/strict');
const gate = require('../scripts/coupon-gate');

test('the coupon gate masks the archive, builds pools and reports every policy', () => {
  const report = gate.evaluate({ limit: 200, budget: 300, unit: 1.25 });
  assert.equal(report.masking.verified, true, 'gizleme doğrulanmalı');
  assert.equal(report.masking.leakageMismatches, 0, 'sızıntı farkı olmamalı');
  assert.ok(report.archive.pools > 0, 'en az bir havuz kurulmalı');
  for (const policy of ['live', 'union', 'market', 'break']) {
    const s = report.all[policy];
    assert.ok(s.rate4 >= 0 && s.rate4 <= 100, `${policy} 4/6+ oranı 0-100 arasında`);
    assert.ok(s.rate5 >= 0 && s.rate5 <= 100, `${policy} 5/6+ oranı 0-100 arasında`);
    assert.ok(s.rate6 >= 0 && s.rate6 <= 100, `${policy} 6/6 oranı 0-100 arasında`);
  }
  assert.equal(typeof report.verdict.candidateReady, 'boolean');
  assert.match(gate.format(report), /SONUÇ/);
});

test('a candidate is only ready when it beats live in the test half with p<0.05', () => {
  const live = { rate4: 50, rate5: 18, rate6: 3 };
  const better = { rate4: 52, rate5: 23, rate6: 4 };
  const flat = { rate4: 49, rate5: 18.5, rate6: 3 };
  const sig = { union_vs_live_5: { p: 0.01 }, union_vs_live_4: { p: 0.2 }, market_vs_live_5: { p: 0.9 }, market_vs_live_4: { p: 0.9 }, break_vs_live_5: { p: 0.9 }, break_vs_live_4: { p: 0.9 } };
  const weak = { union_vs_live_5: { p: 0.4 }, union_vs_live_4: { p: 0.9 }, market_vs_live_5: { p: 0.9 }, market_vs_live_4: { p: 0.9 }, break_vs_live_5: { p: 0.9 }, break_vs_live_4: { p: 0.9 } };
  // higher 5/6+ AND significant -> ready
  assert.equal(gate.isCandidateReady({ live, union: better, market: flat, break: flat }, sig), true);
  // higher 5/6+ but not significant -> not ready (in-sample noise)
  assert.equal(gate.isCandidateReady({ live, union: better, market: flat, break: flat }, weak), false);
  // significant but lower rate -> not ready
  assert.equal(gate.isCandidateReady({ live, union: { rate4: 40, rate5: 10, rate6: 1 }, market: flat, break: flat }, sig), false);
  // no split -> not ready
  assert.equal(gate.isCandidateReady(null, null), false);
});

test('McNemar exact p is 1 for a balanced split and small for a lopsided one', () => {
  assert.equal(gate.mcnemarExact(0, 0), 1);
  assert.ok(gate.mcnemarExact(30, 30) > 0.9);
  assert.ok(gate.mcnemarExact(40, 5) < 0.001);
});

test('pool windows split a meeting into the first and last six races', () => {
  const rows = Array.from({ length: 8 }, (_, index) => ({ race_date: '2026-12-01', city: 'İzmir', race_no: index + 1 }));
  const windows = gate.poolWindows(rows);
  assert.equal(windows.length, 2);
  assert.deepEqual(windows[0].races.map((race) => race.race_no), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(windows[1].races.map((race) => race.race_no), [3, 4, 5, 6, 7, 8]);
  assert.equal(gate.poolWindows(rows.slice(0, 5)).length, 0, 'altı koşudan az havuz üretmemeli');
});

test('summarize counts hit thresholds per policy', () => {
  const pools = [
    { hits: { live: 6, union: 4 } },
    { hits: { live: 4, union: 3 } },
    { hits: { live: 2, union: 6 } }
  ];
  const summary = gate.summarize(pools);
  assert.equal(summary.live.pools, 3);
  assert.equal(summary.live.hit6, 1);
  assert.equal(summary.live.hit4plus, 2);
  assert.equal(summary.union.hit4plus, 2);
});
