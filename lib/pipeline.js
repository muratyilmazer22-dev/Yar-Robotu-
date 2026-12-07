(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./coupon-optimizer'),
      require('./ekuri'),
      require('../scoring'),
      require('../parser')
    );
  } else {
    root.RacePipeline = factory(root.CouponOptimizer, root.RaceEkuri, root.RaceScoring, root.RaceParser);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (coupon, ekuri, scoring, parser) {
  // Ordered description of the deterministic analysis pipeline. Each stage names the module and
  // entry point that actually runs it; lib/pipeline.test.js fails if the manifest drifts.
  const ANALYSIS_STAGES = [
    { key: 'parse', file: 'parser.js', entry: 'parseRacesDetailed', role: 'Bülteni koşu ve at satırlarına çözer.' },
    { key: 'score', file: 'scoring.js', entry: 'analyzeBulletinRace', role: 'Ağırlıklı skoru ve kalibre olasılığı üretir.' },
    { key: 'units', file: 'lib/ekuri.js', entry: 'selectionUnits', role: 'Eküri gruplarını seçim birimlerine çevirir.' },
    { key: 'prioritize', file: 'lib/coupon-optimizer.js', entry: 'prioritizeCoverageCandidate', role: 'Piyasa ve kapsam adayını önceliklendirir.' },
    { key: 'floor', file: 'lib/coupon-optimizer.js', entry: 'applyCouponMarketFloor', role: 'Piyasa favorisini korur.' },
    { key: 'classify', file: 'lib/coupon-optimizer.js', entry: 'classifyRaceDifficulty', role: 'Ayak zorluğunu sınıflandırır.' },
    { key: 'mode', file: 'lib/coupon-optimizer.js', entry: 'selectCouponMode', role: 'Dengeli veya 6/6 avcısı modunu seçer.' },
    { key: 'plan', file: 'lib/coupon-optimizer.js', entry: 'getFlexibleCouponPlan', role: 'Bütçe içinde kolon dağıtır.' },
    { key: 'verify', file: 'lib/coupon-optimizer.js', entry: 'verifyCouponPlan', role: 'Kolon, tutar ve bütçe değişmezlerini doğrular.' }
  ];

  function buildCouponLeg(race, rankedUnits, options = {}) {
    const marketFirst = Boolean(options.marketFirst);
    const prioritized = coupon.prioritizeCoverageCandidate(rankedUnits, { foreignContext: Boolean(options.foreignContext) });
    const floored = coupon.applyCouponMarketFloor(prioritized.ranked, { marketFirst });
    const contenderIndex = floored.ranked.findIndex((unit) => unit.marketContender);
    return {
      race,
      difficulty: coupon.classifyRaceDifficulty(prioritized.ranked),
      ...prioritized,
      ranked: floored.ranked,
      marketFavorite: floored.marketFavorite || prioritized.marketFavorite,
      marketFavoriteIndex: floored.marketFavorite ? floored.marketFavoriteIndex : prioritized.marketFavoriteIndex,
      marketContender: floored.marketContender || prioritized.marketContender,
      marketContenderIndex: contenderIndex >= 0 ? contenderIndex : -1,
      marketContenderIndices: floored.ranked.map((unit, index) => unit.marketContenderEligible ? index : -1).filter((index) => index >= 0),
      coverageCandidate: prioritized.candidate,
      coverageCandidateIndex: floored.coverageCandidateIndex >= 0 ? floored.coverageCandidateIndex : prioritized.candidateIndex,
      marketFloorApplied: Boolean(floored.marketFloorApplied),
      marketShortlistApplied: Boolean(floored.marketShortlistApplied),
      marketShortlistSize: Number(floored.marketShortlistSize) || 0,
      marketFirst
    };
  }

  function legsToPicks(openLegs) {
    return openLegs.map(({ race, ranked, candidate, candidateIndex, marketFavorite, marketFavoriteIndex, marketContender, marketContenderIndex, marketContenderIndices, difficulty, marketFloorApplied, marketShortlistApplied, marketShortlistSize, marketFirst }) => ({
      no: race.no,
      ranked,
      difficulty,
      marketFavorite,
      marketFavoriteIndex,
      marketContender,
      marketContenderIndex,
      marketContenderIndices,
      coverageCandidate: candidate,
      coverageCandidateIndex: candidateIndex,
      coverageBonus: candidate ? coupon.SURPRISE_COVERAGE_UTILITY_BONUS : 0,
      marketFloorApplied,
      marketShortlistApplied,
      marketShortlistSize,
      marketFirst,
      count: 1,
      singleEligible: coupon.isValidatedSingle(ranked)
    }));
  }

  function planCoupon(picks, budget, unit, mode = 'auto', options = {}) {
    const modeSelection = mode === 'auto'
      ? coupon.selectCouponMode(picks, budget, unit)
      : { mode, reason: '' };
    let selectedMode = modeSelection.mode;
    let modeReason = modeSelection.reason;
    let plan = selectedMode === 'sixHunter'
      ? coupon.getSixHunterPlan(picks, budget, unit)
      : coupon.getFlexibleCouponPlan(picks, budget, unit);
    if (plan.error && selectedMode === 'sixHunter') {
      const fallback = coupon.getFlexibleCouponPlan(picks, budget, unit);
      if (!fallback.error) {
        plan = fallback;
        selectedMode = 'balanced';
        modeReason = `${modeSelection.reason} 6/6 avcısı planı uygulanamadı; dengeli plana geçildi.`.trim();
      }
    }
    if (plan.error) return { ok: false, error: plan.error };
    if (options.smallSix === 'form' || options.smallSix === 'form+surprise' || options.smallSix === 'surprise') {
      const wildcardPlan = coupon.applyFormWildcard(picks, plan, budget, unit, true);
      const wildcardVerification = coupon.verifyCouponPlan(picks, wildcardPlan, budget, unit);
      if (wildcardVerification.ok) plan = wildcardPlan;
    }
    if (options.smallSix === 'form+surprise' || options.smallSix === 'surprise') {
      const surpriseCount = Number(options.surpriseCount) > 0 ? Number(options.surpriseCount) : 2;
      const surprisePlan = coupon.applySurpriseWildcard(picks, plan, budget, unit, { count: surpriseCount });
      const surpriseVerification = coupon.verifyCouponPlan(picks, surprisePlan, budget, unit);
      if (surpriseVerification.ok) plan = surprisePlan;
    }
    picks.forEach((pick, index) => { pick.count = plan.counts[index]; });
    const verification = coupon.verifyCouponPlan(picks, plan, budget, unit);
    if (!verification.ok) return { ok: false, error: `Kupon doğrulanamadı: ${verification.error}` };
    return { ok: true, plan, selectedMode, modeReason, modeSelection, verification };
  }

  function runAnalysisPipeline(input, options = {}) {
    const detailed = options.races
      ? { races: options.races, warnings: [] }
      : parser.parseRacesDetailed(String(input || ''));
    const modelWeights = options.modelWeights || scoring.BASE_WEIGHTS;
    const scoreFn = options.scoreFn || ((race) => scoring.analyzeBulletinRace(race, [], { modelWeights }));
    const rankings = detailed.races.map((race) => scoreFn(race));
    const legs = detailed.races.map((race, index) => buildCouponLeg(
      race,
      ekuri.selectionUnits(rankings[index]),
      {
        foreignContext: typeof options.foreignContext === 'function' ? options.foreignContext(race) : options.foreignContext,
        marketFirst: options.marketFirst
      }
    ));
    const picks = legsToPicks(legs);
    const planned = planCoupon(picks, options.budget, options.unit, options.mode || 'auto');
    return { races: detailed.races, warnings: detailed.warnings, rankings, legs, picks, ...planned };
  }

  return { ANALYSIS_STAGES, buildCouponLeg, legsToPicks, planCoupon, runAnalysisPipeline };
});
