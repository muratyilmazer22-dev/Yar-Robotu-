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

test('coverage-first allocation keeps each model #1 and never exceeds the budget', () => {
  const openLegs = legs();
  const runs = [90, 270].map((budget) => {
    const picks = protection.legsToPicks(openLegs);
    return { budget, picks, plan: protection.planCoupon(picks, budget, 1.25, 'auto', {}) };
  });
  for (const { plan } of runs) assert.equal(plan.ok, true, plan.error);
  // 2026-12-14 (v261): dağıtım artık bütçeye göre MONOTON. 90 TL'de zincir bir sonraki kapsam
  // adımı bütçeyi aşacağı için 48 kolonda durur (60 TL); 270 TL'de 216 kolona çıkar. Aradaki
  // fark, eski atlama (skip) tabanlı dağıtımın bütçeyi doldurup büyük bütçede atı geri almasıydı.
  // v262 BANKO KİLİDİ: hiçbir ayak banko şartlarını sağlamadığı için taban 2'dir ve güvenli
  // taban 64 kolon / 80 TL olur; 90 TL'de plan 64 kolonda durur, 270 TL'de 216 kolona çıkar.
  assert.deepEqual(runs[0].plan.plan.counts, [2, 2, 2, 2, 2, 2]);
  assert.equal(runs[0].plan.plan.columns, 64);
  assert.equal(runs[0].plan.plan.total, 80);
  assert.deepEqual(runs[1].plan.plan.counts, [3, 3, 3, 2, 2, 2]);
  assert.equal(runs[1].plan.plan.columns, 216);
  assert.equal(runs[1].plan.plan.total, 270);
  // KURAL A: 90 TL'lik kupondaki her at 270 TL'lik kuponda da var.
  runs[0].plan.plan.counts.forEach((count, index) => {
    assert.ok(runs[1].plan.plan.counts[index] >= count, `${index + 1}. ayak büyük bütçede küçüldü`);
  });
  for (const { budget, picks, plan } of runs) {
    assert.ok(plan.plan.total <= budget, 'the coupon must stay inside the budget');
    assert.deepEqual(picks.map((pick) => pick.count), plan.plan.counts, 'the displayed pick counts must match the plan');
    for (let leg = 0; leg < 6; leg += 1) {
      assert.ok(plan.plan.counts[leg] >= 1);
      assert.equal(Number(picks[leg].ranked[0].number), Number(openLegs[leg].ranked[0].number), `leg ${leg + 1} must start from its model #1`);
    }
    assert.equal(selected(openLegs[2], plan.plan.counts[2])[0], 2, 'rank-1 BLUE REFLECTION must stay selected');
  }
  assert.ok(runs[1].plan.plan.sixLegProbability >= runs[0].plan.plan.sixLegProbability, 'coverage must not fall when the budget grows');
});

test('a budget below the safe floor is refused with the exact floor instead of a one-horse leg', () => {
  const picks = protection.legsToPicks(legs());
  const planned = protection.planCoupon(picks, 72, 1.25, 'auto', {});
  assert.equal(planned.ok, false);
  assert.match(planned.error, /güvenli taban/);
  assert.match(planned.error, /80\.00 TL \(64 kolon\)/);
});

test('coverage-first allocation gives the AGF-flat legs more picks than concentrated ones', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'istanbul-2026-11-15-r1-r6.txt'), 'utf8');
  const races = parser.parseRacesDetailed(text).races;
  const rankings = races.map((race) => scoring.analyzeBulletinRace(race, [], { modelWeights: scoring.BASE_WEIGHTS }));
  const openLegs = races.map((race, index) => protection.buildLeg(race, selectionUnits(rankings[index]), { marketFirst: true }));
  const picks = protection.legsToPicks(openLegs);
  const planned = protection.planCoupon(picks, 90, 1.25, 'auto', {});
  assert.equal(planned.ok, true, planned.error);
  // Fixture top-2 AGF: legs 1/2 are the flat ones (39/43), leg 3 is concentrated (71).
  // v262: güvenli taban 2 olduğu için 90 TL'de plan 64 kolonda durur; her ayak en az 2 at alır
  // ve dağınık ayaklar ilk genişleyenlerdir.
  assert.ok(planned.plan.counts[0] >= 2);
  assert.ok(planned.plan.counts[1] >= 2);
  assert.ok(planned.plan.counts[2] <= 3);
  assert.ok(planned.plan.counts[4] <= 2);
  assert.ok(planned.plan.counts[5] <= 2);
  const wider = protection.planCoupon(picks, 300, 1.25, 'auto', {});
  assert.equal(wider.ok, true, wider.error);
  assert.ok(wider.plan.counts[0] >= planned.plan.counts[0]);
  assert.ok(wider.plan.counts[1] >= planned.plan.counts[1]);
});

test('a 60 TL budget is below the safe floor and says so', () => {
  const picks = protection.legsToPicks(legs());
  const planned = protection.planCoupon(picks, 60, 1.25, 'auto', {});
  assert.equal(planned.ok, false);
  assert.match(planned.error, /güvenli taban/);
  assert.equal(Number(picks[2].ranked[0].number), 2);
});

test('the model #2 keeps a second slot when it is also the market #2 on a strong-favourite leg', () => {
  // BELİNAY TAY case: a 52% favourite and the model's #2 (also the market's #2) at 17%.
  const belinay = { ranked: [
    { number: 1, agf: 52, score: 80 },
    { number: 3, agf: 17, score: 74 },
    { number: 12, agf: 10, score: 60 },
    { number: 9, agf: 8, score: 55 },
    { number: 7, agf: 6, score: 50 }
  ] };
  assert.equal(protection.singleFloorOf(belinay), 2);
  // If the market's #2 is a different horse, the leg can stay at one pick.
  const different = { ranked: [
    { number: 1, agf: 52, score: 80 },
    { number: 2, agf: 8, score: 74 },
    { number: 3, agf: 17, score: 60 },
    { number: 4, agf: 10, score: 55 }
  ] };
  // v262 BANKO KİLİDİ: tek at yalnızca doğrulanmış banko adayında (singleEligible) yazılır.
  assert.equal(protection.singleFloorOf(different), 2);
  assert.equal(protection.singleFloorOf({ ...different, singleEligible: true }), 1);
  // A flat leg is not a strong favourite even if the order matches.
  const flat = { ranked: [
    { number: 1, agf: 20, score: 80 },
    { number: 2, agf: 18, score: 74 },
    { number: 3, agf: 17, score: 60 },
    { number: 4, agf: 16, score: 55 },
    { number: 5, agf: 15, score: 50 }
  ] };
  assert.equal(protection.singleFloorOf(flat), 2);
});

test('the highest-handicap horse on 1900m+ dirt can never be dropped by the allocation', () => {
  const longDirt = { distance: 2000, surface: 'Kum', ranked: [
    { number: 1, agf: 30, score: 70, handicapPoints: 52 },
    { number: 2, agf: 20, score: 68, handicapPoints: 40 },
    { number: 3, agf: 15, score: 66, handicapPoints: 35 },
    { number: 4, agf: 10, score: 64, handicapPoints: 55 },
    { number: 5, agf: 8, score: 60, handicapPoints: 30 }
  ] };
  // Highest HP (#4, 55) sits at model position 4, so the leg keeps at least four picks.
  assert.equal(protection.singleFloorOf(longDirt), 4);
  // The same field over a sprint is not protected.
  const sprint = { distance: 1200, surface: 'Kum', ranked: [
    { number: 1, agf: 20, score: 70, handicapPoints: 52 },
    { number: 2, agf: 18, score: 68, handicapPoints: 40 },
    { number: 3, agf: 17, score: 66, handicapPoints: 35 },
    { number: 4, agf: 16, score: 64, handicapPoints: 55 },
    { number: 5, agf: 15, score: 60, handicapPoints: 30 }
  ] };
  assert.equal(protection.singleFloorOf(sprint), 2);
  // Turf long races are not covered by this rule.
  assert.equal(protection.singleFloorOf({ ...longDirt, surface: 'Çim' }), 2);
});

// Pool whose protective floors do not all fit a tight budget: leg 5 is a concentrated favourite
// (model #2 is also market #2, top-two AGF >= 60%) so its floor is 2, and leg 6 is a 1900m dirt
// race whose highest-handicap horse sits at model rank 8 so its floor is 8. The floor product is
// 16, so a budget under 16 columns forces the floor to be relaxed.
function floorStressPool() {
  const races = [];
  for (let no = 1; no <= 6; no += 1) {
    let horses;
    if (no === 5) {
      horses = [
        horse(1, 'FAV', 90, 61, 0.5),
        horse(2, 'SECOND', 84, 20, 0.25),
        horse(3, 'THIRD', 70, 10, 0.12),
        horse(4, 'FOURTH', 60, 9, 0.08)
      ];
    } else if (no === 6) {
      horses = Array.from({ length: 9 }, (_, index) => ({
        ...horse(index + 1, `D${index + 1}`, 90 - index * 3, 20 - index, 0.12),
        handicapPoints: index === 7 ? 99 : 40 - index
      }));
    } else {
      horses = Array.from({ length: 8 }, (_, index) => horse(index + 1, `R${no}H${index + 1}`, 80 - index * 4, 30 - index * 3, 0.2));
    }
    races.push({ no, date: '2026-12-13', city: 'İzmir', distance: no === 6 ? 2000 : 1400, surface: 'Kum', type: 'Handikap', horses });
  }
  return races;
}

test('an expensive 1900m floor refuses the budget instead of silently dropping the cheap floor', () => {
  const openLegs = floorStressPool().map((race) => protection.buildLeg(race, selectionUnits(race.horses), { marketFirst: true }));
  const picks = protection.legsToPicks(openLegs);
  assert.equal(protection.singleFloorOf(picks[4]), 2, 'the concentrated favourite leg needs 2 picks');
  assert.equal(protection.singleFloorOf(picks[5]), 8, 'the 1900m dirt leg needs 8 picks');
  // Tabanların çarpımı 16 kolon; 12.5 TL (10 kolon) bunun altında. Eski kod tüm tabanları
  // gevşetip favorinin model-#2 korumasını da düşürüyordu; yeni sözleşme sessizce kırpmaz,
  // tam tabanı söyleyerek reddeder (arayüz "Ekonomik kurgu · yüksek risk" kurar).
  const flags = protection.chaosFlagsFor(picks).flags;
  const minimum = protection.getMinimumSafeColumns(picks, flags);
  assert.ok(minimum >= 16, `güvenli taban en az 16 kolon olmalı: ${minimum}`);
  const refused = protection.planCoupon(picks, 12.5, 1.25, 'auto', {});
  assert.equal(refused.ok, false);
  assert.match(String(refused.error), new RegExp(`en az ${(minimum * 1.25).toFixed(2)} TL \\(${minimum} kolon\\)`), refused.error);
  assert.equal(refused.minimumColumns, minimum);
  // Tam tabanda iki koruma da yaşar.
  const planned = protection.planCoupon(picks, minimum * 1.25, 1.25, 'auto', {});
  assert.equal(planned.ok, true, planned.error);
  assert.ok(planned.plan.counts[4] >= 2, 'the concentrated favourite keeps its model-#2 second pick');
  assert.ok(planned.plan.counts[5] >= 8, 'the 1900m dirt leg keeps its highest-HP protection');
  assert.equal(Number(picks[4].ranked[0].number), 1, 'the favourite stays rank 1');
});

test('the plan does not gut a leg when the budget crosses the floor threshold', () => {
  const openLegs = floorStressPool().map((race) => protection.buildLeg(race, selectionUnits(race.horses), { marketFirst: true }));
  const beforePicks = protection.legsToPicks(openLegs);
  const minimum = protection.getMinimumSafeColumns(beforePicks, protection.chaosFlagsFor(beforePicks).flags);
  const before = protection.planCoupon(beforePicks, minimum * 1.25, 1.25, 'auto', {});   // exactly the floor
  const after = protection.planCoupon(protection.legsToPicks(openLegs), (minimum + 4) * 1.25, 1.25, 'auto', {});
  assert.equal(before.ok, true, before.error);
  assert.equal(after.ok, true, after.error);
  assert.ok(before.plan.counts[4] >= 2 && after.plan.counts[4] >= 2, 'the favourite keeps its second pick on both sides of the threshold');
  const shrinks = protection.budgetScalingViolations(before.plan.counts, after.plan.counts);
  assert.deepEqual(shrinks, [], 'raising the budget across the floor threshold must not shrink any leg');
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


test('a morning-line must-include unit is promoted behind the model #1 and cannot be singled away', () => {
  const race = card()[0];
  const units = selectionUnits(race.horses).map((unit, index, list) => ({ ...unit, mustInclude: index === list.length - 1 }));
  const leg = protection.buildLeg(race, units, { marketFirst: true });
  assert.equal(leg.ranked[1].mustInclude, true);
  const picks = protection.legsToPicks([leg]);
  assert.equal(picks[0].noSingle, true);
  assert.equal(picks[0].singleEligible, false);
});

test('a maiden-claiming leg is chaos and never a single', () => {
  const races = card();
  races[0].raceType = 'Maiden Satış Koşusu';
  const openLegs = races.map((race) => protection.buildLeg(race, selectionUnits(race.horses), { marketFirst: true }));
  const picks = protection.legsToPicks(openLegs);
  assert.equal(picks[0].noSingle, true);
  assert.equal(picks[0].chaosLeg, true);
  const plan = protection.planProtected(picks, 300, 1.25, {});
  assert.equal(plan.ok, true, plan.error);
  assert.ok(plan.plan.counts[0] >= 2);
});

test('an overbet favourite cannot be reduced to one pick', () => {
  const races = card();
  const openLegs = races.map((race) => protection.buildLeg(race, selectionUnits(race.horses), { marketFirst: true }));
  openLegs[0].ranked[0].overbetRisk = { risk: 'Yüksek' };
  const picks = protection.legsToPicks(openLegs);
  assert.equal(picks[0].noSingle, true);
  assert.equal(picks[0].singleEligible, false);
});

test('a general claiming race (not only maiden-claiming) cannot be reduced to one pick', () => {
  const races = card();
  races[0].foreignClaiming = { isClaiming: true, avoidSingle: true, prize: { amount: 17010, currency: '$' } };
  const openLegs = races.map((race) => protection.buildLeg(race, selectionUnits(race.horses), { marketFirst: true }));
  const picks = protection.legsToPicks(openLegs);
  assert.equal(picks[0].noSingle, true);
  assert.equal(picks[0].singleEligible, false);
  const plan = protection.planProtected(picks, 300, 1.25, {});
  assert.equal(plan.ok, true, plan.error);
  assert.ok(plan.plan.counts[0] >= 2);
});

test('an unprepared long break (KGS >= 90) cannot be reduced to one pick even when overbetRisk is null', () => {
  const races = card();
  const openLegs = races.map((race) => protection.buildLeg(race, selectionUnits(race.horses), { marketFirst: true }));
  openLegs[0].ranked[0].overbetRisk = null;
  openLegs[0].ranked[0].preventSingle = true;
  openLegs[0].ranked[0].longBreakSignal = { type: 'long-break-risk', preventSingle: true };
  const picks = protection.legsToPicks(openLegs);
  assert.equal(picks[0].noSingle, true);
  assert.equal(picks[0].singleEligible, false);
});
