const { MODEL_KEY, MODEL_VERSION } = require('./model-version');
const scoring = require('../scoring');
const { projectWeights, brierScore, rankForWeights } = scoring;
const { pairedSkillPValue } = require('./statistics');
const raceContext = require('./race-context');
const classHistory = require('../class-history');
const pedigreeHistory = require('./pedigree-history');
const raceRelations = require('./race-relations');
const { dateInTurkey, shiftDate, todayInTurkey } = require('./race-dates');
const { archiveScopeOf } = require('./archive-normalization');
const { loadArchive } = require('./archive-store');
const { createCloudStore } = require('./cloud-store');
const TRAINING_WINDOW_DAYS = 365;

function trainingCutoff(now = new Date()) {
  return shiftDate(todayInTurkey(now), -TRAINING_WINDOW_DAYS);
}
const { assessRaceQuality } = require('./archive-quality');

const MODEL_MIN_RACES = 30;
const MINIMUM_TRAINING_DATES = 18;
const MINIMUM_PROMOTION_HOLDOUT_RACES = 20;
const TRAINING_WINDOW_RACES = 2000;
const BASE_WEIGHTS = scoring.BASE_WEIGHTS;


function evaluateHoldout(races, baselineWeights, learnedWeights, protectedWeights = baselineWeights) {
  const strategies = Object.fromEntries(['learned', 'fixed', 'protected', 'favorite'].map((name) => [name, {
    races: 0, wins: 0, topThreeHits: 0, lowRankWins: 0, totalWinnerRank: 0,
    brierTotal: 0, brierRaces: 0, pricedRaces: 0, grossReturn: 0,
    // Eşleştirilmiş beceri testi için yarış başına "lideri kazandı mı" (sıra aynı, hizalı).
    outcomes: []
  }]));
  const weightSets = { learned: learnedWeights, fixed: baselineWeights, protected: protectedWeights };
  for (const race of races) {
    const winner = race.horses.find((horse) => horse.number === race.winner);
    const candidates = {
      learned: rankForWeights(race.horses, learnedWeights),
      fixed: rankForWeights(race.horses, baselineWeights),
      protected: rankForWeights(race.horses, protectedWeights),
      favorite: [...race.horses].filter((horse) => Number.isFinite(horse.marketScore)).sort((a, b) => b.marketScore - a.marketScore)
    };
    for (const [name, ranking] of Object.entries(candidates)) {
      const pick = ranking[0];
      if (!pick) continue;
      const result = strategies[name];
      const winnerRank = ranking.findIndex((horse) => Number(horse.number) === Number(race.winner)) + 1;
      if (winnerRank < 1) continue;
      const won = winnerRank === 1;
      result.races += 1;
      result.outcomes.push(won);
      result.wins += Number(won);
      result.topThreeHits += Number(winnerRank <= 3);
      result.lowRankWins += Number(winnerRank >= 4);
      result.totalWinnerRank += winnerRank;
      if (weightSets[name]) {
        const probabilities = scoring.raceWinProbabilities(race.horses, weightSets[name]);
        result.brierTotal += probabilities.reduce((sum, probability, index) => sum + (probability - Number(Number(race.horses[index].number) === Number(race.winner))) ** 2, 0);
        result.brierRaces += 1;
      }
      if (Number.isFinite(winner?.odds) && winner.odds > 0) {
        result.pricedRaces += 1;
        result.grossReturn += won ? winner.odds : 0;
      }
    }
  }
  return Object.fromEntries(Object.entries(strategies).map(([name, item]) => [name, {
    ...item,
    hitRate: item.races ? item.wins / item.races : null,
    topThreeRate: item.races ? item.topThreeHits / item.races : null,
    lowRankWinnerRate: item.races ? item.lowRankWins / item.races : null,
    averageWinnerRank: item.races ? item.totalWinnerRank / item.races : null,
    brier: item.brierRaces ? item.brierTotal / item.brierRaces : null,
    netReturn: item.pricedRaces ? item.grossReturn - item.pricedRaces : null,
    roi: item.pricedRaces ? (item.grossReturn - item.pricedRaces) / item.pricedRaces * 100 : null
  }]));
}

function assessHoldoutPromotion(evaluation, minimumRaces = MINIMUM_PROMOTION_HOLDOUT_RACES) {
  const candidate = evaluation?.learned;
  const reasons = [];
  if (!candidate || candidate.races < minimumRaces) {
    reasons.push(`Bağımsız holdout en az ${minimumRaces} yarış olmalı (mevcut: ${candidate?.races || 0}).`);
  }
  for (const baselineName of ['fixed', 'protected']) {
    const baseline = evaluation?.[baselineName];
    if (!candidate || !baseline || !Number.isFinite(candidate.brier) || !Number.isFinite(baseline.brier)) {
      reasons.push(`${baselineName === 'fixed' ? 'Sabit' : 'Korunan'} modele karşı holdout ölçümü eksik.`);
      continue;
    }
    if (candidate.brier > baseline.brier + 1e-12) reasons.push(`Holdout Brier skoru ${baselineName} karşılaştırmasında kötüleşti.`);
    if (candidate.hitRate < baseline.hitRate) reasons.push(`Holdout ilk-sıra isabeti ${baselineName} karşılaştırmasında geriledi.`);
    // "Kötüleşmemek" beceri kanıtı değil: sinyalsiz veride düzleştirilmiş model Brier'i düşürüp
    // isabeti eşit tutabiliyor ve eski kapı bunu terfi ettiriyordu (ölçüm: 12 sinyalsiz setin 2'si).
    const skillP = pairedSkillPValue(candidate.outcomes, baseline.outcomes);
    if (!(candidate.hitRate > baseline.hitRate) || skillP >= 0.05) {
      reasons.push(`Holdout ilk-sıra isabeti ${baselineName} karşılaştırmasında istatistiksel olarak kanıtlanmadı (eşleştirilmiş p=${skillP.toFixed(3)}).`);
    }
    if (candidate.topThreeRate < baseline.topThreeRate) reasons.push(`Holdout kazanan-ilk-3 oranı ${baselineName} karşılaştırmasında geriledi.`);
    if (candidate.lowRankWinnerRate > baseline.lowRankWinnerRate) reasons.push(`Holdout düşük sıra (4. ve altı) kazanan oranı ${baselineName} karşılaştırmasında arttı.`);
  }
  return { passed: reasons.length === 0, minimumRaces, races: candidate?.races || 0, reasons };
}

function fitModel(races, protectedWeights = BASE_WEIGHTS) {
  const eligible = races
    .filter((race) => Array.isArray(race.horses) && race.horses.length > 1 && race.horses.some((horse) => horse.number === race.winner) && /^\d{4}-\d{2}-\d{2}$/.test(race.date))
    .slice()
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .slice(-TRAINING_WINDOW_RACES);
  const dates = [...new Set(eligible.map((race) => race.date))].sort();
  if (eligible.length < MODEL_MIN_RACES || dates.length < MINIMUM_TRAINING_DATES) return {
    verified: false,
    updated: false,
    reason: dates.length < MINIMUM_TRAINING_DATES
      ? `Model güncellenmedi: ileri-tarih doğrulaması için ${MINIMUM_TRAINING_DATES} ayrı yarış günü gerekir; arşivde ${dates.length} gün var.`
      : `Model güncellenmedi: eğitim için en az ${MODEL_MIN_RACES} geçerli koşu gerekir; arşivde ${eligible.length} koşu var.`,
    minimumTrainingDates: MINIMUM_TRAINING_DATES,
    sampleSize: eligible.length,
    trainingDates: dates.length,
    trainingRaces: 0,
    validationRaces: 0,
    holdoutRaces: 0,
    weights: protectedWeights
  };
  const validationStartDate = dates[Math.floor(dates.length * 0.6)];
  const holdoutStartDate = dates[Math.floor(dates.length * 0.8)];
  const training = eligible.filter((race) => race.date < validationStartDate);
  const validation = eligible.filter((race) => race.date >= validationStartDate && race.date < holdoutStartDate);
  const holdout = eligible.filter((race) => race.date >= holdoutStartDate);
  if (training.length < MODEL_MIN_RACES || validation.length < 5 || holdout.length < 5) return {
    verified: false,
    updated: false,
    reason: 'Model güncellenmedi: kronolojik eğitim, doğrulama ve bağımsız holdout dilimleri için yeterli yarış bulunmuyor.',
    minimumTrainingDates: MINIMUM_TRAINING_DATES,
    sampleSize: eligible.length,
    trainingRaces: training.length,
    validationRaces: validation.length,
    holdoutRaces: holdout.length,
    weights: protectedWeights
  };

  let candidate = { ...BASE_WEIGHTS };
  for (let epoch = 0; epoch < 300; epoch += 1) {
    const gradient = Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, 0]));
    for (const race of training) {
      const probabilities = scoring.softmaxScores(race.horses, candidate);
      race.horses.forEach((horse, index) => {
        const residual = (probabilities[index] - Number(horse.number === race.winner)) / 12.5;
        const scoreGradient = scoring.weightedFeatureScoreGradient(horse.features, candidate, horse.marketAgreement);
        for (const key of Object.keys(candidate)) gradient[key] += residual * scoreGradient[key];
      });
    }
    const rate = 0.08 / training.length;
    candidate = projectWeights(Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, candidate[key] - rate * (gradient[key] + 0.15 * (candidate[key] - BASE_WEIGHTS[key]))])));
  }

  const baselineBrier = brierScore(validation, BASE_WEIGHTS);
  const protectedBrier = brierScore(validation, protectedWeights);
  const candidateBrier = brierScore(validation, candidate);
  const validationPassed = candidateBrier < baselineBrier * 0.98 && candidateBrier < protectedBrier;
  const promotionEvaluation = evaluateHoldout(holdout, BASE_WEIGHTS, candidate, protectedWeights);
  const promotionGate = assessHoldoutPromotion(promotionEvaluation);
  const updated = validationPassed && promotionGate.passed;
  const weights = updated ? candidate : protectedWeights;
  const holdoutEvaluation = evaluateHoldout(holdout, BASE_WEIGHTS, weights, protectedWeights);
  return {
    verified: true,
    updated,
    validationPassed,
    promotionGate,
    promotionEvaluation,
    sampleSize: eligible.length,
    trainingDates: dates.length,
    trainingRaces: training.length,
    validationRaces: validation.length,
    holdoutRaces: holdout.length,
    trainingFrom: training[0]?.date || null,
    trainingTo: training.at(-1)?.date || null,
    validationStartDate,
    validationTo: validation.at(-1)?.date || null,
    holdoutStartDate,
    holdoutTo: holdout.at(-1)?.date || null,
    baselineBrier,
    validationBrier: updated ? candidateBrier : protectedBrier,
    holdoutEvaluation,
    weights
  };
}

function raceToTrainingExample(row, { contextIndex, classIndex, pedigreeIndex, relationIndex } = {}) {
  if (row?.resultOnly || row?.contextOnly || row?.personalArchive) return null;
  if (assessRaceQuality(row).status !== 'complete') return null;
  const runners = Array.isArray(row.program?.runners) ? row.program.runners : [];
  const results = Array.isArray(row.results?.runners) ? row.results.runners : [];
  const winners = results.filter((runner) => Number(runner.finishPosition) === 1);
  if (winners.length !== 1 || runners.length < 2) return null;
  const winner = Number(winners[0].horseNumber ?? winners[0].no);
  const resultsByNumber = new Map(results.map((runner) => [Number(runner.horseNumber ?? runner.no), runner]));
  const rawHorses = runners.map((runner) => ({
    number: Number(runner.horseNumber ?? runner.no),
    name: String(runner.name || ''),
    hp: Number(runner.handicapPoints) || null,
    agf: Number(runner.agf) || null,
    trainer: String(runner.trainer || ''),
    last6: String(runner.form || '').replace(/[^0-9]/g, '').slice(0, 6),
    workoutFit: runner.workoutFit !== null && runner.workoutFit !== undefined && runner.workoutFit !== '' && Number.isFinite(Number(runner.workoutFit)) ? Number(runner.workoutFit) : null,
    speed: runner.speed !== null && runner.speed !== undefined && runner.speed !== '' && Number.isFinite(Number(runner.speed)) ? Number(runner.speed) : null,
    bestTime: String(runner.bestTime || ''),
    timePace: runner.timePace !== null && runner.timePace !== undefined && runner.timePace !== '' && Number.isFinite(Number(runner.timePace)) ? Number(runner.timePace) : null,
    sire: String(runner.sire || ''),
    dam: String(runner.dam || ''),
    damSire: String(runner.damSire || ''),
    origin: String(runner.origin || ''),
    rivalFit: raceRelations.scoreAgainstField({ horses: runners.filter((candidate) => !candidate.scratched) }, runner, relationIndex, row.raceDate),
    scratched: Boolean(runner.scratched),
    classHistoryScore: classHistory.scoreForHorse(classIndex || new Map(), runner.name, row.program.raceType || row.program.raceCategory || row.program.title || '', row.raceDate),
    groupFit: classHistory.groupFitForHorse(classIndex || new Map(), runner.name, row.raceDate),
    pedigreeFit: pedigreeHistory.scoreForHorse(pedigreeIndex || new Map(), runner, { surface: row.program.surface, distance: row.program.distance }, row.raceDate),
    ...raceContext.scoreForHorse(contextIndex, runner.name, {
      city: row.city,
      country: row.country || row.program.country || '',
      countryCode: row.countryCode || row.program.countryCode || '',
      weather: row.program.weather,
      surface: row.program.surface,
      trackCondition: row.program.trackCondition,
      surfaceChange: row.program.surfaceChange,
      distance: row.program.distance,
      jockey: runner.jockey,
      trainer: runner.trainer,
      weight: runner.weight,
      tack: runner.tack
    }, row.raceDate)
  })).filter((horse) => Number.isSafeInteger(horse.number) && horse.number > 0 && !horse.scratched);
  if (rawHorses.length < 2 || !rawHorses.some((horse) => horse.number === winner)) return null;
  const race = {
    horses: rawHorses,
        distance: Number.isFinite(Number(row.program.distance)) && Number(row.program.distance) > 0 ? Number(row.program.distance) : null,
    city: String(row.city || ''),
    country: String(row.country || row.program.country || ''),
    countryCode: String(row.countryCode || row.program.countryCode || ''),
    venueConfig: String(row.venueConfig || row.program.venueConfig || row.program.courseConfig || row.program.trackConfiguration || ''),
    weather: String(row.program.weather || ''),
    trackCondition: String(row.program.trackCondition || ''),
    surfaceChange: String(row.program.surfaceChange || ''),
    surface: String(row.program.surface || 'Belirtilmemiş'),
    type: String(row.program.raceCategory || row.program.raceType || 'DİĞER')
  };
  const horses = scoring.analyzeRace(race, { modelWeights: BASE_WEIGHTS }).map((horse) => ({ number: horse.number, features: horse.features, marketAgreement: horse.marketAgreement, marketScore: Number.isFinite(horse.marketScore) ? horse.marketScore : null, odds: Number(resultsByNumber.get(horse.number)?.odds) || null }));
  return { date: String(row.raceDate || '').slice(0, 10), winner, horses };
}

// Foreign racecards are readable and feed the shared history indexes (so live and training
// features are derived identically), but the weights stay calibrated on the domestic sample: a
// different racing calendar, field size and betting market would move the promotion gate without
// a separate validation.
function trainingRows(rows) {
  return (Array.isArray(rows) ? rows : []).filter((row) => archiveScopeOf(row) === 'domestic');
}

// Bulut deposunda ortak kayıtların anahtarı.
const sharedKey = (name) => `shared:${name}`;
const MAX_RUNS = 10;

function trainOnArchive(rows, now) {
  const cutoff = trainingCutoff(now);
  const window = rows.filter((row) => row.raceDate >= cutoff)
    .sort((a, b) => a.raceDate.localeCompare(b.raceDate) || a.city.localeCompare(b.city, 'tr') || a.raceNo - b.raceNo);
  const indexes = {
    contextIndex: raceContext.createIndex(window),
    classIndex: classHistory.createIndex(window),
    pedigreeIndex: pedigreeHistory.createIndex(window),
    relationIndex: raceRelations.createIndex(window)
  };
  const races = trainingRows(window).map((row) => raceToTrainingExample(row, indexes)).filter(Boolean);
  return { races, report: fitModel(races, BASE_WEIGHTS) };
}

// Günlük model denetimi: geçmişle eğitir, ayrılmış son günlerde ölçer ve RAPORU saklar.
// Aday ağırlıklar canlı puanlamaya kendiliğinden GİRMEZ: v350 kör test kapısından
// (`npm run blind:gate`) geçmeyen hiçbir ağırlık değişikliği yayımlanamaz.
async function refreshAutomaticModel({ store = createCloudStore(), archive = loadArchive, now = new Date() } = {}) {
  if (!store) throw Object.assign(new Error('Supabase yapılandırılmadı.'), { code: 'cloud_not_configured' });
  const { rows } = await archive({ store });
  const { races, report } = trainOnArchive(rows, now);
  const key = sharedKey(MODEL_KEY);
  const previousRuns = (await store.get(key))?.value?.runs || [];
  const refreshedAt = new Date(now).toISOString();
  const { weights, promotionEvaluation: _evaluation, ...summary } = report;
  const run = {
    id: Number(previousRuns[0]?.id || 0) + 1,
    modelVersion: MODEL_VERSION,
    trainedAt: refreshedAt,
    accepted: false,
    sampleCounts: { eligible: races.length, training: report.trainingRaces || 0, validation: report.validationRaces || 0, holdout: report.holdoutRaces || 0, trainingDates: report.trainingDates || 0 },
    metrics: { status: 'completed', verified: report.verified, candidateReady: Boolean(report.updated), reason: report.reason || null, trainingDates: report.trainingDates || 0, minimumTrainingDates: MINIMUM_TRAINING_DATES, baselineBrier: report.baselineBrier ?? null, validationBrier: report.validationBrier ?? null, promotionGate: report.promotionGate || null }
  };
  const value = {
    version: 4,
    model: MODEL_VERSION,
    activation: 'blind-gate-required',
    candidateWeights: report.updated ? weights : null,
    report: { ...summary, updated: false, candidateReady: Boolean(report.updated), updatedAt: refreshedAt },
    trainedRaceCount: races.length,
    trainingWindow: { from: trainingCutoff(now), to: todayInTurkey(now), days: TRAINING_WINDOW_DAYS },
    runs: [run, ...previousRuns].slice(0, MAX_RUNS),
    refreshedAt
  };
  await store.put([{ key, value }]);
  return { ...value, runId: run.id };
}

module.exports = { MODEL_KEY, sharedKey, pairedSkillPValue, MODEL_VERSION, BASE_WEIGHTS, trainingRows, TRAINING_WINDOW_DAYS, MINIMUM_TRAINING_DATES, MINIMUM_PROMOTION_HOLDOUT_RACES, trainingCutoff, dateInTurkey, shiftDate, projectWeights, fitModel, evaluateHoldout, assessHoldoutPromotion, raceToTrainingExample, refreshAutomaticModel };
