(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./pipeline'), require('./coupon-optimizer'), require('./ekuri'));
  } else {
    root.RaceCouponProtection = factory(root.RacePipeline, root.CouponOptimizer, root.RaceEkuri);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (pipeline, coupon, ekuri) {
  const CLASSIC = 'classic';
  const PROTECTED = 'protected';
  const MARKET_CALIBRATION = 0.75;
  const MINIMUM_AGF_MASS = 50;

  function normalizeMode(value) {
    return String(value || '').toLocaleLowerCase('tr-TR') === PROTECTED ? PROTECTED : CLASSIC;
  }

  function isChaos(pick) {
    return pick?.difficulty?.key === 'chaos' || Number(pick?.difficulty?.leaderShare) <= 0.22;
  }

  // A single is only legal on a validated banko and never on a chaos leg. Every other leg keeps
  // the safe two-pick floor; the protected mode may only remove horses from the bottom.
  function singleFloorOf(pick) {
    const length = Math.max(1, Number(pick?.ranked?.length) || 1);
    if (length === 1) return 1;
    return pick?.singleEligible && !isChaos(pick) ? 1 : 2;
  }

  function rankUnits(units) {
    return (Array.isArray(units) ? units : [])
      .map((unit, index) => ({ unit, index }))
      .sort((a, b) => Number(b.unit?.score) - Number(a.unit?.score)
        || Number(b.unit?.modelShare) - Number(a.unit?.modelShare)
        || String(a.unit?.name || '').localeCompare(String(b.unit?.name || ''), 'tr-TR')
        || a.index - b.index)
      .map(({ unit }, index) => ({
        ...unit,
        modelRank: index + 1,
        members: (Array.isArray(unit.members) && unit.members.length ? unit.members : [unit])
          .map((horse) => ({ ...horse, modelRank: index + 1 }))
      }));
  }

  function protectLeg(leg) {
    const ranked = rankUnits(leg?.ranked);
    const findAnchor = (anchor) => (anchor
      ? ranked.findIndex((unit) => ekuri.sameSelection(unit, anchor))
      : -1);
    const favoriteIndex = ranked.findIndex((unit) => unit.marketFavorite);
    const contenderIndex = ranked.findIndex((unit) => unit.marketContender);
    const candidateIndex = findAnchor(leg?.coverageCandidate);
    const marketContenderIndices = ranked
      .map((unit, index) => (unit.marketContender ? index : -1))
      .filter((index) => index >= 0);
    return {
      ...leg,
      ranked,
      difficulty: coupon.classifyRaceDifficulty(ranked),
      marketFavoriteIndex: favoriteIndex,
      marketContenderIndex: contenderIndex,
      marketContenderIndices,
      marketFavorite: favoriteIndex >= 0 ? ranked[favoriteIndex] : leg?.marketFavorite,
      marketContender: contenderIndex >= 0 ? ranked[contenderIndex] : leg?.marketContender,
      coverageCandidate: candidateIndex >= 0 ? ranked[candidateIndex] : leg?.coverageCandidate,
      coverageCandidateIndex: candidateIndex,
      candidateIndex,
      marketFloorApplied: false,
      protectionMode: PROTECTED,
      rankingRule: 'top-n'
    };
  }

  function buildLeg(race, rankedUnits, options = {}) {
    const mode = normalizeMode(options.protectionMode);
    const classic = pipeline.buildCouponLeg(race, rankedUnits, options);
    if (mode !== PROTECTED) return classic;
    try {
      return protectLeg(classic);
    } catch (error) {
      return {
        ...classic,
        protectionFallback: true,
        protectionFallbackReason: error?.message || String(error)
      };
    }
  }

  function legsToPicks(openLegs, mode = CLASSIC) {
    const picks = pipeline.legsToPicks(openLegs);
    if (normalizeMode(mode) !== PROTECTED) return picks;
    return picks.map((pick) => ({
      ...pick,
      singleEligible: Boolean(pick.singleEligible) && !isChaos(pick),
      protectionMode: PROTECTED
    }));
  }

  function getMinimumSafeColumns(picks) {
    return (Array.isArray(picks) ? picks : []).reduce((product, pick) => {
      const length = Math.max(1, pick?.ranked?.length || 1);
      return product * Math.min(singleFloorOf(pick), length);
    }, 1);
  }

  // Fixed-order expansion. Every (leg, next pick) step gets one budget-independent value and
  // steps are taken in that order while they fit. A larger budget only appends to the same
  // sequence, so a smaller budget can only remove horses from the bottom of a leg.
  function optimizeCounts(picks, maxColumns) {
    const legs = Array.isArray(picks) ? picks : [];
    if (!legs.length) return null;
    const counts = legs.map((pick) => Math.min(singleFloorOf(pick), Math.max(1, pick.ranked?.length || 1)));
    let columns = counts.reduce((product, count) => product * count, 1);
    if (!Number.isSafeInteger(columns) || columns > maxColumns) return null;
    const steps = [];
    legs.forEach((pick, index) => {
      const ranked = Array.isArray(pick.ranked) ? pick.ranked : [];
      const cumulative = [];
      ranked.forEach((horse, horseIndex) => {
        cumulative[horseIndex] = (cumulative[horseIndex - 1] || 0) + Number(horse.modelShare || 0);
      });
      const coverage = Math.max(0, Math.min(100, Number(pick.independentCoverage) || 50));
      const allocationPriority = 1 + (100 - coverage) / 100;
      const shape = coupon.scoreShape(ranked);
      const chaos = isChaos(pick);
      const chaosTarget = chaos ? Math.min(3, ranked.length) : 0;
      const chaosSeverity = chaos
        ? Math.max(0, 1 - (Number(pick.difficulty?.leaderShare) || 0.22) / 0.22)
        : 0;
      for (let count = counts[index]; count < ranked.length; count += 1) {
        const before = Math.max(Number.EPSILON, Math.min(1, cumulative[count - 1] || 0));
        const after = Math.max(Number.EPSILON, Math.min(1, cumulative[count] || 0));
        const nextCount = count + 1;
        let value = allocationPriority * (Math.log(after) - Math.log(before));
        if (Number.isInteger(pick.coverageCandidateIndex) && pick.coverageCandidateIndex === count) {
          value += Math.max(0, Number(pick.coverageBonus) || 0);
        }
        if (shape.trap && nextCount === Math.min(4, ranked.length)) value += 0.35;
        if (shape.uncertain && nextCount === Math.min(4, ranked.length)) value += 0.2;
        if (nextCount > 2) value -= shape.trap ? 0.04 : 0.14;
        if (chaos && nextCount === chaosTarget) value += 0.3 + 0.2 * chaosSeverity;
        steps.push({ index, count, value });
      }
    });
    steps.sort((a, b) => b.value - a.value || a.index - b.index || a.count - b.count);
    for (const step of steps) {
      if (counts[step.index] !== step.count) continue;
      const nextColumns = (columns / counts[step.index]) * (counts[step.index] + 1);
      if (nextColumns > maxColumns) continue;
      counts[step.index] += 1;
      columns = nextColumns;
    }
    return { counts, columns };
  }

  function legCoverage(picks, counts) {
    const marketCoverageByLeg = counts.map((count, index) => coupon.marketCoverage(picks[index]?.ranked, count));
    const coverageByLeg = counts.map((count, index) => Math.min(1, (picks[index]?.ranked || [])
      .slice(0, count)
      .reduce((sum, unit) => sum + Math.max(0, Number(unit.modelShare) || 0), 0)));
    const marketMass = picks.map((pick) => (pick?.ranked || [])
      .reduce((sum, unit) => sum + Math.max(0, Number(unit.agf) || 0), 0));
    const marketUsable = marketMass.every((mass) => mass >= MINIMUM_AGF_MASS)
      && marketCoverageByLeg.every((value) => Number.isFinite(value) && value > 0);
    const probabilityByLeg = marketUsable
      ? marketCoverageByLeg.map((value) => Math.min(1, value / 100))
      : coverageByLeg;
    const calibration = marketUsable ? MARKET_CALIBRATION : 1;
    const pickedAgf = counts.map((count, index) => {
      const values = (picks[index]?.ranked || []).slice(0, count)
        .map((unit) => (Array.isArray(unit?.members) && unit.members.length
          ? unit.members.reduce((sum, member) => sum + Math.max(0, Number(member.agf) || 0), 0)
          : Math.max(0, Number(unit?.agf) || 0)))
        .filter((value) => Number.isFinite(value) && value > 0);
      return values.length ? { best: Math.max(...values), worst: Math.min(...values) } : null;
    });
    const payoutRange = marketUsable && pickedAgf.every(Boolean)
      ? {
        best: pickedAgf.reduce((product, leg) => product * (leg.best / 100), 1),
        worst: pickedAgf.reduce((product, leg) => product * (leg.worst / 100), 1)
      }
      : null;
    return {
      marketCoverageByLeg,
      coverageByLeg,
      payoutRange,
      sixLegProbability: probabilityByLeg.reduce((product, value) => product * value, 1) * calibration
    };
  }

  function verifyPlan(picks, plan, budget, unit) {
    const legs = Array.isArray(picks) ? picks : [];
    const counts = Array.isArray(plan?.counts) ? plan.counts : [];
    if (legs.length !== 6 || counts.length !== legs.length) return { ok: false, error: 'Kupon 6 ayak olmalıdır.' };
    const raceNumbers = legs.map((leg) => Number(leg?.no));
    if (raceNumbers.every(Number.isSafeInteger) && new Set(raceNumbers).size !== raceNumbers.length) {
      return { ok: false, error: 'Kupon ayaklarında tekrarlanan koşu var.' };
    }
    const columns = counts.reduce((product, count) => product * count, 1);
    if (!Number.isSafeInteger(columns) || columns <= 0) return { ok: false, error: 'Kolon sayısı geçersiz.' };
    if (Number.isFinite(Number(plan.columns)) && Number(plan.columns) !== columns) return { ok: false, error: 'Kolon sayısı tutarsız.' };
    const total = Math.round(columns * Number(unit) * 100) / 100;
    if (!Number.isFinite(total) || total < 0) return { ok: false, error: 'Kupon tutarı geçersiz.' };
    if (Number.isFinite(Number(plan.total)) && Math.abs(Number(plan.total) - total) > 0.009) return { ok: false, error: 'Kupon tutarı tutarsız.' };
    if (Number.isFinite(Number(budget)) && Number(budget) > 0 && total > Number(budget) + 1e-9) return { ok: false, error: 'Kupon tutarı bütçeyi aşıyor.' };
    for (let index = 0; index < legs.length; index += 1) {
      const count = counts[index];
      const ranked = Array.isArray(legs[index].ranked) ? legs[index].ranked : [];
      if (!Number.isInteger(count) || count < 1 || count > ranked.length) return { ok: false, error: `${index + 1}. ayak seçim sayısı geçersiz.` };
      const minimum = Math.min(singleFloorOf(legs[index]), Math.max(1, ranked.length));
      if (count < minimum) {
        return { ok: false, error: `${index + 1}. ayak tek ata indirildi; tek at yalnızca doğrulanmış bankoda (ve kaos olmayan ayakta) kullanılabilir.` };
      }
    }
    return { ok: true, columns, total };
  }

  function planProtected(picks, budget, unit, options = {}) {
    if (!Number.isFinite(unit) || unit <= 0) return { ok: false, error: 'Kolon fiyatı sıfırdan büyük olmalıdır.' };
    const legs = Array.isArray(picks) ? picks : [];
    if (!legs.length) return { ok: false, error: 'Kupon için ayak bulunamadı.' };
    if (legs.some((pick) => !Array.isArray(pick?.ranked) || !pick.ranked.length)) {
      return { ok: false, error: 'Açık ayaklardan birinde koşabilir at bulunamadı.' };
    }
    const referenceBudget = Number.isFinite(Number(budget)) && Number(budget) > 0 ? Number(budget) : 0;
    const rawColumnLimit = referenceBudget > 0 ? referenceBudget / unit : Number.POSITIVE_INFINITY;
    const maxColumns = Number.isFinite(rawColumnLimit)
      ? Math.floor(rawColumnLimit + Number.EPSILON * Math.max(1, Math.abs(rawColumnLimit)) * 4)
      : Number.MAX_SAFE_INTEGER;
    const minimumColumns = getMinimumSafeColumns(legs);
    const floorCost = Math.round(minimumColumns * unit * 100) / 100;
    if (maxColumns < minimumColumns) {
      return {
        ok: false,
        error: `Girilen bütçe güvenli tabanı karşılamıyor. Kaos/doğrulanmamış ayaklara tek at yazılamaz; en az ${floorCost.toFixed(2)} TL (${minimumColumns} kolon) gerekir.`,
        maxColumns,
        minimumColumns,
        referenceBudget
      };
    }
    const allocation = optimizeCounts(legs, maxColumns);
    if (!allocation) {
      return {
        ok: false,
        error: `Girilen bütçe güvenli tabanı karşılamıyor; en az ${floorCost.toFixed(2)} TL (${minimumColumns} kolon) gerekir.`,
        maxColumns,
        minimumColumns,
        referenceBudget
      };
    }
    const counts = allocation.counts;
    const columns = counts.reduce((product, count) => product * count, 1);
    const total = Math.round(columns * unit * 100) / 100;
    legs.forEach((pick, index) => { pick.count = counts[index]; });
    const coverage = legCoverage(legs, counts);
    const plan = {
      counts,
      columns,
      total,
      maxColumns,
      minimumColumns,
      referenceBudget,
      budgetExceeded: referenceBudget > 0 && total > referenceBudget,
      budgetNarrowed: counts.some((count, index) => count < (legs[index]?.ranked?.length || 0)),
      budgetCoverageLimited: false,
      ...coverage,
      protectionMode: PROTECTED,
      rankingRule: 'top-n',
      breakMode: Boolean(options.breakMode)
    };
    const verification = verifyPlan(legs, plan, budget, unit);
    if (!verification.ok) return { ok: false, error: `Kupon doğrulanamadı: ${verification.error}` };
    return {
      ok: true,
      plan,
      selectedMode: PROTECTED,
      modeReason: 'Standart Koruma Modu (V-B): model sıralaması sabit, bütçe yalnızca en alttan eler, kaos ayağa tek at yazılmaz.',
      modeSelection: { mode: PROTECTED, reason: 'Koruma kuralları açık.', metrics: null },
      verification,
      protectionMode: PROTECTED
    };
  }

  function planCoupon(picks, budget, unit, mode = 'auto', options = {}) {
    const protectionMode = normalizeMode(options.protectionMode);
    if (protectionMode !== PROTECTED) return pipeline.planCoupon(picks, budget, unit, mode, options);
    try {
      const protectedPlan = planProtected(picks, budget, unit, options);
      if (protectedPlan.ok) return protectedPlan;
      return protectedPlan;
    } catch (error) {
      const fallback = pipeline.planCoupon(picks, budget, unit, mode, options);
      return {
        ...fallback,
        protectionMode: PROTECTED,
        fallback: true,
        fallbackReason: error?.message || String(error),
        modeReason: `Koruma katmanı hata verdi; klasik kurguya düşüldü: ${error?.message || String(error)}`
      };
    }
  }

  // Cross-call guard: the protected planner is monotone by construction, but a future change
  // must not silently shrink a leg when the budget grows. The UI can log or refuse this.
  function budgetScalingViolations(previousCounts, nextCounts) {
    const previous = Array.isArray(previousCounts) ? previousCounts : [];
    const next = Array.isArray(nextCounts) ? nextCounts : [];
    return next.map((count, index) => ({
      index,
      previous: Number(previous[index]),
      next: Number(count)
    })).filter((entry) => Number.isFinite(entry.previous) && Number.isFinite(entry.next) && entry.next < entry.previous);
  }

  return {
    CLASSIC,
    PROTECTED,
    normalizeMode,
    isChaos,
    singleFloorOf,
    rankUnits,
    protectLeg,
    buildLeg,
    legsToPicks,
    getMinimumSafeColumns,
    optimizeCounts,
    planProtected,
    planCoupon,
    verifyPlan,
    budgetScalingViolations
  };
});
