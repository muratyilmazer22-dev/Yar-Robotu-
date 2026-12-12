(function (root, factory) {
  const optimizer = factory();
  if (typeof module === 'object' && module.exports) module.exports = optimizer;
  else root.CouponOptimizer = optimizer;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const SINGLE_GAP_THRESHOLD = 12.5;
  const MIN_SINGLE_COVERAGE = 50;
  const MIN_SINGLE_AGF = 35;
  const MIN_SINGLE_MARKET_PROBABILITY = 0.4;

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }

  const UNIT_PRICE_RULES = [
    { pattern: /finger\s*lakes/i, price: 1.75, label: "Finger Lakes 4'lü Ganyan" },
    { pattern: /san\s*isidro/i, price: 1.00, label: "San Isidro 6'lı Ganyan" },
    { pattern: /tjk|t[uü]rkiye|turkey|istanbul|ankara|izmir|bursa|adana|konya|antalya|elaz[iı][gğ]|diyarbak[iı]r|[sş]anl[iı]urfa/i, price: 1.25, label: "TJK 6'lı Ganyan" }
  ];

  function recommendedUnitPrice(venueText, options = {}) {
    const text = String(venueText || "")
      .toLocaleLowerCase("tr-TR")
      .replace(/ı/g, "i")
      .replace(/i̇/g, "i");
    const rule = UNIT_PRICE_RULES.find((item) => item.pattern.test(text));
    if (rule) return { price: rule.price, label: rule.label };
    // A foreign meeting has no TJK pool: its column costs 1.00 TL. The TJK 1.25 TL default
    // used to apply here too, so a 64 TL budget bought only 51 columns and the planner fell
    // back to 32 columns instead of the 64 columns the user asked for.
    if (options.foreign) return { price: 1.00, label: "Yabancı 6'lı Ganyan" };
    return { price: 1.25, label: "TJK 6'lı Ganyan (varsayılan)" };
  }

  function isRecommendedUnitPrice(venueText, value, options = {}) {
    const text = String(value ?? "").trim();
    if (!text) return false;
    const price = Number(text.replace(",", "."));
    return Number.isFinite(price) && Math.abs(recommendedUnitPrice(venueText, options).price - price) < 0.005;
  }

  function scoreShape(ranked) {
    const scores = (Array.isArray(ranked) ? ranked : [])
      .map((unit) => Number(unit?.score))
      .filter(Number.isFinite)
      .sort((a, b) => b - a);
    if (scores.length < 2) return { leaderGap: null, packSpread: null, trap: false, uncertain: false, clear: false };
    const leaderGap = scores[0] - scores[1];
    const fifth = scores[Math.min(4, scores.length - 1)];
    const packSpread = scores[1] - fifth;
    const secondThirdGap = scores.length > 2 ? scores[1] - scores[2] : null;
    return {
      leaderGap,
      packSpread,
      secondThirdGap,
      trap: leaderGap >= 20 && packSpread <= 15 && (secondThirdGap === null || secondThirdGap <= 5),
      uncertain: leaderGap < 12,
      clear: leaderGap >= 25 && packSpread > 20
    };
  }

  function marketCoverage(ranked, count) {
    const values = (Array.isArray(ranked) ? ranked : [])
      .map((unit) => Number(unit?.agf))
      .filter((value) => Number.isFinite(value) && value > 0)
      .sort((a, b) => b - a);
    const total = values.reduce((sum, value) => sum + value, 0);
    if (!(total > 0)) return null;
    const covered = values.slice(0, Math.max(1, Number(count) || 1)).reduce((sum, value) => sum + value, 0);
    return Math.round((covered / total) * 100);
  }

  // The model shares are shrunk toward uniform, so their product understates a coupon's real
  // 6/6 chance about fivefold on the archive; the market share lands within ~1.4x. AGF is a
  // pick-six preference share rather than a calibrated probability and longshot coverage reads
  // optimistic (favourite-longshot bias), so the market product is shrunk by the same 0.75 the
  // per-race probabilities use. Measured on 1,120 archive coupons: 1.39x before, 1.04x after,
  // stable across a date split (1.31x train / 1.55x test before). Only the displayed number
  // uses the market; allocation keeps the model shares.
  const MARKET_CALIBRATION = 0.75;
  const MINIMUM_AGF_MASS = 50;
  // TJK keeps this share of the stake. Calibrated on three published pools: 09.12.2026
  // Istanbul 1st Altili (AGF product 3.5834e-5, published payout 16,576 TL) implies 52.48%,
  // and the same constant gives plausible AGF products for 08.12.2026 Adana 1st/2nd
  // (6.84e-6 / 6.26e-5). Expected return per coupon is (1 - takeout) x cost, whatever the picks.
  const STAKE_TAKEOUT = 0.525;

  function legCoverage(picks, counts, coverageOf) {
    const marketCoverageByLeg = counts.map((count, index) => marketCoverage(picks[index]?.ranked, count));
    const coverageByLeg = counts.map((count, index) => (coverageOf
      ? coverageOf(picks[index]?.ranked, count)
      : Math.min(1, (picks[index]?.ranked || []).slice(0, count)
        .reduce((sum, horse) => sum + Math.max(0, Number(horse.modelShare) || 0), 0))));
    // Mixing a market-based leg with a model-based leg multiplies two different scales, and a leg
    // with almost no AGF normalises over a near-empty pool. AGF is a share of the coupon pool, so a
    // complete leg sums to about 100 (archive median 100, bimodal: 0 or ~100); the market is used
    // only when every leg carries at least half of that mass, otherwise the coupon uses the model.
    const marketMass = picks.map((pick) => (pick?.ranked || [])
      .reduce((sum, unit) => sum + Math.max(0, Number(unit.agf) || 0), 0));
    const marketUsable = marketMass.every((mass) => mass >= MINIMUM_AGF_MASS)
      && marketCoverageByLeg.every((value) => Number.isFinite(value) && value > 0);
    const probabilityByLeg = marketUsable
      ? marketCoverageByLeg.map((value) => Math.min(1, value / 100))
      : coverageByLeg;
    const calibration = marketUsable ? MARKET_CALIBRATION : 1;
    // Payout if the coupon hits: unit x (1 - takeout) / product of the winners' AGF. The coupon's
    // own picks bracket the range - the strongest pick of each leg (crowded, pays little) and the
    // weakest (a longshot combination, pays a lot). Needs a complete market, like the probability.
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

  function applyFormWildcard(picks, plan, budget, unit, enabled = true) {
    if (!enabled || !plan || !Array.isArray(plan.counts) || !Array.isArray(picks)) {
      return { ...(plan || {}), wildcardApplied: false, wildcardByLeg: [] };
    }
    const price = Number(unit);
    if (!Number.isFinite(price) || price <= 0) return { ...plan, wildcardApplied: false, wildcardByLeg: [] };
    const referenceBudget = Number(budget) > 0 ? Number(budget) : 0;
    const counts = plan.counts.map((count) => Number(count) || 0);
    const candidates = picks.map((pick, index) => {
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      const current = counts[index] || 0;
      const candidate = ranked
        .map((horse, rank) => ({ horse, rank }))
        .filter(({ horse, rank }) => rank >= current && horse?.signal === 'Sinyaller uyumlu' && Number.isFinite(horse?.features?.form))
        .sort((a, b) => (Number(b.horse.features.form) - Number(a.horse.features.form))
          || (Number(b.horse.features.bestTimeFit) || 0) - (Number(a.horse.features.bestTimeFit) || 0))[0];
      return candidate ? {
        index,
        no: pick.no,
        rank: candidate.rank,
        number: candidate.horse.number,
        name: candidate.horse.name,
        form: Number(candidate.horse.features.form),
        coverage: Number(plan.marketCoverageByLeg?.[index]) || 0
      } : null;
    }).filter(Boolean).sort((a, b) => a.coverage - b.coverage || b.form - a.form);
    const applied = [];
    for (const candidate of candidates) {
      const current = counts[candidate.index] || 0;
      const next = Math.max(current, candidate.rank + 1);
      if (next <= current) continue;
      const tentative = [...counts];
      tentative[candidate.index] = next;
      const nextColumns = tentative.reduce((product, count) => product * count, 1);
      const nextTotal = Math.round(nextColumns * price * 100) / 100;
      if (referenceBudget > 0 && nextTotal > referenceBudget) continue;
      counts[candidate.index] = next;
      applied.push({ ...candidate, type: 'form', added: true });
    }
    const columns = counts.reduce((product, count) => product * count, 1);
    const total = Math.round(columns * price * 100) / 100;
    const { marketCoverageByLeg, coverageByLeg, payoutRange, sixLegProbability } = legCoverage(picks, counts);
    picks.forEach((pick, index) => { pick.count = counts[index]; });
    return {
      ...plan,
      counts,
      columns,
      total,
      marketCoverageByLeg,
      coverageByLeg,
      payoutRange,
      sixLegProbability,
      budgetNarrowed: counts.some((count, index) => count < (picks[index]?.ranked?.length || 0)),
      budgetExceeded: referenceBudget > 0 && total > referenceBudget,
      wildcardApplied: applied.length > 0,
      wildcardByLeg: applied
    };
  }

  function applySurpriseWildcard(picks, plan, budget, unit, options = {}) {
    const enabled = options.enabled !== false;
    const count = Math.max(1, Math.min(6, Number(options.count) || 2));
    if (!enabled || !plan || !Array.isArray(plan.counts) || !Array.isArray(picks)) {
      return { ...(plan || {}), surpriseApplied: false, surpriseByLeg: [] };
    }
    const price = Number(unit);
    if (!Number.isFinite(price) || price <= 0) return { ...plan, surpriseApplied: false, surpriseByLeg: [] };
    const referenceBudget = Number(budget) > 0 ? Number(budget) : 0;
    const counts = plan.counts.map((value) => Number(value) || 0);
    const applied = [];
    const candidates = picks.map((pick, index) => {
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      const current = counts[index] || 0;
      const horses = ranked
        .map((horse, rank) => ({ horse, rank }))
        .filter(({ horse, rank }) => rank >= current && horse?.signal === 'Sürpriz adayı')
        .sort((a, b) => (Number(b.horse.score) || 0) - (Number(a.horse.score) || 0)
          || (Number(b.horse.features?.form) || 0) - (Number(a.horse.features?.form) || 0))
        .slice(0, count);
      return horses.length ? { index, no: pick.no, horses, coverage: Number(plan.marketCoverageByLeg?.[index]) || 0 } : null;
    }).filter(Boolean).sort((a, b) => a.coverage - b.coverage);
    for (const candidate of candidates) {
      for (const { horse, rank } of candidate.horses) {
        const current = counts[candidate.index] || 0;
        const next = Math.max(current, rank + 1);
        if (next <= current) continue;
        const tentative = [...counts];
        tentative[candidate.index] = next;
        const nextColumns = tentative.reduce((product, value) => product * value, 1);
        const nextTotal = Math.round(nextColumns * price * 100) / 100;
        if (referenceBudget > 0 && nextTotal > referenceBudget) continue;
        counts[candidate.index] = next;
        applied.push({
          index: candidate.index,
          no: candidate.no,
          rank,
          number: horse.number,
          name: horse.name,
          score: Number(horse.score),
          form: Number(horse.features?.form),
          type: 'surprise',
          added: true
        });
      }
    }
    const columns = counts.reduce((product, value) => product * value, 1);
    const total = Math.round(columns * price * 100) / 100;
    const { marketCoverageByLeg, coverageByLeg, payoutRange, sixLegProbability } = legCoverage(picks, counts);
    picks.forEach((pick, index) => { pick.count = counts[index]; });
    return {
      ...plan,
      counts,
      columns,
      total,
      marketCoverageByLeg,
      coverageByLeg,
      payoutRange,
      sixLegProbability,
      budgetNarrowed: counts.some((value, index) => value < (picks[index]?.ranked?.length || 0)),
      budgetExceeded: referenceBudget > 0 && total > referenceBudget,
      surpriseApplied: applied.length > 0,
      surpriseByLeg: applied,
      wildcardByLeg: [...(plan.wildcardByLeg || []), ...applied],
      wildcardApplied: Boolean(plan.wildcardApplied) || applied.length > 0
    };
  }

  function requiredBudgetForPicks(plan, legIndex, targetCount, unit) {
    const counts = plan?.counts;
    const columns = Number(plan?.columns);
    const price = Number(unit);
    if (!Array.isArray(counts) || !Number.isFinite(columns) || columns <= 0 || !Number.isFinite(price) || price <= 0) return null;
    const current = Number(counts[legIndex]);
    const target = Number(targetCount);
    if (!Number.isFinite(current) || current <= 0 || !Number.isFinite(target) || target <= current) return null;
    const nextColumns = Math.round(columns / current * target);
    return { columns: nextColumns, total: Math.round(nextColumns * price * 100) / 100 };
  }

  function coverageCost(plan, targetCount, unit) {
    const counts = plan?.counts;
    const price = Number(unit);
    const target = Number(targetCount);
    if (!Array.isArray(counts) || !counts.length || !Number.isFinite(price) || price <= 0 || !Number.isFinite(target) || target < 1) return null;
    const columns = counts.reduce((product, count) => product * Math.max(Number(count) || 0, Math.floor(target)), 1);
    if (!Number.isFinite(columns) || columns <= 0) return null;
    return { target: Math.floor(target), columns, total: Math.round(columns * price * 100) / 100 };
  }

  function classifyRaceDifficulty(ranked) {
    const horses = Array.isArray(ranked) ? ranked : [];
    const shares = horses.map((horse) => Number(horse?.modelShare)).filter((share) => Number.isFinite(share) && share >= 0);
    if (!shares.length) return { key: 'unknown', label: 'Belirsiz', entropy: null, leaderShare: null };
    const total = shares.reduce((sum, share) => sum + share, 0);
    if (!(total > 0)) return { key: 'unknown', label: 'Belirsiz', entropy: null, leaderShare: null };
    const normalized = shares.map((share) => share / total).sort((a, b) => b - a);
    const leaderShare = normalized[0];
    const secondShare = normalized[1] || 0;
    const topTwoShare = leaderShare + secondShare;
    const topThreeShare = topTwoShare + (normalized[2] || 0);
    const entropy = normalized.length > 1
      ? -normalized.reduce((sum, share) => sum + (share > 0 ? share * Math.log(share) : 0), 0) / Math.log(normalized.length)
      : 0;
    const independentCoverage = clamp(Number(horses[0]?.independentCoverage) || 0, 0, 100);
    const shape = scoreShape(horses);
    const marketAgf = horses.map((horse) => Number(horse?.agf)).filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => b - a);
    const marketTotal = marketAgf.reduce((sum, value) => sum + value, 0);
    const marketTopThreeShare = marketTotal ? marketAgf.slice(0, 3).reduce((sum, value) => sum + value, 0) / marketTotal : null;
    const marketWide = marketTopThreeShare !== null && marketTopThreeShare < 0.7;
    const metrics = { entropy, leaderShare, secondShare, topTwoShare, topThreeShare, marketTopThreeShare };
    // Probabilities are already shrunk toward uniform, so thresholds must be read on that scale:
    // in an 8+ runner field even a dominant favourite tops out near 0.34 and entropy stays > 0.9.
    // Difficulty is therefore defined by how much win mass a few picks actually cover.
    if (independentCoverage < 25 || (normalized.length >= 6 && topThreeShare < 0.5)) {
      return { key: 'chaos', label: 'Kaos ayak', ...metrics, ...shape };
    }
    if (shape.trap) {
      return { key: 'trap', label: 'Tuzak ayak', ...metrics, ...shape };
    }
    if (leaderShare >= 0.34 && leaderShare - secondShare >= 0.08 && independentCoverage >= 55 && !marketWide) {
      return { key: 'easy', label: 'Daha net ayak', ...metrics, ...shape };
    }
    return { key: 'hard', label: 'Zorlu ayak', ...metrics, ...shape };
  }

  function getAllocationPriority(pick) {
    const leader = pick.ranked?.[0];
    if (!leader) return 1;
    const coverageConfidence = clamp(Number(leader.independentCoverage) || 0, 0, 100) / 100;
    const difficultyPriority = pick.difficulty?.key === 'chaos' ? 1.2 : pick.difficulty?.key === 'trap' ? 1.25 : pick.difficulty?.key === 'hard' ? 1.1 : pick.difficulty?.key === 'easy' ? 0.9 : 1;
    const market = marketCoverage(pick.ranked, 2);
    const marketPriority = market === null ? 1 : 1 + (100 - market) / 100;
    return (1 + (1 - coverageConfidence)) * difficultyPriority * marketPriority;
  }

  function isChaosLeg(pick) {
    return pick?.difficulty?.key === 'chaos';
  }

  const SURPRISE_COVERAGE_UTILITY_BONUS = 0.08;

  function getSurpriseEvidence(unit) {
    const members = Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit];
    return members
      .filter((horse) => horse?.signal === 'Sürpriz adayı')
      .map((horse) => {
        const independentCoverage = clamp(Number(horse.independentCoverage) || 0, 0, 100);
        const coverage = clamp(Number(horse.coverage) || 0, 0, 100);
        const performanceScore = Number(horse.performanceScore);
        const marketScore = Number(horse.marketScore);
        const edge = performanceScore - marketScore;
        if (independentCoverage < 35 || coverage < 40 || !Number.isFinite(edge) || edge < 12) return null;
        const agf = Number(horse.agf);
        const rating = Number(horse.features?.rating);
        const origin = ['pedigree', 'trackFit', 'distanceFit'].map((key) => Number(horse.features?.[key])).filter(Number.isFinite);
        const originScore = origin.length ? origin.reduce((sum, value) => sum + value, 0) / origin.length : null;
        const lowAgf = !Number.isFinite(agf) || agf <= 15;
        const strongFundamentals = (Number.isFinite(rating) && rating >= 70) || (originScore !== null && originScore >= 65);
        if (!lowAgf || !strongFundamentals) return null;
        return { horse, edge, strength: edge * Math.sqrt(independentCoverage * coverage) / 100 };
      })
      .filter(Boolean)
      .sort((a, b) => b.strength - a.strength)[0] || null;
  }

  function getStrongMarketFavorite(unit, oddsRanks) {
    const members = Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit];
    const horse = members.find((candidate) => {
      const marketRank = Number(candidate?.marketRank);
      const oddsRank = Number(oddsRanks?.get(candidate));
      const isFavorite = marketRank === 1 || oddsRank === 1;
      const agf = Number(candidate?.agf);
      const odds = Number(candidate?.odds);
      const shortOdds = odds > 0 && odds <= 3;
      if (!isFavorite || !(agf >= 25 || shortOdds)) return false;
      const lowAgfShortOdds = shortOdds && !(agf >= 25);
      return Number(candidate?.modelRank) <= (lowAgfShortOdds ? 4 : 2)
        && Number(candidate?.independentCoverage) >= (lowAgfShortOdds ? 30 : 50)
        && Number(candidate?.coverage) >= (lowAgfShortOdds ? 30 : 50)
        && Number(candidate?.performanceScore) >= (lowAgfShortOdds ? 45 : 65)
        && Number(candidate?.marketAgreement) >= (lowAgfShortOdds ? 40 : 60)
        && Number(candidate?.marketScore) - Number(candidate?.performanceScore) <= (lowAgfShortOdds ? 35 : 15);
    });
    return horse ? { horse, strength: Number(horse.agf) / Number(horse.odds) } : null;
  }

  function marketRanks(units, valueOf, direction) {
    const horses = units.flatMap((unit) => unit.members || [unit]);
    const ranked = horses
      .filter((horse) => Number.isFinite(Number(valueOf(horse))) && Number(valueOf(horse)) > 0)
      .sort((a, b) => direction * (Number(valueOf(a)) - Number(valueOf(b))));
    const ranks = new Map();
    let previousValue = null;
    let previousRank = 0;
    ranked.forEach((horse, index) => {
      const value = Number(valueOf(horse));
      if (previousValue === null || value !== previousValue) previousRank = index + 1;
      ranks.set(horse, previousRank);
      previousValue = value;
    });
    return ranks;
  }

  function getMarketContender(unit, agfRanks, oddsRanks) {
    const members = Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit];
    const horse = members
      .filter((candidate) => {
        const marketRank = Number(candidate?.marketRank);
        if (marketRank === 1) return false;
        const agf = Number(candidate?.agf);
        const odds = Number(candidate?.odds);
        const agfRank = Number(agfRanks?.get(candidate));
        const oddsRank = Number(oddsRanks?.get(candidate));
        return (marketRank >= 2 && marketRank <= 3 && (agf > 0 || odds > 0))
          || (agfRank >= 2 && agfRank <= 3 && agf > 0)
          || (oddsRank >= 2 && oddsRank <= 3 && odds > 0);
      })
      .sort((a, b) => Number(a.marketRank || 99) - Number(b.marketRank || 99)
        || Number(agfRanks?.get(a) || 99) - Number(agfRanks?.get(b) || 99)
        || Number(oddsRanks?.get(a) || 99) - Number(oddsRanks?.get(b) || 99)
        || Number(b.agf) - Number(a.agf)
        || Number(a.odds) - Number(b.odds))[0];
    if (!horse) return null;
    return {
      horse,
      strength: Number(horse.marketRank ? 12 - Number(horse.marketRank) : 0)
        + Number(agfRanks?.get(horse) ? 12 - agfRanks.get(horse) : 0)
        + Number(oddsRanks?.get(horse) ? 12 - oddsRanks.get(horse) : 0),
      agfRank: agfRanks?.get(horse) || null,
      oddsRank: oddsRanks?.get(horse) || null
    };
  }

  function prioritizeCoverageCandidate(ranked, options = {}) {
    const ordered = ranked.map((unit, index) => ({
      ...unit,
      modelRank: index + 1,
      members: (Array.isArray(unit.members) && unit.members.length ? unit.members : [unit]).map((horse) => ({
        ...horse,
        modelRank: index + 1
      }))
    }));
    const agfRanks = marketRanks(ordered, (horse) => horse.agf, -1);
    const oddsRanks = marketRanks(ordered, (horse) => horse.odds, 1);
    const promoteStrongestEkuri = () => {
      const strongestEkuriIndex = ordered.findIndex((unit) => unit.isCoupled);
      if (strongestEkuriIndex < 0) return;
      const [strongestEkuri] = ordered.splice(strongestEkuriIndex, 1);
      strongestEkuri.strongestEkuriSelection = true;
      if (strongestEkuriIndex <= 1 || strongestEkuri.marketContender || strongestEkuri.marketFavorite) {
        ordered.splice(strongestEkuriIndex, 0, strongestEkuri);
        return;
      }
      const insertAt = ordered.some((unit) => unit.marketContender) ? Math.min(2, ordered.length) : 0;
      ordered.splice(insertAt, 0, strongestEkuri);
    };
    const foreignContext = Boolean(options?.foreignContext)
      || ordered.some((unit) => unit.countryContextAvailable === false && unit.countryCode && String(unit.countryCode).toUpperCase() !== 'TR');
    if (foreignContext) {
      promoteStrongestEkuri();
      return {
        ranked: ordered,
        candidate: null,
        candidateIndex: -1,
        marketFavorite: null,
        marketFavoriteIndex: -1,
        marketContender: null,
        marketContenderIndex: -1,
        marketContenderIndices: [],
        foreignContext: true
      };
    }
    const marketFavoriteEntry = ordered
      .map((unit, index) => ({ unit, index, evidence: getStrongMarketFavorite(unit, oddsRanks) }))
      .find(({ evidence }) => evidence) || null;
    let marketFavorite = null;
    let marketFavoritePromoted = false;
    if (marketFavoriteEntry) {
      const [favoriteUnit] = ordered.splice(marketFavoriteEntry.index, 1);
      favoriteUnit.marketFavorite = true;
      favoriteUnit.members = favoriteUnit.members.map((horse) => ({
        ...horse,
        marketFavorite: horse === marketFavoriteEntry.evidence.horse
      }));
      marketFavoritePromoted = marketFavoriteEntry.index > 0;
      if (marketFavoritePromoted) ordered.unshift(favoriteUnit);
      else ordered.splice(marketFavoriteEntry.index, 0, favoriteUnit);
      marketFavorite = {
        number: marketFavoriteEntry.evidence.horse.number,
        name: marketFavoriteEntry.evidence.horse.name,
        modelRank: marketFavoriteEntry.index + 1,
        marketRank: 1,
        agf: Number(marketFavoriteEntry.evidence.horse.agf),
        odds: Number(marketFavoriteEntry.evidence.horse.odds)
      };
    }

    // Keep the strongest second/third market contender inside the first two coupon slots.
    // This prevents the model from dropping a live AGF/odds contender for a weaker longshot.
    let marketContender = null;
    const contenderCandidates = ordered
      .map((unit, index) => ({ unit, index, evidence: getMarketContender(unit, agfRanks, oddsRanks) }))
      .filter(({ evidence }) => evidence);
    contenderCandidates.forEach(({ unit }) => { unit.marketContenderEligible = true; });
    const byStrength = (a, b) => b.evidence.strength - a.evidence.strength || a.index - b.index;
    const independentTopTwo = contenderCandidates.filter(({ unit, index }) => index <= 1 && !unit.isCoupled).sort(byStrength);
    const independentOutside = contenderCandidates.filter(({ unit, index }) => index > 1 && !unit.isCoupled).sort(byStrength);
    const strongTopTwo = independentTopTwo.find(({ evidence }) => {
      const horse = evidence.horse;
      const marketRank = Number(horse.marketRank);
      const agf = Number(horse.agf);
      const odds = Number(horse.odds);
      return marketRank >= 2 && marketRank <= 3 && (agf >= 5 || (odds > 0 && odds <= 5));
    });
    const contenderEntry = strongTopTwo
      || [...independentTopTwo, ...independentOutside].sort(byStrength)[0]
      || contenderCandidates.sort(byStrength)[0]
      || null;
    if (contenderEntry) {
      const contenderUnit = contenderEntry.index > 1
        ? ordered.splice(contenderEntry.index, 1)[0]
        : contenderEntry.unit;
      contenderUnit.marketContender = true;
      contenderUnit.members = contenderUnit.members.map((horse) => ({
        ...horse,
        marketContender: horse === contenderEntry.evidence.horse
      }));
      if (contenderEntry.index > 1) ordered.splice(1, 0, contenderUnit);
      marketContender = {
        number: contenderEntry.evidence.horse.number,
        name: contenderEntry.evidence.horse.name,
        modelRank: contenderEntry.index + 1,
        marketRank: Number(contenderEntry.evidence.horse.marketRank),
        agf: Number(contenderEntry.evidence.horse.agf),
        odds: Number(contenderEntry.evidence.horse.odds),
        agfRank: contenderEntry.evidence.agfRank,
        oddsRank: contenderEntry.evidence.oddsRank
      };
    }

    const marketLeaderIndex = ordered.findIndex((unit) => Number(unit.marketRank) === 1);
    if (marketLeaderIndex > 1) {
      const [marketLeader] = ordered.splice(marketLeaderIndex, 1);
      ordered.splice(1, 0, marketLeader);
    }

    const alternatives = ordered
      .map((unit, index) => ({ unit, index, evidence: getSurpriseEvidence(unit) }))
      .filter(({ index, evidence }) => index > (marketFavoritePromoted ? 1 : 0) && evidence)
      .sort((a, b) => b.evidence.strength - a.evidence.strength || a.index - b.index);
    const alternative = alternatives[0];
    if (!alternative) {
      promoteStrongestEkuri();
      return {
        ranked: ordered,
        candidate: null,
        candidateIndex: -1,
        marketFavorite,
        marketFavoriteIndex: ordered.findIndex((unit) => unit.marketFavorite),
        marketContender,
        marketContenderIndex: ordered.findIndex((unit) => unit.marketContender),
        marketContenderIndices: ordered.map((unit, index) => unit.marketContenderEligible ? index : -1).filter((index) => index >= 0)
      };
    }

    const [candidateUnit] = ordered.splice(alternative.index, 1);
    candidateUnit.coverageCandidate = true;
    candidateUnit.coverageEdge = alternative.evidence.edge;
    candidateUnit.members = candidateUnit.members.map((horse) => {
      const isSignalHorse = (horse.number !== null && horse.number !== undefined && Number(horse.number) === Number(alternative.evidence.horse.number))
        || (horse.name && horse.name === alternative.evidence.horse.name);
      return {
        ...horse,
        coverageCandidate: Boolean(isSignalHorse),
        coverageEdge: isSignalHorse ? alternative.evidence.edge : null
      };
    });
    const protectedIndices = ordered
      .map((unit, index) => ({ unit, index }))
      .filter(({ unit }) => Number(unit.marketRank) === 1 || Number(unit.modelRank) <= 2)
      .map(({ index }) => index);
    const candidateIndex = marketContender
      ? Math.max(2, ...protectedIndices.map((index) => index + 1))
      : marketFavoritePromoted ? 2 : 1;
    ordered.splice(candidateIndex, 0, candidateUnit);
    promoteStrongestEkuri();

    return {
      ranked: ordered,
      candidate: {
        number: alternative.evidence.horse.number,
        name: alternative.evidence.horse.name,
        modelRank: alternative.index + 1,
        edge: alternative.evidence.edge
      },
      candidateIndex: ordered.findIndex((unit) => unit.coverageCandidate),
      marketFavorite,
      marketFavoriteIndex: ordered.findIndex((unit) => unit.marketFavorite),
      marketContender,
      marketContenderIndex: ordered.findIndex((unit) => unit.marketContender),
      marketContenderIndices: ordered.map((unit, index) => unit.marketContenderEligible ? index : -1).filter((index) => index >= 0)
    };
  }

  function unitMarketValue(unit, key) {
    const members = Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit];
    const values = members.map((horse) => Number(horse?.[key])).filter((value) => Number.isFinite(value) && value > 0);
    if (!values.length) return null;
    return key === 'agf' ? Math.max(...values) : Math.min(...values);
  }

  function unitMarketRanks(entries, key, direction) {
    const ranked = entries.filter((entry) => entry[key] !== null)
      .sort((a, b) => direction * (a[key] - b[key]) || a.index - b.index);
    const ranks = new Map();
    let previous = null;
    let rank = 0;
    ranked.forEach((entry, index) => {
      if (previous === null || entry[key] !== previous) rank = index + 1;
      ranks.set(entry.unit, rank);
      previous = entry[key];
    });
    return ranks;
  }

  // Coupon-only safety net: the public AGF favourite always occupies the first
  // slot, so a budget-limited single can never be a longshot. The rest of the
  // model order is preserved, and an existing market-contender promotion stays
  // where prioritizeCoverageCandidate placed it.
  function unitMarketRank(unit) {
    const members = Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit];
    const ranks = members.map((member) => Number(member?.marketRank)).filter((rank) => Number.isFinite(rank));
    return ranks.length ? Math.min(...ranks) : null;
  }

  function findLongshotSingles(picks) {
    return (Array.isArray(picks) ? picks : []).flatMap((pick) => {
      if (Number(pick?.count) !== 1) return [];
      const unit = pick.ranked?.[0];
      if (!unit) return [];
      const marketRank = unitMarketRank(unit);
      if (!(marketRank > 4)) return [];
      const members = Array.isArray(unit.members) && unit.members.length ? unit.members : [unit];
      const selected = members.find((member) => Number(member.marketRank) === marketRank) || unit;
      return [{
        no: Number(pick.no) || null,
        number: selected.number ?? unit.number ?? null,
        name: selected.name || unit.name || '',
        marketRank
      }];
    });
  }

  function buildAnalysisOnlyPool(races, rankRace) {
    return (Array.isArray(races) ? races : []).map((race) => {
      const finished = Boolean(race?.finished);
      const inProgress = !finished && Boolean(race?.inProgress);
      const status = finished ? 'finished' : inProgress ? 'in-progress' : 'open';
      const ranked = status === 'open' && typeof rankRace === 'function' ? rankRace(race) : [];
      return {
        no: Number(race?.no),
        status,
        candidates: (Array.isArray(ranked) ? ranked : []).slice(0, 3)
      };
    });
  }

  function poolMarkerData(races, bulletinText) {
    const raceNumbers = [...new Set((Array.isArray(races) ? races : [])
      .map((race) => Number(race?.no))
      .filter((number) => Number.isSafeInteger(number) && number > 0))].sort((a, b) => a - b);
    const normalizedBulletin = String(bulletinText || "")
      .toLocaleLowerCase("tr-TR")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/ı/g, "i");
    const raceSections = normalizedBulletin.split(/(?=^[ \t]*\d+\.\s*(?:kosu|race)\b)/im).filter(Boolean);
    const markerPattern = /\b(?:6\s*['’`´]?\s*li\s+ganyan|altili)\b[\s\S]{0,160}?\b(?:(\d+)\.\s*)?(?:bu\s+)?kosudan\s+baslar\b/gi;
    const markers = [];
    let markerFound = false;
    for (const section of raceSections) {
      const sectionStart = Number(section.match(/^[ \t]*(\d+)\./)?.[1]);
      for (const marker of section.matchAll(markerPattern)) {
        markerFound = true;
        const explicitStart = Number(marker[1]);
        const start = Number.isSafeInteger(explicitStart) && explicitStart > 0
          ? explicitStart
          : Number.isSafeInteger(sectionStart) && sectionStart > 0 ? sectionStart : null;
        if (start !== null) markers.push(start);
      }
    }
    // A bulletin that prints the full betting menu under every race (the TJK program page and
    // the official program CSV both do) lists every pool start, so a race without a 6'lı
    // marker simply has no pool. Only a bulletin without those menus can be a partial paste
    // whose missing marker must be filled in.
    // The TJK page copy also prints a one-line navigation summary above the card
    // ("1. Koşu 14.00 2. Koşu 14.30 … Tüm Koşular"). It starts like a race header but lists every
    // race, so it is not a race block: counted as one it has no betting menu of its own, the menu
    // test below fails, and the planner then invents a complementary 1–6 pool on a card whose
    // only pool starts later.
    const isRaceBlock = (section) => {
      const firstLine = String(section).split("\n", 1)[0];
      if (!/^[ \t]*\d+\.\s*(?:kosu|race)\b/.test(firstLine)) return false;
      return (firstLine.match(/\d+\.\s*(?:kosu|race)\b/g) || []).length === 1;
    };
    const sectionsWithRace = raceSections.filter(isRaceBlock);
    const menusComplete = sectionsWithRace.length > 1 && sectionsWithRace.every((section) => {
      const betWords = new Set(section.match(/\b(?:ganyan|bahis|cifte|plase|ikili|uclu)\b/g) || []);
      return betWords.size >= 2;
    });
    return { raceNumbers, markers, markerFound, menusComplete };
  }

  // Pools carry their real ordinal: a bulletin that only contains the 7–12 races is the
  // second altılı, not the first. Ordinals follow the official marker order when present.
  function getPoolPlan(races, bulletinText = "") {
    const { raceNumbers, markers, markerFound, menusComplete } = poolMarkerData(races, bulletinText);
    if (!raceNumbers.length) return [];
    if (markerFound && !markers.length) return [];
    const firstStart = raceNumbers[0];
    const lastSixStart = raceNumbers[Math.max(0, raceNumbers.length - 6)];
    const raceSet = new Set(raceNumbers);
    // A pool is only bettable when all six of its races are in the bulletin.
    const hasSixRaces = (start) => {
      for (let offset = 0; offset < 6; offset += 1) {
        if (!raceSet.has(start + offset)) return false;
      }
      return true;
    };
    const inRaces = [...new Set(markers.filter((start) => raceNumbers.includes(start)))].sort((a, b) => a - b);
    let starts;
    if (inRaces.length >= 2) {
      starts = inRaces;
    } else if (inRaces.length === 1) {
      const complement = inRaces[0] === firstStart ? lastSixStart : firstStart;
      // With complete per-race menus the markers are exhaustive: a lone marker is the card's
      // only pool, wherever it starts. A card that also runs the standard 1–6 or the last-six
      // pool prints that marker under its own race. Only a bulletin without those menus can be
      // a partial paste whose missing marker has to be filled in.
      const addComplement = !menusComplete;
      starts = addComplement ? [...new Set([inRaces[0], complement])].sort((a, b) => a - b) : [inRaces[0]];
    } else if (markers.length) {
      starts = raceNumbers.length >= 7 ? [...new Set([firstStart, lastSixStart])].sort((a, b) => a - b) : [firstStart];
    } else {
      starts = [...new Set([firstStart, lastSixStart])].sort((a, b) => a - b);
    }
    const ordinals = new Map();
    markers.forEach((start, index) => {
      if (ordinals.has(start)) return;
      const ordinal = markers.length === 1 ? (start === firstStart ? 1 : 2) : index + 1;
      ordinals.set(start, Math.min(Math.max(ordinal, 1), 6));
    });
    const plan = starts.map((start, index) => {
      let ordinal = ordinals.get(start);
      if (!ordinal) ordinal = start === firstStart ? 1 : start === lastSixStart ? 2 : index + 1;
      // The first altılı always starts at race 1; a lone pool later in the card is the second.
      // A bulletin that starts at race 1 and prints only one pool has no second altılı, so that
      // lone pool is the card's first (and only) pool.
      if (starts.length === 1 && start > 1) ordinal = firstStart > 1 ? 2 : 1;
      return { start, ordinal };
    });
    // A later pool whose official start runs past the last parsed race (for example a 4–9
    // second altılı on a bulletin that only reaches race 8) cannot be bet as-is. Keep the
    // coupon buildable by moving that pool to the last complete six-race window. `adjustedFrom`
    // records the official start so the card can report the change and never hides a missing race.
    const usedStarts = new Set(plan.map((pool) => pool.start));
    for (const pool of plan) {
      if (pool.ordinal <= 1 || hasSixRaces(pool.start)) continue;
      for (let candidate = raceNumbers[raceNumbers.length - 1] - 5; candidate > firstStart; candidate -= 1) {
        if (candidate === pool.start || usedStarts.has(candidate) || !hasSixRaces(candidate)) continue;
        usedStarts.delete(pool.start);
        usedStarts.add(candidate);
        pool.adjustedFrom = pool.start;
        pool.start = candidate;
        break;
      }
    }
    return plan;
  }

  function getPoolStarts(races, bulletinText = "") {
    return getPoolPlan(races, bulletinText).map((pool) => pool.start);
  }

  function isValidatedSingle(ranked) {
    if (!Array.isArray(ranked) || ranked.length === 0) return false;
    if (ranked.length === 1) return true;
    if (ranked.some((unit) => unit?.marketContender)) return false;
    const leader = ranked[0];
    const leaderAgf = Number(leader?.agf);
    const leaderOdds = Number(leader?.odds);
    const hasMarketValue = (Number.isFinite(leaderAgf) && leaderAgf > 0) || (Number.isFinite(leaderOdds) && leaderOdds > 0);
    if (!hasMarketValue) return false;
    const marketProbability = Number.isFinite(leaderOdds) && leaderOdds > 0 ? 1 / leaderOdds : null;
    const marketStrength = (Number.isFinite(leaderAgf) && leaderAgf >= MIN_SINGLE_AGF)
      || (marketProbability !== null && marketProbability >= MIN_SINGLE_MARKET_PROBABILITY);
    if (!marketStrength) return false;
    if (ranked.length < 2 || leader?.isCoupled || leader?.confidence === 'Düşük') return false;
    // The leader must be the flagged market favourite. A missing flag (for example a leg
    // with no usable AGF/odds) must not be read as "favourite at index 0".
    const favoriteIndex = ranked.findIndex((unit) => unit?.marketFavorite);
    if (favoriteIndex !== 0) return false;
    const runnerUp = ranked[1];
    const runnerUpOdds = Number(runnerUp?.odds);
    if (Number.isFinite(leaderOdds) && Number.isFinite(runnerUpOdds) && leaderOdds > 0 && runnerUpOdds > 0
      && runnerUpOdds <= leaderOdds * 1.5) return false;
    const coverage = Math.max(0, Math.min(100, Number(leader?.independentCoverage) || 0));
    const requiredGap = SINGLE_GAP_THRESHOLD + (100 - coverage) * 0.05;
    return ranked[0].score - ranked[1].score >= requiredGap && coverage >= MIN_SINGLE_COVERAGE;
  }

  function singleConfidenceScore(ranked) {
    const units = Array.isArray(ranked) ? ranked : [];
    const first = Number(units[0]?.score);
    if (!Number.isFinite(first)) return null;
    const second = Number(units[1]?.score);
    const third = Number(units[2]?.score);
    const agf = Number(units[0]?.agf);
    const firstGap = Number.isFinite(second) ? Math.max(0, first - second) : 0;
    const secondGap = Number.isFinite(third) ? Math.max(0, first - third) : 0;
    return Math.round((firstGap * 2.5 + secondGap * 1.0 + (Number.isFinite(agf) ? agf * 0.4 : 0)) * 10) / 10;
  }

  function rankSingleCandidates(picks) {
    const legs = Array.isArray(picks) ? picks : [];
    const candidates = legs.map((pick, index) => {
      const leader = pick.ranked?.[0];
      const score = singleConfidenceScore(pick.ranked);
      return { index, pick, leader, score, eligible: Boolean(pick.singleEligible) && !pick.marketContender };
    }).filter((candidate) => candidate.leader && Number.isFinite(candidate.score));
    candidates.sort((a, b) => b.score - a.score || a.index - b.index);
    return candidates.map((candidate, index) => ({ ...candidate, rank: index + 1 }));
  }

  function formatAgf(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? `%${number}` : "—";
  }

  function formatOdds(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number.toFixed(2) : "—";
  }

  function describeLegSelection(pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    const count = Number(pick?.count) || 1;
    const leader = ranked[0];
    if (!leader) return 'Seçilebilir at yok.';
    const gap = ranked.length > 1 ? Math.round((ranked[0].score - ranked[1].score) * 10) / 10 : null;
    const coverage = Math.round(Number(leader.independentCoverage) || 0);
    const leaderAgf = Number(leader?.agf);
    const leaderOdds = Number(leader?.odds);
    const marketNote = (Number.isFinite(leaderAgf) && leaderAgf >= MIN_SINGLE_AGF)
      ? `AGF %${leaderAgf}`
      : (Number.isFinite(leaderOdds) && leaderOdds > 0 && 1 / leaderOdds >= MIN_SINGLE_MARKET_PROBABILITY)
        ? `oran ${leaderOdds.toFixed(2)}`
        : null;
    const marketWeak = !marketNote;
    const agfCoverage = marketCoverage(ranked, count);
    const nextAgfCoverage = marketCoverage(ranked, count + 2);
    const parts = [];
    if (count === 1) {
      if (ranked.length === 1) parts.push('Banko: tek koşabilir at.');
      else if (pick.singleEligible === false) parts.push(`Bütçe daraltması: tek at seçildi; lider farkı ${gap} puan, bağımsız veri kapsamı %${coverage}. Bu doğrulanmış banko değildir.`);
      else parts.push(`Banko: lider farkı ${gap} puan, gereken eşik ${Math.round((SINGLE_GAP_THRESHOLD + (100 - coverage) * 0.05) * 10) / 10}; bağımsız veri kapsamı %${coverage}${marketNote ? `; güçlü piyasa favorisi (${marketNote})` : ''}.`);
    } else {
      const reasons = [];
      if (pick.singleEligible === false || gap === null || gap < SINGLE_GAP_THRESHOLD) reasons.push(`lider farkı ${gap ?? '—'} puan banko eşiğinin (${SINGLE_GAP_THRESHOLD}) altında`);
      if (marketWeak) reasons.push('piyasa favorisi yeterince güçlü değil (AGF < 35 ve oran > 2.50)');
      if (leader.confidence === 'Düşük' || coverage < MIN_SINGLE_COVERAGE) reasons.push(`bağımsız veri kapsamı %${coverage} yetersiz`);
      if (leader.isCoupled) reasons.push('eküri grubu');
      if (pick.difficulty?.label) reasons.push(pick.difficulty.label.toLowerCase());
      parts.push(`Çoklu (${count} at): ${reasons.join(', ') || 'bütçe kapsamı'}.`);
    }
    if (agfCoverage !== null && agfCoverage < 60) {
      parts.push(`AGF kapsamı: seçilen ${count} at piyasa kütlesinin %${agfCoverage}'ini kapsıyor${nextAgfCoverage !== null ? `; ${count + 2} at %${nextAgfCoverage}` : ''}. Bu ayak geniş; bütçe izin veriyorsa kapsamı artırın.`);
    }
    if (pick.marketFloorApplied) {
      parts.push(`Piyasa koruması: AGF favorisi #${leader.number ?? '?'} ${leader.name || ''} ilk sıraya alındı; ilk seçimler piyasa sırasını izler.`);
    }
    if (pick.marketContender) {
      const included = count > pick.marketContenderIndex;
      parts.push(`Piyasa koruması #${pick.marketContender.number ?? '?'} ${pick.marketContender.name || ''} (AGF ${formatAgf(pick.marketContender.agf)}, oran ${formatOdds(pick.marketContender.odds)}, AGF sırası #${pick.marketContender.agfRank || '—'}, oran sırası #${pick.marketContender.oddsRank || '—'}) ${included ? 'kupona dahil edildi' : 'bütçe nedeniyle dışarıda kaldı'}.`);
    }
    if (pick.coverageCandidate) {
      const included = count > pick.coverageCandidateIndex;
      const reason = included ? 'kupona dahil edildi' : 'bütçe nedeniyle dışarıda kaldı';
      parts.push(`Sürpriz adayı #${pick.coverageCandidate.number ?? '?'} (düşük AGF, yüksek HP/orijin uyumu, bağımsız skor piyasadan +${Math.round(pick.coverageCandidate.edge * 10) / 10}) ${reason}.`);
    }
    return parts.join(' ');
  }

  function getMinimumSafeColumns(picks, maxSingles = 1) {
    const legs = Array.isArray(picks) ? picks : [];
    const eligibleSingles = legs.filter((pick) => pick.singleEligible && pick.ranked?.length > 1).length;
    const availableSingles = Math.min(Math.max(0, Math.floor(maxSingles)), eligibleSingles);
    return legs.reduce((columns, pick) => columns * (pick.ranked?.length > 1 ? 2 : 1), 1) / (2 ** availableSingles);
  }

  function getTrapAwareCounts(picks, maxColumns) {
    const legs = Array.isArray(picks) ? picks : [];
    if (!legs.length || !legs.some((pick) => pick.difficulty?.key === 'trap')) return null;
    const targets = legs.map((pick) => {
      const length = Math.max(1, pick.ranked?.length || 1);
      const floor = Math.min(protectedMarketFloor(pick), length);
      const key = pick.difficulty?.key;
      if (length === 1) return 1;
      if (key === 'trap' || key === 'chaos') return Math.min(length, Math.max(floor, 5));
      if (key === 'hard') return Math.min(length, Math.max(floor, 4));
      if (key === 'easy') return Math.min(length, Math.max(floor, pick.singleEligible ? 1 : 2));
      return Math.min(length, Math.max(floor, 2));
    });
    const productOf = () => targets.reduce((total, count) => total * count, 1);
    let product = productOf();
    const reduce = (index) => {
      const floor = Math.min(protectedMarketFloor(legs[index]), Math.max(1, legs[index].ranked?.length || 1));
      if (targets[index] <= floor) return false;
      targets[index] -= 1;
      product = productOf();
      return true;
    };
    for (const [index, pick] of legs.entries()) {
      if ((pick.difficulty?.key === 'trap' || pick.difficulty?.key === 'chaos') && targets[index] > 4) {
        while (targets[index] > 4 && product > maxColumns && reduce(index));
      }
    }
    const easyOrder = [...legs.keys()]
      .filter((index) => legs[index].difficulty?.key === 'easy' && targets[index] > 1)
      .sort((a, b) => Number(legs[b].ranked?.[0]?.modelShare || 0) - Number(legs[a].ranked?.[0]?.modelShare || 0));
    for (const index of easyOrder) {
      while (targets[index] > 1 && product > maxColumns && reduce(index));
    }
    for (const [index, pick] of legs.entries()) {
      if (pick.difficulty?.key === 'hard') {
        while (targets[index] > 2 && product > maxColumns && reduce(index));
      }
    }
    for (const [index, pick] of legs.entries()) {
      if (pick.difficulty?.key === 'trap' || pick.difficulty?.key === 'chaos') {
        while (targets[index] > 2 && product > maxColumns && reduce(index));
      }
    }
    for (const index of legs.keys()) {
      while (targets[index] > 1 && product > maxColumns && reduce(index));
    }
    return product <= maxColumns ? targets : null;
  }

  // "One correct break": keep the concentrated legs at a single market favourite and
  // pour the saved columns into the legs whose market coverage is still thin. The
  // archive says this beats the even 2-pick floor on 4/6+ (56.0% vs 48.1%, p=0.015)
  // while the 6/6 stays flat, so it is a coverage policy, not a precision claim.
  function getBreakPlan(picks, budget, unit) {
    if (!Number.isFinite(unit) || unit <= 0) return { error: 'Kolon fiyatı sıfırdan büyük olmalıdır.' };
    const legs = Array.isArray(picks) ? picks : [];
    if (!legs.length) return { error: 'Kupon için ayak bulunamadı.' };
    if (legs.some((pick) => !Array.isArray(pick?.ranked) || !pick.ranked.length)) return { error: 'Açık ayaklardan birinde koşabilir at bulunamadı.' };
    const referenceBudget = Number.isFinite(budget) && budget > 0 ? budget : 0;
    const rawColumnLimit = referenceBudget > 0 ? referenceBudget / unit : Number.POSITIVE_INFINITY;
    const maxColumns = Number.isFinite(rawColumnLimit) ? Math.floor(rawColumnLimit + Number.EPSILON * Math.max(1, Math.abs(rawColumnLimit)) * 4) : Number.MAX_SAFE_INTEGER;
    const coverageOf = (ranked, count) => {
      const values = (ranked || []).map((unitHorse) => Math.max(0, Number(unitHorse.agf) || 0));
      const mass = values.reduce((sum, value) => sum + value, 0);
      if (mass > 0) return values.slice(0, count).reduce((sum, value) => sum + value, 0) / mass;
      return Math.min(1, count / Math.max(1, ranked.length));
    };
    const counts = legs.map(() => 1);
    let columns = 1;
    for (;;) {
      let best = null;
      for (let index = 0; index < legs.length; index += 1) {
        if (counts[index] >= legs[index].ranked.length) continue;
        const before = coverageOf(legs[index].ranked, counts[index]);
        const after = coverageOf(legs[index].ranked, counts[index] + 1);
        if (!(before > 0) || !(after > 0)) continue;
        const nextColumns = (columns / counts[index]) * (counts[index] + 1);
        if (nextColumns > maxColumns) continue;
        const gain = (Math.log(after) - Math.log(before)) / Math.max(0.0001, nextColumns - columns);
        if (!best || gain > best.gain) best = { index, gain, nextColumns };
      }
      if (!best) break;
      counts[best.index] += 1;
      columns = best.nextColumns;
    }
    if (!Number.isSafeInteger(columns)) return { error: 'Kupon kolon sayısı güvenli hesap sınırını aşıyor.' };
    const total = Math.round(columns * unit * 100) / 100;
    if (!Number.isFinite(total)) return { error: 'Kupon tutarı güvenli hesap sınırını aşıyor.' };
    const { marketCoverageByLeg, coverageByLeg, payoutRange, sixLegProbability } = legCoverage(legs, counts);
    return {
      counts,
      columns,
      maxColumns,
      minimumColumns: getMinimumSafeColumns(legs),
      referenceBudget,
      budgetExceeded: referenceBudget > 0 && total > referenceBudget,
      budgetNarrowed: counts.some((count, index) => count < Math.max(1, legs[index].ranked.length)),
      budgetCoverageLimited: false,
      breakMode: true,
      mode: 'break',
      coverageByLeg,
      marketCoverageByLeg,
      sixLegProbability,
      payoutRange,
      total
    };
  }

  function getFlexibleCouponPlan(picks, budget, unit) {
    if (!Number.isFinite(unit) || unit <= 0) return { error: 'Kolon fiyatı sıfırdan büyük olmalıdır.' };
    const legs = Array.isArray(picks) ? picks : [];
    if (!legs.length) return { error: 'Kupon için ayak bulunamadı.' };
    if (legs.some((pick) => !Array.isArray(pick?.ranked) || !pick.ranked.length)) return { error: 'Açık ayaklardan birinde koşabilir at bulunamadı.' };
    const referenceBudget = Number.isFinite(budget) && budget > 0 ? budget : 0;
    const rawColumnLimit = referenceBudget > 0 ? referenceBudget / unit : Number.POSITIVE_INFINITY;
    const maxColumns = Number.isFinite(rawColumnLimit)
      ? Math.floor(rawColumnLimit + Number.EPSILON * Math.max(1, Math.abs(rawColumnLimit)) * 4)
      : Number.MAX_SAFE_INTEGER;
    const minimumColumns = getMinimumSafeColumns(legs);
    let budgetCoverageLimited = false;
    let fullCoverageColumns = 1;
    let fullCoverageSafe = true;
    const fullCoverageCounts = legs.map((pick) => Math.max(1, pick.ranked?.length || 0));
    for (const count of fullCoverageCounts) {
      if (fullCoverageColumns > Number.MAX_SAFE_INTEGER / count) {
        fullCoverageSafe = false;
        break;
      }
      fullCoverageColumns *= count;
    }
    if (!fullCoverageSafe && referenceBudget === 0) return { error: 'Tam kapsamlı kupon kolon sayısı güvenli hesap sınırını aşıyor.' };

    let counts = fullCoverageCounts;
    if (referenceBudget > 0 && (!fullCoverageSafe || fullCoverageColumns > maxColumns)) {
      const trapAware = getTrapAwareCounts(legs, maxColumns);
      let allocation = trapAware ? { counts: trapAware } : optimizeCouponCounts(legs, maxColumns, 1);
      if (!allocation) {
        for (let allowedSingles = 1; allowedSingles <= legs.length; allowedSingles += 1) {
          allocation = optimizeCouponCounts(legs, maxColumns, allowedSingles, true);
          if (allocation) {
            budgetCoverageLimited = true;
            break;
          }
        }
      }
      if (!allocation) {
        const minimumCost = Math.round(unit * 100) / 100;
        return {
          error: `Girilen bütçe tek kolon için yetersiz. En az ${minimumCost.toFixed(2)} TL gerekir; mevcut sınır ${referenceBudget.toFixed(2)} TL.`,
          maxColumns,
          minimumColumns,
          minimumCost,
          referenceBudget
        };
      }
      counts = allocation.counts;
      if (trapAware) {
        // "Limited" means a leg fell below the safe floor and needed a forced single, not that the
        // field was not covered completely; that narrower fact is reported separately as budgetNarrowed.
        const structuralFloor = legs.map((pick) => {
          const length = Math.max(1, pick.ranked?.length || 1);
          return length === 1 || pick.singleEligible ? 1 : Math.min(2, length);
        });
        budgetCoverageLimited = counts.some((count, index) => count < structuralFloor[index]);
      }
    }

    const columns = counts.reduce((total, count) => total * count, 1);
    if (!Number.isSafeInteger(columns)) return { error: 'Kupon kolon sayısı güvenli hesap sınırını aşıyor.' };
    const total = Math.round(columns * unit * 100) / 100;
    if (!Number.isFinite(total)) return { error: 'Kupon tutarı güvenli hesap sınırını aşıyor.' };
    const { marketCoverageByLeg, coverageByLeg, payoutRange, sixLegProbability } = legCoverage(legs, counts);
    return {
      counts,
      columns,
      maxColumns,
      minimumColumns,
      referenceBudget,
      budgetExceeded: referenceBudget > 0 && total > referenceBudget,
      budgetNarrowed: counts.some((count, index) => count < fullCoverageCounts[index]),
      budgetCoverageLimited,
      coverageByLeg,
      marketCoverageByLeg,
      sixLegProbability,
      payoutRange,
      total
    };
  }

  function protectedMarketFloor(pick) {
    const indices = [pick?.marketFavoriteIndex, pick?.marketContenderIndex]
      .map(Number)
      .filter((index) => Number.isInteger(index) && index >= 0);
    return indices.length ? Math.max(...indices) + 1 : 1;
  }

  function optimizeCouponCounts(picks, maxColumns, maxSingles = 1, allowBudgetSingles = false) {
    let states = new Map([['1:0', { columns: 1, singles: 0, score: 0, counts: [] }]]);
    for (const pick of picks) {
      const nextStates = new Map();
      const cumulativeShares = [];
      pick.ranked.forEach((horse, index) => {
        cumulativeShares[index] = (cumulativeShares[index - 1] || 0) + horse.modelShare;
      });
      const allocationPriority = getAllocationPriority(pick);
      const shape = scoreShape(pick.ranked);
      const chaos = isChaosLeg(pick);
      const chaosTarget = chaos ? Math.min(3, pick.ranked.length) : 0;
      const chaosSeverity = chaos ? Math.max(0, 1 - (Number(pick.difficulty?.leaderShare) || 0.22) / 0.22) : 0;
      const trapTarget = Math.min(4, pick.ranked.length);
      const uncertainTarget = Math.min(4, pick.ranked.length);
      const baseFirst = allowBudgetSingles
        ? 1
        : Math.max(protectedMarketFloor(pick), pick.singleEligible || pick.ranked.length === 1 ? 1 : 2);
      // A chaos leg targets three picks through the bonus below; forcing it as a hard minimum
      // made every budget under 729 columns fall back to singles and report "coverage limited".
      const firstCount = baseFirst;
      for (const state of states.values()) {
        for (let count = firstCount; count <= pick.ranked.length; count++) {
          const isDecisionSingle = count === 1 && pick.ranked.length > 1;
          const singles = state.singles + Number(isDecisionSingle);
          if (singles > maxSingles || state.columns > maxColumns / count) continue;
          const columns = state.columns * count;
          const coverage = Math.min(1, cumulativeShares[count - 1]);
          const includesCoverageCandidate = Number.isInteger(pick.coverageCandidateIndex) && pick.coverageCandidateIndex >= 0 && pick.coverageCandidateIndex < count;
          const candidateBonus = includesCoverageCandidate ? Math.max(0, Number(pick.coverageBonus) || 0) : 0;
          const contenderIndices = Array.isArray(pick.marketContenderIndices) && pick.marketContenderIndices.length
            ? pick.marketContenderIndices
            : [Number(pick.marketContenderIndex)].filter((index) => Number.isInteger(index) && index >= 0);
          const coveredContenders = contenderIndices.filter((index) => index < count).length;
          const missingContenders = contenderIndices.length - coveredContenders;
          const contenderBonus = coveredContenders * 0.08;
          const contenderPenalty = missingContenders * 0.2;
          const trapBonus = shape.trap && count >= trapTarget ? 0.35 : 0;
          const trapPenalty = shape.trap && count < trapTarget ? 0.22 * (trapTarget - count) : 0;
          const uncertainBonus = shape.uncertain && count >= uncertainTarget ? 0.2 : 0;
          const uncertainPenalty = shape.uncertain && count < uncertainTarget ? 0.12 * (uncertainTarget - count) : 0;
          const clearBonus = shape.clear && count === 1 ? 0.12 : 0;
          const extraPickPenalty = count > 2 ? (shape.trap ? 0.04 : 0.14) * (count - 2) : 0;
          const chaosBonus = chaos && count >= chaosTarget ? 0.3 + 0.2 * chaosSeverity : 0;
          const chaosPenalty = chaos && count < chaosTarget ? 0.1 * (chaosTarget - count) : 0;
          const score = state.score + allocationPriority * Math.log(Math.max(Number.EPSILON, coverage)) + candidateBonus + contenderBonus - contenderPenalty + trapBonus - trapPenalty + uncertainBonus - uncertainPenalty + clearBonus - extraPickPenalty + chaosBonus - chaosPenalty;
          const key = `${columns}:${singles}`;
          const previous = nextStates.get(key);
          if (!previous || score > previous.score) {
            nextStates.set(key, { columns, singles, score, counts: [...state.counts, count] });
          }
        }
      }
      states = nextStates;
      if (!states.size) return null;
    }
    let best = null;
    for (const state of states.values()) {
      if (!best || state.score > best.score) best = { ...state, columns: state.columns };
    }
    return best;
  }

  function getSixHunterPlan(picks, budget, unit) {
    if (!Number.isFinite(unit) || unit <= 0) return { error: 'Kolon fiyatı sıfırdan büyük olmalıdır.' };
    const legs = Array.isArray(picks) ? picks : [];
    if (!legs.length) return { error: 'Kupon için ayak bulunamadı.' };
    if (legs.some((pick) => !Array.isArray(pick?.ranked) || !pick.ranked.length)) return { error: 'Açık ayaklardan birinde koşabilir at bulunamadı.' };
    const referenceBudget = Number.isFinite(budget) && budget > 0 ? budget : 0;
    const maxColumns = referenceBudget > 0
      ? Math.floor(referenceBudget / unit + Number.EPSILON * Math.max(1, Math.abs(referenceBudget / unit)) * 4)
      : legs.reduce((total, pick) => total * Math.max(1, pick.ranked?.length || 0), 1);
    if (referenceBudget > 0 && maxColumns < 1) return { error: 'Girilen bütçe tek kolon için yetersiz.' };

    const coverageOf = (ranked, count) => Math.min(1, ranked.slice(0, count).reduce((sum, unit) => sum + Math.max(0, Number(unit.modelShare) || 0), 0));
    if (referenceBudget === 0) {
      const counts = legs.map((pick) => Math.max(1, pick.ranked?.length || 0));
      const columns = counts.reduce((total, count) => total * count, 1);
      const { marketCoverageByLeg, coverageByLeg, payoutRange, sixLegProbability } = legCoverage(legs, counts, coverageOf);
      return {
        mode: 'sixHunter', counts, columns, total: Math.round(columns * unit * 100) / 100, maxColumns, referenceBudget,
        budgetExceeded: false, budgetNarrowed: false, budgetCoverageLimited: false,
        coverageByLeg, marketCoverageByLeg, sixLegProbability, payoutRange
      };
    }

    const protectedFloor = (pick) => {
      const indices = [pick?.marketFavoriteIndex, pick?.marketContenderIndex]
        .map(Number)
        .filter((index) => Number.isInteger(index) && index >= 0);
      return indices.length ? Math.max(...indices) + 1 : 1;
    };
    const protectedFloors = legs.map((pick) => {
      const ranked = Array.isArray(pick.ranked) ? pick.ranked : [];
      return Math.min(ranked.length, Math.max(1, protectedFloor(pick)));
    });
    const structuralMinimums = legs.map((pick) => {
      const length = pick.ranked?.length || 0;
      if (pick.singleEligible || length === 1) return 1;
      return Math.min(length, isChaosLeg(pick) ? 3 : 2);
    });

    let fullCoverageColumns = 1;
    for (const pick of legs) {
      const count = Math.max(1, pick.ranked?.length || 0);
      if (fullCoverageColumns > Number.MAX_SAFE_INTEGER / count) {
        return { error: 'Tam kapsamlı kupon kolon sayısı güvenli hesap sınırını aşıyor.' };
      }
      fullCoverageColumns *= count;
    }
    if (fullCoverageColumns <= maxColumns) {
      const counts = legs.map((pick) => Math.max(1, pick.ranked?.length || 0));
      const { marketCoverageByLeg, coverageByLeg, payoutRange, sixLegProbability } = legCoverage(legs, counts, coverageOf);
      return {
        mode: 'sixHunter', counts, columns: fullCoverageColumns, total: Math.round(fullCoverageColumns * unit * 100) / 100, maxColumns, referenceBudget,
        budgetExceeded: false, budgetNarrowed: false, budgetCoverageLimited: false,
        coverageByLeg, marketCoverageByLeg, sixLegProbability, payoutRange
      };
    }

    const search = (firstCounts) => {
      let states = new Map([[1, { logCoverage: 0, counts: [] }]]);
      for (let legIndex = 0; legIndex < legs.length; legIndex += 1) {
        const ranked = Array.isArray(legs[legIndex].ranked) ? legs[legIndex].ranked : [];
        if (!ranked.length) return null;
        const next = new Map();
        for (const [columns, state] of states) {
          for (let count = firstCounts[legIndex]; count <= ranked.length; count += 1) {
            const nextColumns = columns * count;
            if (nextColumns > maxColumns || !Number.isSafeInteger(nextColumns)) break;
            const coverage = Math.max(1e-6, coverageOf(ranked, count));
            const logCoverage = state.logCoverage + Math.log(coverage);
            const previous = next.get(nextColumns);
            if (!previous || logCoverage > previous.logCoverage) {
              next.set(nextColumns, { logCoverage, counts: [...state.counts, count] });
            }
          }
        }
        states = next;
        if (!states.size) return null;
      }
      let best = null;
      for (const [columns, state] of states) {
        if (!best || state.logCoverage > best.logCoverage || (state.logCoverage === best.logCoverage && columns < best.columns)) {
          best = { columns, ...state };
        }
      }
      return best;
    };

    let best = search(structuralMinimums);
    let structuralFallback = false;
    if (!best) {
      best = search(legs.map(() => 1));
      structuralFallback = true;
    }
    if (!best) return { error: 'Bütçe içinde 6/6 avcısı planı oluşturulamadı.' };
    let counts = best.counts;
    let columns = best.columns;
    let budgetCoverageLimited = structuralFallback || counts.some((count, index) => count < structuralMinimums[index]);
    if (!budgetCoverageLimited && counts.some((count, index) => count < protectedFloors[index])) {
      const protectedBest = search(protectedFloors);
      if (protectedBest) {
        best = protectedBest;
        counts = protectedBest.counts;
        columns = protectedBest.columns;
        budgetCoverageLimited = counts.some((count, index) => count < structuralMinimums[index]);
      } else {
        budgetCoverageLimited = true;
      }
    }
    const { marketCoverageByLeg, coverageByLeg, payoutRange, sixLegProbability } = legCoverage(legs, counts, coverageOf);
    return {
      mode: 'sixHunter', counts, columns, total: Math.round(columns * unit * 100) / 100, maxColumns, referenceBudget,
      budgetExceeded: false, budgetNarrowed: counts.some((count, index) => count < (legs[index].ranked?.length || 0)),
      budgetCoverageLimited, coverageByLeg, marketCoverageByLeg, sixLegProbability, payoutRange
    };
  }

  function verifyCouponPlan(picks, plan, budget, unit) {
    const legs = Array.isArray(picks) ? picks : [];
    const counts = Array.isArray(plan?.counts) ? plan.counts : [];
    if (legs.length !== 6 || counts.length !== legs.length) return { ok: false, error: "Kupon 6 ayak olmalıdır." };
    const raceNumbers = legs.map((leg) => Number(leg?.no));
    if (raceNumbers.every(Number.isSafeInteger) && new Set(raceNumbers).size !== raceNumbers.length) {
      return { ok: false, error: "Kupon ayaklarında tekrarlanan koşu var." };
    }
    const columns = counts.reduce((total, count) => total * count, 1);
    if (!Number.isSafeInteger(columns) || columns <= 0) return { ok: false, error: "Kolon sayısı geçersiz." };
    if (Number.isFinite(Number(plan.columns)) && Number(plan.columns) !== columns) return { ok: false, error: "Kolon sayısı tutarsız." };
    const total = Math.round(columns * Number(unit) * 100) / 100;
    if (!Number.isFinite(total) || total < 0) return { ok: false, error: "Kupon tutarı geçersiz." };
    if (Number.isFinite(Number(plan.total)) && Math.abs(Number(plan.total) - total) > 0.009) return { ok: false, error: "Kupon tutarı tutarsız." };
    if (Number.isFinite(Number(budget)) && Number(budget) > 0 && total > Number(budget) + 1e-9) return { ok: false, error: "Kupon tutarı bütçeyi aşıyor." };
    const budgetCoverageLimited = Boolean(plan.budgetCoverageLimited);
    for (let index = 0; index < legs.length; index += 1) {
      const count = counts[index];
      const ranked = Array.isArray(legs[index].ranked) ? legs[index].ranked : [];
      if (!Number.isInteger(count) || count < 1 || count > ranked.length) return { ok: false, error: `${index + 1}. ayak seçim sayısı geçersiz.` };
      const minimum = plan.breakMode || legs[index].singleEligible || budgetCoverageLimited || ranked.length === 1 ? 1 : Math.min(2, ranked.length);
      if (count < minimum) return { ok: false, error: `${index + 1}. ayak minimum seçim sayısının altında.` };
      const protectedIndices = [legs[index].marketFavoriteIndex, legs[index].marketContenderIndex]
        .filter((value) => Number.isInteger(value) && value >= 0);
      if (plan.breakMode) {
        const favorite = legs[index].marketFavoriteIndex;
        if (Number.isInteger(favorite) && favorite >= 0 && count <= favorite) {
          return { ok: false, error: `${index + 1}. ayak korunan piyasa favorisini içermiyor.` };
        }
      } else if (!budgetCoverageLimited && protectedIndices.some((protectedIndex) => count <= protectedIndex)) {
        return { ok: false, error: `${index + 1}. ayak korunan piyasa atını içermiyor.` };
      }
    }
    return { ok: true, columns, total };
  }

  function getPoolOverlaps(starts) {
    const sorted = [...new Set((Array.isArray(starts) ? starts : [])
      .map(Number)
      .filter((start) => Number.isSafeInteger(start) && start > 0))].sort((a, b) => a - b);
    const overlaps = [];
    for (let firstIndex = 0; firstIndex < sorted.length; firstIndex += 1) {
      for (let secondIndex = firstIndex + 1; secondIndex < sorted.length; secondIndex += 1) {
        const firstStart = sorted[firstIndex];
        const secondStart = sorted[secondIndex];
        const sharedNos = [];
        for (let no = Math.max(firstStart, secondStart); no <= Math.min(firstStart + 5, secondStart + 5); no += 1) {
          sharedNos.push(no);
        }
        if (sharedNos.length) overlaps.push({ firstStart, secondStart, sharedNos });
      }
    }
    return overlaps;
  }

  function selectedHorseNumbers(pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    const count = Number.isInteger(pick?.count) && pick.count > 0 ? pick.count : 0;
    return [...new Set(ranked.slice(0, count)
      .flatMap((unit) => (Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit]))
      .map((horse) => Number(horse?.number))
      .filter((number) => Number.isSafeInteger(number) && number > 0))];
  }

  function analyzeSharedLegs(firstCoupon, secondCoupon, sharedNos) {
    const picksByRace = (coupon) => new Map((Array.isArray(coupon?.picks) ? coupon.picks : [])
      .map((pick) => [Number(pick?.no), pick]));
    const firstPicks = picksByRace(firstCoupon);
    const secondPicks = picksByRace(secondCoupon);
    return (Array.isArray(sharedNos) ? sharedNos : []).map((raceNo) => {
      const firstNumbers = selectedHorseNumbers(firstPicks.get(Number(raceNo)));
      const secondNumbers = selectedHorseNumbers(secondPicks.get(Number(raceNo)));
      const commonNumbers = firstNumbers.filter((number) => secondNumbers.includes(number));
      return {
        raceNo: Number(raceNo),
        firstNumbers,
        secondNumbers,
        commonNumbers,
        firstOnly: firstNumbers.filter((number) => !secondNumbers.includes(number)),
        secondOnly: secondNumbers.filter((number) => !firstNumbers.includes(number)),
        identical: firstNumbers.length === secondNumbers.length && firstNumbers.every((number) => secondNumbers.includes(number))
      };
    });
  }

  const AUTO_MODE_MIN_COLUMNS = 240;

  function selectCouponMode(picks, budget, unit = 1.25) {
    const legs = Array.isArray(picks)
      ? picks.filter((pick) => pick && Array.isArray(pick.ranked) && pick.ranked.length)
      : [];
    const safeUnit = Number(unit) > 0 ? Number(unit) : 1.25;
    const budgetValue = Number(budget);
    const columns = budgetValue > 0 ? Math.floor(budgetValue / safeUnit) : null;
    const easyLegs = legs.filter((pick) => pick.difficulty?.key === 'easy').length;
    const chaoticLegs = legs.filter((pick) => ['chaos', 'trap'].includes(pick.difficulty?.key)).length;
    const hardLegs = legs.filter((pick) => pick.difficulty?.key === 'hard').length;
    const strongFavorites = legs.filter((pick) => {
      const leader = pick.ranked?.[0];
      const share = Number(leader?.modelShare);
      return (Number.isFinite(share) && share >= 0.35) || Boolean(pick.marketFavorite);
    }).length;
    const metrics = { columns, easyLegs, chaoticLegs, hardLegs, strongFavorites, legs: legs.length };
    const structuralColumns = legs.reduce((product, pick) => {
      const length = Math.max(1, pick.ranked?.length || 0);
      if (pick.singleEligible || length === 1) return product;
      return product * Math.min(length, pick.difficulty?.key === 'chaos' ? 3 : 2);
    }, 1);
    metrics.structuralColumns = structuralColumns;

    if (legs.length < 6) {
      return { mode: 'balanced', reason: 'Altı ayak tamamlanmadığı için dengeli plan.', metrics };
    }
    if (!(budgetValue > 0)) {
      return { mode: 'balanced', reason: 'Bütçe sınırı yok; dengeli plan tam kapsamı güvenli kurar.', metrics };
    }
    if (columns < AUTO_MODE_MIN_COLUMNS) {
      return {
        mode: 'balanced',
        reason: `Bütçe ${columns} kolon; 6/6 avcısı için en az ${AUTO_MODE_MIN_COLUMNS} kolon gerekir.`,
        metrics
      };
    }
    // The hunter promises a wide floor (3 picks on chaos legs). If the budget cannot pay for
    // that floor it would silently fall back to narrow legs, so a balanced plan covers more.
    if (structuralColumns > columns) {
      return {
        mode: 'balanced',
        reason: `6/6 avcısı yapısal tabanı ${structuralColumns} kolon; bütçe ${columns} kolon. Dengeli plan daha geniş kapsar.`,
        metrics
      };
    }
    if (strongFavorites >= 2 && chaoticLegs >= 2) {
      return {
        mode: 'sixHunter',
        reason: `${strongFavorites} piyasa favorisi ve ${chaoticLegs} kaotik ayak var; bütçe ${columns} kolon.`,
        metrics
      };
    }
    if (easyLegs >= 3 && hardLegs >= 2) {
      return {
        mode: 'sixHunter',
        reason: `${easyLegs} net, ${hardLegs} zorlu ayak var; bütçe ${columns} kolon.`,
        metrics
      };
    }
    return {
      mode: 'balanced',
      reason: 'Banko/kaos dengesi 6/6 avcısı için yeterli değil; dengeli plan.',
      metrics
    };
  }

  // Signal-list order: the 16 measurable items of the 2026-12-11 blind archive test,
  // AGF weighted 8 and the rest 1. As a fixed 3-pick order it lifted 4/6+ from 53.9% to
  // 58.9% (McNemar p=0.031); through the real planner (v208, 241 pools) 4/6+ went 43.6 to
  // 48.1 at 300 TL (p=0.046) and 48.5 to 52.7 at 600 TL (p=0.055, 5/5 folds positive).
  // listFirst:false keeps the previous market union exactly.
  const LIST_ORDER_WEIGHTS = { agf: 8, kilo: 1, jockeyForm: 1, form6: 1, trackFit: 1, distanceFit: 1, sinifAnalizi: 1, handikap: 1, sprint: 1, startNo: 1, ekuri: 1, pedigree: 1, ahirNiyeti: 1, akrabalik: 1 };

  function foldText(value) {
    return String(value || "").toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, " ").trim();
  }

  function numericOrNull(value) {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function surnameOf(value) {
    const parts = foldText(value).split(" ").filter(Boolean);
    return parts.length ? parts[parts.length - 1] : "";
  }

  function minMaxScore(value, low, high, invert = false) {
    if (!Number.isFinite(value)) return null;
    if (!Number.isFinite(low) || !Number.isFinite(high) || high === low) return 50;
    const ratio = (value - low) / (high - low);
    return Math.max(0, Math.min(100, (invert ? 1 - ratio : ratio) * 100));
  }

  function signalListContext(units) {
    const agfs = units.map((unit) => numericOrNull(unit.agf)).filter((value) => value !== null && value > 0);
    const weights = units.map((unit) => numericOrNull(unit.weight)).filter((value) => value !== null);
    const stalls = units.map((unit) => numericOrNull(unit.startStall)).filter((value) => value !== null);
    const ownerCounts = new Map();
    const trainerCounts = new Map();
    for (const unit of units) {
      const owner = foldText(unit.owner);
      const trainer = foldText(unit.trainer);
      if (owner) ownerCounts.set(owner, (ownerCounts.get(owner) || 0) + 1);
      if (trainer) trainerCounts.set(trainer, (trainerCounts.get(trainer) || 0) + 1);
    }
    return {
      maxAgf: Math.max(1, ...agfs),
      weightLow: weights.length ? Math.min(...weights) : null,
      weightHigh: weights.length ? Math.max(...weights) : null,
      stallHigh: stalls.length ? Math.max(...stalls) : null,
      ownerCounts,
      trainerCounts
    };
  }

  function signalListScore(unit, context) {
    const features = unit?.features || {};
    const jockeySurname = surnameOf(unit?.jockey);
    const trainerSurname = surnameOf(unit?.trainer);
    const ownerSurname = surnameOf(unit?.owner);
    const kin = (jockeySurname && (jockeySurname === trainerSurname || jockeySurname === ownerSurname))
      || (trainerSurname && trainerSurname === ownerSurname) ? 100 : 50;
    const signals = {
      agf: minMaxScore(numericOrNull(unit?.agf), 0, context.maxAgf),
      kilo: minMaxScore(numericOrNull(unit?.weight), context.weightLow, context.weightHigh, true),
      jockeyForm: numericOrNull(features.jockeyFit),
      form6: numericOrNull(features.form),
      trackFit: numericOrNull(features.trackFit),
      distanceFit: numericOrNull(features.distanceFit),
      sinifAnalizi: numericOrNull(features.classHistory),
      handikap: numericOrNull(features.rating),
      sprint: numericOrNull(features.timeFit),
      startNo: minMaxScore(numericOrNull(unit?.startStall), 1, context.stallHigh, true),
      ekuri: (unit?.isCoupled || (Array.isArray(unit?.members) && unit.members.length > 1)) ? 100 : 50,
      pedigree: numericOrNull(features.pedigree),
      ahirNiyeti: (context.trainerCounts.get(foldText(unit?.trainer)) || 0) >= 2 ? 100 : 50,
      akrabalik: kin
    };
    let sum = 0;
    let weight = 0;
    for (const [key, value] of Object.entries(signals)) {
      if (!Number.isFinite(value) || !LIST_ORDER_WEIGHTS[key]) continue;
      sum += value * LIST_ORDER_WEIGHTS[key];
      weight += LIST_ORDER_WEIGHTS[key];
    }
    return weight ? sum / weight : 50;
  }

  function orderBySignalList(units) {
    const context = signalListContext(units);
    return units
      .map((unit, index) => ({ unit, index, score: signalListScore(unit, context) }))
      .sort((a, b) => b.score - a.score || String(a.unit.name || "").localeCompare(String(b.unit.name || ""), "tr-TR") || a.index - b.index)
      .map((entry) => entry.unit);
  }

  function buildMarketModelUnion(units, options = {}) {
    const listFirst = Boolean(options.listFirst);
    const ordered = (Array.isArray(units) ? units : []).map((unit, index) => ({
      ...unit,
      modelRank: index + 1,
      members: (Array.isArray(unit.members) && unit.members.length ? unit.members : [unit]).map((horse) => ({ ...horse, modelRank: index + 1 }))
    }));
    const agfRanks = marketRanks(ordered, (horse) => horse.agf, -1);
    const oddsRanks = marketRanks(ordered, (horse) => horse.odds, 1);
    const unitMarketRank = (unit) => {
      const members = Array.isArray(unit.members) && unit.members.length ? unit.members : [unit];
      const ranks = members.map((horse) => Math.min(agfRanks.get(horse) ?? Infinity, oddsRanks.get(horse) ?? Infinity)).filter(Number.isFinite);
      return ranks.length ? Math.min(...ranks) : Infinity;
    };
    const marketOrder = [...ordered].sort((a, b) => unitMarketRank(a) - unitMarketRank(b)
      || a.modelRank - b.modelRank
      || String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR'));
    const marketTop2 = marketOrder.slice(0, 2);
    const modelTop2 = ordered.slice(0, 2);
    const union = [];
    const seen = new Set();
    const add = (unit) => { if (!seen.has(unit)) { seen.add(unit); union.push(unit); } };
    if (listFirst) {
      orderBySignalList(ordered).slice(0, 3).forEach(add);
      marketOrder.forEach(add);
      ordered.forEach(add);
    } else {
      marketTop2.forEach(add);
      modelTop2.forEach(add);
      marketOrder.forEach(add);
      ordered.forEach(add);
    }
    // Only a unit with a real AGF/odds rank can be the protected favourite. Without market
    // data the union still orders the list, but nothing is marked as a market floor.
    const favorite = marketTop2[0] && Number.isFinite(unitMarketRank(marketTop2[0])) ? marketTop2[0] : null;
    // The second market unit stays protected. A conditional "strong contender only" rule was
    // measured on the 224-pool archive and reduced 4/6+ from 52.2% to 50.4% and 6/6 from 7 to 5
    // at 300 TL, because a weak-looking second market horse is still the best coverage pick.
    const contender = favorite ? marketOrder.find((unit) => unit !== favorite && Number.isFinite(unitMarketRank(unit))) || null : null;
    // Flag the protected slots on the units themselves: isValidatedSingle and describeLegSelection
    // read these flags, and the union order (not the prioritized order) is the live coupon order.
    if (favorite) favorite.marketFavorite = true;
    if (contender) contender.marketContender = true;
    const describe = (unit, marketRank) => unit ? {
      number: unit.number ?? unit.members?.[0]?.number,
      name: unit.name ?? unit.members?.[0]?.name,
      modelRank: unit.modelRank,
      marketRank,
      agf: Number(unit.agf ?? unit.members?.[0]?.agf),
      odds: Number(unit.odds ?? unit.members?.[0]?.odds)
    } : null;
    return {
      ranked: union,
      marketFavorite: describe(favorite, 1),
      marketFavoriteIndex: favorite ? union.indexOf(favorite) : -1,
      marketContender: describe(contender, 2),
      marketContenderIndex: contender ? union.indexOf(contender) : -1,
      marketContenderIndices: union.map((unit, index) => (unit.marketContender ? index : -1)).filter((index) => index >= 0),
      candidate: null,
      candidateIndex: -1,
      foreignContext: Boolean(options.foreignContext),
      listFirst
    };
  }

  return { scoreShape, marketCoverage, applyFormWildcard, applySurpriseWildcard, buildMarketModelUnion, requiredBudgetForPicks, coverageCost, classifyRaceDifficulty, getAllocationPriority, prioritizeCoverageCandidate, findLongshotSingles, SURPRISE_COVERAGE_UTILITY_BONUS, MIN_SINGLE_COVERAGE, buildAnalysisOnlyPool, getPoolStarts, STAKE_TAKEOUT, getPoolPlan, getPoolOverlaps, analyzeSharedLegs, isValidatedSingle, singleConfidenceScore, rankSingleCandidates, describeLegSelection, getMinimumSafeColumns, getTrapAwareCounts, recommendedUnitPrice, isRecommendedUnitPrice, verifyCouponPlan, getBreakPlan, getFlexibleCouponPlan, getSixHunterPlan, optimizeCouponCounts, selectCouponMode };
});
