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

function legs() {
  return card().map((race) => protection.buildLeg(race, selectionUnits(race.horses), { marketFirst: true }));
}

function selected(leg, count) {
  return leg.ranked.slice(0, count).map((unit) => Number(unit.number));
}

test('the coupon always uses the model order; BLUE REFLECTION stays rank 1', () => {
  const fixed = legs()[2];
  assert.equal(fixed.ranked[0].name, 'BLUE REFLECTION');
  assert.deepEqual(fixed.ranked.map((unit) => unit.number), [2, 6, 3, 9, 10, 1, 11, 7]);
});

test('90 TL (72-column budget) keeps the 64-column floor; 270 TL reaches 216 columns; nothing shrinks', () => {
  const openLegs = legs();
  const runs = [90, 270].map((budget) => {
    const picks = protection.legsToPicks(openLegs);
    return { picks, plan: protection.planCoupon(picks, budget, 1.25, 'auto', {}) };
  });
  for (const { plan } of runs) assert.equal(plan.ok, true, plan.error);
  assert.equal(runs[0].plan.plan.columns, 64);
  assert.equal(runs[0].plan.plan.total, 80);
  assert.deepEqual(runs[0].plan.plan.counts, [2, 2, 2, 2, 2, 2]);
  assert.equal(runs[1].plan.plan.columns, 216);
  assert.equal(runs[1].plan.plan.total, 270);
  assert.deepEqual(runs[1].plan.plan.counts, [3, 3, 2, 3, 2, 2]);
  for (const { picks, plan } of runs) {
    assert.deepEqual(picks.map((pick) => pick.count), plan.plan.counts, 'the displayed pick counts must match the plan');
  }
  for (let leg = 0; leg < 6; leg += 1) {
    assert.ok(runs[1].plan.plan.counts[leg] >= runs[0].plan.plan.counts[leg], `leg ${leg + 1} shrank when budget grew`);
  }
  for (const { plan } of runs) {
    const count = plan.plan.counts[2];
    assert.equal(selected(openLegs[2], count)[0], 2, 'rank-1 BLUE REFLECTION must stay selected');
  }
});

test('a 72 TL budget is refused instead of writing a single on a chaos leg', () => {
  const picks = protection.legsToPicks(legs());
  const planned = protection.planCoupon(picks, 72, 1.25, 'auto', {});
  assert.equal(planned.ok, false);
  assert.match(planned.error, /güvenli tabanı karşılamıyor/);
  assert.match(planned.error, /en az 80\.00 TL \(64 kolon\)/);
});

test('a chaos leg cannot be reduced to a single horse', () => {
  const openLegs = legs();
  openLegs[2] = {
    ...openLegs[2],
    singleEligible: true,
    difficulty: { key: 'chaos', label: 'Kaos ayak', leaderShare: 0.1 }
  };
  const picks = protection.legsToPicks(openLegs);
  const planned = protection.planCoupon(picks, 80, 1.25, 'auto', {});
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

test('the leg builder keeps the model order even when the legacy builder throws', () => {
  const original = pipeline.buildCouponLeg;
  try {
    pipeline.buildCouponLeg = () => { throw new Error('boom'); };
    const leg = protection.buildLeg(card()[2], selectionUnits(card()[2].horses), { marketFirst: true });
    assert.equal(leg.ranked[0].name, 'BLUE REFLECTION');
    assert.equal(leg.legFallback, true);
    assert.match(leg.legFallbackReason, /boom/);
  } finally {
    pipeline.buildCouponLeg = original;
  }
});

test('the planner returns a safe error instead of throwing on an unexpected failure', () => {
  const picks = protection.legsToPicks(legs());
  picks[0] = { ...picks[0], ranked: null };
  const planned = protection.planCoupon(picks, 300, 1.25, 'auto', {});
  assert.equal(planned.ok, false);
  assert.match(planned.error, /Kupon için ayak bulunamadı|koşabilir at bulunamadı/);
});

test('real fixture: the model top pick is stable at 90 TL and 270 TL', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'istanbul-2026-11-15-r1-r6.txt'), 'utf8');
  const races = parser.parseRacesDetailed(text).races;
  const rankings = races.map((race) => scoring.analyzeBulletinRace(race, [], { modelWeights: scoring.BASE_WEIGHTS }));
  const modelTop = rankings.map((ranking) => Number(selectionUnits(ranking)[0].number));
  const openLegs = races.map((race, index) => protection.buildLeg(race, selectionUnits(rankings[index]), { marketFirst: true }));
  const tops = [];
  for (const budget of [90, 270]) {
    const picks = protection.legsToPicks(openLegs);
    const planned = protection.planCoupon(picks, budget, 1.25, 'auto', {});
    assert.equal(planned.ok, true, planned.error);
    tops.push(picks.map((pick) => Number(pick.ranked[0].number)));
  }
  for (const top of tops) assert.deepEqual(top, modelTop, 'the model top pick must stay first on every leg');
});
