(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./pipeline'), require('./coupon-optimizer'), require('./ekuri'));
  } else {
    root.RaceCouponProtection = factory(root.RacePipeline, root.CouponOptimizer, root.RaceEkuri);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (pipeline, coupon, ekuri) {
  const MARKET_CALIBRATION = 0.75;
  const MINIMUM_AGF_MASS = 50;

  function isChaos(pick) {
    return pick?.difficulty?.key === 'chaos' || Number(pick?.difficulty?.leaderShare) <= 0.22;
  }

  // The allocation is coverage-first: every leg starts at one pick and columns are added where
  // they buy the most AGF coverage per column. A strong favourite therefore stays at one or two
  // picks while a wide/chaos leg is pushed to five or six. The model order is never changed, so
  // the first N horses of a leg are still its top N.
  //
  // Two exceptions keep the coupon consistent with its own ranking and with the archive:
  // 1) when the model's #2 is also the market's #2 and the top two AGF horses hold at least 60%
  //    of the leg, the #2 gets a second slot (a 52% favourite leg was cut to one and dropped it);
  // 2) on 1900 m+ dirt races the highest-handicap horse wins 16.9% (1.8x the field) and the model
  //    still ranks it outside the top two 46% of the time, so it may never be dropped by the
  //    allocation. The floor is its model position, so the model order is preserved.
  function singleFloorOf(pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    if (ranked.length <= 1) return 1;
    let floor = 1;
    const agf = ranked.map((unit) => Math.max(0, Number(unit.agf) || 0));
    const mass = agf.reduce((sum, value) => sum + value, 0);
    if (mass > 0) {
      const topTwoShare = ((agf[0] + (agf[1] || 0)) / mass) * 100;
      const marketSecond = [...ranked].sort((a, b) => (Number(b.agf) || 0) - (Number(a.agf) || 0))[1];
      const secondIsMarketSecond = marketSecond && Number(marketSecond.number) === Number(ranked[1]?.number);
      if (topTwoShare >= 60 && secondIsMarketSecond) floor = 2;
    }
    const distance = Number(pick?.distance);
    const surface = String(pick?.surface || '').toLowerCase();
    if (Number.isFinite(distance) && distance >= 1900 && /kum/.test(surface)) {
      let bestHp = -Infinity;
      let bestIndex = -1;
      ranked.forEach((unit, index) => {
        const hp = Number(unit.handicapPoints);
        if (Number.isFinite(hp) && hp > bestHp) {
          bestHp = hp;
          bestIndex = index;
        }
      });
      if (bestIndex >= 0) floor = Math.max(floor, bestIndex + 1);
    }
    return Math.min(floor, ranked.length);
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
      rankingRule: 'top-n'
    };
  }

  function buildLeg(race, rankedUnits, options = {}) {
    let base;
    try {
      base = pipeline.buildCouponLeg(race, rankedUnits, options);
    } catch (error) {
      // Keep the model order even when the legacy leg builder fails: the coupon must never
      // silently fall back to a market/list order that can drop the rank-1 horse.
      base = {
        no: race?.no,
        ranked: Array.isArray(rankedUnits) ? rankedUnits : [],
        marketFavoriteIndex: -1,
        marketContenderIndex: -1,
        marketContenderIndices: [],
        marketFavorite: null,
        marketContender: null,
        coverageCandidate: null,
        coverageCandidateIndex: -1,
        candidateIndex: -1,
        legFallback: true,
        legFallbackReason: error?.message || String(error)
      };
    }
    return protectLeg(base);
  }

  function legsToPicks(openLegs) {
    const legs = Array.isArray(openLegs) ? openLegs : [];
    return pipeline.legsToPicks(legs).map((pick, index) => ({
      ...pick,
      singleEligible: Boolean(pick.singleEligible) && !isChaos(pick),
      raceType: legs[index]?.race?.raceType || legs[index]?.race?.type || legs[index]?.raceType || '',
      distance: Number(legs[index]?.race?.distance) || 0,
      surface: legs[index]?.race?.surface || '',
      fieldSize: Array.isArray(pick.ranked) ? pick.ranked.length : 0
    }));
  }

  // The rule floors are best-effort: when the budget cannot afford them the allocator falls back
  // to one pick per leg instead of refusing the whole pool, so the hard minimum stays one column.
  function getMinimumSafeColumns(picks) {
    return (Array.isArray(picks) ? picks : []).reduce((product) => product * 1, 1);
  }

  // Coverage-first expansion. Every leg starts at one pick; each step adds the horse that buys
  // the most AGF coverage per extra column, so wide/chaos legs absorb the budget and strong
  // favourites stay at one or two picks. The model order is untouched: the first N horses of a
  // leg are always its top N.
  function optimizeCounts(picks, maxColumns) {
    const legs = Array.isArray(picks) ? picks : [];
    if (!legs.length) return null;
    const coverageOf = (ranked, count) => {
      const values = (ranked || []).map((unit) => Math.max(0, Number(unit.agf) || 0));
      const mass = values.reduce((sum, value) => sum + value, 0);
      if (mass > 0) return values.slice(0, count).reduce((sum, value) => sum + value, 0) / mass;
      return Math.min(1, count / Math.max(1, (ranked || []).length));
    };
    const counts = legs.map((pick) => Math.min(singleFloorOf(pick), Math.max(1, pick.ranked?.length || 1)));
    let columns = counts.reduce((product, count) => product * count, 1);
    // When the protective floors do not all fit the budget, relax the largest floor first instead
    // of discarding every floor at once. The old all-or-nothing reset dropped cheap floors too: a
    // single expensive floor (a 1900 m dirt leg whose highest-handicap horse sits at model rank 8)
    // pushed the product over budget, every floor was reset to 1, and a concentrated favourite's
    // model-#2 protection (floor 2) was lost. It also made the plan jump to a different allocation
    // right at the budget boundary (measured: 300 TL covered 6 horses on a leg, 400 TL only 1).
    // Relaxing largest-first keeps the affordable floors and makes the boundary continuous.
    while (columns > maxColumns) {
      let largest = -1;
      for (let index = 0; index < counts.length; index += 1) {
        if (counts[index] > 1 && (largest < 0 || counts[index] > counts[largest])) largest = index;
      }
      if (largest < 0) break;
      columns = (columns / counts[largest]) * (counts[largest] - 1);
      counts[largest] -= 1;
    }
    if (columns > maxColumns) return null;
    for (;;) {
      let best = null;
      for (let index = 0; index < legs.length; index += 1) {
        const ranked = legs[index]?.ranked || [];
        if (counts[index] >= ranked.length) continue;
        const before = coverageOf(ranked, counts[index]);
        const after = coverageOf(ranked, counts[index] + 1);
        if (!(before > 0) || !(after > 0)) continue;
        const nextColumns = (columns / counts[index]) * (counts[index] + 1);
        if (nextColumns > maxColumns) continue;
        const gain = (Math.log(after) - Math.log(before)) / Math.max(0.0001, nextColumns - columns);
        if (!best || gain > best.gain || (gain === best.gain && index < best.index)) {
          best = { index, gain, nextColumns };
        }
      }
      if (!best) break;
      counts[best.index] += 1;
      columns = best.nextColumns;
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
        error: `Girilen bütçe tek kolonluk tabanı karşılamıyor; en az ${floorCost.toFixed(2)} TL (${minimumColumns} kolon) gerekir.`,
        maxColumns,
        minimumColumns,
        referenceBudget
      };
    }
    const allocation = optimizeCounts(legs, maxColumns);
    if (!allocation) {
      return {
        ok: false,
        error: `Girilen bütçe tek kolonluk tabanı karşılamıyor; en az ${floorCost.toFixed(2)} TL (${minimumColumns} kolon) gerekir.`,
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
      rankingRule: 'top-n',
      mode: 'break',
      breakMode: true
    };
    const verification = verifyPlan(legs, plan, budget, unit);
    if (!verification.ok) return { ok: false, error: `Kupon doğrulanamadı: ${verification.error}` };
    return {
      ok: true,
      plan,
      selectedMode: 'guarded',
      modeReason: 'Kupon koruması: model sıralaması sabit; kolonlar en geniş/kaos ayağa yığılır, güçlü favoriler tek-iki ata iner.',
      modeSelection: { mode: 'guarded', reason: 'Koruma kuralları açık.', metrics: null },
      verification
    };
  }

  function planCoupon(picks, budget, unit, mode = 'auto', options = {}) {
    try {
      return planProtected(picks, budget, unit, options);
    } catch (error) {
      return {
        ok: false,
        error: `Kupon koruma katmanı hesaplanamadı: ${error?.message || String(error)}`,
        fallback: true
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
