const { BASE_WEIGHTS, MINIMUM_TRAINING_DATES, fitModel } = require('./automatic-learning');
const { summarizeWinnerRankContexts } = require('./backtest-metrics');
const { detectPaceScenario, raceWinProbabilities } = require('../scoring');
const { pairedSkillPValue } = require('./statistics');

const MINIMUM_EVIDENCE_FOLDS = 5;
const DEFAULT_EVALUATION_DATES = 24;
const MAXIMUM_WALK_FORWARD_FOLDS = 12;
const MINIMUM_BLEND_CALIBRATION_RACES = 20;
const CALIBRATION_BIN_COUNT = 10;
const PROBABILITY_FLOOR = 1e-15;
const EXPERIMENTAL_FEATURE_KEYS = ['jockeyVenueFit'];
const FEATURE_KEYS = [...Object.keys(BASE_WEIGHTS), ...EXPERIMENTAL_FEATURE_KEYS];

function normalizeWeights(weights) {
  const total = Object.values(weights || {}).reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0);
  return Object.fromEntries(Object.entries(weights || {}).map(([key, value]) => [
    key,
    total ? Math.max(0, Number(value) || 0) / total : 0
  ]));
}

const EXPERIMENTAL_MARKET_HEAVY_WEIGHTS = normalizeWeights({
  rating: 14, form: 10, market: 38, pedigree: 4, dosageDistanceFit: 3, groupFit: 3,
  classHistory: 4, timeFit: 3, rivalFit: 2, venueFit: 3, weatherFit: 1, trackFit: 3,
  jockeyFit: 3, jockeyPairFit: 2, distanceFit: 2, restFit: 1, weightFit: 1, tackFit: 1,
  speed: 2, workoutFit: 1, marketMovementFit: 1, bestTimeFit: 0
});

function probabilitiesForWeights(race, weights) {
  const pace = detectPaceScenario(race, race.horses);
  return raceWinProbabilities(race.horses, weights, pace);
}

function marketResidualProbabilities(race, weights, strength = 0.25) {
  const market = marketProbabilities(race.horses);
  if (!market) return null;
  const base = probabilitiesForWeights(race, weights);
  if (!base || base.length !== market.length) return null;
  const boundedStrength = Math.max(0, Math.min(1, Number(strength) || 0));
  const marketLogits = market.map((probability) => Math.log(Math.max(PROBABILITY_FLOOR, probability)));
  const baseLogits = base.map((probability) => Math.log(Math.max(PROBABILITY_FLOOR, probability)));
  const meanBaseLogit = baseLogits.reduce((sum, value) => sum + value, 0) / baseLogits.length;
  const adjusted = marketLogits.map((value, index) => value + boundedStrength * (baseLogits[index] - meanBaseLogit));
  const maximum = Math.max(...adjusted);
  return normalizeProbabilities(adjusted.map((value) => Math.exp(value - maximum)));
}

function selectMarketResidualStrength(calibrationRaces, weights, minimumRaces = MINIMUM_BLEND_CALIBRATION_RACES) {
  const usable = (Array.isArray(calibrationRaces) ? calibrationRaces : [])
    .filter((race) => Array.isArray(race.horses) && marketProbabilities(race.horses));
  if (usable.length < minimumRaces) return null;
  const marketOnly = usable.map((race) => ({ ...race, candidate: marketProbabilities(race.horses) }));
  const marketReport = summarizeProbabilities(marketOnly, 'candidate');
  let best = { strength: 0, logLoss: marketReport.logLoss };
  for (const strength of [0.05, 0.1, 0.15, 0.2, 0.3, 0.5, 0.75, 1]) {
    const candidate = usable.map((race) => ({ ...race, candidate: marketResidualProbabilities(race, weights, strength) }));
    const report = summarizeProbabilities(candidate, 'candidate');
    if (Number.isFinite(report.logLoss) && report.logLoss < best.logLoss - 1e-12) best = { strength, logLoss: report.logLoss };
  }
  return { ...best, races: usable.length };
}

function normalizeProbabilities(probabilities) {
  if (!Array.isArray(probabilities) || probabilities.length < 2) return null;
  if (probabilities.some((value) => !Number.isFinite(value) || value < 0)) return null;
  const total = probabilities.reduce((sum, value) => sum + value, 0);
  if (!(total > 0)) return null;
  return probabilities.map((value) => value / total);
}

function marketProbabilities(horses) {
  if (!Array.isArray(horses) || horses.length < 2) return null;
  const shares = horses.map((horse) => horse.agf);
  if (shares.some((value) => !Number.isFinite(value) || value < 0)) return null;
  return normalizeProbabilities(shares);
}

// Bir sinyalin tabanı geçtiğini söylemek için nokta üstünlük yetmez: eşleştirilmiş kesin
// binom p<0,05 şart. "Daha iyi görünüp" anlamsız olan sinyal rapora 'geçti' diye yazılmaz.
function signalBeatsBaseline(signalReport, baselineReport) {
  if (!Number.isFinite(signalReport?.topOneHitRate) || !Number.isFinite(baselineReport?.topOneHitRate)) return null;
  if (!(signalReport.topOneHitRate > baselineReport.topOneHitRate)) return false;
  return pairedSkillPValue(signalReport.outcomes, baselineReport.outcomes) < 0.05;
}

function summarizeProbabilities(races, strategy) {
  let scoredRaces = 0;
  let brierTotal = 0;
  let logLossTotal = 0;
  let topOneHits = 0;
  // Eşleştirilmiş beceri testi için yarış başına "lideri kazandı mı" (stratejiler hizalı).
  const outcomes = [];
  const bins = Array.from({ length: CALIBRATION_BIN_COUNT }, (_, index) => ({
    lower: index / CALIBRATION_BIN_COUNT,
    upper: (index + 1) / CALIBRATION_BIN_COUNT,
    count: 0,
    predictedTotal: 0,
    observedTotal: 0
  }));

  for (const race of races) {
    const probabilities = normalizeProbabilities(race[strategy]);
    const winnerIndex = race.horses.findIndex((horse) => Number(horse.number) === Number(race.winner));
    if (!probabilities || probabilities.length !== race.horses.length || winnerIndex < 0) continue;

    scoredRaces += 1;
    const winnerProbability = Math.max(PROBABILITY_FLOOR, probabilities[winnerIndex]);
    logLossTotal -= Math.log(winnerProbability);
    brierTotal += probabilities.reduce((sum, probability, index) => sum + (probability - Number(index === winnerIndex)) ** 2, 0);
    const leaderIndex = probabilities.indexOf(Math.max(...probabilities));
    topOneHits += Number(leaderIndex === winnerIndex);
    outcomes.push(leaderIndex === winnerIndex);

    probabilities.forEach((probability, index) => {
      const binIndex = Math.min(CALIBRATION_BIN_COUNT - 1, Math.floor(probability * CALIBRATION_BIN_COUNT));
      const bin = bins[binIndex];
      bin.count += 1;
      bin.predictedTotal += probability;
      bin.observedTotal += Number(index === winnerIndex);
    });
  }

  const calibration = bins.filter((bin) => bin.count > 0).map((bin) => ({
    lower: bin.lower,
    upper: bin.upper,
    count: bin.count,
    meanPredicted: bin.predictedTotal / bin.count,
    observedRate: bin.observedTotal / bin.count
  }));
  const calibrationError = scoredRaces
    ? bins.reduce((total, bin) => total + (bin.count ? bin.count * Math.abs(bin.predictedTotal / bin.count - bin.observedTotal / bin.count) : 0), 0)
      / bins.reduce((total, bin) => total + bin.count, 0)
    : null;

  return {
    races: scoredRaces,
    outcomes,
    topOneHits,
    topOneHitRate: scoredRaces ? topOneHits / scoredRaces : null,
    brier: scoredRaces ? brierTotal / scoredRaces : null,
    logLoss: scoredRaces ? logLossTotal / scoredRaces : null,
    calibrationError,
    calibration
  };
}

function selectMarketBlend(calibrationRaces, minimumRaces = MINIMUM_BLEND_CALIBRATION_RACES) {
  const usable = calibrationRaces.filter((race) => race.market && race.learned);
  if (usable.length < minimumRaces) return null;
  let best = { marketWeight: 0, logLoss: summarizeProbabilities(usable.map((race) => ({ ...race, candidate: race.learned })), 'candidate').logLoss };
  for (let step = 1; step <= 20; step += 1) {
    const marketWeight = step / 20;
    const candidate = usable.map((race) => ({
      ...race,
      candidate: race.learned.map((probability, index) => probability * (1 - marketWeight) + race.market[index] * marketWeight)
    }));
    const logLoss = summarizeProbabilities(candidate, 'candidate').logLoss;
    if (logLoss < best.logLoss - 1e-12) best = { marketWeight, logLoss };
  }
  return { ...best, races: usable.length };
}

function summarizePlackettLuceRanking(races, strategy) {
  let rankedRaces = 0;
  let ndcgTotal = 0;
  let topThreeSequenceRaces = 0;
  let topThreeSequenceLogLossTotal = 0;
  let exactTopThreeHits = 0;

  for (const race of races) {
    const strengths = normalizeProbabilities(race[strategy]);
    if (!strengths || strengths.length !== race.horses.length) continue;
    const ranked = race.horses
      .map((horse, index) => ({ horse, index, place: Number(horse.finishPosition), strength: strengths[index] }))
      .filter((entry) => Number.isFinite(entry.place) && entry.place > 0);
    if (ranked.length < 2) continue;

    const predicted = [...ranked].sort((a, b) => b.strength - a.strength);
    const relevance = (place) => place === 1 ? 3 : place === 2 ? 2 : place === 3 ? 1 : 0;
    const dcg = predicted.slice(0, 3).reduce((total, entry, index) => total + relevance(entry.place) / Math.log2(index + 2), 0);
    const ideal = [...ranked].sort((a, b) => a.place - b.place).slice(0, 3)
      .reduce((total, entry, index) => total + relevance(entry.place) / Math.log2(index + 2), 0);
    if (ideal > 0) {
      rankedRaces += 1;
      ndcgTotal += dcg / ideal;
    }

    const actualTopThree = ranked.filter((entry) => entry.place <= 3).sort((a, b) => a.place - b.place);
    if (actualTopThree.length !== 3 || new Set(actualTopThree.map((entry) => entry.place)).size !== 3) continue;
    let remainingStrength = strengths.reduce((sum, value) => sum + value, 0);
    let sequenceLogLoss = 0;
    for (const entry of actualTopThree) {
      if (!(remainingStrength > 0) || !(entry.strength > 0)) {
        sequenceLogLoss = null;
        break;
      }
      sequenceLogLoss -= Math.log(entry.strength / remainingStrength);
      remainingStrength -= entry.strength;
    }
    if (!Number.isFinite(sequenceLogLoss)) continue;
    topThreeSequenceRaces += 1;
    topThreeSequenceLogLossTotal += sequenceLogLoss;
    const predictedTopThree = predicted.slice(0, 3).map((entry) => entry.horse.number);
    if (predictedTopThree.every((number, index) => Number(number) === Number(actualTopThree[index].horse.number))) exactTopThreeHits += 1;
  }

  return {
    races: rankedRaces,
    ndcgAt3: rankedRaces ? Number((ndcgTotal / rankedRaces).toFixed(4)) : null,
    topThreeSequenceRaces,
    topThreeSequenceLogLoss: topThreeSequenceRaces ? Number((topThreeSequenceLogLossTotal / topThreeSequenceRaces).toFixed(4)) : null,
    exactTopThreeHits,
    exactTopThreeHitRate: topThreeSequenceRaces ? Number((exactTopThreeHits / topThreeSequenceRaces).toFixed(4)) : null
  };
}

function summarizeWinnerRankContextsByModel(races) {
  const strategies = ['fixed', 'learned', 'market', 'marketBlend', 'marketHeavy', 'marketResidual'];
  const records = Object.fromEntries(strategies.map((name) => [name, []]));
  for (const race of races) {
    const winnerIndex = race.horses.findIndex((horse) => Number(horse.number) === Number(race.winner));
    if (winnerIndex < 0) continue;
    for (const strategy of strategies) {
      const probabilities = normalizeProbabilities(race[strategy]);
      if (!probabilities || probabilities.length !== race.horses.length) continue;
      const ranked = probabilities.map((probability, index) => ({ probability, index }))
        .sort((a, b) => b.probability - a.probability);
      const rank = ranked.findIndex((entry) => entry.index === winnerIndex) + 1;
      if (rank < 1) continue;
      records[strategy].push({ date: race.date, country: race.country, countryCode: race.countryCode, city: race.city, surface: race.surface, distance: race.distance, rank });
    }
  }
  return Object.fromEntries(Object.entries(records).map(([strategy, values]) => [strategy, summarizeWinnerRankContexts(values)]));
}

function evaluateWalkForward(races, options = {}) {
  const minimumTrainingDates = options.minimumTrainingDates || MINIMUM_TRAINING_DATES;
  const minimumEvidenceFolds = options.minimumEvidenceFolds || MINIMUM_EVIDENCE_FOLDS;
  const maximumFolds = Math.max(2, options.maximumFolds || MAXIMUM_WALK_FORWARD_FOLDS);
  const evaluationDates = Number.isFinite(options.evaluationDates) ? Math.max(0, options.evaluationDates) : DEFAULT_EVALUATION_DATES;
  const train = options.fitModel || fitModel;
  const baselineWeights = options.baselineWeights || BASE_WEIGHTS;
  const allEligible = (Array.isArray(races) ? races : [])
    .filter((race) => /^\d{4}-\d{2}-\d{2}$/.test(String(race.date || ''))
      && Array.isArray(race.horses)
      && race.horses.length > 1
      && race.horses.some((horse) => Number(horse.number) === Number(race.winner)))
    .sort((a, b) => a.date.localeCompare(b.date));
  // Every fold refits the model on all earlier races, so cost grows with the archive. The report
  // is bounded to the most recent dates to stay inside the request budget; the procedure inside
  // the window (18 training dates, chronological split, 5 folds) is unchanged.
  let eligible = allEligible;
  if (evaluationDates > 0) {
    const allDates = [...new Set(allEligible.map((race) => race.date))];
    if (allDates.length > evaluationDates) {
      const keep = new Set(allDates.slice(-evaluationDates));
      eligible = allEligible.filter((race) => keep.has(race.date));
    }
  }
  const dates = [...new Set(eligible.map((race) => race.date))];
  const outOfSample = [];
  const folds = [];
  let skippedFolds = 0;
  const availableTestDates = dates.slice(minimumTrainingDates);
  const sampledTestDates = availableTestDates.length <= maximumFolds
    ? availableTestDates
    : Array.from({ length: maximumFolds }, (_, index) => availableTestDates[Math.round(index * (availableTestDates.length - 1) / (maximumFolds - 1))]);

  for (const testDate of sampledTestDates) {
    const training = eligible.filter((race) => race.date < testDate);
    const test = eligible.filter((race) => race.date === testDate);
    if (new Set(training.map((race) => race.date)).size < minimumTrainingDates || training.length < 30 || !test.length) {
      skippedFolds += 1;
      continue;
    }
    const fitted = train(training, baselineWeights);
    if (!fitted?.verified || !fitted.weights) {
      skippedFolds += 1;
      continue;
    }

    const untouchedCalibration = training.filter((race) => race.date >= fitted.holdoutStartDate);
    const calibrationRaces = untouchedCalibration.map((race) => ({
      ...race,
      learned: probabilitiesForWeights(race, fitted.weights),
      market: marketProbabilities(race.horses)
    }));
    const blend = selectMarketBlend(calibrationRaces);
    const residual = selectMarketResidualStrength(untouchedCalibration, baselineWeights);
    folds.push({
      testDate,
      trainingRaces: training.length,
      testRaces: test.length,
      modelUpdated: Boolean(fitted.updated),
      blendCalibrationRaces: blend?.races || 0,
      marketWeight: blend?.marketWeight ?? null,
      marketResidualCalibrationRaces: residual?.races || 0,
      marketResidualStrength: residual?.strength ?? null
    });
    for (const race of test) {
      const learned = probabilitiesForWeights(race, fitted.weights);
      const market = marketProbabilities(race.horses);
      outOfSample.push({
        ...race,
        fixed: probabilitiesForWeights(race, baselineWeights),
        learned,
        market,
        marketHeavy: probabilitiesForWeights(race, EXPERIMENTAL_MARKET_HEAVY_WEIGHTS),
        marketResidual: residual ? marketResidualProbabilities(race, baselineWeights, residual.strength) : null,
        marketBlend: blend && market
          ? learned.map((probability, index) => probability * (1 - blend.marketWeight) + market[index] * blend.marketWeight)
          : null
      });
    }
  }

  const byModel = {
    fixed: summarizeProbabilities(outOfSample, 'fixed'),
    learned: summarizeProbabilities(outOfSample, 'learned'),
    market: summarizeProbabilities(outOfSample.filter((race) => race.market), 'market'),
    marketBlend: summarizeProbabilities(outOfSample.filter((race) => race.marketBlend), 'marketBlend'),
    marketHeavy: summarizeProbabilities(outOfSample, 'marketHeavy'),
    marketResidual: summarizeProbabilities(outOfSample.filter((race) => race.marketResidual), 'marketResidual')
  };
  // Market models only exist where every runner carries an AGF. Comparing their score with a
  // full-sample score mixes denominators, so every comparison is also reported on the common set.
  const comparable = outOfSample.filter((race) => Array.isArray(race.market) && race.marketBlend && race.marketResidual);
  const byModelComparable = comparable.length >= 2
    ? {
      fixed: summarizeProbabilities(comparable, 'fixed'),
      learned: summarizeProbabilities(comparable, 'learned'),
      market: summarizeProbabilities(comparable, 'market'),
      marketBlend: summarizeProbabilities(comparable, 'marketBlend'),
      marketHeavy: summarizeProbabilities(comparable, 'marketHeavy'),
      marketResidual: summarizeProbabilities(comparable, 'marketResidual')
    }
    : null;
  const plackettLuceRanking = {
    fixed: summarizePlackettLuceRanking(outOfSample, 'fixed'),
    learned: summarizePlackettLuceRanking(outOfSample, 'learned'),
    market: summarizePlackettLuceRanking(outOfSample.filter((race) => race.market), 'market'),
    marketBlend: summarizePlackettLuceRanking(outOfSample.filter((race) => race.marketBlend), 'marketBlend'),
    marketHeavy: summarizePlackettLuceRanking(outOfSample, 'marketHeavy'),
    marketResidual: summarizePlackettLuceRanking(outOfSample.filter((race) => race.marketResidual), 'marketResidual')
  };
  const plackettLuceRankingComparable = comparable.length >= 2
    ? Object.fromEntries(Object.keys(plackettLuceRanking).map((key) => [key, summarizePlackettLuceRanking(comparable, key)]))
    : null;
  const winnerRankContextByModel = summarizeWinnerRankContextsByModel(outOfSample);
  const signalEvaluation = Object.fromEntries(FEATURE_KEYS.map((feature) => {
    const eligibleSignalRaces = outOfSample.filter((race) => race.horses.length > 1
      && race.horses.every((horse) => Number.isFinite(horse.features?.[feature])));
    const evaluatedSignalRaces = eligibleSignalRaces.map((race) => ({
      ...race,
      signal: normalizeProbabilities(race.horses.map((horse) => Math.exp(horse.features[feature] / 12.5)))
    }));
    const signalReport = summarizeProbabilities(evaluatedSignalRaces, 'signal');
    const baselineReport = summarizeProbabilities(evaluatedSignalRaces, 'fixed');
    return [feature, {
      ...signalReport,
      baselineTopOneHitRate: baselineReport.topOneHitRate,
      pointBetter: Number.isFinite(signalReport.topOneHitRate) && Number.isFinite(baselineReport.topOneHitRate)
        ? signalReport.topOneHitRate > baselineReport.topOneHitRate
        : null,
      skillPValue: pairedSkillPValue(signalReport.outcomes, baselineReport.outcomes),
      beatsBaseline: signalBeatsBaseline(signalReport, baselineReport),
      eligibleRaces: eligibleSignalRaces.length,
      excludedRaces: outOfSample.length - eligibleSignalRaces.length,
      validated: folds.length >= minimumEvidenceFolds && eligibleSignalRaces.length >= 30
    }];
  }));
  return {
    validated: folds.length >= minimumEvidenceFolds,
    reason: folds.length >= minimumEvidenceFolds ? null : `Güvenilir kıyas için her test tarihinden önce en az ${minimumTrainingDates} ayrı eğitim günü ve toplam en az ${minimumTrainingDates + minimumEvidenceFolds} farklı gün gerekir; mevcut arşivde ${dates.length} gün ve ${folds.length} geçerli test dilimi var.`,
    minimumTrainingDates,
    minimumEvidenceFolds,
    maximumFolds,
    folds: folds.length,
    skippedFolds,
    races: outOfSample.length,
    evaluationDates: dates.length,
    archiveDates: new Set(allEligible.map((race) => race.date)).size,
    from: folds[0]?.testDate || null,
    to: folds.at(-1)?.testDate || null,
    byModel,
    byModelComparable,
    comparableRaces: comparable.length,
    signalEvaluation,
    plackettLuceRanking,
    plackettLuceRankingComparable,
    winnerRankContextByModel,
    foldDetails: folds
  };
}

module.exports = {
  signalBeatsBaseline,
  MINIMUM_TRAINING_DATES,
  MINIMUM_EVIDENCE_FOLDS,
  MAXIMUM_WALK_FORWARD_FOLDS,
  MINIMUM_BLEND_CALIBRATION_RACES,
  EXPERIMENTAL_FEATURE_KEYS,
  EXPERIMENTAL_MARKET_HEAVY_WEIGHTS,
  normalizeWeights,
  marketResidualProbabilities,
  selectMarketResidualStrength,
  normalizeProbabilities,
  marketProbabilities,
  summarizeProbabilities,
  summarizePlackettLuceRanking,
  summarizeWinnerRankContextsByModel,
  selectMarketBlend,
  evaluateWalkForward
};
