const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const summary = require('../scripts/gate-summary');

function fakeCollected({ rows = 100, pools = 20, live5 = 20, testLive5 = 17, candidateReady = false } = {}) {
  return {
    model: {
      archive: { races: 90, marketCompleteRaces: 90 },
      model: { top1: 30, top3: 61 },
      market: { top1: 30.3, top3: 63 },
      paired: { top1: { p: 0.83 }, top3: { p: 0.15 } },
      verdict: { beatsMarketTop1: false, beatsMarketTop3: false }
    },
    coupon: {
      archive: { rows, scoredRaces: rows, pools, budget: 300, unit: 1.25, from: '2026-09-06', to: '2026-12-06' },
      all: {
        live: { rate4: 56, rate5: live5, rate6: 4 },
        union: { rate4: 57, rate5: 26, rate6: 5 },
        market: { rate4: 57, rate5: 25, rate6: 5 },
        break: { rate4: 60, rate5: 28, rate6: 5 }
      },
      test: {
        live: { rate4: 52, rate5: testLive5, rate6: 3 },
        union: { rate4: 49, rate5: 20, rate6: 4 },
        market: { rate4: 50, rate5: 19, rate6: 3 },
        break: { rate4: 51, rate5: 22, rate6: 4 }
      },
      pairedTest: { union_vs_live_5: { p: 0.34 }, market_vs_live_5: { p: 0.5 }, break_vs_live_5: { p: 0.1 } },
      verdict: { candidateReady },
      masking: { verified: true }
    },
    signal: {
      archive: { rows, from: '2026-09-06', to: '2026-12-06' },
      signals: [
        { key: 'kgs', feature: 'restFit', horses: 0, ready: false, verdict: 'yetersiz' },
        { key: 'form', feature: 'form', horses: 0, ready: false, verdict: 'yetersiz' },
        { key: 'bestTime', feature: 'bestTimeFit', horses: 0, ready: false, verdict: 'yetersiz' }
      ]
    }
  };
}

test('the summary fingerprint is stable and changes with the archive', () => {
  const a = summary.summarize(fakeCollected(), '2026-12-14T00:00:00.000Z');
  const b = summary.summarize(fakeCollected(), '2026-12-15T00:00:00.000Z');
  assert.equal(a.fingerprint, b.fingerprint, 'zaman damgası parmak izini değiştirmemeli');
  const c = summary.summarize(fakeCollected({ rows: 101 }), '2026-12-14T00:00:00.000Z');
  assert.notEqual(a.fingerprint, c.fingerprint, 'arşiv büyüyünce parmak izi değişmeli');
  assert.match(a.headline, /model piyasayı geçmiyor/);
});

test('the writer appends history only when the measurement changes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-summary-'));
  const first = summary.run({ dir, gates: { model: () => fakeCollected().model, coupon: () => fakeCollected().coupon, signal: () => fakeCollected().signal }, now: '2026-12-14T00:00:00.000Z' });
  assert.equal(first.changed, true);
  const stored1 = JSON.parse(fs.readFileSync(path.join(dir, 'data/gate-summary.json'), 'utf8'));
  assert.equal(stored1.history.length, 1);
  assert.ok(fs.existsSync(path.join(dir, 'docs/GATE-SUMMARY.md')));

  // Same metrics -> no new history entry and no rewrite churn.
  const second = summary.run({ dir, gates: { model: () => fakeCollected().model, coupon: () => fakeCollected().coupon, signal: () => fakeCollected().signal }, now: '2026-12-15T00:00:00.000Z' });
  assert.equal(second.changed, false);
  const stored2 = JSON.parse(fs.readFileSync(path.join(dir, 'data/gate-summary.json'), 'utf8'));
  assert.equal(stored2.history.length, 1);

  // Archive grows -> new history entry.
  const grown = fakeCollected({ rows: 150, pools: 30 });
  const third = summary.run({ dir, gates: { model: () => grown.model, coupon: () => grown.coupon, signal: () => grown.signal }, now: '2026-12-16T00:00:00.000Z' });
  assert.equal(third.changed, true);
  const stored3 = JSON.parse(fs.readFileSync(path.join(dir, 'data/gate-summary.json'), 'utf8'));
  assert.equal(stored3.history.length, 2);
  assert.equal(stored3.latest.archive.rows, 150);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('isStale detects a committed summary that no longer matches the archive', () => {
  const current = summary.summarize(fakeCollected({ rows: 120 }), '2026-12-14T00:00:00.000Z');
  const committed = { latest: summary.summarize(fakeCollected({ rows: 100 }), '2026-12-13T00:00:00.000Z') };
  assert.equal(summary.isStale(committed, current), true);
  assert.equal(summary.isStale({ latest: current }, current), false);
  assert.equal(summary.isStale(null, current), true);
});

test('check mode does not write and reports the masking verdict', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-summary-check-'));
  const result = summary.run({ dir, check: true, gates: { model: () => fakeCollected().model, coupon: () => fakeCollected().coupon, signal: () => fakeCollected().signal } });
  assert.equal(result.summary.coupon.maskingVerified, true);
  assert.equal(fs.existsSync(path.join(dir, 'data/gate-summary.json')), false, 'check modu yazmamalı');
  fs.rmSync(dir, { recursive: true, force: true });
});
