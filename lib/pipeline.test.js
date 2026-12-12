const test = require('node:test');
const assert = require('node:assert/strict');
const pipeline = require('./pipeline');
const { sameSelection } = require('./ekuri');

function unit(number, { agf, modelShare, signal = 'Sinyaller uyumlu', rating = 60, form = 60, confidence = 'Orta', score = 60, independentCoverage = 55, performanceScore = null, marketScore = null, pedigree = 55, trackFit = 55, distanceFit = 55 }) {
  return {
    number,
    name: `AT ${number}`,
    agf,
    odds: Math.round(100 / agf * 100) / 100,
    modelShare,
    confidence,
    score,
    independentCoverage,
    coverage: independentCoverage,
    signal,
    performanceScore,
    marketScore,
    couplingGroup: '',
    features: { rating, form, pedigree, trackFit, distanceFit }
  };
}

function race() {
  return { no: 1, date: '2026-12-07', city: 'İstanbul', distance: 1400, surface: 'Kum', type: 'Handikap' };
}

function fillerPick(no) {
  return { no, ranked: [{ number: no * 10 + 1, agf: 30, modelShare: 0.5 }, { number: no * 10 + 2, agf: 20, modelShare: 0.3 }], marketFavoriteIndex: 0, marketContenderIndex: 1, singleEligible: false };
}

function rankedUnits() {
  return [
    unit(1, { agf: 32, modelShare: 0.3, rating: 70, form: 70, confidence: 'Yüksek', score: 70, independentCoverage: 60 }),
    unit(2, { agf: 26, modelShare: 0.24, rating: 65, form: 65, score: 65 }),
    unit(3, { agf: 7, modelShare: 0.18, signal: 'Sürpriz adayı', rating: 82, form: 60, score: 66, independentCoverage: 60, performanceScore: 78, marketScore: 7, pedigree: 75, trackFit: 75, distanceFit: 75 }),
    unit(4, { agf: 15, modelShare: 0.12 }),
    unit(5, { agf: 12, modelShare: 0.09 }),
    unit(6, { agf: 8, modelShare: 0.07 })
  ];
}

test('the surprise-candidate index points into the union order the coupon uses', () => {
  const leg = pipeline.buildCouponLeg(race(), rankedUnits());
  assert.ok(leg.coverageCandidate, 'the fixture must produce a surprise candidate');
  assert.equal(leg.coverageCandidate.number, 3);
  assert.equal(leg.ranked[leg.coverageCandidateIndex].number, 3);
  assert.equal(leg.coverageCandidateIndex, leg.ranked.findIndex((entry) => sameSelection(entry, leg.coverageCandidate)));
});

test('the union order keeps the market favourite and contender protected', () => {
  const leg = pipeline.buildCouponLeg(race(), rankedUnits());
  assert.equal(leg.ranked[0].number, 1);
  assert.equal(leg.ranked[1].number, 2);
  assert.equal(leg.marketFavoriteIndex, 0);
  assert.equal(leg.marketContenderIndex, 1);
  assert.deepEqual(leg.marketContenderIndices, [1]);
});

test('a market contender blocks a one-horse leg even when the favourite is strong', () => {
  const [pick] = pipeline.legsToPicks([pipeline.buildCouponLeg(race(), rankedUnits())]);
  assert.equal(pick.singleEligible, false);
});

test('legsToPicks carries the union-based candidate index', () => {
  const leg = pipeline.buildCouponLeg(race(), rankedUnits());
  const [pick] = pipeline.legsToPicks([leg]);
  assert.equal(pick.coverageCandidateIndex, leg.coverageCandidateIndex);
  assert.equal(pick.ranked[pick.coverageCandidateIndex].number, 3);
  assert.equal(pick.singleEligible, false);
});

test('the coupon pipeline tolerates missing units instead of throwing', () => {
  const leg = pipeline.buildCouponLeg(race(), null);
  assert.deepEqual(leg.ranked, []);
  assert.deepEqual(pipeline.legsToPicks(null), []);
  assert.deepEqual(pipeline.legsToPicks([leg]).map((pick) => pick.ranked), [[]]);
});

test('the break mode selects the one-break plan and verifies it', () => {
  const picks = [
    { no: 1, ranked: [{ number: 1, agf: 60, modelShare: 0.4 }, { number: 2, agf: 20, modelShare: 0.2 }, { number: 3, agf: 10, modelShare: 0.1 }], marketFavoriteIndex: 0, marketContenderIndex: 1, singleEligible: false },
    { no: 2, ranked: [{ number: 11, agf: 15, modelShare: 0.12 }, { number: 12, agf: 14, modelShare: 0.11 }, { number: 13, agf: 13, modelShare: 0.1 }, { number: 14, agf: 12, modelShare: 0.09 }], marketFavoriteIndex: 0, marketContenderIndex: 1, singleEligible: false },
    fillerPick(3), fillerPick(4), fillerPick(5), fillerPick(6)
  ];
  const planned = pipeline.planCoupon(picks, 5, 1, 'auto', { breakMode: true });
  assert.equal(planned.ok, true);
  assert.equal(planned.selectedMode, 'break');
  assert.equal(planned.plan.breakMode, true);
  assert.ok(planned.plan.columns <= 5);
  assert.equal(planned.plan.counts[0], 1);
  assert.equal(planned.verification.ok, true);
});

test('break mode moves the market favourite to the front before planning', () => {
  const picks = [
    { no: 1, ranked: [{ number: 2, agf: 20, modelShare: 0.2 }, { number: 1, agf: 60, modelShare: 0.4 }, { number: 3, agf: 10, modelShare: 0.1 }], marketFavoriteIndex: 1, marketContenderIndex: 0, singleEligible: false },
    { no: 2, ranked: [{ number: 11, agf: 15, modelShare: 0.12 }, { number: 12, agf: 14, modelShare: 0.11 }, { number: 13, agf: 13, modelShare: 0.1 }, { number: 14, agf: 12, modelShare: 0.09 }], marketFavoriteIndex: 0, marketContenderIndex: 1, singleEligible: false },
    fillerPick(3), fillerPick(4), fillerPick(5), fillerPick(6)
  ];
  const planned = pipeline.planCoupon(picks, 5, 1, 'auto', { breakMode: true });
  assert.equal(planned.ok, true);
  assert.equal(picks[0].ranked[0].number, 1);
  assert.equal(picks[0].marketFavoriteIndex, 0);
  assert.equal(planned.verification.ok, true);
});
