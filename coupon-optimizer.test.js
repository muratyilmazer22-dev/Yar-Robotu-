const test = require('node:test');
const assert = require('node:assert/strict');
const { scoreShape, getTrapAwareCounts, marketCoverage, applyFormWildcard, applySurpriseWildcard, buildMarketModelUnion, requiredBudgetForPicks, coverageCost, classifyRaceDifficulty, getAllocationPriority, prioritizeCoverageCandidate, findLongshotSingles, SURPRISE_COVERAGE_UTILITY_BONUS, buildAnalysisOnlyPool, getPoolStarts, getPoolPlan, getPoolOverlaps, analyzeSharedLegs, isValidatedSingle, singleConfidenceScore, rankSingleCandidates, recommendedUnitPrice, isRecommendedUnitPrice, verifyCouponPlan, getMinimumSafeColumns, getBreakPlan, getFlexibleCouponPlan, getSixHunterPlan, optimizeCouponCounts, describeLegSelection, selectCouponMode } = require('./lib/coupon-optimizer');
const { selectionUnits } = require('./lib/ekuri');

function leg(shares, independentCoverage, singleEligible = true) {
  return {
    singleEligible,
    ranked: shares.map((modelShare, index) => ({
      modelShare,
      independentCoverage: index === 0 ? independentCoverage : 100
    }))
  };
}

test('longshot single detector flags a one-horse pick outside the top four market ranks', () => {
  const picks = [
    { no: 1, count: 1, ranked: [{ number: 7, name: 'UZUN AT', marketRank: 7 }] },
    { no: 2, count: 1, ranked: [{ number: 3, name: 'FAVORI', marketRank: 1 }] },
    { no: 3, count: 2, ranked: [{ number: 5, name: 'IKI SECIM', marketRank: 8 }] },
    { no: 4, count: 1, ranked: [{ number: 9, name: 'EKURI', members: [{ marketRank: 2 }, { marketRank: 6 }] }] }
  ];

  assert.deepEqual(findLongshotSingles(picks), [
    { no: 1, number: 7, name: 'UZUN AT', marketRank: 7 }
  ]);
});

test('always keeps the highest-strength eküri group in the first coupon slot', () => {
  const grouped = selectionUnits([
    { number: 1, name: 'X', couplingGroup: 'A', modelShare: 0.22, score: 70 },
    { number: 2, name: 'C', couplingGroup: 'A', modelShare: 0.18, score: 65 },
    { number: 3, name: 'B', modelShare: 0.34, score: 80 },
    { number: 4, name: 'Z', modelShare: 0.26, score: 76 }
  ]);
  const couponOrder = prioritizeCoverageCandidate(grouped).ranked;
  const constrainedCoupon = optimizeCouponCounts([{ ranked: couponOrder, singleEligible: true }], 1);

  assert.equal(grouped.length, 3);
  assert.equal(couponOrder[0].isCoupled, true);
  assert.equal(couponOrder[0].strongestEkuriSelection, true);
  assert.equal(constrainedCoupon.counts[0], 1);
  assert.deepEqual(couponOrder.slice(0, constrainedCoupon.counts[0])[0].members.map((horse) => horse.number), [1, 2]);
});

test('a coupled unit covers all members and the next budget slot adds the next independent horse', () => {
  const grouped = selectionUnits([
    { number: 1, name: 'EKURI GÜÇLÜ', couplingGroup: 'A', modelShare: 0.30, score: 82, independentCoverage: 60 },
    { number: 2, name: 'EKURI ORTAK', couplingGroup: 'A', modelShare: 0.20, score: 78, independentCoverage: 60 },
    { number: 3, name: 'SONRAKİ GÜÇLÜ', modelShare: 0.28, score: 72, independentCoverage: 65 },
    { number: 4, name: 'DİĞER', modelShare: 0.12, score: 60, independentCoverage: 55 }
  ]);
  const oneSlot = getFlexibleCouponPlan([{ ranked: grouped, singleEligible: false }], 1, 1);
  const twoSlots = getFlexibleCouponPlan([{ ranked: grouped, singleEligible: false }], 2, 1);
  const selected = (plan) => grouped.slice(0, plan.counts[0]).flatMap((unit) => unit.members || [unit]).map((horse) => horse.number);

  assert.deepEqual(selected(oneSlot), [1, 2]);
  assert.deepEqual(selected(twoSlots), [1, 2, 3]);
  assert.equal(grouped.length, 3);
});

test('offers the last six races as the second altılı when the bulletin has no official marker', () => {
  const races = Array.from({ length: 7 }, (_, index) => ({ no: index + 1 }));

  assert.deepEqual(getPoolStarts(races), [1, 2]);
});

test('an official 6’lı Ganyan marker keeps its marked race and adds the standard first pool', () => {
  const races = Array.from({ length: 7 }, (_, index) => ({ no: index + 1 }));
  const bulletin = `1. Koşu 14:00 Şartlı 3 1400 Kum
7’li Ganyan Bu koşudan başlar
2. Koşu 14:30 Şartlı 1 1300 Kum
    6'LI GANYAN Bu koşudan başlar`;

  assert.deepEqual(getPoolStarts(races, bulletin), [1, 2]);
});

test('creates first and second six-leg pools only from both official bulletin markers', () => {
  const races = Array.from({ length: 14 }, (_, index) => ({ no: index + 1 }));
  const bulletin = `3. Koşu 14:00\n6’lı Ganyan Bu koşudan başlar\n9. Koşu 16:00\n6'lı Ganyan Bu koşudan başlar`;

  assert.deepEqual(getPoolStarts(races, bulletin), [3, 9]);
});

test('creates first and second pools at the official 2nd and 4th race markers', () => {
  const races = Array.from({ length: 9 }, (_, index) => ({ no: index + 1 }));
  const bulletin = `2. Koşu 15:30\n6'LI GANYAN Bu koşudan başlar\n4. Koşu 16:30\n6'LI GANYAN Bu koşudan başlar`;

  assert.deepEqual(getPoolStarts(races, bulletin), [2, 4]);
});

test('reads Altılı markers and explicit start numbers from a preamble', () => {
  const races = Array.from({ length: 8 }, (_, index) => ({ no: index + 1 }));
  const bulletin = `Birinci Altılı 1. koşudan başlar\nİkinci Altılı 3. koşudan başlar\n1. Koşu 14:00`;

  assert.deepEqual(getPoolStarts(races, bulletin), [1, 3]);
});

test('does not guess a start for an ambiguous preamble marker without a race header or explicit number', () => {
  const races = Array.from({ length: 8 }, (_, index) => ({ no: index + 1 }));
  const bulletin = `6'lı Ganyan bu koşudan başlar\n1. Koşu 14:00`;

  assert.deepEqual(getPoolStarts(races, bulletin), []);
});

test('uses an explicit start number and adds the standard first pool', () => {
  const races = Array.from({ length: 8 }, (_, index) => ({ no: index + 1 }));
  const bulletin = `6'lı Ganyan 3. koşudan başlar\n1. Koşu 14:00`;

  assert.deepEqual(getPoolStarts(races, bulletin), [1, 3]);
});

test('labels a lone later pool as the second altılı', () => {
  const secondHalf = Array.from({ length: 6 }, (_, index) => ({ no: index + 7 }));

  assert.deepEqual(getPoolPlan(secondHalf, ''), [{ start: 7, ordinal: 2 }]);
  assert.deepEqual(getPoolPlan(secondHalf, '1. Koşu 14:00\n6’lı Ganyan 1. koşudan başlar\n7. Koşu 17:00\n6’lı Ganyan 7. koşudan başlar'), [{ start: 7, ordinal: 2 }]);
});

test('keeps real ordinals on full cards', () => {
  const twelve = Array.from({ length: 12 }, (_, index) => ({ no: index + 1 }));
  const fourteen = Array.from({ length: 14 }, (_, index) => ({ no: index + 1 }));
  const eight = Array.from({ length: 8 }, (_, index) => ({ no: index + 1 }));

  assert.deepEqual(getPoolPlan(twelve, '1. Koşu 14:00\n6’lı Ganyan Bu koşudan başlar'), [{ start: 1, ordinal: 1 }, { start: 7, ordinal: 2 }]);
  assert.deepEqual(getPoolPlan(fourteen, '3. Koşu 14:00\n6’lı Ganyan Bu koşudan başlar\n9. Koşu 16:00\n6’lı Ganyan Bu koşudan başlar'), [{ start: 3, ordinal: 1 }, { start: 9, ordinal: 2 }]);
  assert.deepEqual(getPoolPlan(eight, '3. Koşu 14:00\n6’lı Ganyan Bu koşudan başlar'), [{ start: 1, ordinal: 1 }, { start: 3, ordinal: 2 }]);
});

test('an 8-race card with markers at race 1 and race 3 keeps the second altılı at race 3', () => {
  // The 09.12.2026 Karma card: "1. 6'LI GANYAN" under race 1 and "2. 6'LI GANYAN" under race 3.
  // The second pool must start at race 3 (3–8), never be shifted back to race 2.
  const eight = Array.from({ length: 8 }, (_, index) => ({ no: index + 1 }));
  const bulletin = [
    '1. Koşu 14:30', "1. 6'LI GANYAN Bu koşudan başlar", '1. ÇİFTE Bu koşudan başlar',
    '2. Koşu 15:00', "7'Lİ GANYAN Bu koşudan başlar",
    '3. Koşu 15:30', "2. 6'LI GANYAN Bu koşudan başlar", '3. ÇİFTE Bu koşudan başlar',
    '4. Koşu 16:00', '5. Koşu 16:30', '6. Koşu 17:00', '7. Koşu 17:30', '8. Koşu 18:00'
  ].join('\n');
  assert.deepEqual(getPoolPlan(eight, bulletin), [{ start: 1, ordinal: 1 }, { start: 3, ordinal: 2 }]);
});

test('the race-time navigation summary of a page copy does not invent a first pool', () => {
  // 11.12.2026 Bursa page copy: the card has a single 6'lı pool starting at race 2, and the page
  // prints "1. Koşu 14.00 2. Koşu 14.30 … 7. Koşu 17.00 Tüm Koşular" above the card. That one-line
  // list starts like a race header, so it used to count as a race block with no betting menu of
  // its own: the menu test failed, a 1–6 pool that does not exist was added, and the real 2–7 pool
  // was labelled "İkinci altılı".
  const races = Array.from({ length: 7 }, (_, index) => ({ no: index + 1 }));
  const menu = ['GANYAN', 'İKİLİ', 'SIRALI İKİLİ', 'PLASE', 'SABİT GANYAN'];
  const blocks = races.map((race) => [
    `${race.no}. Koşu ${13 + race.no}:00 Handikap 15 1400 Kum`,
    ...menu,
    ...(race.no === 2 ? ["6'LI GANYAN Bu koşudan başlar"] : [])
  ].join('\n'));
  const summary = '1. Koşu 14.00 2. Koşu 14.30 3. Koşu 15.00 4. Koşu 15.30 5. Koşu 16.00 6. Koşu 16.30 7. Koşu 17.00 Tüm Koşular';

  assert.deepEqual(getPoolPlan(races, [summary, ...blocks].join('\n')), [{ start: 2, ordinal: 1 }]);
  assert.deepEqual(getPoolPlan(races, blocks.join('\n')), [{ start: 2, ordinal: 1 }]);
});

test('a lone marker at race 1 with complete per-race menus is the card’s only pool', () => {
  // Tam bahis menüsü basan bir bültende işaretler eksiksizdir: 1. koşudaki tek 6'lı işareti
  // kartın tek havuzudur. İkinci bir havuz varsa işareti kendi koşusunun altında basılır.
  const races = Array.from({ length: 7 }, (_, index) => ({ no: index + 1 }));
  const menu = ['GANYAN', 'İKİLİ', 'SIRALI İKİLİ', 'PLASE', 'SABİT GANYAN'];
  const blocks = races.map((race) => [
    `${race.no}. Koşu ${13 + race.no}:00 Handikap 15 1400 Kum`,
    ...menu,
    ...(race.no === 1 ? ["6'LI GANYAN Bu koşudan başlar"] : [])
  ].join('\n'));

  assert.deepEqual(getPoolPlan(races, blocks.join('\n')), [{ start: 1, ordinal: 1 }]);
  assert.deepEqual(getPoolStarts(races, "1. Koşu 14:00\n6'LI GANYAN Bu koşudan başlar"), [1, 2]);
});

test('a partial paste without per-race menus still gets the complementary pool', () => {
  // The summary line must be ignored without swallowing the partial-paste rule: with no betting
  // menu under the races the missing marker is still filled in.
  const races = Array.from({ length: 7 }, (_, index) => ({ no: index + 1 }));
  const bulletin = [
    '1. Koşu 14.00 2. Koşu 14.30 3. Koşu 15.00 Tüm Koşular',
    '2. Koşu 14:30',
    "6'LI GANYAN Bu koşudan başlar"
  ].join('\n');

  assert.deepEqual(getPoolStarts(races, bulletin), [1, 2]);
});

test('the navigation summary does not shift a two-pool card', () => {
  const races = Array.from({ length: 8 }, (_, index) => ({ no: index + 1 }));
  const summary = '1. Koşu 14.00 2. Koşu 14.30 3. Koşu 15.00 4. Koşu 15.30 5. Koşu 16.00 6. Koşu 16.30 7. Koşu 17.00 8. Koşu 17.30 Tüm Koşular';
  const bulletin = [
    summary,
    '1. Koşu 14:30', "1. 6'LI GANYAN Bu koşudan başlar", 'GANYAN', 'İKİLİ',
    '2. Koşu 15:00', 'GANYAN', 'PLASE',
    '3. Koşu 15:30', "2. 6'LI GANYAN Bu koşudan başlar", 'GANYAN', 'İKİLİ',
    '4. Koşu 16:00', 'GANYAN', 'İKİLİ', '5. Koşu 16:30', 'GANYAN', 'İKİLİ',
    '6. Koşu 17:00', 'GANYAN', 'İKİLİ', '7. Koşu 17:30', 'GANYAN', 'İKİLİ', '8. Koşu 18:00', 'GANYAN', 'İKİLİ'
  ].join('\n');

  assert.deepEqual(getPoolPlan(races, bulletin), [{ start: 1, ordinal: 1 }, { start: 3, ordinal: 2 }]);
});

test('offers the complementary standard pool when only one official marker exists', () => {
  const twelve = Array.from({ length: 12 }, (_, index) => ({ no: index + 1 }));
  const eight = Array.from({ length: 8 }, (_, index) => ({ no: index + 1 }));
  const fourteen = Array.from({ length: 14 }, (_, index) => ({ no: index + 1 }));

  assert.deepEqual(getPoolStarts(twelve, '1. Koşu 14:00\n6’lı Ganyan Bu koşudan başlar'), [1, 7]);
  assert.deepEqual(getPoolStarts(eight, '1. Koşu 14:00\n6’lı Ganyan Bu koşudan başlar'), [1, 3]);
  assert.deepEqual(getPoolStarts(fourteen, '9. Koşu 18:00\n6’lı Ganyan Bu koşudan başlar'), [1, 9]);
});

test('infers the last-six second altılı start on longer cards without markers', () => {
  const races = Array.from({ length: 8 }, (_, index) => ({ no: index + 1 }));

  assert.deepEqual(getPoolStarts(races), [1, 3]);
});

test('uses the standard 1–6 and 7–12 pools on a twelve-race card without markers', () => {
  const races = Array.from({ length: 12 }, (_, index) => ({ no: index + 1 }));

  assert.deepEqual(getPoolStarts(races), [1, 7]);
});

test('a second altılı is not offered until six races are available from its start', () => {
  const races = Array.from({ length: 6 }, (_, index) => ({ no: index + 1 }));

  assert.deepEqual(getPoolStarts(races), [1]);
});

test('a marked second altılı that runs past the last parsed race falls back to the last six races', () => {
  // 8-race bulletin, but the card's official second marker points at race 4 (a 4–9 pool).
  // Race 9 is not in the bulletin, so the 4–9 pool cannot be built; the second coupon must
  // still be produced from the last six races (3–8).
  const races = Array.from({ length: 8 }, (_, index) => ({ no: index + 1 }));
  const bulletin = `1. Koşu 14:00\n1. 6'LI GANYAN Bu koşudan başlar\n4. Koşu 16:00\n2. 6'LI GANYAN Bu koşudan başlar`;

  const plan = getPoolPlan(races, bulletin);

  assert.deepEqual(plan, [
    { start: 1, ordinal: 1 },
    { start: 3, ordinal: 2, adjustedFrom: 4 }
  ]);
  // Both pools are complete six-leg pools, so the coupon can be generated.
  assert.deepEqual(plan.map(({ start }) => races.filter((race) => race.no >= start && race.no < start + 6).length), [6, 6]);
});

test('keeps the official 4–9 second altılı when all nine races are present', () => {
  const races = Array.from({ length: 9 }, (_, index) => ({ no: index + 1 }));
  const bulletin = `1. Koşu 14:00\n1. 6'LI GANYAN Bu koşudan başlar\n4. Koşu 16:00\n2. 6'LI GANYAN Bu koşudan başlar`;

  assert.deepEqual(getPoolPlan(races, bulletin), [
    { start: 1, ordinal: 1 },
    { start: 4, ordinal: 2 }
  ]);
});

test('does not shift a complete marked pool, even when a later race is missing from a different pool', () => {
  const races = Array.from({ length: 9 }, (_, index) => ({ no: index + 1 }));
  const bulletin = `1. Koşu 14:00\n1. 6'LI GANYAN Bu koşudan başlar\n5. Koşu 16:00\n2. 6'LI GANYAN Bu koşudan başlar`;

  // The marker says 5 (a 5–10 pool) but only races 1–9 exist, so the second pool shifts to 4–9.
  assert.deepEqual(getPoolPlan(races, bulletin), [
    { start: 1, ordinal: 1 },
    { start: 4, ordinal: 2, adjustedFrom: 5 }
  ]);
});

test('a gap inside the bulletin leaves the pools incomplete instead of inventing races', () => {
  // Race 4 is missing, so no six-race window can be completed; the planner must not guess a
  // start that pretends the gap does not exist.
  const races = [1, 2, 3, 5, 6, 7, 8].map((no) => ({ no }));
  const bulletin = `1. Koşu 14:00\n1. 6'LI GANYAN Bu koşudan başlar\n4. Koşu 16:00\n2. 6'LI GANYAN Bu koşudan başlar`;

  const plan = getPoolPlan(races, bulletin);

  assert.ok(plan.every(({ start }) => races.filter((race) => race.no >= start && race.no < start + 6).length < 6));
});

test('always completes the second pool when the bulletin starts at race 1 and has a complete last-six window', () => {
  for (let size = 7; size <= 14; size += 1) {
    const races = Array.from({ length: size }, (_, index) => ({ no: index + 1 }));
    for (let secondMarker = 2; secondMarker <= size; secondMarker += 1) {
      const bulletin = `1. Koşu 14:00\n1. 6'LI GANYAN Bu koşudan başlar\n${secondMarker}. Koşu 16:00\n2. 6'LI GANYAN Bu koşudan başlar`;
      const plan = getPoolPlan(races, bulletin);
      const second = plan.find((pool) => pool.ordinal === 2);
      assert.ok(second, `size=${size} marker=${secondMarker}: second pool missing`);
      const legs = races.filter((race) => race.no >= second.start && race.no < second.start + 6).length;
      assert.equal(legs, 6, `size=${size} marker=${secondMarker}: second pool has ${legs} legs`);
    }
  }
});

test('analysis-only pool shows top three candidates only for open legs, never for live or finished races', () => {
  const races = [
    { no: 3 },
    { no: 4, inProgress: true },
    { no: 5, finished: true }
  ];
  let rankedRaceCount = 0;
  const preview = buildAnalysisOnlyPool(races, (race) => {
    rankedRaceCount += 1;
    return Array.from({ length: 5 }, (_, index) => ({ number: index + 1, name: `Horse ${index + 1}` }));
  });

  assert.deepEqual(preview.map((leg) => leg.status), ['open', 'in-progress', 'finished']);
  assert.deepEqual(preview[0].candidates.map((horse) => horse.number), [1, 2, 3]);
  assert.deepEqual(preview[1].candidates, []);
  assert.deepEqual(preview[2].candidates, []);
  assert.equal(rankedRaceCount, 1);
});

test('labels leg difficulty from model concentration and evidence coverage', () => {
  const clear = classifyRaceDifficulty([
    { modelShare: 0.72, independentCoverage: 80 },
    { modelShare: 0.15 },
    { modelShare: 0.13 }
  ]);
  const chaotic = classifyRaceDifficulty(Array.from({ length: 8 }, () => ({ modelShare: 0.125, independentCoverage: 60 })));

  assert.equal(clear.key, 'easy');
  assert.equal(chaotic.key, 'chaos');
});

test('difficulty weighting allocates extra budget to a chaotic leg first', () => {
  const easy = { ...leg([0.9, 0.1], 80), difficulty: { key: 'easy' } };
  const chaos = { ...leg([0.9, 0.1], 80), difficulty: { key: 'chaos' } };

  assert.ok(getAllocationPriority(chaos) > getAllocationPriority(easy));
  assert.deepEqual(optimizeCouponCounts([easy, chaos], 2).counts, [1, 2]);
});

test('uncertain legs receive greater coverage priority', () => {
  const strong = leg([0.9, 0.1], 100);
  const uncertain = leg([0.6, 0.4], 20);

  assert.ok(getAllocationPriority(uncertain) > getAllocationPriority(strong));
});

test('budget expansion goes to the less reliable leg before the stable leader', () => {
  const strong = leg([0.9, 0.1], 100);
  const uncertain = leg([0.6, 0.4], 20);
  const optimized = optimizeCouponCounts([strong, uncertain], 2);

  assert.deepEqual(optimized.counts, [1, 2]);
  assert.equal(optimized.columns, 2);
});

test('a supported surprise candidate is promoted to the second coupon slot without changing its model rank', () => {
  const result = prioritizeCoverageCandidate([
    { number: 1, name: 'Leader', modelShare: 0.65, signal: 'Sinyaller uyumlu' },
    { number: 2, name: 'Second', modelShare: 0.25, signal: 'Sinyaller uyumlu' },
    {
      number: 6,
      name: 'Value runner',
      modelShare: 0.1,
      signal: 'Sürpriz adayı',
      agf: 8,
      features: { rating: 80 },
      independentCoverage: 60,
      coverage: 55,
      performanceScore: 74,
      marketScore: 60
    }
  ]);

  assert.deepEqual(result.ranked.map((horse) => horse.number), [1, 6, 2]);
  assert.equal(result.ranked[1].modelRank, 3);
  assert.equal(result.ranked[1].coverageCandidate, true);
  assert.deepEqual(result.candidate, { number: 6, name: 'Value runner', modelRank: 3, edge: 14 });
  assert.equal(result.candidateIndex, 1);
});

test('a clear two-signal market favorite leads coupon coverage even below the model leader', () => {
  const result = prioritizeCoverageCandidate([
    { number: 3, name: 'Model leader', modelShare: 0.55, signal: 'Sinyaller uyumlu', marketRank: 2, agf: 20, odds: 3.4 },
    { number: 1, name: 'Market favorite', modelShare: 0.3, signal: 'Sinyaller uyumlu', marketRank: 1, agf: 37, odds: 1.95, marketScore: 88, performanceScore: 80, independentCoverage: 75, coverage: 72, marketAgreement: 90 },
    { number: 6, name: 'Value runner', modelShare: 0.15, signal: 'Sürpriz adayı', agf: 8, features: { rating: 80 }, independentCoverage: 60, coverage: 55, performanceScore: 74, marketScore: 60 }
  ]);

  assert.deepEqual(result.ranked.map((horse) => horse.number), [1, 3, 6]);
  assert.equal(result.ranked[0].modelRank, 2);
  assert.deepEqual(result.marketFavorite, { number: 1, name: 'Market favorite', modelRank: 2, marketRank: 1, agf: 37, odds: 1.95 });
  assert.equal(result.marketFavoriteIndex, 0);
  assert.equal(result.candidateIndex, 2);
});

test('protects a low-AGF short-odds favorite as a coupon anchor', () => {
  const result = prioritizeCoverageCandidate([
    { number: 1, name: 'Model leader', modelShare: 0.40, marketRank: 2, agf: 9, odds: 4.8, coverage: 65, independentCoverage: 60, performanceScore: 72, marketScore: 62, marketAgreement: 55 },
    { number: 9, name: 'Second choice', modelShare: 0.25, marketRank: 3, agf: 4, odds: 4.0, coverage: 60, independentCoverage: 55, performanceScore: 65, marketScore: 60, marketAgreement: 55 },
    { number: 11, name: 'Third choice', modelShare: 0.20, marketRank: 4, agf: 6, odds: 5.5, coverage: 50, independentCoverage: 45, performanceScore: 58, marketScore: 52, marketAgreement: 50 },
    { number: 10, name: 'Cracker Essgee', modelShare: 0.15, marketRank: 1, agf: 4, odds: 2.75, coverage: 35, independentCoverage: 32, performanceScore: 50, marketScore: 75, marketAgreement: 45 }
  ]);

  assert.equal(result.marketFavorite.number, 10);
  assert.equal(result.ranked[0].number, 10);
});

test('does not promote a high-AGF favorite without strong independent model evidence', () => {
  const result = prioritizeCoverageCandidate([
    { number: 3, name: 'Model leader', modelShare: 0.55, marketRank: 2, agf: 20, odds: 3.4 },
    { number: 1, name: 'Unsupported favorite', modelShare: 0.3, marketRank: 1, agf: 37, odds: 1.95, marketScore: 95, performanceScore: 51, independentCoverage: 72, coverage: 70, marketAgreement: 90 },
    { number: 6, name: 'Third runner', modelShare: 0.15 }
  ]);

  assert.deepEqual(result.ranked.map((horse) => horse.number), [3, 1, 6]);
  assert.equal(result.marketFavorite, null);
  assert.equal(result.marketFavoriteIndex, -1);
});

test('market coverage shows how much AGF mass a leg actually covers', () => {
  const ranked = [
    { agf: 26 }, { agf: 23 }, { agf: 16 }, { agf: 13 }, { agf: 7 }, { agf: 6 },
    { agf: 4 }, { agf: 2 }, { agf: 1 }, { agf: 1 }, { agf: 1 }, { agf: 0 }
  ];
  assert.equal(marketCoverage(ranked, 2), 49);
  assert.equal(marketCoverage(ranked, 4), 78);
  assert.equal(marketCoverage([], 2), null);
});

test('computes the minimum budget for extra picks on one leg', () => {
  const plan = { counts: [2, 2, 2, 2, 2, 2], columns: 64 };
  assert.deepEqual(requiredBudgetForPicks(plan, 0, 4, 1.25), { columns: 128, total: 160 });
  assert.equal(requiredBudgetForPicks(plan, 0, 2, 1.25), null);
  assert.equal(requiredBudgetForPicks(plan, 0, 4, 0), null);
  assert.equal(requiredBudgetForPicks(null, 0, 4, 1.25), null);
});

test('coverageCost reports the columns needed to raise every leg to a target', () => {
  const plan = { counts: [2, 5, 3, 2, 1, 2], columns: 120 };
  assert.deepEqual(coverageCost(plan, 4, 1.25), { target: 4, columns: 5120, total: 6400 });
  assert.deepEqual(coverageCost(plan, 6, 1.25), { target: 6, columns: 46656, total: 58320 });
  assert.equal(coverageCost(plan, 0, 1.25), null);
});

test('form wildcard adds the best signal-compatible form horse when the budget allows', () => {
  const picks = [1, 2, 3, 4, 5, 6].map((no) => ({
    no,
    ranked: [
      { number: 1, name: 'FAV', signal: 'Favori riski', features: { form: 55, bestTimeFit: 10 }, modelShare: 0.4 },
      { number: 2, name: 'SECOND', signal: 'Sinyaller uyumlu', features: { form: 58, bestTimeFit: 20 }, modelShare: 0.3 },
      { number: 7, name: 'ROSSIMAN', signal: 'Sinyaller uyumlu', features: { form: 42, bestTimeFit: 99 }, modelShare: 0.2 }
    ]
  }));
  const plan = { counts: [2, 2, 2, 2, 2, 2], columns: 64, total: 80, marketCoverageByLeg: [49, 50, 50, 50, 50, 50], budgetCoverageLimited: false, referenceBudget: 130 };
  const wildcard = applyFormWildcard(picks, plan, 130, 1.25, true);
  assert.equal(wildcard.counts[0], 3);
  assert.equal(wildcard.columns, 96);
  assert.equal(wildcard.total, 120);
  assert.equal(wildcard.wildcardApplied, true);
  assert.equal(wildcard.wildcardByLeg[0].number, 7);
  assert.equal(picks[0].count, 3);
});

test('form wildcard does not exceed the budget', () => {
  const picks = [1, 2, 3, 4, 5, 6].map((no) => ({
    no,
    ranked: [
      { number: 1, name: 'FAV', signal: 'Favori riski', features: { form: 55, bestTimeFit: 10 }, modelShare: 0.4 },
      { number: 2, name: 'SECOND', signal: 'Sinyaller uyumlu', features: { form: 58, bestTimeFit: 20 }, modelShare: 0.3 },
      { number: 7, name: 'ROSSIMAN', signal: 'Sinyaller uyumlu', features: { form: 42, bestTimeFit: 99 }, modelShare: 0.2 }
    ]
  }));
  const plan = { counts: [2, 2, 2, 2, 2, 2], columns: 64, total: 80, marketCoverageByLeg: [49, 50, 50, 50, 50, 50], budgetCoverageLimited: false, referenceBudget: 80 };
  const tight = applyFormWildcard(picks, plan, 80, 1.25, true);
  assert.equal(tight.columns, 64);
  assert.equal(tight.wildcardApplied, false);
});

test('surprise wildcard adds the top surprise candidates when the budget allows', () => {
  const picks = [{
    no: 1,
    ranked: [
      { number: 1, name: 'FAV', signal: 'Favori riski', score: 60, features: { form: 55 }, modelShare: 0.4 },
      { number: 2, name: 'SECOND', signal: 'Sinyaller uyumlu', score: 58, features: { form: 58 }, modelShare: 0.3 },
      { number: 3, name: 'SURP1', signal: 'Sürpriz adayı', score: 57, features: { form: 50 }, modelShare: 0.2 },
      { number: 4, name: 'SURP2', signal: 'Sürpriz adayı', score: 55, features: { form: 45 }, modelShare: 0.1 }
    ]
  }];
  const plan = { counts: [2], columns: 2, total: 2.5, marketCoverageByLeg: [50], budgetCoverageLimited: false, referenceBudget: 500 };
  const wildcard = applySurpriseWildcard(picks, plan, 500, 1.25, { count: 2 });
  assert.equal(wildcard.counts[0], 4);
  assert.equal(wildcard.columns, 4);
  assert.equal(wildcard.total, 5);
  assert.equal(wildcard.surpriseApplied, true);
  assert.deepEqual(wildcard.surpriseByLeg.map((entry) => entry.number), [3, 4]);
  assert.equal(picks[0].count, 4);
});

test('surprise wildcard does not exceed the budget', () => {
  const picks = [1, 2, 3, 4, 5, 6].map((no) => ({
    no,
    ranked: [
      { number: 1, name: 'FAV', signal: 'Favori riski', score: 60, features: { form: 55 }, modelShare: 0.4 },
      { number: 2, name: 'SECOND', signal: 'Sinyaller uyumlu', score: 58, features: { form: 58 }, modelShare: 0.3 },
      { number: 3, name: 'SURP1', signal: 'Sürpriz adayı', score: 57, features: { form: 50 }, modelShare: 0.2 }
    ]
  }));
  const plan = { counts: [2, 2, 2, 2, 2, 2], columns: 64, total: 80, marketCoverageByLeg: [50, 50, 50, 50, 50, 50], budgetCoverageLimited: false, referenceBudget: 80 };
  const tight = applySurpriseWildcard(picks, plan, 80, 1.25, { count: 2 });
  assert.equal(tight.columns, 64);
  assert.equal(tight.surpriseApplied, false);
  assert.deepEqual(tight.counts, [2, 2, 2, 2, 2, 2]);
});


test('market-model union orders market top2 first, then model top2', () => {
  const union = buildMarketModelUnion([
    { number: 1, name: 'MODEL1', agf: 20, odds: 5 },
    { number: 2, name: 'MODEL2', agf: 18, odds: 6 },
    { number: 3, name: 'MARKET1', agf: 30, odds: 2 },
    { number: 4, name: 'MARKET2', agf: 25, odds: 3 }
  ]);
  assert.deepEqual(union.ranked.map((unit) => unit.number), [3, 4, 1, 2]);
  assert.equal(union.marketFavorite.number, 3);
  assert.equal(union.marketContender.number, 4);
  assert.equal(union.marketFavoriteIndex, 0);
  assert.equal(union.marketContenderIndex, 1);
  assert.deepEqual(union.marketContenderIndices, [1]);
  assert.equal(union.ranked[0].marketFavorite, true);
  assert.equal(union.ranked[1].marketContender, true);
});

test('a wide AGF market is not classified as an easy leg', () => {
  const ranked = [
    { modelShare: 0.38, agf: 26, independentCoverage: 70, score: 100 },
    { modelShare: 0.20, agf: 23, independentCoverage: 70, score: 70 },
    { modelShare: 0.15, agf: 16, independentCoverage: 70, score: 65 },
    { modelShare: 0.12, agf: 13, independentCoverage: 70, score: 60 },
    { modelShare: 0.08, agf: 7, independentCoverage: 70, score: 55 },
    { modelShare: 0.07, agf: 6, independentCoverage: 70, score: 50 },
    { modelShare: 0, agf: 4, independentCoverage: 70, score: 45 },
    { modelShare: 0, agf: 2, independentCoverage: 70, score: 40 },
    { modelShare: 0, agf: 1, independentCoverage: 70, score: 35 },
    { modelShare: 0, agf: 1, independentCoverage: 70, score: 30 },
    { modelShare: 0, agf: 1, independentCoverage: 70, score: 25 },
    { modelShare: 0, agf: 0, independentCoverage: 70, score: 20 }
  ];
  const difficulty = classifyRaceDifficulty(ranked);
  assert.notEqual(difficulty.key, 'easy');
  assert.ok(difficulty.marketTopThreeShare < 0.7);
});

test('allocation priority favours the leg with lower AGF coverage', () => {
  const wide = { ranked: [{ modelShare: 0.30, independentCoverage: 70, agf: 26 }, { modelShare: 0.20, independentCoverage: 70, agf: 23 }, { modelShare: 0.15, agf: 16 }, { modelShare: 0.12, agf: 13 }] };
  const narrow = { ranked: [{ modelShare: 0.30, independentCoverage: 70, agf: 45 }, { modelShare: 0.20, independentCoverage: 70, agf: 35 }, { modelShare: 0.15, agf: 10 }, { modelShare: 0.12, agf: 5 }] };
  assert.ok(getAllocationPriority(wide) > getAllocationPriority(narrow));
});

test('describes the AGF coverage gap on a wide leg', () => {
  const ranked = [
    { number: 4, name: 'ÇOLAK ARİF', score: 80, agf: 26, odds: 2.25, independentCoverage: 70 },
    { number: 2, name: 'DİSU BEY', score: 75, agf: 23, odds: 3.85, independentCoverage: 70 },
    { number: 10, name: 'KIZNEŞESİ', score: 70, agf: 16, odds: 5.60, independentCoverage: 70 },
    { number: 7, name: 'ROSSİMAN', score: 65, agf: 13, odds: 5.40, independentCoverage: 70 },
    { number: 1, name: 'SERTESEN', score: 60, agf: 7, odds: 7.65, independentCoverage: 70 },
    { number: 8, name: 'İCLAL HANIM', score: 55, agf: 6, odds: 12.50, independentCoverage: 70 },
    { number: 3, name: 'CABALLO', score: 50, agf: 4, odds: 15.45, independentCoverage: 70 },
    { number: 11, name: 'OĞUZKANI', score: 45, agf: 2, odds: 38.30, independentCoverage: 70 },
    { number: 9, name: 'FIRTINA BİÇEN', score: 40, agf: 1, odds: 56.05, independentCoverage: 70 },
    { number: 6, name: 'MERCAN KONAK', score: 35, agf: 1, odds: 59.20, independentCoverage: 70 },
    { number: 12, name: 'UZUN SUDE', score: 30, agf: 1, odds: 65.00, independentCoverage: 70 },
    { number: 5, name: 'GÖLGESER', score: 25, agf: 0, odds: 68.20, independentCoverage: 70 }
  ];
  const text = describeLegSelection({ ranked, count: 2, singleEligible: false, marketFloorApplied: true });
  assert.match(text, /AGF kapsamı: seçilen 2 at piyasa kütlesinin %49/);
  assert.match(text, /4 at %78/);
});

test('keeps an already-leading market favorite and uses the next coupon slot normally', () => {
  const result = prioritizeCoverageCandidate([
    { number: 1, name: 'Market leader', modelShare: 0.65, signal: 'Sinyaller uyumlu', marketRank: 1, agf: 37, odds: 1.95, marketScore: 90, performanceScore: 82, independentCoverage: 78, coverage: 74, marketAgreement: 92 },
    { number: 2, name: 'Second choice', modelShare: 0.35, signal: 'Sinyaller uyumlu', marketRank: 2, agf: 18, odds: 3.5 }
  ]);

  assert.deepEqual(result.ranked.map((horse) => horse.number), [1, 2]);
  assert.equal(result.ranked[0].marketFavorite, true);
  assert.equal(result.marketFavoriteIndex, 0);
  assert.equal(result.marketFavorite.modelRank, 1);
});

test('keeps the strongest second market contender in the first two coupon slots', () => {
  const result = prioritizeCoverageCandidate([
    { number: 5, name: 'Favorite', modelShare: 0.45, marketRank: 1, agf: 42, odds: 3.35, coverage: 70, independentCoverage: 60, score: 82 },
    { number: 1, name: 'Model second', modelShare: 0.25, marketRank: 4, agf: 5, odds: 12, coverage: 60, independentCoverage: 50, score: 70 },
    { number: 2, name: 'Longshot', modelShare: 0.2, marketRank: 3, agf: 6, odds: 10.15, coverage: 60, independentCoverage: 50, score: 65 },
    { number: 4, name: 'Market second', modelShare: 0.1, marketRank: 2, agf: 7, odds: 6.75, coverage: 60, independentCoverage: 50, score: 60 }
  ]);

  assert.deepEqual(result.ranked.slice(0, 2).map((unit) => unit.number), [5, 4]);
  assert.equal(result.marketContender.number, 4);
  assert.equal(result.marketContenderIndex, 1);
  assert.equal(result.ranked[1].marketContender, true);
  assert.match(describeLegSelection({ ranked: result.ranked, count: 2, marketContender: result.marketContender, marketContenderIndex: result.marketContenderIndex }), /Piyasa koruması/);

  const plan = getFlexibleCouponPlan([{ ranked: result.ranked, singleEligible: true }], 2, 1);
  assert.equal(plan.counts[0], 2);
});

test('keeps a coupled market leader first and adds the independent market contender second', () => {
  const units = selectionUnits([
    { number: 5, name: 'Coupled leader', couplingGroup: 'A', modelShare: 0.4, marketRank: 1, agf: 42, odds: 3.35, coverage: 70, independentCoverage: 60, score: 80 },
    { number: 8, name: 'Coupled partner', couplingGroup: 'A', modelShare: 0.1, marketRank: 2, agf: 7, odds: 3.35, coverage: 70, independentCoverage: 60, score: 70 },
    { number: 2, name: 'Model second', modelShare: 0.2, marketRank: 4, agf: 21, odds: 10.75, coverage: 60, independentCoverage: 50, score: 75 },
    { number: 4, name: 'Independent contender', modelShare: 0.12, marketRank: 2, agf: 7, odds: 6.75, coverage: 60, independentCoverage: 50, score: 60 }
  ]);
  const result = prioritizeCoverageCandidate(units);

  assert.deepEqual(result.ranked[0].members.map((horse) => horse.number), [5, 8]);
  assert.equal(result.ranked[1].number, 4);
  assert.equal(result.marketContender.number, 4);
});

test('keeps the market leader in the first two slots when a contender and value runner are promoted', () => {
  const units = selectionUnits([
    { number: 3, name: 'Coupled leader', couplingGroup: 'A', modelShare: 0.11, marketRank: 2, agf: 19, odds: 3.85, performanceScore: 69, independentCoverage: 50, coverage: 50, marketAgreement: 92, marketScore: 46, score: 60 },
    { number: 8, name: 'Coupled partner', couplingGroup: 'A', modelShare: 0.07, marketRank: 4, agf: 3, odds: 3.85, performanceScore: 58, independentCoverage: 50, coverage: 50, marketAgreement: 66, marketScore: 19, score: 50 },
    { number: 12, name: 'Market leader', modelShare: 0.15, marketRank: 1, agf: 39, odds: 1.6, performanceScore: 59, independentCoverage: 50, coverage: 50, marketAgreement: 100, marketScore: 100, score: 65 },
    { number: 10, name: 'Contender', modelShare: 0.085, marketRank: 3, agf: 9, odds: 11.4, performanceScore: 71, independentCoverage: 50, coverage: 50, marketAgreement: 91, marketScore: 20, score: 56 },
    { number: 7, name: 'Value runner', modelShare: 0.065, marketRank: 12, agf: 1, odds: 34.6, signal: 'Sürpriz adayı', features: { rating: 80 }, performanceScore: 64, independentCoverage: 50, coverage: 50, marketAgreement: 98, marketScore: 3, score: 49 }
  ]);
  const result = prioritizeCoverageCandidate(units);

  // Sıra artık gösterilen PUAN'a göre kurulur (market lideri 65 > eküri birimi 56,1), bu yüzden
  // testin amacı sabit sıra değil, "piyasa lideri ilk iki sırda kalır" olarak korunur.
  assert.ok(result.ranked.slice(0, 2).some((unit) => unit.number === 12), 'piyasa lideri ilk iki sırda kalmalı');
  assert.ok(result.ranked.findIndex((unit) => unit.number === 3) < result.ranked.findIndex((unit) => unit.number === 7));
  assert.ok(result.ranked.findIndex((unit) => unit.number === 10) <= 1, 'piyasa adayı ilk iki sırda');
  assert.ok(result.ranked.findIndex((unit) => unit.number === 7) >= 2, 'sürpriz adayı ilk iki sıraya girmemeli');
});

test('does not replace an already-covered market contender with a stronger outsider', () => {
  const result = prioritizeCoverageCandidate([
    { number: 1, name: 'Favorite', modelShare: 0.42, marketRank: 1, agf: 48, odds: 1.85, coverage: 70, independentCoverage: 60, score: 77 },
    { number: 4, name: 'Covered contender', modelShare: 0.12, marketRank: 3, agf: 12, odds: 6.5, coverage: 60, independentCoverage: 50, score: 59 },
    { number: 8, name: 'Strong outsider', modelShare: 0.18, marketRank: 2, agf: 20, odds: 2.55, coverage: 60, independentCoverage: 50, score: 66 }
  ]);

  assert.deepEqual(result.ranked.slice(0, 2).map((unit) => unit.number), [1, 4]);
  assert.equal(result.marketContender.number, 4);
});

test('prefers a stronger second market contender over a weaker third contender', () => {
  const result = prioritizeCoverageCandidate([
    { number: 6, name: 'Favorite', modelShare: 0.4, marketRank: 1, agf: 32, odds: 4.65, coverage: 70, independentCoverage: 60, score: 78 },
    { number: 3, name: 'Weak market third', modelShare: 0.2, marketRank: 3, agf: 4, odds: 6.75, coverage: 60, independentCoverage: 50, score: 62 },
    { number: 2, name: 'Strong market second', modelShare: 0.15, marketRank: 2, agf: 19, odds: 4.35, coverage: 60, independentCoverage: 50, score: 58 }
  ]);

  assert.equal(result.marketContender.number, 2);
  assert.equal(result.ranked[1].number, 2);
});

test('promotes a low-model AGF/odds contender and refuses to banko that leg', () => {
  const result = prioritizeCoverageCandidate([
    { number: 1, name: 'Favorite', modelShare: 0.5, marketRank: 1, agf: 40, odds: 2, score: 80, independentCoverage: 70 },
    { number: 2, name: 'Model second', modelShare: 0.3, marketRank: 4, agf: 20, odds: 9, score: 70, independentCoverage: 60 },
    { number: 3, name: 'Model third', modelShare: 0.15, marketRank: 3, agf: 15, odds: 6, score: 55, independentCoverage: 55 },
    { number: 4, name: 'Low model, strong market', modelShare: 0.05, marketRank: 2, agf: 10, odds: 5, score: 40, independentCoverage: 50 }
  ]);

  assert.equal(result.marketContender.number, 4);
  assert.equal(result.ranked[1].number, 4);
  assert.equal(result.ranked[1].marketContender, true);
  assert.equal(isValidatedSingle(result.ranked), false);
});

test('does not reserve a third pick on one leg while another leg has an uncovered contender', () => {
  const first = leg([0.55, 0.25, 0.15, 0.05], 100);
  const second = leg([0.5, 0.3, 0.2], 100);
  first.marketContenderIndex = 1;
  second.marketContenderIndex = 1;

  assert.deepEqual(optimizeCouponCounts([first, second], 4).counts, [2, 2]);
});

test('surprise labels without enough independent evidence do not get promoted', () => {
  const result = prioritizeCoverageCandidate([
    { number: 1, modelShare: 0.7, signal: 'Sinyaller uyumlu' },
    { number: 6, modelShare: 0.3, signal: 'Sürpriz adayı', independentCoverage: 20, coverage: 60, performanceScore: 80, marketScore: 50 }
  ]);

  assert.deepEqual(result.ranked.map((horse) => horse.number), [1, 6]);
  assert.equal(result.candidate, null);
});

test('the optimizer allocates a constrained extra slot to a qualified surprise-coverage leg', () => {
  const surpriseLeg = { ...leg([0.9, 0.1], 100), coverageCandidateIndex: 1, coverageBonus: SURPRISE_COVERAGE_UTILITY_BONUS };
  const stableLeg = leg([0.9, 0.1], 100);
  const optimized = optimizeCouponCounts([surpriseLeg, stableLeg], 2);

  assert.deepEqual(optimized.counts, [2, 1]);
  assert.equal(optimized.columns, 2);
});

test('minimum safe coupon columns honor the one-single limit and refuse unsupported singles', () => {
  const eligible = { singleEligible: true, ranked: [{}, {}] };
  const unsupported = { singleEligible: false, ranked: [{}, {}] };

  assert.equal(getMinimumSafeColumns([eligible, eligible]), 2);
  assert.equal(getMinimumSafeColumns([unsupported, eligible]), 2);
  assert.equal(getMinimumSafeColumns([unsupported, unsupported]), 4);
});

test('budgets below the safe minimum create a clearly limited plan without exceeding the user limit', () => {
  const eligible = { singleEligible: true, ranked: [{ independentCoverage: 82 }, {}] };
  const uncertain = { singleEligible: false, ranked: [{ independentCoverage: 20 }, {}] };
  const plan = getFlexibleCouponPlan([eligible, uncertain], 1, 1);
  const tooSmall = getFlexibleCouponPlan([eligible, uncertain], 0.5, 1);

  assert.equal(plan.budgetCoverageLimited, true);
  assert.equal(plan.minimumColumns, 2);
  assert.deepEqual(plan.counts, [1, 1]);
  assert.equal(plan.columns, 1);
  assert.equal(plan.total, 1);
  assert.equal(plan.budgetExceeded, false);
  assert.match(tooSmall.error, /tek kolon için yetersiz/);
  assert.deepEqual(getFlexibleCouponPlan([eligible, uncertain], 0, 1).counts, [2, 2]);
});

test('flexible budgeting scales unsupported single selections only as far as the entered ceiling requires', () => {
  const picks = Array.from({ length: 6 }, () => leg([0.6, 0.4], 25, false));
  const moderateBudget = getFlexibleCouponPlan(picks, 50, 1.25);
  const fortyFiveBudget = getFlexibleCouponPlan(picks, 45, 1.25);
  const smallerBudget = getFlexibleCouponPlan(picks, 20, 1.25);

  assert.equal(moderateBudget.referenceBudget, 50);
  assert.equal(moderateBudget.total, 40);
  assert.equal(fortyFiveBudget.referenceBudget, 45);
  assert.equal(fortyFiveBudget.total, 40);
  assert.equal(fortyFiveBudget.budgetExceeded, false);
  assert.equal(fortyFiveBudget.counts.filter((count) => count === 1).length, 1);
  assert.equal(moderateBudget.budgetCoverageLimited, true);
  assert.equal(moderateBudget.counts.filter((count) => count === 1).length, 1);
  assert.ok(moderateBudget.total <= 50);
  assert.equal(smallerBudget.referenceBudget, 20);
  assert.equal(smallerBudget.total, 20);
  assert.equal(smallerBudget.counts.filter((count) => count === 1).length, 2);
  assert.ok(smallerBudget.total <= 20);
});

test('flexible budgeting stays within a feasible ceiling without using unsupported singles', () => {
  const picks = [
    leg([0.7, 0.2, 0.08, 0.02], 70, true),
    leg([0.6, 0.25, 0.1, 0.05], 55, false),
    leg([0.65, 0.2, 0.1, 0.05], 65, true)
  ];
  const plan = getFlexibleCouponPlan(picks, 8, 1);

  assert.equal(plan.budgetExceeded, false);
  assert.equal(plan.budgetNarrowed, true);
  assert.ok(plan.columns <= 8);
  assert.ok(plan.total <= 8);
  assert.ok(plan.counts.filter((count) => count === 1).length <= 1);
  assert.ok(plan.counts.every((count, index) => count >= (picks[index].singleEligible ? 1 : 2)));
  assert.equal(getFlexibleCouponPlan(picks, 5, 0).error, 'Kolon fiyatı sıfırdan büyük olmalıdır.');
});

test('low-confidence leaders are never approved as single selections', () => {
  const ranked = [
    { score: 90, independentCoverage: 85, confidence: 'Düşük' },
    { score: 60, independentCoverage: 100, confidence: 'Yüksek' }
  ];

  assert.equal(isValidatedSingle(ranked), false);
  assert.equal(optimizeCouponCounts([leg([0.7, 0.3], 100, false)], 1), null);
});

test('a well-supported, sufficiently separated leader can qualify as a single', () => {
  assert.equal(isValidatedSingle([
    { score: 82, independentCoverage: 80, confidence: 'Yüksek', agf: 40, odds: 2.2, marketFavorite: true },
    { score: 60, independentCoverage: 70, confidence: 'Orta' }
  ]), true);
});

test('does not single a leg without market data', () => {
  assert.equal(isValidatedSingle([
    { score: 82, independentCoverage: 80, confidence: 'Yüksek' },
    { score: 60, independentCoverage: 70, confidence: 'Orta' }
  ]), false);
});

test('does not single a weak market favourite', () => {
  assert.equal(isValidatedSingle([
    { score: 82, independentCoverage: 80, confidence: 'Yüksek', agf: 25, odds: 4.0 },
    { score: 60, independentCoverage: 70, confidence: 'Orta', odds: 6.5 }
  ]), false);
});

test('does not single when a market favorite sits behind the model leader', () => {
  assert.equal(isValidatedSingle([
    { score: 82, independentCoverage: 80, confidence: 'Yüksek', odds: 2.2 },
    { score: 60, independentCoverage: 70, confidence: 'Orta', odds: 5.5, marketFavorite: true }
  ]), false);
});

test('does not single when the runner-up is close in the market', () => {
  assert.equal(isValidatedSingle([
    { score: 82, independentCoverage: 80, confidence: 'Yüksek', odds: 2.0 },
    { score: 60, independentCoverage: 70, confidence: 'Orta', odds: 2.8 }
  ]), false);
  assert.equal(isValidatedSingle([
    { score: 82, independentCoverage: 80, confidence: 'Yüksek', odds: 2.0, marketFavorite: true },
    { score: 60, independentCoverage: 70, confidence: 'Orta', odds: 4.2 }
  ]), true);
});

test('score shape separates a clear leader from a tight-pack trap leg', () => {
  const clear = scoreShape([100, 63, 57, 57, 55].map((score) => ({ score })));
  const trap = scoreShape([100, 63, 61, 52, 52].map((score) => ({ score })));

  assert.equal(clear.trap, false);
  assert.equal(trap.trap, true);
  assert.equal(trap.secondThirdGap, 2);
});

test('a trap leg is classified separately and receives broad coverage', () => {
  const ranked = [100, 63, 61, 52, 52].map((score, index) => ({
    score,
    modelShare: index === 0 ? 0.6 : 0.1,
    independentCoverage: 60
  }));
  const difficulty = classifyRaceDifficulty(ranked);
  const counts = getTrapAwareCounts([{ ranked, difficulty, singleEligible: true }], 10);

  assert.equal(difficulty.key, 'trap');
  assert.equal(counts[0], 5);
});

test('Toowoomba-style score table yields a concentrated coupon that covers all top-four winners', () => {
  const tables = [
    [100, 63, 57, 57, 55],
    [100, 91, 54, 52, 51],
    [100, 63, 61, 52, 52],
    [100, 91, 66, 61, 55],
    [100, 91, 82, 52, 51],
    [99, 98, 77, 65, 62]
  ];
  const winnerIndex = [0, 0, 3, 0, 1, 3];
  const legs = tables.map((scores, legIndex) => {
    const shares = legIndex === 5 ? [0.4, 0.35, 0.15, 0.05, 0.05] : [0.6, 0.1, 0.1, 0.1, 0.1];
    const ranked = scores.map((score, index) => ({
      score,
      modelShare: shares[index],
      independentCoverage: 60,
      confidence: 'Orta'
    }));
    return {
      ranked,
      difficulty: classifyRaceDifficulty(ranked),
      singleEligible: scores[0] - scores[1] >= 14.5
    };
  });
  const plan = getFlexibleCouponPlan(legs, 48, 1);

  assert.deepEqual(plan.counts, [1, 1, 4, 1, 2, 4]);
  assert.equal(plan.total, 32);
  plan.counts.forEach((count, index) => {
    assert.ok(count > winnerIndex[index], `leg ${index + 1} must cover the winner at index ${winnerIndex[index]}`);
  });
});

test('foreign context skips market-favorite and contender promotion', () => {
  const result = prioritizeCoverageCandidate([
    { number: 1, name: 'Model leader', modelShare: 0.55, score: 100, marketRank: 3, agf: 4, odds: 9 },
    { number: 2, name: 'Model second', modelShare: 0.25, score: 91, marketRank: 2, agf: 6, odds: 7 },
    { number: 3, name: 'Market favorite', modelShare: 0.2, score: 60, marketRank: 1, agf: 35, odds: 2.1, marketScore: 90, performanceScore: 80, independentCoverage: 70, coverage: 65, marketAgreement: 85 }
  ], { foreignContext: true });

  assert.deepEqual(result.ranked.map((unit) => unit.number), [1, 2, 3]);
  assert.equal(result.marketFavorite, null);
  assert.equal(result.marketContender, null);
  assert.equal(result.foreignContext, true);
});

test('scores single confidence from top-three gaps and AGF', () => {
  assert.equal(singleConfidenceScore([
    { score: 100, agf: 30 },
    { score: 90 },
    { score: 80 }
  ]), 57);
  assert.equal(singleConfidenceScore([{ score: 100 }]), 0);
  assert.equal(singleConfidenceScore([]), null);
});

test('ranks single candidates and marks protected market legs as non-single', () => {
  const candidates = rankSingleCandidates([
    { no: 1, singleEligible: true, ranked: [{ number: 1, name: 'A', score: 100, agf: 30 }, { number: 2, name: 'B', score: 90 }, { number: 3, name: 'C', score: 80 }] },
    { no: 2, singleEligible: false, ranked: [{ number: 4, name: 'D', score: 95, agf: 10 }, { number: 5, name: 'E', score: 94 }, { number: 6, name: 'F', score: 93 }] }
  ]);
  assert.equal(candidates[0].pick.no, 1);
  assert.equal(candidates[0].rank, 1);
  assert.equal(candidates[0].eligible, true);
  assert.equal(candidates[1].pick.no, 2);
  assert.equal(candidates[1].eligible, false);
});

test('recommends venue-specific unit prices and falls back to TJK', () => {
  assert.deepEqual(recommendedUnitPrice('Finger Lakes · ABD'), { price: 1.75, label: "Finger Lakes 4'lü Ganyan" });
  assert.deepEqual(recommendedUnitPrice('San Isidro · Arjantin'), { price: 1.00, label: "San Isidro 6'lı Ganyan" });
  assert.deepEqual(recommendedUnitPrice('İstanbul · Türkiye'), { price: 1.25, label: "TJK 6'lı Ganyan" });
  assert.deepEqual(recommendedUnitPrice('İstanbul'), { price: 1.25, label: "TJK 6'lı Ganyan" });
  assert.deepEqual(recommendedUnitPrice('ŞANLIURFA'), { price: 1.25, label: "TJK 6'lı Ganyan" });
  assert.deepEqual(recommendedUnitPrice('Bilinmeyen Hipodrom'), { price: 1.25, label: "TJK 6'lı Ganyan (varsayılan)" });
  assert.equal(isRecommendedUnitPrice('San Isidro · Arjantin', '1.00'), true);
  assert.equal(isRecommendedUnitPrice('San Isidro · Arjantin', '1,00'), true);
  assert.equal(isRecommendedUnitPrice('San Isidro · Arjantin', '1.25'), false);
  assert.equal(isRecommendedUnitPrice('İstanbul · Türkiye', '1.25'), true);
  assert.equal(isRecommendedUnitPrice('İstanbul · Türkiye', ''), false);
  assert.equal(isRecommendedUnitPrice('Bilinmeyen Hipodrom', '1.25'), true);
});

test('a foreign meeting uses a 1.00 TL column so 64 TL buys 64 columns', () => {
  assert.deepEqual(recommendedUnitPrice('Gulfstream Park · ABD', { foreign: true }), { price: 1.00, label: "Yabancı 6'lı Ganyan" });
  assert.deepEqual(recommendedUnitPrice('Deauville · Fransa', { foreign: true }), { price: 1.00, label: "Yabancı 6'lı Ganyan" });
  assert.deepEqual(recommendedUnitPrice('Bilinmeyen Hipodrom', { foreign: true }), { price: 1.00, label: "Yabancı 6'lı Ganyan" });
  // A named foreign pool keeps its own price even when the venue is foreign.
  assert.deepEqual(recommendedUnitPrice('Finger Lakes · ABD', { foreign: true }), { price: 1.75, label: "Finger Lakes 4'lü Ganyan" });
  assert.equal(isRecommendedUnitPrice('Gulfstream Park · ABD', '1.00', { foreign: true }), true);
  assert.equal(isRecommendedUnitPrice('Gulfstream Park · ABD', '1.25', { foreign: true }), false);
  const picks = [1, 2, 3, 4, 5, 6].map((no) => ({
    no,
    ranked: Array.from({ length: 5 }, (_, index) => ({ number: index + 1, name: `H${index}`, score: 100 - index * 5, modelShare: 0.3 - index * 0.03, agf: 30 - index * 3 })),
    difficulty: { key: 'hard', leaderShare: 0.25 },
    singleEligible: false
  }));
  const plan = getFlexibleCouponPlan(picks, 64, 1.00);
  assert.equal(plan.maxColumns, 64);
  assert.equal(plan.columns, 64);
  assert.equal(plan.total, 64);
  // The same budget at the TJK 1.25 TL price cannot fit 64 columns.
  assert.equal(getFlexibleCouponPlan(picks, 64, 1.25).columns < 64, true);
});

test('verifies coupon columns, total, budget and protected market entries', () => {
  const picks = [1, 1, 4, 1, 2, 4].map((count) => ({
    singleEligible: false,
    marketFavoriteIndex: -1,
    marketContenderIndex: -1,
    ranked: Array.from({ length: count }, (_, index) => ({ number: index + 1 }))
  }));
  const plan = { counts: [1, 1, 4, 1, 2, 4], columns: 32, total: 40, budgetCoverageLimited: false };
  assert.deepEqual(verifyCouponPlan(picks, plan, 50, 1.25), { ok: true, columns: 32, total: 40 });
  assert.equal(verifyCouponPlan(picks, plan, 30, 1.25).ok, false);
  assert.equal(verifyCouponPlan(picks, { ...plan, columns: 31 }, 50, 1.25).ok, false);
  assert.equal(verifyCouponPlan(picks, { ...plan, counts: [1, 1, 4, 1, 2, 0] }, 50, 1.25).ok, false);
  const protectedPicks = picks.map((pick, index) => index === 0 ? { ...pick, marketFavoriteIndex: 1 } : pick);
  assert.equal(verifyCouponPlan(protectedPicks, plan, 50, 1.25).ok, false);
});

function hunterLeg(shares, singleEligible = false) {
  return {
    ranked: shares.map((share, index) => ({ number: index + 1, name: `At ${index + 1}`, modelShare: share })),
    singleEligible
  };
}

test('six hunter mode bankos strong favorites and spreads low-coverage legs within budget', () => {
  const picks = [
    hunterLeg([0.30, 0.10, 0.08, 0.06, 0.05, 0.04]),
    hunterLeg([0.22, 0.18, 0.15, 0.12, 0.10, 0.08]),
    hunterLeg([0.15, 0.14, 0.13, 0.12, 0.11, 0.10]),
    hunterLeg([0.28, 0.12, 0.10, 0.08, 0.06, 0.05]),
    hunterLeg([0.20, 0.18, 0.16, 0.14, 0.12, 0.10]),
    hunterLeg([0.35, 0.15, 0.10, 0.08, 0.06, 0.05])
  ];
  const plan = getSixHunterPlan(picks, 100, 1);

  assert.equal(plan.mode, 'sixHunter');
  assert.ok(plan.columns <= 100);
  assert.ok(plan.total <= 100);
  assert.equal(plan.counts.reduce((total, count) => total * count, 1), plan.columns);
  assert.ok(plan.counts.some((count, index) => count < picks[index].ranked.length));
  assert.ok(plan.counts.some((count) => count >= 3));
  assert.ok(plan.sixLegProbability > 0 && plan.sixLegProbability <= 1);
  assert.equal(verifyCouponPlan(picks, plan, 100, 1).ok, true);
});

test('six hunter mode returns full coverage for zero budget', () => {
  const picks = [hunterLeg([0.5, 0.3, 0.2]), hunterLeg([0.6, 0.4])];
  const plan = getSixHunterPlan(picks, 0, 1.25);

  assert.deepEqual(plan.counts, [3, 2]);
  assert.equal(plan.columns, 6);
  assert.equal(plan.total, 7.5);
  assert.equal(plan.sixLegProbability, 1);
});

test('six hunter mode is deterministic and keeps a single-runner leg at one pick', () => {
  const picks = [
    hunterLeg([1]),
    hunterLeg([0.3, 0.2, 0.15, 0.1, 0.1, 0.05, 0.05, 0.05]),
    hunterLeg([0.25, 0.2, 0.15, 0.1, 0.1, 0.1, 0.1])
  ];
  const first = getSixHunterPlan(picks, 80, 1);
  const second = getSixHunterPlan(picks, 80, 1);

  assert.deepEqual(first, second);
  assert.equal(first.counts[0], 1);
  assert.equal(first.counts.reduce((total, count) => total * count, 1), first.columns);
  assert.ok(first.total <= 80);
});

test('coupon planning is deterministic and preserves column, total and budget invariants', () => {
  const picks = Array.from({ length: 6 }, (_, index) => ({
    ...leg([0.3, 0.2, 0.1], 80),
    no: index + 1,
    difficulty: { key: index === 2 ? 'trap' : 'hard', label: index === 2 ? 'Tuzak ayak' : 'Zorlu ayak' }
  }));

  const plan = getFlexibleCouponPlan(picks, 50, 1.25);
  const repeated = getFlexibleCouponPlan(picks, 50, 1.25);
  assert.deepEqual(plan, repeated);
  assert.equal(plan.columns, plan.counts.reduce((total, count) => total * count, 1));
  assert.equal(plan.total, Math.round(plan.columns * 1.25 * 100) / 100);
  assert.ok(plan.total <= 50);
  assert.deepEqual(verifyCouponPlan(picks, plan, 50, 1.25), { ok: true, columns: plan.columns, total: plan.total });
});

test('budget-limited plans may drop a protected market contender but remain verifiable', () => {
  const picks = Array.from({ length: 6 }, (_, index) => ({
    ...leg([0.3, 0.2, 0.1], 80),
    no: index + 1,
    difficulty: { key: 'hard', label: 'Zorlu ayak' },
    marketFavoriteIndex: -1,
    marketContenderIndex: 1
  }));

  const plan = getFlexibleCouponPlan(picks, 50, 1.25);
  assert.equal(plan.budgetCoverageLimited, true);
  assert.ok(plan.counts.includes(1));
  assert.deepEqual(verifyCouponPlan(picks, plan, 50, 1.25), { ok: true, columns: plan.columns, total: plan.total });
});

test('reports every shared leg between overlapping six-leg pools', () => {
  assert.deepEqual(getPoolOverlaps([1, 3]), [{ firstStart: 1, secondStart: 3, sharedNos: [3, 4, 5, 6] }]);
  assert.deepEqual(getPoolOverlaps([1, 7]), []);
  assert.deepEqual(getPoolOverlaps([1, 3, 5]), [
    { firstStart: 1, secondStart: 3, sharedNos: [3, 4, 5, 6] },
    { firstStart: 1, secondStart: 5, sharedNos: [5, 6] },
    { firstStart: 3, secondStart: 5, sharedNos: [5, 6, 7, 8] }
  ]);
});

test('compares shared-leg selections between two coupons and exposes the chain risk', () => {
  const pick = (no, count, ...numbers) => ({
    no,
    count,
    ranked: numbers.map((number) => ({ number, name: `AT ${number}` }))
  });
  const first = { picks: [pick(3, 2, 1, 2), pick(4, 1, 5)] };
  const second = { picks: [pick(3, 3, 1, 2, 3), pick(4, 2, 6, 7)] };
  const legs = analyzeSharedLegs(first, second, [3, 4]);

  assert.deepEqual(legs[0], {
    raceNo: 3,
    firstNumbers: [1, 2],
    secondNumbers: [1, 2, 3],
    commonNumbers: [1, 2],
    firstOnly: [],
    secondOnly: [3],
    identical: false
  });
  assert.deepEqual(legs[1].commonNumbers, []);
  assert.deepEqual(legs[1].firstOnly, [5]);
  assert.deepEqual(legs[1].secondOnly, [6, 7]);
});

test('shared-leg comparison expands coupled eküri groups to their member numbers', () => {
  const first = { picks: [{ no: 3, count: 1, ranked: [{ members: [{ number: 1 }, { number: 2 }] }] }] };
  const second = { picks: [{ no: 3, count: 1, ranked: [{ number: 2 }] }] };
  const [leg] = analyzeSharedLegs(first, second, [3]);

  assert.deepEqual(leg.firstNumbers, [1, 2]);
  assert.deepEqual(leg.secondNumbers, [2]);
  assert.deepEqual(leg.commonNumbers, [2]);
  assert.equal(leg.identical, false);
});

function modePick(leaderShare, difficultyKey, marketFavorite = null) {
  return {
    ranked: [{ modelShare: leaderShare, independentCoverage: 70 }],
    difficulty: { key: difficultyKey },
    marketFavorite
  };
}

test('automatic coupon mode stays balanced at low budget', () => {
  const picks = [modePick(0.4, 'easy'), modePick(0.4, 'easy'), modePick(0.2, 'chaos'), modePick(0.2, 'chaos'), modePick(0.25, 'hard'), modePick(0.25, 'hard')];
  const selected = selectCouponMode(picks, 80, 1.25);
  assert.equal(selected.mode, 'balanced');
  assert.equal(selected.metrics.columns, 64);
  assert.match(selected.reason, /6\/6 avcısı için en az/);
});

test('automatic coupon mode uses 6/6 hunter with strong banko, chaos, and enough budget', () => {
  const picks = [modePick(0.4, 'easy'), modePick(0.4, 'easy'), modePick(0.2, 'chaos'), modePick(0.2, 'chaos'), modePick(0.25, 'hard'), modePick(0.25, 'hard')];
  const selected = selectCouponMode(picks, 300, 1.25);
  assert.equal(selected.mode, 'sixHunter');
  assert.equal(selected.metrics.strongFavorites, 2);
  assert.equal(selected.metrics.chaoticLegs, 2);
});

test('automatic coupon mode stays balanced when the pool has no chaos', () => {
  const picks = [modePick(0.4, 'easy'), modePick(0.4, 'easy'), modePick(0.35, 'easy'), modePick(0.35, 'easy'), modePick(0.35, 'easy'), modePick(0.35, 'easy')];
  const selected = selectCouponMode(picks, 1286.25, 1.25);
  assert.equal(selected.mode, 'balanced');
  assert.match(selected.reason, /Banko\/kaos dengesi/);
});

test('automatic coupon mode respects unit price and no-budget cases', () => {
  const picks = [modePick(0.4, 'easy'), modePick(0.4, 'easy'), modePick(0.2, 'chaos'), modePick(0.2, 'chaos'), modePick(0.25, 'hard'), modePick(0.25, 'hard')];
  assert.equal(selectCouponMode(picks, 300, 2).mode, 'balanced');
  assert.equal(selectCouponMode(picks, 0, 1.25).mode, 'balanced');
  assert.equal(selectCouponMode(picks.slice(0, 5), 300, 1.25).mode, 'balanced');
});

test('automatic coupon mode can use the net/easy-hard branch', () => {
  const picks = [modePick(0.3, 'easy'), modePick(0.3, 'easy'), modePick(0.3, 'easy'), modePick(0.2, 'hard'), modePick(0.2, 'hard'), modePick(0.2, 'chaos')];
  const selected = selectCouponMode(picks, 300, 1.25);
  assert.equal(selected.mode, 'sixHunter');
  assert.match(selected.reason, /net/);
});

test('six hunter plan protects the market contender on a single-eligible leg', () => {
  const shares = [
    [0.119, 0.104, 0.1099, 0.1049, 0.1163, 0.1026, 0.157, 0.098, 0.0883],
    [0.1191, 0.1259, 0.0808, 0.1084, 0.1245, 0.125, 0.1273, 0.119, 0.0699],
    [0.0945, 0.0802, 0.1384, 0.0816, 0.0917, 0.1273, 0.1093, 0.1462, 0.1309],
    [0.0854, 0.1359, 0.115, 0.1155, 0.1291, 0.1357, 0.0741, 0.0861, 0.1233],
    [0.0898, 0.1397, 0.0823, 0.0854, 0.1538, 0.0896, 0.1368, 0.1136, 0.109],
    [0.1126, 0.1357, 0.1055, 0.1061, 0.1099, 0.0978, 0.1323, 0.1055, 0.0947]
  ];
  const picks = shares.map((row, index) => ({
    no: index + 1,
    ranked: row.map((modelShare, horseIndex) => ({ number: horseIndex + 1, modelShare, independentCoverage: 60 })),
    difficulty: { key: ['easy', 'hard', 'trap', 'chaos', 'easy', 'hard'][index] },
    marketFavoriteIndex: 0,
    marketContenderIndex: 1,
    marketContenderIndices: [1],
    coverageCandidateIndex: null,
    coverageBonus: 0,
    count: 1,
    singleEligible: index === 0
  }));

  const plan = getSixHunterPlan(picks, 300, 1.25);
  assert.equal(plan.error, undefined);
  assert.equal(plan.budgetCoverageLimited, false);
  assert.ok(plan.counts[0] >= 2, `single-eligible leg must keep the market contender: ${plan.counts[0]}`);
  assert.equal(plan.columns, plan.counts.reduce((total, count) => total * count, 1));
  assert.equal(plan.total, Math.round(plan.columns * 1.25 * 100) / 100);
  assert.deepEqual(verifyCouponPlan(picks, plan, 300, 1.25), { ok: true, columns: plan.columns, total: plan.total });
});

test('six hunter plan relaxes the market floor only when the budget cannot cover it', () => {
  const picks = Array.from({ length: 6 }, (_, index) => ({
    no: index + 1,
    ranked: Array.from({ length: 6 }, (_, horseIndex) => ({ number: horseIndex + 1, modelShare: 1 / 6, independentCoverage: 60 })),
    difficulty: { key: 'hard' },
    marketFavoriteIndex: 0,
    marketContenderIndex: 1,
    marketContenderIndices: [1],
    coverageCandidateIndex: null,
    coverageBonus: 0,
    count: 1,
    singleEligible: index === 0
  }));

  const plan = getSixHunterPlan(picks, 1.25, 1.25);
  assert.equal(plan.error, undefined);
  assert.equal(plan.budgetCoverageLimited, true);
  assert.ok(plan.counts.some((count) => count === 1));
  assert.equal(verifyCouponPlan(picks, plan, 1.25, 1.25).ok, true);
});

test('coupon plans reject an empty leg instead of returning an invalid coupon', () => {
  const picks = Array.from({ length: 6 }, (_, index) => ({
    no: index + 1,
    ranked: index === 2 ? [] : [{ number: 1, modelShare: 1 }],
    difficulty: { key: 'easy' },
    marketFavoriteIndex: 0,
    marketContenderIndex: 0,
    coverageCandidateIndex: null,
    coverageBonus: 0,
    count: 1,
    singleEligible: true
  }));

  assert.deepEqual(getFlexibleCouponPlan(picks, 0, 1.25), { error: 'Açık ayaklardan birinde koşabilir at bulunamadı.' });
  assert.deepEqual(getSixHunterPlan(picks, 0, 1.25), { error: 'Açık ayaklardan birinde koşabilir at bulunamadı.' });
});

test('six hunter marks the plan budget-limited when the protected market floor does not fit', () => {
  const picks = Array.from({ length: 6 }, (_, index) => ({
    no: index + 1,
    ranked: Array.from({ length: 6 }, (_, horseIndex) => ({ number: horseIndex + 1, modelShare: 1 / 6, independentCoverage: 60 })),
    difficulty: { key: 'hard' },
    marketFavoriteIndex: 0,
    marketContenderIndex: 1,
    marketContenderIndices: [1],
    coverageCandidateIndex: null,
    coverageBonus: 0,
    count: 1,
    singleEligible: index === 0
  }));

  const plan = getSixHunterPlan(picks, 40, 1.25);
  assert.equal(plan.error, undefined);
  assert.equal(plan.budgetCoverageLimited, true);
  assert.ok(plan.columns <= 32);
  assert.equal(verifyCouponPlan(picks, plan, 40, 1.25).ok, true);
});

test('six hunter returns full coverage without searching a large budget', () => {
  const picks = Array.from({ length: 6 }, () => hunterLeg([0.5, 0.3, 0.2]));
  const plan = getSixHunterPlan(picks, 1e9, 1);

  assert.equal(plan.error, undefined);
  assert.deepEqual(plan.counts, [3, 3, 3, 3, 3, 3]);
  assert.equal(plan.columns, 3 ** 6);
  assert.equal(plan.total, 3 ** 6);
  assert.equal(plan.sixLegProbability, 1);
  assert.equal(plan.budgetCoverageLimited, false);
});

test('gives a chaos leg three picks when the budget allows', () => {
  const chaos = {
    ranked: [
      { number: 1, name: 'A', modelShare: 0.20 },
      { number: 2, name: 'B', modelShare: 0.18 },
      { number: 3, name: 'C', modelShare: 0.16 },
      { number: 4, name: 'D', modelShare: 0.14 },
      { number: 5, name: 'E', modelShare: 0.12 },
      { number: 6, name: 'F', modelShare: 0.10 }
    ],
    difficulty: { key: 'chaos', leaderShare: 0.20 }
  };
  const easy = {
    ranked: [
      { number: 1, name: 'A', modelShare: 0.60 },
      { number: 2, name: 'B', modelShare: 0.25 },
      { number: 3, name: 'C', modelShare: 0.15 }
    ],
    difficulty: { key: 'easy', leaderShare: 0.60 }
  };
  const picks = [chaos, easy, easy, easy, easy, easy];

  const flexible = getFlexibleCouponPlan(picks, 120, 1.25);
  assert.equal(flexible.error, undefined);
  assert.ok(flexible.counts[0] >= 3, `chaos leg got ${flexible.counts[0]} picks`);
  assert.ok(flexible.columns <= 96);

  const hunter = getSixHunterPlan(picks, 200, 1);
  assert.equal(hunter.error, undefined);
  assert.ok(hunter.counts[0] >= 3, `six hunter chaos leg got ${hunter.counts[0]} picks`);
});

test('a tight budget still returns a verifiable plan and marks budget coverage limited', () => {
  const chaos = { ranked: [0.20, 0.18, 0.16, 0.14, 0.12, 0.10].map((modelShare, index) => ({ number: index + 1, name: `At ${index + 1}`, modelShare })), difficulty: { key: 'chaos', leaderShare: 0.20 } };
  const easy = { ranked: [0.60, 0.25, 0.15].map((modelShare, index) => ({ number: index + 1, name: `At ${index + 1}`, modelShare })), difficulty: { key: 'easy', leaderShare: 0.60 } };
  const plan = getFlexibleCouponPlan([chaos, easy, easy, easy, easy, easy], 30, 1.25);

  assert.equal(plan.error, undefined);
  assert.equal(plan.budgetCoverageLimited, true);
  assert.ok(plan.columns <= 24);
  assert.ok(plan.counts[0] >= 2);
});

function agfPicks() {
  return [1, 2, 3, 4, 5, 6].map((no) => ({
    no,
    singleEligible: true,
    ranked: [
      { number: 1, name: `A${no}`, modelShare: 0.1, agf: 40, score: 80 },
      { number: 2, name: `B${no}`, modelShare: 0.1, agf: 30, score: 75 },
      { number: 3, name: `C${no}`, modelShare: 0.1, agf: 20, score: 70 },
      { number: 4, name: `D${no}`, modelShare: 0.1, agf: 10, score: 65 }
    ]
  }));
}

test('the displayed 6/6 probability uses the market coverage, not the shrunk model shares', () => {
  const picks = agfPicks();
  const plan = getFlexibleCouponPlan(picks, 300, 1.25);
  const marketProduct = plan.marketCoverageByLeg.reduce((product, value) => product * value / 100, 1);
  const modelProduct = plan.coverageByLeg.reduce((product, value) => product * value, 1);

  assert.ok(marketProduct > modelProduct * 100, 'the fixture must separate the two definitions');
  assert.ok(Math.abs(plan.sixLegProbability - marketProduct * 0.75) < 1e-9, 'market product is shrunk by the 0.75 calibration');
  assert.ok(plan.sixLegProbability <= 1);
});

test('without AGF the 6/6 probability falls back to the model shares', () => {
  const picks = agfPicks().map((pick) => ({
    ...pick,
    ranked: pick.ranked.map(({ agf, ...unit }) => unit)
  }));
  const plan = getFlexibleCouponPlan(picks, 300, 1.25);
  const modelProduct = plan.coverageByLeg.reduce((product, value) => product * value, 1);

  assert.deepEqual(plan.marketCoverageByLeg, [null, null, null, null, null, null]);
  assert.ok(Math.abs(plan.sixLegProbability - modelProduct) < 1e-9, 'the model fallback keeps its raw product');
});

test('the market-based probability leaves the column allocation untouched', () => {
  const plan = getFlexibleCouponPlan(agfPicks(), 300, 1.25);
  const modelProduct = plan.coverageByLeg.reduce((product, value) => product * value, 1);

  assert.deepEqual(plan.counts, [4, 3, 3, 3, 2, 1]);
  assert.equal(plan.columns, 216);
  assert.ok(Math.abs(plan.sixLegProbability - 0.20412 * 0.75) < 1e-4);
  assert.ok(modelProduct < plan.sixLegProbability / 100);
});

test('a coupon with AGF on only some legs keeps the model scale instead of mixing both', () => {
  const picks = agfPicks();
  picks[2].ranked = picks[2].ranked.map(({ agf, ...unit }) => unit);
  picks[4].ranked = picks[4].ranked.map(({ agf, ...unit }) => unit);
  const plan = getFlexibleCouponPlan(picks, 300, 1.25);
  const modelProduct = plan.coverageByLeg.reduce((product, value) => product * value, 1);

  assert.deepEqual(plan.marketCoverageByLeg.slice(2, 3), [null]);
  assert.ok(Math.abs(plan.sixLegProbability - modelProduct) < 1e-9);
});

test('an unpriced runner keeps the market estimate but never invents market mass', () => {
  const picks = agfPicks();
  delete picks[3].ranked[3].agf;
  const plan = getFlexibleCouponPlan(picks, 300, 1.25);
  const marketProduct = plan.marketCoverageByLeg.reduce((product, value) => product * value / 100, 1);

  assert.ok(plan.marketCoverageByLeg.every((value) => Number.isFinite(value) && value > 0));
  assert.ok(Math.abs(plan.sixLegProbability - marketProduct * 0.75) < 1e-9);
});

test('a leg with almost no AGF drops the whole coupon to the model estimate', () => {
  const picks = agfPicks();
  picks[1].ranked = picks[1].ranked.map((unit, index) => (index < 2 ? { ...unit, agf: 20 } : { ...unit, agf: null }));
  const plan = getFlexibleCouponPlan(picks, 300, 1.25);
  const modelProduct = plan.coverageByLeg.reduce((product, value) => product * value, 1);

  assert.ok(Math.abs(plan.sixLegProbability - modelProduct) < 1e-9);
  assert.ok(plan.sixLegProbability < 0.01);
});


const FROZEN_CARD = `09/12/2026 Carsamba
Istanbul
1. Koşu 14.30
N|At İsmi|Sıklet|Jokey|HP|Gny|AGF
1|DRAGON FURIOUS|58|A.CEYLAN|35|2,50|%27(1)
2|AKALA|57|G.OZCELIK|24|2,85|%21(2)
4|BRILLIANTMAN|57|M.CELIK||6,25|%10(4)
5|GRAND COMMANDER|54|B.GOKCE|14|5,65|%4(3)
8|SKY JACK|54|Y.GOKCE||6,25|%1(4)
11|QUEEN RHAPSODY|55|A.KACMAZ||5,65|%12(3)
1. 6'LI GANYAN Bu koşudan başlar
2. Koşu 15.00
N|At İsmi|Sıklet|Jokey|HP|Gny|AGF
1|ORBITAL FLAME|57|V.ABIS|48|1,15|%79(1)
2|RECHARGE MY HEART|57|O.YILDIRIM|43|6,25|%8(3)
3|THE AVENGER|57|H.KARATAS|45|3,85|%11(2)
4|TERRAFERMA|55|A.SOZEN|42|11,70|%2(4)
5|WESTERN RUNNER|53|B.AKCAY||17,20|%1(5)
3. Koşu 15.30
N|At İsmi|Sıklet|Jokey|HP|Gny|AGF
1|BAY MENTOR|60|A.KURSUN|35|3,80|%18(3)
2|AMENTES|57|H.CIZIK||6,50|%12(5)
3|AMO ALLER AMOS|57|M.CELIK||32,85|%2(7)
5|GOLDEN MONARCH|57|V.ABIS||3,50|%18(2)
7|RISING WARRIOR|57|A.SOZEN||3,30|%25(1)
10|MELLY YAHMAHN|55|E.AKTUG||4,70|%16(4)
2. 6'LI GANYAN Bu koşudan başlar
4. Koşu 16.00
N|At İsmi|Sıklet|Jokey|HP|Gny|AGF
1|STASERA|60|E.AKPINAR|75|6,65|%12(4)
2|VAYNAKH|60,5|H.KARATAS|74|3,05|%22(1)
3|CALEDONIE|59,5|A.SOZEN|68|14,70|%6(6)
6|CLARISSA|52|M.CELIK|52|5,00|%14(2)
9|SARILAR KIZI|52|S.AKBULAT|45|3,90|%14(3)
12|PEANUT|52|E.AKTUG|31|6,60|%8(5)
5. Koşu 16.30
N|At İsmi|Sıklet|Jokey|HP|Gny|AGF
1|ERSANSAH|61|M.BILGIN|96|3,50|%18(3)
3|SERT KALELI|58|V.ABIS|94|3,35|%26(1)
4|BAKA BABA|58,5|H.KARATAS|91|3,05|%20(2)
6|BALDER|55,5|A.KACMAZ|89|9,25|%9(5)
8|BALKI TAY|56,5|H.CIZIK|87|9,85|%7(6)
6. Koşu 17.00
N|At İsmi|Sıklet|Jokey|HP|Gny|AGF
1|KOCAVEZIR|60|K.GOKCE|92|4,85|%15(3)
4|VALTROX|57|B.GOKCE|63|7,10|%11(4)
6|KOCA SEYID|57|A.YILDIZ|101|2,25|%16(2)
7|MEANING OF TIME|56|H.KARATAS|87|2,55|%50(1)
`;

test('the shipped coupon for a fixed card is frozen (regression lock)', () => {
  const { parseRacesDetailed } = require('./parser');
  const scoring = require('./scoring');
  const pipeline = require('./lib/pipeline');
  const races = parseRacesDetailed(FROZEN_CARD).races;
  const buildLegs = (listFirst) => races.slice(0, 6).map((race) => pipeline.buildCouponLeg(
    race,
    selectionUnits(scoring.sortByMarketRank(scoring.analyzeBulletinRace(race, [], {}))),
    { marketFirst: true, listFirst }
  ));
  // 2026-12-11: the default order is the 16-signal list for the first three picks, then the
  // market order (4/6+ +4.5 points at 300 TL, p=0.046; +4.2 at 600 TL, 5/5 folds positive).
  // listFirst:false keeps the previous market union, so the rollback path is pinned too.
  const suites = [
    { label: 'liste sırası', legs: buildLegs(true), cases: [
      { budget: 120, unit: 1.25, counts: [2, 2, 3, 2, 2, 2], columns: 96, total: 120, probability: 0.055209,
        picks: [[1, 2], [1, 3], [7, 5, 1], [2, 6], [3, 4], [7, 6]] },
      { budget: 300, unit: 1.25, counts: [2, 2, 5, 2, 3, 2], columns: 240, total: 300, probability: 0.113339,
        picks: [[1, 2], [1, 3], [7, 5, 1, 10, 2], [2, 6], [3, 4, 1], [7, 6]] },
      { budget: 600, unit: 1, counts: [2, 2, 4, 4, 3, 3], columns: 576, total: 576, probability: 0.209622,
        picks: [[1, 2], [1, 3], [7, 5, 1, 10], [2, 6, 9, 1], [3, 4, 1], [7, 6, 1]] }
    ] },
    { label: 'piyasa birleşimi', legs: buildLegs(false), cases: [
      { budget: 120, unit: 1.25, counts: [2, 2, 2, 2, 3, 2], columns: 96, total: 120, probability: 0.054356,
        picks: [[1, 2], [1, 3], [7, 1], [2, 6], [3, 4, 1], [6, 7]] },
      { budget: 300, unit: 1.25, counts: [2, 2, 3, 3, 3, 2], columns: 216, total: 270, probability: 0.108811,
        picks: [[1, 2], [1, 3], [7, 1, 5], [2, 6, 1], [3, 4, 1], [6, 7]] },
      { budget: 600, unit: 1, counts: [2, 2, 4, 4, 3, 3], columns: 576, total: 576, probability: 0.209622,
        picks: [[1, 2], [1, 3], [7, 1, 5, 10], [2, 6, 1, 9], [3, 4, 1], [6, 7, 1]] }
    ] }
  ];

  for (const suite of suites) {
    assert.equal(suite.legs.length, 6);
    for (const expected of suite.cases) {
      const planned = pipeline.planCoupon(suite.legs, expected.budget, expected.unit, 'auto', { smallSix: 'form' });
      const label = `${suite.label} ${expected.budget} TL @ ${expected.unit}`;
      assert.equal(planned.ok, true, label);
      assert.deepEqual(planned.plan.counts, expected.counts, `counts ${label}`);
      assert.equal(planned.plan.columns, expected.columns, `columns ${label}`);
      assert.equal(planned.plan.total, expected.total, `total ${label}`);
      const picks = planned.plan.counts.map((count, index) => suite.legs[index].ranked.slice(0, count)
        .flatMap((unit) => (unit.members?.length ? unit.members : [unit]))
        .map((horse) => horse.number));
      assert.deepEqual(picks, expected.picks, `picks ${label}`);
      assert.ok(Math.abs(planned.plan.sixLegProbability - expected.probability) < 1e-6, `probability ${label}`);
    }
  }
});

test('the displayed 6/6 probability keeps its calibrated market formula', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, 'lib', 'coupon-optimizer.js'), 'utf8');

  assert.match(source, /const MARKET_CALIBRATION = 0\.75;/);
  assert.match(source, /const MINIMUM_AGF_MASS = 50;/);
  assert.match(source, /const marketMass = picks\.map/);
  assert.match(source, /const marketUsable = marketMass\.every/);
  assert.match(source, /const calibration = marketUsable \? MARKET_CALIBRATION : 1;/);
  assert.doesNotMatch(source, /coverageByLeg\.reduce\(\(product, coverage\) => product \* coverage, 1\)/);
});

test('the calibrated takeout reproduces a published pick-6 payout', () => {
  const { STAKE_TAKEOUT } = require('./lib/coupon-optimizer');
  assert.equal(STAKE_TAKEOUT, 0.525);

  // 09.12.2026 Istanbul 1st Altili: winners' AGF 27/79/25/6/7/16, published payout 16,576 TL.
  const product = [27, 79, 25, 6, 7, 16].reduce((value, agf) => value * agf / 100, 1);
  const predicted = (1.25 * (1 - STAKE_TAKEOUT)) / product;

  assert.ok(Math.abs(predicted - 16576) / 16576 < 0.01, `predicted ${predicted.toFixed(0)} TL`);
  assert.ok(1 - STAKE_TAKEOUT > 0 && 1 - STAKE_TAKEOUT < 1);
});

test('the payout range reproduces the published 09.12.2026 Istanbul payout', () => {
  const { getFlexibleCouponPlan, STAKE_TAKEOUT } = require('./lib/coupon-optimizer');
  // Winning AGF percentages of the six legs; a 60% filler keeps each leg's AGF mass usable.
  const winners = [27, 79, 25, 6, 7, 16];
  const picks = winners.map((agf, leg) => ({
    no: leg + 1,
    singleEligible: false,
    ranked: [
      { number: 1, name: `W${leg}`, modelShare: 0.3, agf, score: 80 },
      { number: 2, name: `F${leg}`, modelShare: 0.2, agf: 60, score: 60 }
    ]
  }));

  const plan = getFlexibleCouponPlan(picks, 7.5, 1.25);
  assert.ok(plan.payoutRange, 'a complete market must carry a payout range');
  // The weakest pick of each leg is the horse that actually won, so its product is the published case.
  const high = 1.25 * (1 - STAKE_TAKEOUT) / plan.payoutRange.worst;
  const low = 1.25 * (1 - STAKE_TAKEOUT) / plan.payoutRange.best;

  assert.ok(Math.abs(high - 16576) / 16576 < 0.01, `high ${high.toFixed(0)} TL`);
  assert.ok(low > 0 && low < high);
});

test('the break plan keeps a concentrated leg on one horse and spends the rest on the thin leg', () => {
  const concentrated = {
    singleEligible: false,
    marketFavoriteIndex: 0,
    marketContenderIndex: 1,
    ranked: [
      { number: 1, agf: 60, modelShare: 0.4 },
      { number: 2, agf: 20, modelShare: 0.2 },
      { number: 3, agf: 10, modelShare: 0.1 },
      { number: 4, agf: 5, modelShare: 0.05 }
    ]
  };
  const thin = {
    singleEligible: false,
    marketFavoriteIndex: 0,
    marketContenderIndex: 1,
    ranked: [
      { number: 11, agf: 15, modelShare: 0.12 },
      { number: 12, agf: 14, modelShare: 0.11 },
      { number: 13, agf: 13, modelShare: 0.1 },
      { number: 14, agf: 12, modelShare: 0.09 },
      { number: 15, agf: 11, modelShare: 0.08 }
    ]
  };
  const filler = (number) => ({
    singleEligible: false,
    marketFavoriteIndex: 0,
    ranked: [{ number, agf: 30, modelShare: 0.5 }, { number: number + 1, agf: 20, modelShare: 0.3 }]
  });
  const picks = [concentrated, thin, filler(21), filler(31), filler(41), filler(51)];
  const plan = getBreakPlan(picks, 5, 1);
  assert.equal(plan.breakMode, true);
  assert.equal(plan.columns, 5);
  assert.deepEqual(plan.counts, [1, 5, 1, 1, 1, 1]);
  assert.equal(verifyCouponPlan(picks, plan, 5, 1).ok, true);
});


test('a validated single requires the leader to carry the market-favourite flag', () => {
  assert.equal(isValidatedSingle([
    { score: 82, independentCoverage: 80, confidence: 'Yüksek', agf: 40, odds: 2.2 },
    { score: 60, independentCoverage: 70, confidence: 'Orta' }
  ]), false);
  assert.equal(isValidatedSingle([
    { score: 82, independentCoverage: 80, confidence: 'Yüksek', agf: 40, odds: 2.2, marketFavorite: true },
    { score: 60, independentCoverage: 70, confidence: 'Orta' }
  ]), true);
});

test('the second market unit stays protected even when its AGF looks weak', () => {
  // A conditional "strong contender only" rule was measured on the 224-pool archive and
  // reduced 4/6+ from 52.2% to 50.4% and 6/6 from 7 to 5 at 300 TL. The weak-looking second
  // market horse is still the best coverage pick, so it remains the protected contender.
  const union = buildMarketModelUnion([
    { number: 1, name: 'FAVORI', agf: 45, odds: 1.8, modelShare: 0.4 },
    { number: 2, name: 'ZAYIF', agf: 8, odds: 9.0, modelShare: 0.2 },
    { number: 3, name: 'UCUNCU', agf: 7, odds: 11.0, modelShare: 0.15 }
  ]);
  assert.equal(union.marketFavoriteIndex, 0);
  assert.equal(union.marketContender.number, 2);
  assert.equal(union.ranked.filter((unit) => unit.marketContender).length, 1);
});

test('coupon verification requires exactly six unique race legs', () => {
  const pick = (no) => ({
    no,
    singleEligible: false,
    marketFavoriteIndex: -1,
    marketContenderIndex: -1,
    ranked: [{ number: 1 }, { number: 2 }]
  });
  const plan = { counts: [2, 2, 2, 2, 2, 2], columns: 64, total: 80, budgetCoverageLimited: false };
  assert.equal(verifyCouponPlan([1, 2, 3, 4, 5].map(pick), { ...plan, counts: [2, 2, 2, 2, 2], columns: 32, total: 40 }, 100, 1.25).ok, false);
  assert.equal(verifyCouponPlan([1, 2, 3, 4, 5, 5].map(pick), plan, 100, 1.25).ok, false);
  assert.equal(verifyCouponPlan([1, 2, 3, 4, 5, 6].map(pick), plan, 100, 1.25).ok, true);
});
