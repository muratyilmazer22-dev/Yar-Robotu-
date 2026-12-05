(function (root, factory) {
  const optimizer = factory();
  if (typeof module === 'object' && module.exports) module.exports = optimizer;
  else root.CouponOptimizer = optimizer;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const SINGLE_GAP_THRESHOLD = 12.5;
  const MIN_SINGLE_COVERAGE = 50;

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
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
    const entropy = normalized.length > 1
      ? -normalized.reduce((sum, share) => sum + (share > 0 ? share * Math.log(share) : 0), 0) / Math.log(normalized.length)
      : 0;
    const independentCoverage = clamp(Number(horses[0]?.independentCoverage) || 0, 0, 100);
    if (normalized.length > 1 && (entropy >= 0.86 || (normalized.length >= 8 && leaderShare < 0.2) || independentCoverage < 25)) {
      return { key: 'chaos', label: 'Kaos ayak', entropy, leaderShare };
    }
    if (leaderShare >= 0.52 && leaderShare - secondShare >= 0.18 && independentCoverage >= 55) {
      return { key: 'easy', label: 'Daha net ayak', entropy, leaderShare };
    }
    return { key: 'hard', label: 'Zorlu ayak', entropy, leaderShare };
  }

  function getAllocationPriority(pick) {
    const leader = pick.ranked?.[0];
    if (!leader) return 1;
    const coverageConfidence = clamp(Number(leader.independentCoverage) || 0, 0, 100) / 100;
    const difficultyPriority = pick.difficulty?.key === 'chaos' ? 1.2 : pick.difficulty?.key === 'hard' ? 1.1 : pick.difficulty?.key === 'easy' ? 0.9 : 1;
    return (1 + (1 - coverageConfidence)) * difficultyPriority;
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

  function getStrongMarketFavorite(unit) {
    const members = Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit];
    const horse = members.find((candidate) => Number(candidate?.marketRank) === 1
      && Number(candidate?.agf) >= 25
      && Number(candidate?.odds) > 0
      && Number(candidate?.odds) <= 3
      && Number(candidate?.modelRank) <= 2
      && Number(candidate?.independentCoverage) >= 50
      && Number(candidate?.coverage) >= 50
      && Number(candidate?.performanceScore) >= 65
      && Number(candidate?.marketAgreement) >= 60
      && Number(candidate?.marketScore) - Number(candidate?.performanceScore) <= 15);
    return horse ? { horse, strength: Number(horse.agf) / Number(horse.odds) } : null;
  }

  function getMarketContender(unit) {
    const members = Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit];
    const horse = members
      .filter((candidate) => {
        const marketRank = Number(candidate?.marketRank);
        const agf = Number(candidate?.agf);
        const odds = Number(candidate?.odds);
        const modelRank = Number(candidate?.modelRank);
        return marketRank >= 2 && marketRank <= 3
          && agf >= 5
          && odds > 0 && odds <= 8
          && (!Number.isFinite(modelRank) || modelRank <= 10);
      })
      .sort((a, b) => Number(b.agf) - Number(a.agf) || Number(a.odds) - Number(b.odds))[0];
    return horse ? { horse, strength: Number(horse.agf) / Number(horse.odds) } : null;
  }

  function prioritizeCoverageCandidate(ranked) {
    const ordered = ranked.map((unit, index) => ({
      ...unit,
      modelRank: index + 1,
      members: (Array.isArray(unit.members) && unit.members.length ? unit.members : [unit]).map((horse) => ({
        ...horse,
        modelRank: index + 1
      }))
    }));
    const marketFavoriteEntry = ordered
      .map((unit, index) => ({ unit, index, evidence: getStrongMarketFavorite(unit) }))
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
      .map((unit, index) => ({ unit, index, evidence: getMarketContender(unit) }))
      .filter(({ evidence }) => evidence);
    const byStrength = (a, b) => b.evidence.strength - a.evidence.strength || a.index - b.index;
    const independentTopTwo = contenderCandidates.filter(({ unit, index }) => index <= 1 && !unit.isCoupled).sort(byStrength);
    const independentOutside = contenderCandidates.filter(({ unit, index }) => index > 1 && !unit.isCoupled).sort(byStrength);
    const contenderEntry = independentTopTwo[0]
      || independentOutside[0]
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
        odds: Number(contenderEntry.evidence.horse.odds)
      };
    }

    const promoteStrongestEkuri = () => {
      const strongestEkuriIndex = ordered.findIndex((unit) => unit.isCoupled);
      if (strongestEkuriIndex < 0) return;
      const [strongestEkuri] = ordered.splice(strongestEkuriIndex, 1);
      strongestEkuri.strongestEkuriSelection = true;
      if (strongestEkuriIndex <= 1 || strongestEkuri.marketContender || strongestEkuri.marketFavorite) {
        ordered.splice(strongestEkuriIndex, 0, strongestEkuri);
        return;
      }
      const insertAt = marketContender ? Math.min(2, ordered.length) : 0;
      ordered.splice(insertAt, 0, strongestEkuri);
    };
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
        marketContenderIndex: ordered.findIndex((unit) => unit.marketContender)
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
    const candidateIndex = marketContender
      ? Math.min(2, ordered.length)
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
      marketContenderIndex: ordered.findIndex((unit) => unit.marketContender)
    };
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

  function getPoolStarts(races, bulletinText = "") {
    const raceNumbers = [...new Set((Array.isArray(races) ? races : [])
      .map((race) => Number(race?.no))
      .filter((number) => Number.isSafeInteger(number) && number > 0))].sort((a, b) => a - b);
    if (!raceNumbers.length) return [];

    const normalizedBulletin = String(bulletinText || "")
      .toLocaleLowerCase("tr-TR")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/ı/g, "i");
    const raceSections = normalizedBulletin.split(/(?=^[ \t]*\d+\.\s*(?:kosu|race)\b)/im).filter(Boolean);
    const hasOfficialMarker = (section) => /\b6\s*['’`´]?\s*li\s+ganyan\b[\s\S]{0,160}?\bbu\s+kosudan\s+baslar\b/i.test(section);
    const officialMarkerSections = raceSections.filter(hasOfficialMarker);
    const markedStarts = [...new Set(officialMarkerSections
      .map((section) => Number(section.match(/^[ \t]*(\d+)\./)?.[1]))
      .filter((number) => raceNumbers.includes(number)))].sort((a, b) => a - b);
    if (officialMarkerSections.length) {
      return markedStarts;
    }

    return [raceNumbers[0]];
  }

  function isValidatedSingle(ranked) {
    if (!Array.isArray(ranked) || ranked.length === 0) return false;
    if (ranked.length === 1) return true;
    const leader = ranked[0];
    if (ranked.length < 2 || leader?.isCoupled || leader?.confidence === 'Düşük') return false;
    const coverage = Math.max(0, Math.min(100, Number(leader?.independentCoverage) || 0));
    const requiredGap = SINGLE_GAP_THRESHOLD + (100 - coverage) * 0.05;
    return ranked[0].score - ranked[1].score >= requiredGap && coverage >= MIN_SINGLE_COVERAGE;
  }

  function describeLegSelection(pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    const count = Number(pick?.count) || 1;
    const leader = ranked[0];
    if (!leader) return 'Seçilebilir at yok.';
    const gap = ranked.length > 1 ? Math.round((ranked[0].score - ranked[1].score) * 10) / 10 : null;
    const coverage = Math.round(Number(leader.independentCoverage) || 0);
    const parts = [];
    if (count === 1) {
      parts.push(ranked.length === 1
        ? 'Banko: tek koşabilir at.'
        : `Banko: lider farkı ${gap} puan, gereken eşik ${Math.round((SINGLE_GAP_THRESHOLD + (100 - coverage) * 0.05) * 10) / 10}; bağımsız veri kapsamı %${coverage}.`);
    } else {
      const reasons = [];
      if (pick.singleEligible === false || gap === null || gap < SINGLE_GAP_THRESHOLD) reasons.push(`lider farkı ${gap ?? '—'} puan banko eşiğinin (${SINGLE_GAP_THRESHOLD}) altında`);
      if (leader.confidence === 'Düşük' || coverage < MIN_SINGLE_COVERAGE) reasons.push(`bağımsız veri kapsamı %${coverage} yetersiz`);
      if (leader.isCoupled) reasons.push('eküri grubu');
      if (pick.difficulty?.label) reasons.push(pick.difficulty.label.toLowerCase());
      parts.push(`Çoklu (${count} at): ${reasons.join(', ') || 'bütçe kapsamı'}.`);
    }
    if (pick.marketContender) {
      const included = count > pick.marketContenderIndex;
      parts.push(`Piyasa koruması #${pick.marketContender.number ?? '?'} ${pick.marketContender.name || ''} (AGF %${pick.marketContender.agf}, oran ${pick.marketContender.odds.toFixed(2)}, piyasa sırası #${pick.marketContender.marketRank}) ${included ? 'kupona dahil edildi' : 'bütçe nedeniyle dışarıda kaldı'}.`);
    }
    if (pick.coverageCandidate) {
      const included = count > pick.coverageCandidateIndex;
      parts.push(`Sürpriz adayı #${pick.coverageCandidate.number ?? '?'} (düşük AGF, yüksek HP/orijin uyumu, bağımsız skor piyasadan +${Math.round(pick.coverageCandidate.edge * 10) / 10}) ${included ? 'kupona dahil edildi' : 'bütçe nedeniyle dışarıda kaldı'}.`);
    }
    return parts.join(' ');
  }

  function getMinimumSafeColumns(picks, maxSingles = 1) {
    const legs = Array.isArray(picks) ? picks : [];
    const eligibleSingles = legs.filter((pick) => pick.singleEligible && pick.ranked?.length > 1).length;
    const availableSingles = Math.min(Math.max(0, Math.floor(maxSingles)), eligibleSingles);
    return legs.reduce((columns, pick) => columns * (pick.ranked?.length > 1 ? 2 : 1), 1) / (2 ** availableSingles);
  }

  function getFlexibleCouponPlan(picks, budget, unit) {
    if (!Number.isFinite(unit) || unit <= 0) return { error: 'Kolon fiyatı sıfırdan büyük olmalıdır.' };
    const legs = Array.isArray(picks) ? picks : [];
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
      let allocation = optimizeCouponCounts(legs, maxColumns, false, 1);
      if (!allocation) {
        for (let allowedSingles = 1; allowedSingles <= legs.length; allowedSingles += 1) {
          allocation = optimizeCouponCounts(legs, maxColumns, false, allowedSingles, true);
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
    }

    const columns = counts.reduce((total, count) => total * count, 1);
    if (!Number.isSafeInteger(columns)) return { error: 'Kupon kolon sayısı güvenli hesap sınırını aşıyor.' };
    const total = Math.round(columns * unit * 100) / 100;
    if (!Number.isFinite(total)) return { error: 'Kupon tutarı güvenli hesap sınırını aşıyor.' };
    return {
      counts,
      columns,
      maxColumns,
      minimumColumns,
      referenceBudget,
      budgetExceeded: referenceBudget > 0 && total > referenceBudget,
      budgetNarrowed: counts.some((count, index) => count < fullCoverageCounts[index]),
      budgetCoverageLimited,
      total
    };
  }

  function optimizeCouponCounts(picks, maxColumns, _legacyAllowUnvalidatedSingles, maxSingles = 1, allowBudgetSingles = false) {
    let states = new Map([['1:0', { columns: 1, singles: 0, score: 0, counts: [] }]]);
    for (const pick of picks) {
      const nextStates = new Map();
      const cumulativeShares = [];
      pick.ranked.forEach((horse, index) => {
        cumulativeShares[index] = (cumulativeShares[index - 1] || 0) + horse.modelShare;
      });
      const firstCount = allowBudgetSingles || pick.singleEligible || pick.ranked.length === 1 ? 1 : 2;
      const allocationPriority = getAllocationPriority(pick);
      for (const state of states.values()) {
        for (let count = firstCount; count <= pick.ranked.length; count++) {
          const isDecisionSingle = count === 1 && pick.ranked.length > 1;
          const singles = state.singles + Number(isDecisionSingle);
          if (singles > maxSingles || state.columns > maxColumns / count) continue;
          const columns = state.columns * count;
          const coverage = Math.min(1, cumulativeShares[count - 1]);
          const includesCoverageCandidate = Number.isInteger(pick.coverageCandidateIndex) && pick.coverageCandidateIndex >= 0 && pick.coverageCandidateIndex < count;
          const candidateBonus = includesCoverageCandidate ? Math.max(0, Number(pick.coverageBonus) || 0) : 0;
          const score = state.score + allocationPriority * Math.log(Math.max(Number.EPSILON, coverage)) + candidateBonus;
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

  return { classifyRaceDifficulty, getAllocationPriority, prioritizeCoverageCandidate, SURPRISE_COVERAGE_UTILITY_BONUS, MIN_SINGLE_COVERAGE, buildAnalysisOnlyPool, getPoolStarts, isValidatedSingle, describeLegSelection, getMinimumSafeColumns, getFlexibleCouponPlan, optimizeCouponCounts };
});
