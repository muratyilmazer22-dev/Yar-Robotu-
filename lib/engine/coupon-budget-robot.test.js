const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const coupon = require('./coupon-budget-robot');
const scoring = require('./scoring-robot');
const protection = require('../coupon-protection');
const ekuri = require('../ekuri');
const parser = require('../../parser');

const root = path.join(__dirname, '..', '..');
const fixture = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
const context = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.context.json'), 'utf8'));
const unit = 1.25;

function livePicks() {
  const detailed = parser.parseRacesDetailed(fixture);
  return detailed.races.map((race) => {
    const ranking = scoring.rankRace(race, context[race.no] || [], {});
    const leg = protection.buildLeg(race, ekuri.selectionUnits(ranking), { marketFirst: true });
    return protection.legsToPicks([leg])[0];
  });
}

test('KURAL A: a bigger budget never drops a horse (component-wise monotone counts)', () => {
  const picks = livePicks();
  const ladder = coupon.planLadder(picks, [40, 60, 80, 100, 120, 150, 200, 240, 300, 400, 500, 600, 800, 1000, 1200], unit);
  assert.equal(ladder.ok, true, JSON.stringify(ladder.steps.filter((step) => step.ok && !step.ruleA.ok)));
  let previous = null;
  for (const step of ladder.steps) {
    if (!step.ok) continue;
    if (previous) {
      step.counts.forEach((count, index) => {
        assert.ok(count >= previous[index], `${step.budget} TL: ${index + 1}. ayak ${previous[index]} -> ${count} (at düştü)`);
      });
    }
    previous = step.counts;
  }
});

test('KURAL B: a chaos/surprise leg is never reduced to a single horse', () => {
  const picks = livePicks();
  for (const budget of [80, 120, 300, 600, 1200]) {
    const planned = coupon.plan(picks, budget, unit);
    assert.equal(planned.ok, true, planned.error);
    assert.equal(planned.audit.ruleB.ok, true, `${budget} TL: ${JSON.stringify(planned.audit.ruleB)}`);
    planned.plan.counts.forEach((count, index) => {
      if (planned.plan.chaosFlags[index]) assert.ok(count >= 2, `${budget} TL: kaos ayak ${index + 1} tek at`);
    });
  }
});

test('the plan always stays inside the budget and columns x unit = total', () => {
  const picks = livePicks();
  for (const budget of [80, 120, 300, 600, 1200]) {
    const planned = coupon.plan(picks, budget, unit);
    assert.equal(planned.ok, true, planned.error);
    const { counts, columns, total } = planned.plan;
    assert.equal(columns, counts.reduce((product, count) => product * count, 1));
    assert.ok(Math.abs(columns * unit - total) < 0.011);
    assert.ok(total <= budget + 1e-9, `${budget} TL bütçe aşıldı: ${total}`);
  }
});

test('the coupon robot is deterministic and reports its audit', () => {
  const first = livePicks();
  const second = livePicks();
  const a = coupon.plan(first, 600, unit);
  const b = coupon.plan(second, 600, unit);
  assert.deepEqual(a.plan.counts, b.plan.counts);
  assert.equal(a.plan.columns, b.plan.columns);
  assert.equal(typeof a.audit.ok, 'boolean');
  assert.ok(Array.isArray(a.audit.chaosLegs));
});

test('below the safe floor the plan is refused with the exact minimum, not silently shrunk', () => {
  const picks = livePicks();
  const planned = coupon.plan(picks, 10, unit);
  assert.equal(planned.ok, false);
  assert.match(planned.error, /en az/i);
  assert.ok(Number.isFinite(planned.minimumColumns));
  assert.ok(planned.minimumColumns >= 1);
});
