const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../parser');
const scoring = require('../scoring');
const pipeline = require('./pipeline');
const protection = require('./coupon-protection');
const { selectionUnits } = require('./ekuri');

function horse(number, name, score, agf, modelShare) {
  return {
    number,
    name,
    score,
    agf,
    odds: agf > 0 ? Math.round((100 / agf) * 100) / 100 : null,
    modelShare,
    independentCoverage: 60,
    coverage: 60,
    confidence: 'Orta',
    signal: 'Sinyaller uyumlu',
    features: { rating: score, form: score }
  };
}

function card() {
  const races = [];
  for (let raceNo = 1; raceNo <= 6; raceNo += 1) {
    const horses = raceNo === 3
      ? [
        horse(2, 'BLUE REFLECTION', 70, 4, 0.25),
        horse(6, 'APOLLO MAXIMUS', 68, 30, 0.2),
        horse(3, 'BOCCE', 66, 20, 0.18),
        horse(9, 'MERCİA', 60, 10, 0.1),
        horse(10, 'WALTZ WITH DREAMS', 58, 8, 0.08),
        horse(1, 'BOARDING PASS', 56, 6, 0.07),
        horse(11, 'COME AND SEE', 54, 5, 0.06),
        horse(7, 'BATTLECAT', 52, 3, 0.05)
      ]
      : Array.from({ length: 8 }, (_, index) => horse(index + 1, `R${raceNo}H${index + 1}`, 80 - index * 4, 40 - index * 4, 0.3 - index * 0.03));
    races.push({ no: raceNo, date: '2026-12-13', city: 'İzmir', distance: 1400, surface: 'Kum', type: 'Handikap', horses });
  }
  return races;
}

function legsFor(mode) {
  return card().map((race) => {
    const ranked = selectionUnits(race.horses);
    return mode === 'protected'
      ? protection.buildLeg(race, ranked, { marketFirst: true, protectionMode: 'protected' })
      : pipeline.buildCouponLeg(race, ranked, { marketFirst: true });
  });
}

function selected(leg, count) {
  return leg.ranked.slice(0, count).map((unit) => Number(unit.number));
}

test('protected mode fixes the model order; classic mode can put a low-AGF rank-1 horse late', () => {
  const classic = legsFor('classic')[2];
  const fixed = legsFor('protected')[2];
  assert.equal(classic.ranked[0].name !== 'BLUE REFLECTION', true);
  assert.equal(fixed.ranked[0].name, 'BLUE REFLECTION');
  assert.deepEqual(fixed.ranked.map((unit) => unit.number), [2, 6, 3, 9, 10, 1, 11, 7]);
});

test('protected budgets are prefixes: #2 BLUE REFLECTION never leaves and counts never shrink', () => {
  const legs = legsFor('protected');
  const budgets = [80, 150, 300, 600];
  const runs = budgets.map((budget) => {
    const picks = protection.legsToPicks(legs, 'protected');
    return { picks, plan: protection.planCoupon(picks, budget, 1.25, 'auto', { protectionMode: 'protected', breakMode: true }) };
  });
  for (const { plan } of runs) assert.equal(plan.ok, true, plan.error);
  for (const { picks, plan } of runs) {
    assert.deepEqual(picks.map((pick) => pick.count), plan.plan.counts, 'the displayed pick counts must match the plan');
  }
  for (let index = 1; index < runs.length; index += 1) {
    for (let leg = 0; leg < 6; leg += 1) {
      assert.ok(runs[index].plan.plan.counts[leg] >= runs[index - 1].plan.plan.counts[leg], `leg ${leg + 1} shrank when budget grew`);
    }
  }
  for (const { plan } of runs) {
    const count = plan.plan.counts[2];
    const numbers = selected(legs[2], count);
    assert.equal(numbers[0], 2, 'rank-1 BLUE REFLECTION must stay selected');
    assert.deepEqual(numbers, legs[2].ranked.slice(0, count).map((unit) => unit.number));
  }
});

test('classic mode keeps the old planner output and can drop the rank-1 horse', () => {
  const legs = legsFor('classic');
  const picks = pipeline.legsToPicks(legs);
  const direct = pipeline.planCoupon(picks, 300, 1.25, 'auto', { breakMode: true });
  const wrapped = protection.planCoupon(picks, 300, 1.25, 'auto', { protectionMode: 'classic', breakMode: true });
  assert.equal(direct.ok, true);
  assert.equal(wrapped.ok, true);
  assert.deepEqual(wrapped.plan.counts, direct.plan.counts);
  assert.equal(wrapped.plan.columns, direct.plan.columns);
  assert.equal(wrapped.plan.total, direct.plan.total);
  assert.equal(selected(legs[2], wrapped.plan.counts[2]).includes(2), false);
});

test('a chaos leg cannot be reduced to a single horse in protected mode', () => {
  const legs = legsFor('protected');
  legs[2] = {
    ...legs[2],
    singleEligible: true,
    difficulty: { key: 'chaos', label: 'Kaos ayak', leaderShare: 0.1 }
  };
  const picks = protection.legsToPicks(legs, 'protected');
  const planned = protection.planCoupon(picks, 80, 1.25, 'auto', { protectionMode: 'protected' });
  assert.equal(planned.ok, true, planned.error);
  assert.ok(planned.plan.counts[2] >= 2);
  const broken = { ...planned.plan, counts: [2, 2, 1, 2, 2, 2], columns: 32, total: 40 };
  const verification = protection.verifyPlan(picks, broken, 80, 1.25);
  assert.equal(verification.ok, false);
  assert.match(verification.error, /tek ata indirildi/);
});

test('budget scaling guard reports a leg that shrinks when the budget grows', () => {
  assert.deepEqual(protection.budgetScalingViolations([2, 2, 2, 2, 2, 2], [3, 3, 3, 3, 3, 3]), []);
  assert.deepEqual(protection.budgetScalingViolations([3, 3, 3, 3, 3, 3], [2, 3, 3, 3, 3, 3]), [{ index: 0, previous: 3, next: 2 }]);
});

test('mode normalization keeps classic as the safe default', () => {
  assert.equal(protection.normalizeMode(undefined), 'classic');
  assert.equal(protection.normalizeMode('classic'), 'classic');
  assert.equal(protection.normalizeMode('protected'), 'protected');
});

test('real fixture: protected keeps each model top pick at 80/150/300 TL; classic reorders the top pick', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'istanbul-2026-11-15-r1-r6.txt'), 'utf8');
  const races = parser.parseRacesDetailed(text).races;
  const rankings = races.map((race) => scoring.analyzeBulletinRace(race, [], { modelWeights: scoring.BASE_WEIGHTS }));
  const modelTop = rankings.map((ranking) => Number(selectionUnits(ranking)[0].number));
  const protectedLegs = races.map((race, index) => protection.buildLeg(race, selectionUnits(rankings[index]), { marketFirst: true, protectionMode: 'protected' }));
  const classicLegs = races.map((race, index) => pipeline.buildCouponLeg(race, selectionUnits(rankings[index]), { marketFirst: true }));
  const protectedTops = [];
  const classicTops = [];
  for (const budget of [80, 150, 300]) {
    const protectedPicks = protection.legsToPicks(protectedLegs, 'protected');
    const protectedPlan = protection.planCoupon(protectedPicks, budget, 1.25, 'auto', { protectionMode: 'protected', breakMode: true });
    assert.equal(protectedPlan.ok, true, protectedPlan.error);
    protectedTops.push(protectedPicks.map((pick) => Number(pick.ranked[0].number)));

    const classicPicks = pipeline.legsToPicks(classicLegs);
    const classicPlan = pipeline.planCoupon(classicPicks, budget, 1.25, 'auto', { breakMode: true });
    assert.equal(classicPlan.ok, true, classicPlan.error);
    classicTops.push(classicPicks.map((pick) => Number(pick.ranked[0].number)));
  }
  for (const tops of protectedTops) assert.deepEqual(tops, modelTop, 'protected mode must keep the model top pick on every leg');
  assert.notDeepEqual(classicTops[1], classicTops[0], 'classic mode changes the top pick when the budget changes');
});
