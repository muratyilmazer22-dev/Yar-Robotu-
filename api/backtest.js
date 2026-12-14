const { and, desc, eq, gte, lte, not } = require('drizzle-orm');
const { raceHistory, robotMemory } = require('../lib/db/schema');
const { MODEL_KEY, MODEL_VERSION } = require('../lib/model-version');
const rulesVersion = require('../lib/rules-version');
const { analyzeRace, BASE_WEIGHTS, PROBABILITY_SHRINK, raceWinProbabilities } = require('../scoring');
const { archiveFormScore, createArchiveIndexes, buildScoringRace } = require('../lib/archive-scoring');
const { getWinnerRank, getWinnerRankBucket, summarizeWinnerRankContexts } = require('../lib/backtest-metrics');
const { createReturnMetrics, recordReturn, finalizeReturnMetrics } = require('../lib/backtest-economics');
const { evaluateWalkForward } = require('../lib/advanced-model-evaluation');
const { walkForwardFingerprint } = require('../lib/walk-forward-report');
const { readStoredWalkForward } = require('../lib/walk-forward-store');
const { todayInTurkey } = require('../lib/race-dates');
const { domesticCondition } = require('../lib/serverless/race-history');
const { loadBacktestRows } = require('../lib/archive-file');

// The walk-forward refits the model for every fold; on the three-month archive that is far more
// than one request should spend. Reuse the result for a few minutes on the same instance.
const WALK_FORWARD_TTL_MS = 10 * 60 * 1000;
const walkForwardCache = new Map();
function cachedWalkForward(races) {
  const key = `${races.length}:${races[0]?.date || ''}:${races.at(-1)?.date || ''}`;
  const hit = walkForwardCache.get(key);
  if (hit && Date.now() - hit.at < WALK_FORWARD_TTL_MS) return hit.value;
  const value = evaluateWalkForward(races);
  if (walkForwardCache.size > 8) walkForwardCache.clear();
  walkForwardCache.set(key, { at: Date.now(), value });
  return value;
}
const { assessRaceQuality, partitionBacktestRows, trustedTjkSource } = require('../lib/archive-quality');
const archiveNumbering = require('../lib/archive-numbering');
const { normalizeArchiveRows } = require('../lib/archive-normalization');
const { summarizeSixLegPools } = require('../lib/six-leg-metrics');
const { selectionUnits } = require('../lib/ekuri');
const { buildCouponLeg, legsToPicks } = require('../lib/pipeline');
const { evaluateSixLegPlans } = require('../lib/six-leg-plan-backtest');

const BACKTEST_SCOPES = new Set(['domestic', 'foreign', 'all']);
function parseBacktestQuery(query = {}, today = todayInTurkey()) {
  const requested = String(query.scope || '').toLowerCase();
  const scope = BACKTEST_SCOPES.has(requested) ? requested : 'domestic';
  const limit = Math.min(5000, Math.max(1, Number.parseInt(query.limit, 10) || 2000));
  return { from: query.from || '1900-01-01', to: query.to || today, scope, limit };
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const parsed = new Date(`${value}T00:00:00Z`); return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function normalizeIdentityName(value) {
  return String(value || '').toLocaleUpperCase('tr-TR').normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I').replace(/[^A-Z0-9]+/g, ' ').trim();
}

function identity(horse) {
  const number = horse?.horseNumber ?? horse?.no ?? horse?.number;
  if (number != null && Number.isFinite(Number(number))) return `number:${Number(number)}`;
  return `name:${normalizeIdentityName(horse?.name)}`;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const today = todayInTurkey();
  const { from, to, scope, limit } = parseBacktestQuery(req.query || {}, today);
  if (!validDate(from) || !validDate(to) || from > to || to > today) {
    return res.status(400).json({ error: 'Use a valid archived date range that does not extend into the future.' });
  }

  let database = null;
  try {
    ({ db: database } = require('../lib/db'));
  } catch {
    database = null;
  }
  let archiveSource = database ? 'neon' : 'file';

  try {
    const scopeCondition = scope === 'domestic' ? domesticCondition : scope === 'foreign' ? not(domesticCondition) : null;
    const conditions = [gte(raceHistory.raceDate, from), lte(raceHistory.raceDate, to)];
    if (scopeCondition) conditions.push(scopeCondition);
    // The archive now holds more than 10k foreign rows. Score the newest bounded sample so the
    // 120s function can still answer; `sampled` tells the client the sample was capped.
    let sampledDescending = null;
    let storedAutomaticModel = null;
    if (database) {
      try {
        sampledDescending = await database.select().from(raceHistory)
          .where(and(...conditions))
          .orderBy(desc(raceHistory.raceDate), desc(raceHistory.city), desc(raceHistory.raceNo))
          .limit(limit);
        [storedAutomaticModel] = await database.select({ memoryValue: robotMemory.memoryValue }).from(robotMemory).where(eq(robotMemory.memoryKey, MODEL_KEY)).limit(1);
      } catch (error) {
        // classifyBacktestError nesne döndürür ({status, code, body}); eskiden string ile
        // karşılaştırıldığı için koşul her zaman doğruydu ve dosya yedeği hiç çalışmıyordu.
        const classified = classifyBacktestError(error);
        if (classified.status !== 503) throw error;
        database = null;
        archiveSource = 'file';
      }
    }
    if (!database) {
      sampledDescending = loadBacktestRows({ from, to, scope, limit });
      if (!sampledDescending) {
        return res.status(503).json({ error: 'The archive database is not configured or temporarily unavailable.', code: 'neon_unavailable' });
      }
    }
    const rows = sampledDescending.reverse();
    const normalizedRows = normalizeArchiveRows(rows);
    // Numaralandırma şüphesi olan satırlarda program numarası bitiş sırasıdır; numarayı isme
    // göre yeniden vermek sonucu eşitlik kırıcıdan ayırır ve satırı eğitime uygun yapar.
    for (const row of normalizedRows) archiveNumbering.repairFinishOrder(row);
    const { eligible: analysisRows, excluded: qualityExcludedRows } = partitionBacktestRows(normalizedRows);
    // The cron precomputes this report; the request only falls back to the 27 s refit when the
    // stored fingerprint does not match the exact sample it is scoring.
    const walkForwardKey = walkForwardFingerprint(analysisRows);
    let storedWalkForward = null;
    if (database) {
      try { storedWalkForward = await readStoredWalkForward({ database }); } catch { storedWalkForward = null; }
    }
    const qualityExclusionReasons = {};
    for (const row of qualityExcludedRows) {
      for (const issue of assessRaceQuality(row).issues) qualityExclusionReasons[issue] = (qualityExclusionReasons[issue] || 0) + 1;
    }
    const automaticModel = storedAutomaticModel?.memoryValue || null;
    const acceptedValidation = automaticModel?.lastAcceptedValidation || null;
    const automaticWeights = automaticModel?.weights;
    const hasValidatedAutomaticModel = Boolean(
      automaticModel?.model === MODEL_VERSION
      && acceptedValidation?.from
      && automaticWeights
      && Object.keys(BASE_WEIGHTS).every((key) => Number.isFinite(Number(automaticWeights[key])))
    );
    const bySurface = new Map();
    const byRaceType = new Map();
    const thresholds = [10, 12.5, 15];
    const validationDates = [...new Set(analysisRows.map((row) => String(row.raceDate)))].sort();
    const validationStartIndex = Math.floor(validationDates.length * 0.8);
    const validationStartDate = validationDates.length >= 5 ? validationDates[validationStartIndex] || null : null;
    const thresholdValidation = thresholds.map((threshold) => ({ threshold, candidates: 0, wins: 0 }));
    let validationRaces = 0;
    let validationTop1Hits = 0;
    let evaluatedRaces = 0;
    let omittedRaces = 0;
    let topThreeHitRaces = 0;
    let totalTopThreeHits = 0;
    let winnerHits = 0;
    let randomPickRateTotal = 0;
    let winnerTopThreeRankHits = 0;
    const winnerRankCounts = { "1": 0, "2–3": 0, "4–6": 0, "7+": 0 };
    const exactWinnerRankCounts = {};
    const sixLegPoolRaces = [];
    let totalWinnerRank = 0;
    let marketFavoriteHits = 0;
    let surpriseCandidateRaces = 0;
    let surpriseCandidateWinnerHits = 0;
    let validationMarketFavoriteHits = 0;
    let automaticValidationRaces = 0;
    let automaticModelTop1Hits = 0;
    let automaticMarketFavoriteHits = 0;
    let automaticBaselineBrierTotal = 0;
    let automaticLearnedBrierTotal = 0;
    let calibrationRaces = 0;
    let calibrationTopProbabilityTotal = 0;
    let calibrationWinnerProbabilityTotal = 0;
    let calibrationBrierTotal = 0;
    let calibrationLogLossTotal = 0;
    const returnMetrics = { fixed: createReturnMetrics(), favorite: createReturnMetrics(), automatic: createReturnMetrics() };
    const derivedFeatureCounts = {
      ...Object.fromEntries(Object.keys(BASE_WEIGHTS).map((feature) => [feature, { present: 0, total: 0 }])),
      jockeyVenueFit: { present: 0, total: 0 }
    };
    const archiveIndexes = createArchiveIndexes(analysisRows);
    const walkForwardRaces = [];
    const racePlanIndex = new Map();
    const contextualWinnerRanks = [];

    for (const row of analysisRows) {
      const program = row.program || {};
      const results = row.results || {};
      const horses = Array.isArray(program.runners) ? program.runners : [];
      const finishers = Array.isArray(results.runners) ? results.runners : [];
      if (horses.length < 2 || finishers.length < 1) {
        omittedRaces += 1;
        continue;
      }

      const finishById = new Map(finishers.map((horse) => [identity(horse), Number(horse.finishPosition)]).filter(([, place]) => Number.isFinite(place) && place > 0));
      const { scoringRace, raceDate } = buildScoringRace(row, archiveIndexes);
      const scores = analyzeRace(scoringRace);
      for (const horse of scores) {
        for (const feature of Object.keys(derivedFeatureCounts)) {
          const count = derivedFeatureCounts[feature];
          count.total += 1;
          if (Number.isFinite(horse.features?.[feature])) count.present += 1;
        }
      }
      const matched = scores.map((horse) => ({ horse, place: finishById.get(identity(horse)) })).filter((entry) => Number.isFinite(entry.place));
      const winnerEntry = matched.find((entry) => entry.place === 1);
      if (!winnerEntry) {
        omittedRaces += 1;
        continue;
      }

      evaluatedRaces += 1;
      const leaderProbability = Number(scores[0]?.theoreticalProbability);
      const winnerProbability = Number(winnerEntry.horse.theoreticalProbability);
      if (Number.isFinite(leaderProbability) && Number.isFinite(winnerProbability) && winnerProbability > 0) {
        calibrationRaces += 1;
        calibrationTopProbabilityTotal += leaderProbability;
        calibrationWinnerProbabilityTotal += winnerProbability;
        calibrationLogLossTotal -= Math.log(winnerProbability);
        calibrationBrierTotal += scores.reduce((total, horse) => total + ((Number(horse.theoreticalProbability) || 0) - Number(identity(horse) === identity(winnerEntry.horse))) ** 2, 0);
      }
      walkForwardRaces.push({
        date: raceDate,
        city: String(row.city || ''),
        country: String(row.country || program.country || ''),
        countryCode: String(row.countryCode || program.countryCode || ''),
        surface: String(program.surface || ''),
        distance: Number.isFinite(Number(program.distance)) ? Number(program.distance) : null,
        winner: Number(winnerEntry.horse.number),
        horses: scores.map((horse) => ({
          number: Number(horse.number),
          finishPosition: finishById.get(identity(horse)) ?? null,
          agf: Number.isFinite(horse.agf) ? horse.agf : null,
          features: horse.features,
          coverage: horse.coverage,
          runningStyle: horse.runningStyle,
          isFrontRunner: horse.isFrontRunner,
          frontRunner: horse.frontRunner,
          isSprinter: horse.isSprinter,
          style: horse.style,
          runningType: horse.runningType,
          marketAgreement: horse.marketAgreement
        }))
      });
      const countryCode = String(row.countryCode || program.countryCode || '').toLocaleUpperCase('tr-TR');
      const foreignContext = Boolean(countryCode && !['TR', 'TÜRKİYE', 'TURKIYE', 'TURKEY'].includes(countryCode));
      // The coupon leg order is shared with the live app (lib/pipeline union order). The live app
      // additionally re-ranks each leg by model score (coupon-protection protectLeg) and allocates
      // with planProtected; evaluateSixLegPlans reproduces that in its `guarded` summary so the
      // "live coupon" backtest is not measured on a different plan (balanced/sixHunter are kept as
      // the older comparison plans).
      const leg = buildCouponLeg({ no: Number(row.raceNo) }, selectionUnits(scores), { foreignContext });
      const pick = legsToPicks([leg])[0];
      racePlanIndex.set(`${raceDate}|${String(row.city || '')}|${Number(row.raceNo)}`, {
        date: raceDate,
        city: String(row.city || ''),
        no: Number(row.raceNo),
        ranked: pick.ranked,
        winner: { number: Number(winnerEntry.horse.number), name: winnerEntry.horse.name, couplingGroup: winnerEntry.horse.couplingGroup },
        difficulty: pick.difficulty,
        marketFavorite: pick.marketFavorite,
        marketFavoriteIndex: pick.marketFavoriteIndex,
        marketContender: pick.marketContender,
        marketContenderIndex: pick.marketContenderIndex,
        marketContenderIndices: pick.marketContenderIndices,
        coverageCandidate: pick.coverageCandidate,
        coverageCandidateIndex: pick.coverageCandidateIndex,
        coverageBonus: pick.coverageBonus,
        singleEligible: pick.singleEligible,
        // The live coupon's 1900 m dirt floor needs the race distance/surface; without them the
        // "guarded" summary (evaluateSixLegPlans) would relax a floor the app actually keeps.
        distance: Number(program.distance) || 0,
        surface: program.surface || ''
      });
      const selected = scores.slice(0, 3).map((horse) => ({ horse, place: finishById.get(identity(horse)) }));
      const hits = selected.filter((entry) => Number.isFinite(entry.place) && entry.place <= 3).length;
      totalTopThreeHits += hits;
      if (hits > 0) topThreeHitRaces += 1;
      const winnerRank = getWinnerRank(scores, winnerEntry.horse.number);
      const winnerRankBucket = getWinnerRankBucket(winnerRank);
      if (winnerRank) exactWinnerRankCounts[String(winnerRank)] = (exactWinnerRankCounts[String(winnerRank)] || 0) + 1;
      sixLegPoolRaces.push({ date: raceDate, city: String(row.city || ''), raceNo: Number(row.raceNo), winnerRank });
      if (winnerRankBucket) {
        winnerRankCounts[winnerRankBucket] += 1;
        totalWinnerRank += winnerRank;
        if (winnerRank <= 3) winnerTopThreeRankHits += 1;
        contextualWinnerRanks.push({
          date: raceDate,
          city: row.city,
          country: row.country || program.country || '',
          countryCode: row.countryCode || program.countryCode || '',
          distance: program.distance,
          surface: program.surface,
          rank: winnerRank
        });
      }
      const modelLeaderHit = winnerRank === 1;
      if (modelLeaderHit) winnerHits += 1;
      randomPickRateTotal += 1 / Math.max(1, scores.length);
      const marketFavorite = scores.filter((horse) => horse.marketScore !== null).sort((a, b) => b.marketScore - a.marketScore)[0];
      const marketFavoriteHit = Boolean(marketFavorite && marketFavorite.number === winnerEntry.horse.number);
      if (marketFavoriteHit) marketFavoriteHits += 1;
      const winningOdds = Number(finishers.find((horse) => identity(horse) === identity(winnerEntry.horse))?.odds);
      recordReturn(returnMetrics.fixed, scores[0], winnerEntry.horse.number, winningOdds);
      recordReturn(returnMetrics.favorite, marketFavorite, winnerEntry.horse.number, winningOdds);
      const surpriseCandidates = scores.filter((horse) => horse.signal === 'Sürpriz adayı');
      if (surpriseCandidates.length) {
        surpriseCandidateRaces += 1;
        if (surpriseCandidates.some((horse) => Number(horse.number) === Number(winnerEntry.horse.number))) surpriseCandidateWinnerHits += 1;
      }

      if (validationStartDate && String(row.raceDate) >= validationStartDate) {
        validationRaces += 1;
        if (modelLeaderHit) validationTop1Hits += 1;
        if (marketFavoriteHit) validationMarketFavoriteHits += 1;
        const gap = scores.length > 1 ? scores[0].score - scores[1].score : 0;
        if ((scores[0]?.independentCoverage || 0) >= 50) {
          for (const result of thresholdValidation) {
            if (gap >= result.threshold) {
              result.candidates += 1;
              if (matched.find((entry) => entry.horse.number === scores[0].number)?.place === 1) result.wins += 1;
            }
          }
        }
      }

      if (hasValidatedAutomaticModel && raceDate >= acceptedValidation.from) {
        const eligibleContextWeights = Object.fromEntries(Object.entries(automaticModel.contextWeights || {}).filter(([key, weights]) => {
          const contextReport = automaticModel.contextReports?.[key];
          return contextReport?.updated && contextReport.validationStartDate && raceDate >= contextReport.validationStartDate
            && Object.keys(BASE_WEIGHTS).every((name) => Number.isFinite(Number(weights?.[name])));
        }));
        const learnedScores = analyzeRace(scoringRace, {
          modelWeights: automaticWeights,
          contextWeights: eligibleContextWeights
        });
        const learnedWinnerRank = getWinnerRank(learnedScores, winnerEntry.horse.number);
        const learnedFavorite = learnedScores.filter((horse) => horse.marketScore !== null).sort((a, b) => b.marketScore - a.marketScore)[0];
        if (learnedWinnerRank === 1) automaticModelTop1Hits += 1;
        if (learnedFavorite?.number === winnerEntry.horse.number) automaticMarketFavoriteHits += 1;
        recordReturn(returnMetrics.automatic, learnedScores[0], winnerEntry.horse.number, winningOdds);
        const baselineProbabilities = raceWinProbabilities(scores, BASE_WEIGHTS);
        const learnedProbabilities = raceWinProbabilities(learnedScores, automaticWeights);
        automaticBaselineBrierTotal += baselineProbabilities.reduce((total, probability, index) => total + (probability - Number(scores[index].number === winnerEntry.horse.number)) ** 2, 0);
        automaticLearnedBrierTotal += learnedProbabilities.reduce((total, probability, index) => total + (probability - Number(learnedScores[index].number === winnerEntry.horse.number)) ** 2, 0);
        automaticValidationRaces += 1;
      }

      const surface = String(program.surface || 'Belirtilmedi');
      const group = bySurface.get(surface) || { races: 0, topThreeHitRaces: 0, totalTopThreeHits: 0, winnerHits: 0 };
      group.races += 1;
      group.topThreeHitRaces += hits > 0 ? 1 : 0;
      group.totalTopThreeHits += hits;
      group.winnerHits += modelLeaderHit ? 1 : 0;
      bySurface.set(surface, group);

      const raceType = String(program.raceCategory || program.raceType || 'Tür belirtilmedi');
      const typeGroup = byRaceType.get(raceType) || { races: 0, topThreeHitRaces: 0, totalTopThreeHits: 0, winnerHits: 0 };
      typeGroup.races += 1;
      typeGroup.topThreeHitRaces += hits > 0 ? 1 : 0;
      typeGroup.totalTopThreeHits += hits;
      typeGroup.winnerHits += modelLeaderHit ? 1 : 0;
      byRaceType.set(raceType, typeGroup);
    }

    const walkForwardValidation = storedWalkForward?.fingerprint === walkForwardKey
      ? storedWalkForward.report
      : cachedWalkForward(walkForwardRaces);
    const sixLegPlanEvaluation = evaluateSixLegPlans(racePlanIndex, { unit: 1.25 });
    const archiveDates = [...new Set(normalizedRows.map((row) => String(row.raceDate || '').slice(0, 10)).filter((date) => validDate(date)))].sort();
    const featureCoverage = Object.fromEntries(Object.entries(derivedFeatureCounts).map(([feature, count]) => [feature, {
      ...count,
      rate: count.total ? Number((count.present / count.total * 100).toFixed(1)) : null
    }]));
    const sourceFieldChecks = {
      jockeyFit: (runner) => Boolean(String(runner.jockey || '').trim()),
      trackFit: (_, program) => Boolean(String(program.surface || '').trim()),
      distanceFit: (_, program) => Number.isFinite(Number(program.distance)) && Number(program.distance) > 0,
      weightFit: (runner) => Number.isFinite(Number(runner.weight)) && Number(runner.weight) > 0,
      pedigree: (runner) => Boolean(String(runner.sire || runner.origin || '').trim())
    };
    const sourceFieldCoverage = Object.fromEntries(Object.entries(sourceFieldChecks).map(([feature, hasValue]) => {
      let total = 0;
      let present = 0;
      for (const row of analysisRows) {
        const program = row.program || {};
        for (const runner of Array.isArray(program.runners) ? program.runners : []) {
          if (runner.scratched) continue;
          total += 1;
          if (hasValue(runner, program)) present += 1;
        }
      }
      return [feature, { present, total, rate: total ? Number((present / total * 100).toFixed(1)) : null }];
    }));
    const archiveDataQuality = {
      races: rows.length,
      from: archiveDates[0] || null,
      to: archiveDates.at(-1) || null,
      distinctDates: archiveDates.length,
      trustedTjkRaces: normalizedRows.filter((row) => trustedTjkSource(row.sourceUrls)).length,
      unverifiedSourceRaces: normalizedRows.filter((row) => !trustedTjkSource(row.sourceUrls)).length,
      featureCoverage,
      sourceFieldCoverage
    };
    const rate = (value, total) => total ? Number((value / total * 100).toFixed(1)) : null;
    return res.status(200).json({
      archiveDataQuality,
      model: 'deterministic-baseline-v1',
      rulesVersion: rulesVersion.describeRulesVersion(),
      from,
      to,
      scope,
      archiveSource,
      sampleLimit: limit,
      sampled: rows.length >= limit,
      storedRaces: rows.length,
      qualityExcludedRaces: qualityExcludedRows.length,
      qualityExclusionReasons,
      analysisEligibleRaces: analysisRows.length,
      sixLegPoolProxy: summarizeSixLegPools(sixLegPoolRaces),
      sixLegPlanEvaluation,
      evaluatedRaces,
      omittedRaces,
      topThreeHitRaceRate: rate(topThreeHitRaces, evaluatedRaces),
      averageTopThreeHits: evaluatedRaces ? Number((totalTopThreeHits / evaluatedRaces).toFixed(2)) : null,
      winnerHitRate: rate(winnerHits, evaluatedRaces),
      probabilityCalibration: {
        method: 'uniform_shrink',
        shrink: PROBABILITY_SHRINK,
        races: calibrationRaces,
        averageLeaderProbability: calibrationRaces ? Number((calibrationTopProbabilityTotal / calibrationRaces * 100).toFixed(1)) : null,
        averageWinnerProbability: calibrationRaces ? Number((calibrationWinnerProbabilityTotal / calibrationRaces * 100).toFixed(1)) : null,
        observedTop1Rate: rate(winnerHits, calibrationRaces),
        brier: calibrationRaces ? Number((calibrationBrierTotal / calibrationRaces).toFixed(4)) : null,
        logLoss: calibrationRaces ? Number((calibrationLogLossTotal / calibrationRaces).toFixed(4)) : null,
        note: 'Model olasılıkları arşivdeki gerçek kazanma oranına göre düzgünleştirilir; lider olasılığı tek başına kazanma garantisi değildir.'
      },
      randomPickHitRate: evaluatedRaces ? Number((randomPickRateTotal / evaluatedRaces * 100).toFixed(1)) : null,
      winnerTopThreeRankRate: rate(winnerTopThreeRankHits, evaluatedRaces),
      averageWinnerRank: evaluatedRaces ? Number((totalWinnerRank / evaluatedRaces).toFixed(2)) : null,
      winnerRankCounts,
      exactWinnerRankCounts,
      winnerRankContext: summarizeWinnerRankContexts(contextualWinnerRanks),
      marketFavoriteHitRate: rate(marketFavoriteHits, evaluatedRaces),
      returnMetrics: {
        fixed: finalizeReturnMetrics(returnMetrics.fixed),
        favorite: finalizeReturnMetrics(returnMetrics.favorite),
        automatic: finalizeReturnMetrics(returnMetrics.automatic),
        basis: 'Birim bahis; yalnızca kazanan at için pozitif TJK ganyan oranı bulunan koşular ROI paydasına alınır. Bu simülasyon kupon getirisi veya gelecek performans garantisi değildir.'
      },
      surpriseCandidateHitRate: rate(surpriseCandidateWinnerHits, surpriseCandidateRaces),
      surpriseCandidateRaces,
      surpriseCandidateWinnerHits,
      validation: {
        from: validationStartDate,
        to: validationDates.at(-1) || null,
        races: validationRaces,
        baselineTop1HitRate: rate(validationTop1Hits, validationRaces),
        marketFavoriteHitRate: rate(validationMarketFavoriteHits, validationRaces),
        minimumUsefulCandidates: 30,
        thresholds: thresholdValidation.map((item) => ({
          scoreGap: item.threshold,
          independentCoverageMinimum: 50,
          candidates: item.candidates,
          wins: item.wins,
          winRate: rate(item.wins, item.candidates),
          enoughCandidates: item.candidates >= 30,
          validated: item.candidates >= 30 && validationRaces > 0 && item.wins / item.candidates > validationTop1Hits / validationRaces
        }))
      },
      walkForwardValidation,
      automaticModelValidation: {
        available: hasValidatedAutomaticModel,
        reason: hasValidatedAutomaticModel ? null : 'Ortak hafızada ileri-tarih doğrulaması bulunan öğrenilmiş ağırlık yok.',
        model: hasValidatedAutomaticModel ? automaticModel.model : null,
        from: acceptedValidation?.from || null,
        to: acceptedValidation?.to || null,
        races: automaticValidationRaces,
        modelTop1HitRate: rate(automaticModelTop1Hits, automaticValidationRaces),
        marketFavoriteHitRate: rate(automaticMarketFavoriteHits, automaticValidationRaces),
        baselineBrier: automaticValidationRaces ? Number((automaticBaselineBrierTotal / automaticValidationRaces).toFixed(4)) : null,
        learnedBrier: automaticValidationRaces ? Number((automaticLearnedBrierTotal / automaticValidationRaces).toFixed(4)) : null,
        trainingReport: automaticModel?.report || null,
        finalHoldout: automaticModel?.holdoutEvaluation || null,
        holdoutFrom: automaticModel?.report?.holdoutStartDate || null,
        holdoutTo: automaticModel?.report?.holdoutTo || null,
        contextModelCount: Object.keys(automaticModel?.contextWeights || {}).length,
        refreshedAt: automaticModel?.refreshedAt || null
      },
      bySurface: Array.from(bySurface, ([surface, group]) => ({
        surface,
        races: group.races,
        topThreeHitRaceRate: rate(group.topThreeHitRaces, group.races),
        averageTopThreeHits: Number((group.totalTopThreeHits / group.races).toFixed(2)),
        winnerHitRate: rate(group.winnerHits, group.races)
      })),
      byRaceType: Array.from(byRaceType, ([raceType, group]) => ({
        raceType,
        races: group.races,
        topThreeHitRaceRate: rate(group.topThreeHitRaces, group.races),
        averageTopThreeHits: Number((group.totalTopThreeHits / group.races).toFixed(2)),
        winnerHitRate: rate(group.winnerHits, group.races)
      })),
      method: 'Ana rapor sabit temel ağırlıklarla form, piyasa, HP, pedigri, grup seviyesi/bitiriş, sınıf geçmişi, ülke/hipodrom, hava, pist ve derece sinyallerini değerlendirir. Ayrı otomatik-model karşılaştırması yalnızca modelin eğitiminde kullanılmamış, kabul edilmiş ileri tarih doğrulama aralığını kullanır. Walk-forward bölümündeki Plackett–Luce sıralama ölçümleri, mevcut kazanma olasılıklarını at gücü kabul ederek koşullu ilk-üç sıralama olasılığı üretir; ayrı eğitilmiş model değildir ve ana tahmini değiştirmez. Tüm arşiv indeksleri hedef tarihten önceki yarışlarla sınırlandırılır. 30’dan az eşik adayı sonuçları yön gösterici sayılmamalıdır. Sonuçlar kazanma garantisi değildir.'
    });
  } catch (error) {
    const classified = classifyBacktestError(error);
    if (classified.status === 503) {
      console.error('backtest archive error', classified.code, String(error?.cause?.message || error?.message || error).slice(0, 300));
    }
    return res.status(classified.status).json(classified.body);
  }
};

// Drizzle wraps the driver error, so the connection code sits on `cause`; the wrapper message
// carries the SQL, which must never reach the client.
function classifyBacktestError(error) {
  const unavailableCodes = new Set(['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN', '57P01', '57P02', '57P03', '53000', '53100', '53200', '53300']);
  const code = String(error?.code || error?.cause?.code || '');
  const message = String(error?.cause?.message || error?.message || '');
  if (unavailableCodes.has(code) || /connection url is not configured|must use the postgres|temporarily unavailable|quota|too many connections/i.test(message)) {
    return { status: 503, code: 'neon_unavailable', body: { error: 'The archive database is temporarily unavailable.', code: 'neon_unavailable' } };
  }
  return { status: 500, code: code || 'unknown', body: { error: 'Backtest failed.' } };
}

module.exports.parseBacktestQuery = parseBacktestQuery;
module.exports.classifyBacktestError = classifyBacktestError;
module.exports.identity = identity;
module.exports.normalizeIdentityName = normalizeIdentityName;
module.exports.archiveFormScore = archiveFormScore;
