(function (root, factory) {
  const engine = factory();
  if (typeof module === 'object' && module.exports) module.exports = engine;
  else root.RaceScoring = engine;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  function distanceBand(distance) {
    const value = Number(distance);
    if (!Number.isFinite(value) || value <= 0) return 'mesafe-belirsiz';
    if (value <= 1300) return 'kisa';
    if (value < 1800) return 'orta';
    return 'uzun';
  }

  function raceContextKeys(race) {
    const surface = String(race?.surface || '').trim();
    const type = String(race?.type || '').trim();
    const broad = `${surface}|${type}`;
    const city = String(race?.city || '').trim().toLocaleUpperCase('tr-TR');
    const normalizedCity = city.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');
    const turkishCourses = new Set(['adana', 'ankara', 'antalya', 'bursa', 'diyarbakir', 'elazig', 'istanbul', 'izmir', 'kocaeli', 'sanliurfa']);
    const country = String(race?.countryCode || race?.country || (turkishCourses.has(normalizedCity) ? 'TR' : '')).trim().toLocaleUpperCase('tr-TR');
    const venueConfig = String(race?.venueConfig || race?.courseConfig || race?.trackConfiguration || '').trim().toLocaleUpperCase('tr-TR');
    const band = distanceBand(race?.distance);
    const keys = [];
    if (country && city && venueConfig) keys.push(`${country}|${city}|${venueConfig}|${broad}|${band}`, `${country}|${city}|${venueConfig}|${broad}`);
    if (country && city) keys.push(`${country}|${city}|${broad}|${band}`, `${country}|${city}|${broad}`);
    if (country) keys.push(`${country}|${broad}|${band}`, `${country}|${broad}`);
    if (city && venueConfig && !country) keys.push(`${city}|${venueConfig}|${broad}|${band}`, `${city}|${venueConfig}|${broad}`);
    if (city && !country) keys.push(`${city}|${broad}|${band}`, `${city}|${broad}`);
    keys.push(`${broad}|${band}`, broad);
    return [...new Set(keys)];
  }

  const MARKET_SHARE_CAP = 0.3;
  // On the 1,251 fully priced archive races the single-race odds rank the favourite better than
  // AGF (33.25% vs 30.30%, McNemar +72/-35 p<0.001), so the market feature is odds-heavy. AGF
  // keeps a share because it also carries the coupon-pool preference the odds do not.
  const MARKET_AGF_WEIGHT = 0.35;
  const MARKET_ODDS_WEIGHT = 0.65;
  // Relative points, normalized once so the published weights are real shares of the score.
  // A second, near-identical "bulletin" weight set used to live here; it was never reached
  // because every caller passes explicit weights, so tuning it changed nothing in production.
  const BASE_WEIGHT_POINTS = { rating: 22, form: 19, market: 17, pedigree: 7, dosageDistanceFit: 4, groupFit: 4.5, classHistory: 7, timeFit: 6, rivalFit: 2.5, venueFit: 4.5, weatherFit: 2.5, trackFit: 3.5, jockeyFit: 2.5, jockeyPairFit: 3, distanceFit: 2, restFit: 1.5, weightFit: 1.5, tackFit: 1.5, speed: 3.5, workoutFit: 2.5, marketMovementFit: 1, bestTimeFit: 0 };
  const BASE_WEIGHT_TOTAL = Object.values(BASE_WEIGHT_POINTS).reduce((sum, value) => sum + value, 0);
  const BASE_WEIGHTS = Object.fromEntries(Object.entries(BASE_WEIGHT_POINTS).map(([key, value]) => [key, value / BASE_WEIGHT_TOTAL]));
  const FEATURE_LABELS = {
    rating: "HP", form: "Son form", market: "AGF/oran", pedigree: "Pedigri kalitesi", dosageDistanceFit: "Dosaj mesafe uyumu", groupFit: "Grup gücü",
    classHistory: "Sınıf kalitesi", timeFit: "Geçmiş derece", rivalFit: "Rakip geçmişi", venueFit: "Hipodrom",
    weatherFit: "Hava", trackFit: "Pist", jockeyFit: "Jokey/antrenör", jockeyPairFit: "At-jokey uyumu", jockeyVenueFit: "Jokey × hipodrom (deneme)", distanceFit: "Geçmiş mesafe",
    restFit: "Dinlenme aralığı", weightFit: "Sıklet", tackFit: "Takı geçmişi", speed: "Temel hız", bestTimeFit: "En iyi derece", workoutFit: "İdman", marketMovementFit: "Anlık piyasa hareketi"
  };

  // Dinlenme sinyali. Ölçüm (1.349 koşu, kazanma katı): ≤15 gün 0,96x · 16-30 0,97x ·
  // 31-60 1,08x · 61-120 1,07x. Eski formül 28 günü zirve sayıyordu; veri tersini söylüyor
  // (AUC 0,493) ve uzun arayı cezalandırıyordu. Eğim bu katlardan türetildi, 120 günde düzleşir.
  function restFitScore(days) {
    if (days === null || days === undefined || days === '') return null;
    const value = Number(days);
    if (!Number.isFinite(value) || value < 0) return null;
    return Math.max(35, Math.min(70, 50 + (Math.min(value, 120) - 28) * 0.15));
  }

  function weightedFeatureScore(features, weights, referenceWeights = weights, marketAgreement = null) {
    const effectiveWeights = { ...weights };
    if (Number.isFinite(marketAgreement)) effectiveWeights.market = Number(weights.market || 0) * Math.max(0.15, marketAgreement / 100);
    const available = Object.entries(features || {}).filter(([key, value]) => Number.isFinite(value) && Number(effectiveWeights[key]) > 0);
    const availableWeight = available.reduce((sum, [key]) => sum + Number(effectiveWeights[key]), 0);
    const referenceWeight = Object.values(referenceWeights || {}).reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0);
    const rawScore = availableWeight
      ? available.reduce((sum, [key, value]) => sum + value * Number(effectiveWeights[key]), 0) / availableWeight
      : 50;
    const coverage = referenceWeight ? Math.min(1, availableWeight / referenceWeight) : 0;
    const score = 50 + (rawScore - 50) * Math.sqrt(coverage);
    return { score, rawScore, coverage: coverage * 100, availableWeight, referenceWeight };
  }

  function horseNumber(horse) {
    const value = Number(horse?.number ?? horse?.no ?? horse?.horseNumber);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  function projectWeights(weights) {
    const positive = Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, BASE_WEIGHTS[key] > 0 ? Math.max(0, Number(weights?.[key]) || 0) : 0]));
    const total = Object.values(positive).reduce((sum, weight) => sum + weight, 0);
    if (!(total > 0)) return { ...BASE_WEIGHTS };
    return Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, positive[key] / total]));
  }

  function brierScore(races, weights) {
    if (!races?.length) return Infinity;
    return races.reduce((total, race) => {
      const pace = detectPaceScenario(race, race.horses);
      const probabilities = raceWinProbabilities(race.horses, weights, pace);
      const winner = horseNumber({ number: race.winner });
      return total + probabilities.reduce((sum, probability, index) => sum + (probability - (horseNumber(race.horses[index]) === winner ? 1 : 0)) ** 2, 0);
    }, 0) / races.length;
  }

  function rankForWeights(horses, weights) {
    return [...(horses || [])].sort((a, b) => {
      const score = (horse) => weightedFeatureScore(horse.features, weights, weights, horse.marketAgreement).score;
      return score(b) - score(a)
        || String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR')
        || (horseNumber(a) ?? Number.MAX_SAFE_INTEGER) - (horseNumber(b) ?? Number.MAX_SAFE_INTEGER);
    });
  }

  function weightedFeatureScoreGradient(features, weights, marketAgreement = null) {
    const referenceWeight = Object.values(weights || {}).reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0);
    const marketFactor = Number.isFinite(marketAgreement) ? Math.max(0.15, marketAgreement / 100) : 1;
    const available = Object.entries(features || {}).filter(([key, value]) => {
      const weight = Number(weights?.[key]);
      const effectiveWeight = weight * (key === 'market' ? marketFactor : 1);
      return Number.isFinite(value) && Number.isFinite(effectiveWeight) && effectiveWeight > 0;
    }).map(([key, value]) => ({
      key,
      value,
      factor: key === 'market' ? marketFactor : 1,
      effectiveWeight: Number(weights[key]) * (key === 'market' ? marketFactor : 1)
    }));
    const availableWeight = available.reduce((sum, item) => sum + item.effectiveWeight, 0);
    if (!availableWeight || !referenceWeight) return Object.fromEntries(Object.keys(weights || {}).map((key) => [key, 0]));

    const rawScore = available.reduce((sum, item) => sum + item.value * item.effectiveWeight, 0) / availableWeight;
    const coverage = Math.min(1, availableWeight / referenceWeight);
    if (!(coverage > 0)) return Object.fromEntries(Object.keys(weights || {}).map((key) => [key, 0]));

    const present = new Map(available.map((item) => [item.key, item]));
    return Object.fromEntries(Object.keys(weights || {}).map((key) => {
      const item = present.get(key);
      const effectiveFactor = item?.factor || 0;
      const rawDerivative = item ? effectiveFactor * (item.value - rawScore) / availableWeight : 0;
      const coverageDerivative = coverage < 1 && referenceWeight > 0
        ? (effectiveFactor * referenceWeight - availableWeight) / (referenceWeight * referenceWeight)
        : 0;
      const scoreDerivative = Math.sqrt(coverage) * rawDerivative
        + (rawScore - 50) * coverageDerivative / (2 * Math.sqrt(coverage));
      return [key, Number.isFinite(scoreDerivative) ? scoreDerivative : 0];
    }));
  }

  function softmaxScores(horses, weights) {
    const scores = horses.map((horse) => weightedFeatureScore(horse.features, weights, weights, horse.marketAgreement).score);
    const logits = scores.map((score) => score / 12.5);
    const maximum = Math.max(...logits);
    const exponentials = logits.map((value) => Math.exp(value - maximum));
    const total = exponentials.reduce((sum, value) => sum + value, 0) || 1;
    return exponentials.map((value) => value / total);
  }

  function minutesUntilPost(race, now = new Date()) {
    if (race?.minutesToPost !== null && race?.minutesToPost !== undefined && race?.minutesToPost !== '' && Number.isFinite(Number(race.minutesToPost))) return Number(race.minutesToPost);
    const date = String(race?.date || race?.raceDate || '').slice(0, 10);
    const time = String(race?.postTime || race?.startTime || race?.raceTime || race?.time || '').match(/^(\d{1,2}):(\d{2})/);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !time) return null;
    const hour = Number(time[1]);
    const minute = Number(time[2]);
    if (hour > 23 || minute > 59) return null;
    return (new Date(`${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+03:00`).getTime() - new Date(now).getTime()) / 60000;
  }

  function normalizeDynamicWeights(weights, featuresByHorse, minutesToPostValue) {
    const adjusted = { ...weights };
    const available = new Set(featuresByHorse.flatMap((features) => Object.keys(features).filter((key) => Number.isFinite(features[key]))));
    const applyShare = (keys, targetShare) => {
      const activeKeys = keys.filter((key) => available.has(key) && Number(adjusted[key]) > 0);
      const otherKeys = Object.keys(adjusted).filter((key) => !activeKeys.includes(key) && available.has(key) && Number(adjusted[key]) > 0);
      const activeTotal = activeKeys.reduce((sum, key) => sum + Number(adjusted[key]), 0);
      const otherTotal = otherKeys.reduce((sum, key) => sum + Number(adjusted[key]), 0);
      if (!activeTotal || !otherTotal) return false;
      for (const key of activeKeys) adjusted[key] = targetShare * Number(adjusted[key]) / activeTotal;
      for (const key of otherKeys) adjusted[key] = (1 - targetShare) * Number(adjusted[key]) / otherTotal;
      return true;
    };
    let mode = 'normal';
    if (minutesToPostValue !== null && minutesToPostValue > 240) {
      if (applyShare(['pedigree', 'workoutFit', 'timeFit'], 0.8)) mode = 'uzak-vade';
    } else if (minutesToPostValue !== null && minutesToPostValue >= 0 && minutesToPostValue < 15) {
      if (applyShare(['market', 'marketMovementFit'], MARKET_SHARE_CAP)) mode = 'son-dakika';
    }
    const marketKeys = ['market', 'marketMovementFit'].filter((key) => available.has(key) && Number(adjusted[key]) > 0);
    const totalAdjusted = Object.keys(adjusted).filter((key) => available.has(key)).reduce((sum, key) => sum + Math.max(0, Number(adjusted[key]) || 0), 0);
    const marketTotal = marketKeys.reduce((sum, key) => sum + Number(adjusted[key]), 0);
    if (totalAdjusted > marketTotal && marketTotal / totalAdjusted > MARKET_SHARE_CAP) {
      const factor = MARKET_SHARE_CAP * (totalAdjusted - marketTotal) / ((1 - MARKET_SHARE_CAP) * marketTotal);
      for (const key of marketKeys) adjusted[key] *= factor;
    }
    return { weights: adjusted, mode };
  }

  // A tempo bonus may only fire when the running styles are real data, not a guess.
  const MIN_STYLE_COVERAGE = 0.6;
  const MIN_STYLE_CONFIDENCE = 0.6;
  const STYLE_PATTERNS = [
    ['front', /^(önde|lider|kaçak|front|pace|lead|leader|early speed)$/i],
    ['presser', /^(takip|takipçi|ön grup|on grup|stalker|presser|press)$/i],
    ['closer', /^(sprinter|sprint|bekleyen|bekleme|closer|geriden)$/i]
  ];

  function detectPaceScenario(race, horses) {
    const field = Array.isArray(horses) ? horses : [];
    const styleOf = (horse) => {
      if (horse.isFrontRunner === true || horse.frontRunner === true) return 'front';
      if (horse.isSprinter === true) return 'closer';
      const raw = String(horse.runningStyle || horse.style || horse.runningType || '').trim();
      const match = STYLE_PATTERNS.find(([, pattern]) => pattern.test(raw));
      return match ? match[0] : null;
    };
    const confidenceOf = (horse) => {
      const value = Number(horse.styleConfidence);
      return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
    };
    const styled = field
      .map((horse) => ({ horse, style: styleOf(horse) }))
      .filter((entry) => entry.style && confidenceOf(entry.horse) >= MIN_STYLE_CONFIDENCE);
    const coverage = field.length ? styled.length / field.length : 0;
    const frontCount = styled.filter((entry) => entry.style === 'front').length;
    const requested = String(race?.paceScenario || '').toLocaleLowerCase('tr-TR');
    const scenario = /denge|balanced/.test(requested) || coverage < MIN_STYLE_COVERAGE
      ? 'balanced'
      : frontCount >= 2 ? 'high' : 'low';
    return {
      scenario,
      frontCount,
      coverage,
      bonusHorseNumbers: styled
        .filter((entry) => (scenario === 'high' ? entry.style === 'closer' : scenario === 'low' ? entry.style === 'front' : false))
        .map((entry) => entry.horse.number)
    };
  }

  function normalCdf(value) {
    const sign = value < 0 ? -1 : 1;
    const absolute = Math.abs(value) / Math.sqrt(2);
    const t = 1 / (1 + 0.3275911 * absolute);
    const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-absolute * absolute);
    return 0.5 * (1 + sign * erf);
  }

  // Archive backtests show the raw normal model is overconfident: its leader averages
  // ~47% win probability while actually winning ~18%. Shrinking toward uniform at 0.75
  // lowered leave-one-date-out log loss from 2.80 to 2.23 on the 127-race archive.
  const PROBABILITY_SHRINK = 0.75;

  function calibrateProbabilities(probabilities, shrink = PROBABILITY_SHRINK) {
    if (!Array.isArray(probabilities) || probabilities.length < 2) return probabilities;
    const uniform = 1 / probabilities.length;
    // Small fields stay sharper; the archive calibration is based on 8+ runner fields.
    const factor = Math.max(0, Math.min(shrink, shrink * (probabilities.length - 2) / 6));
    return probabilities.map((probability) => (1 - factor) * probability + factor * uniform);
  }

  function theoreticalWinProbabilities(horses, weights, pace = { bonusHorseNumbers: [] }, intervals = 1200) {
    if (!horses.length) return [];
    if (horses.length === 1) return [1];
    const requestedIntervals = Math.max(2, Math.min(10000, Math.floor(Number(intervals) || 1200)));
    const intervalCount = requestedIntervals % 2 === 0 ? requestedIntervals : requestedIntervals + 1;
    const bonusNumbers = new Set(pace.bonusHorseNumbers || []);
    const distributions = horses.map((horse) => {
      const base = weightedFeatureScore(horse.features, weights, weights, horse.marketAgreement).score;
      const mean = Math.max(0, Math.min(100, base + (bonusNumbers.has(horse.number) ? base * 0.05 : 0)));
      const coverage = Number(horse.coverage) || 0;
      return { mean, deviation: 7 + (100 - coverage) * 0.08 };
    });
    const lower = Math.min(...distributions.map(({ mean, deviation }) => mean - 9 * deviation));
    const upper = Math.max(...distributions.map(({ mean, deviation }) => mean + 9 * deviation));
    const step = (upper - lower) / intervalCount;
    const integrals = distributions.map(() => 0);
    for (let point = 0; point <= intervalCount; point += 1) {
      const x = lower + point * step;
      const weight = point === 0 || point === intervalCount ? 1 : point % 2 ? 4 : 2;
      const cdfs = distributions.map((other) => normalCdf((x - other.mean) / other.deviation));
      const prefix = [1];
      for (let index = 0; index < cdfs.length; index += 1) prefix.push(prefix[index] * cdfs[index]);
      let suffix = 1;
      for (let index = distributions.length - 1; index >= 0; index -= 1) {
        const { mean, deviation } = distributions[index];
        const z = (x - mean) / deviation;
        const density = Math.exp(-0.5 * z * z) / (deviation * Math.sqrt(2 * Math.PI));
        integrals[index] += weight * density * prefix[index] * suffix;
        suffix *= cdfs[index];
      }
    }
    const probabilities = integrals.map((integral) => integral * step / 3);
    const total = probabilities.reduce((sum, probability) => sum + probability, 0);
    return calibrateProbabilities(probabilities.map((probability) => total > 0 ? probability / total : 1 / horses.length));
  }

  // Single entry point for the probability model the app ships: same normal-integral means,
  // coverage-derived deviation and uniform shrink. Coverage must be re-derived for the weight
  // set being scored; a stored value can come from a different weight set and would otherwise
  // bias every comparison. Stored coverage is only a fallback when features are unavailable.
  function raceWinProbabilities(horses, weights, pace = { bonusHorseNumbers: [] }) {
    const prepared = (Array.isArray(horses) ? horses : []).map((horse) => {
      const stored = Number(horse?.coverage);
      const derived = weightedFeatureScore(horse?.features, weights, weights, horse?.marketAgreement).coverage;
      const coverage = derived > 0 ? Math.round(derived) : Number.isFinite(stored) && stored > 0 ? stored : 0;
      return { ...horse, coverage };
    });
    return theoreticalWinProbabilities(prepared, weights, pace);
  }

  function marketMovementScore(horse) {
    const rawAgf = horse.agf;
    const rawPreviousAgf = horse.agfPrevious ?? (Array.isArray(horse.agfValues) ? horse.agfValues.at(-2) : null);
    if (rawAgf !== null && rawAgf !== undefined && rawAgf !== '' && rawPreviousAgf !== null && rawPreviousAgf !== undefined && rawPreviousAgf !== '') {
      const agf = Number(rawAgf);
      const previousAgf = Number(rawPreviousAgf);
      if (Number.isFinite(agf) && Number.isFinite(previousAgf)) return Math.max(0, Math.min(100, 50 + (agf - previousAgf) * 2));
    }
    const odds = Number(horse.odds);
    const previousOdds = Number(horse.oddsPrevious);
    if (horse.odds === null || horse.odds === undefined || horse.oddsPrevious === null || horse.oddsPrevious === undefined
      || !Number.isFinite(odds) || odds <= 0 || !Number.isFinite(previousOdds) || previousOdds <= 0) return null;
    return Math.max(0, Math.min(100, 50 + ((previousOdds - odds) / previousOdds) * 25));
  }

  function compareRankedHorses(a, b) {
    const shareDifference = (Number(b.modelShare) || 0) - (Number(a.modelShare) || 0);
    if (Math.abs(shareDifference) > 1e-12) return shareDifference;
    const agfDifference = (Number(b.agf) || 0) - (Number(a.agf) || 0);
    if (agfDifference) return agfDifference;
    const nameOrder = String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR');
    if (nameOrder) return nameOrder;
    const aNumber = Number.isSafeInteger(a.number) && a.number > 0 ? a.number : Number.MAX_SAFE_INTEGER;
    const bNumber = Number.isSafeInteger(b.number) && b.number > 0 ? b.number : Number.MAX_SAFE_INTEGER;
    return aNumber - bNumber;
  }

  function sortByMarketRank(horses) {
    return [...(Array.isArray(horses) ? horses : [])].sort((a, b) => {
      const aRank = Number(a?.marketRank);
      const bRank = Number(b?.marketRank);
      const aHas = Number.isFinite(aRank) && aRank > 0;
      const bHas = Number.isFinite(bRank) && bRank > 0;
      if (aHas && bHas && aRank !== bRank) return aRank - bRank;
      if (aHas !== bHas) return aHas ? -1 : 1;
      return (Number(b?.score) || 0) - (Number(a?.score) || 0)
        || String(a?.name || '').localeCompare(String(b?.name || ''), 'tr-TR')
        || (horseNumber(a) ?? Number.MAX_SAFE_INTEGER) - (horseNumber(b) ?? Number.MAX_SAFE_INTEGER);
    });
  }

  function leaderConfidence(horses) {
    const sorted = [...(Array.isArray(horses) ? horses : [])].sort((a, b) => (Number(b?.score) || 0) - (Number(a?.score) || 0));
    if (!sorted.length) return { level: 'unknown', label: 'Belirsiz', gap: null, coverage: null, leader: null };
    const leader = sorted[0];
    const gap = sorted.length > 1 ? (Number(leader.score) || 0) - (Number(sorted[1].score) || 0) : 0;
    const coverage = Number(leader.independentCoverage) || 0;
    const level = gap >= 15 && coverage >= 50 ? 'high' : gap >= 12.5 && coverage >= 50 ? 'medium-high' : 'low';
    const label = level === 'high' ? 'Yüksek güven' : level === 'medium-high' ? 'Orta-yüksek güven' : 'Düşük güven';
    return { level, label, gap, coverage, leader };
  }

  function parseBestTimeSeconds(value) {
    const text = String(value ?? '').trim();
    if (!text) return null;
    const match = text.match(/^(\d{1,2})[.:](\d{1,2})[.:](\d{1,2})$/);
    if (!match) return null;
    const minutes = Number(match[1]);
    const seconds = Number(match[2]);
    const hundredths = Number(match[3]);
    if (seconds >= 60 || hundredths >= 100) return null;
    const total = minutes * 60 + seconds + hundredths / 100;
    return total > 0 ? total : null;
  }

  function scoreRaceWithWeights(race, weights, profileScoreFn, sireProfileScoreFn) {
    const active = (Array.isArray(race?.horses) ? race.horses : []).filter((horse) => !horse.scratched).map((horse) => ({
      ...horse,
      number: (() => {
        const value = horse.number ?? horse.horseNumber ?? horse.no;
        const parsed = value === null || value === undefined || value === "" ? null : Number(value);
        return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
      })(),
      hp: Number(horse.hp ?? horse.handicapPoints) || null,
      agf: Number(horse.agf) || null,
      odds: Number(horse.odds) || null,
      last6: String(horse.last6 ?? horse.form ?? "")
    }));
    if (!active.length) return [];
    const timePaces = active.map((horse) => Number(horse.timePace)).filter((pace) => Number.isFinite(pace) && pace > 0).sort((a, b) => a - b);
    const middlePace = Math.floor(timePaces.length / 2);
    const medianTimePace = timePaces.length >= 2
      ? timePaces.length % 2 ? timePaces[middlePace] : (timePaces[middlePace - 1] + timePaces[middlePace]) / 2
      : null;
    const maxHp = Math.max(1, ...active.map((horse) => horse.hp || 0));
    const maxAgf = Math.max(1, ...active.map((horse) => horse.agf || 0));
    const speeds = active.map((horse) => Number(horse.basicSpeed ?? horse.speedRating ?? horse.speed)).filter(Number.isFinite);
    const minimumSpeed = speeds.length ? Math.min(...speeds) : null;
    const maximumSpeed = speeds.length ? Math.max(...speeds) : null;
    const bestTimeSeconds = active.map((horse) => parseBestTimeSeconds(horse.bestTime)).filter((value) => value !== null);
    const minimumBestTime = bestTimeSeconds.length ? Math.min(...bestTimeSeconds) : null;
    const maximumBestTime = bestTimeSeconds.length ? Math.max(...bestTimeSeconds) : null;
    const weightsInKg = active.map((horse) => Number(horse.weight ?? horse.assignedWeight)).filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
    const middleWeight = weightsInKg.length ? weightsInKg[Math.floor(weightsInKg.length / 2)] : null;
    const validOdds = active.map((horse) => horse.odds).filter((odds) => odds > 0);
    const favoriteOdds = Math.min(...validOdds);
    const totalWeight = Object.values(weights).reduce((sum, weight) => sum + weight, 0) || 1;
    const ranked = active.map((horse) => {
      const recent = horse.last6 ? String(horse.last6).replace(/[^0-9]/g, '').slice(0, 6).split('').map(Number).filter((value) => value >= 0 && value <= 9).map((place) => place === 0 ? 10 : place) : [];
      const getProfileScore = profileScoreFn || (() => null);
      const sire = horse.sire ? getProfileScore(horse.sire, race.distance) : null;
      const dam = horse.dam ? getProfileScore(horse.dam, race.distance) : null;
      const damSire = horse.damSire ? getProfileScore(horse.damSire, race.distance) : null;
      const learnedPedigree = horse.pedigreeFit !== null && horse.pedigreeFit !== undefined && Number.isFinite(Number(horse.pedigreeFit)) ? Number(horse.pedigreeFit) : null;
      const learnedForm = horse.formScore !== null && horse.formScore !== undefined && Number.isFinite(Number(horse.formScore)) ? Number(horse.formScore) : null;
      const sireDatabaseRaw = typeof sireProfileScoreFn === "function" ? sireProfileScoreFn(horse, race) : null;
      const sireDatabaseValue = sireDatabaseRaw === null || sireDatabaseRaw === undefined || sireDatabaseRaw === "" ? null : Number(sireDatabaseRaw);
      const sireDatabasePedigree = Number.isFinite(sireDatabaseValue) ? sireDatabaseValue : null;
      const profileLines = [[sire, 0.45], [dam, 0.3], [damSire, 0.25]].filter(([value]) => value !== null);
      const profilePedigree = profileLines.length
        ? profileLines.reduce((sum, [value, weight]) => sum + value * weight, 0) / profileLines.reduce((sum, [, weight]) => sum + weight, 0)
        : null;
      const pedigreeSource = horse.pedigreeAnalysis?.matched ? horse.pedigreeAnalysis.source : learnedPedigree !== null ? "Arşiv soy hattı" : sireDatabasePedigree !== null ? "Aygır veri tabanı" : profilePedigree !== null ? "Genel soy profili" : "Veri yok";
      const agfScore = horse.agf > 0 ? horse.agf / maxAgf * 100 : null;
      const oddsScore = horse.odds > 0 && Number.isFinite(favoriteOdds) ? favoriteOdds / horse.odds * 100 : null;
      const market = agfScore !== null && oddsScore !== null ? agfScore * MARKET_AGF_WEIGHT + oddsScore * MARKET_ODDS_WEIGHT : agfScore ?? oddsScore;
      const marketAgreement = agfScore !== null && oddsScore !== null ? Math.max(0, 100 - Math.abs(agfScore - oddsScore)) : null;
      const features = {
        rating: horse.hp ? horse.hp / maxHp * 100 : null,
        speed: Number.isFinite(Number(horse.basicSpeed ?? horse.speedRating ?? horse.speed)) && minimumSpeed !== null
          ? maximumSpeed === minimumSpeed ? 50 : 50 + (Number(horse.basicSpeed ?? horse.speedRating ?? horse.speed) - minimumSpeed) / (maximumSpeed - minimumSpeed) * 50
          : null,
        bestTimeFit: (() => {
          const seconds = parseBestTimeSeconds(horse.bestTime);
          if (seconds === null || minimumBestTime === null || maximumBestTime === null) return null;
          if (maximumBestTime === minimumBestTime) return 50;
          return Math.round((100 - (seconds - minimumBestTime) / (maximumBestTime - minimumBestTime) * 100) * 10) / 10;
        })(),
        form: recent.length
          ? recent.reduce((sum, place) => sum + (10 - place), 0) / recent.length * 10
          : learnedForm,
        market,
        pedigree: learnedPedigree ?? sireDatabasePedigree ?? profilePedigree,
        groupFit: horse.groupFit !== null && horse.groupFit !== undefined && Number.isFinite(Number(horse.groupFit)) ? Number(horse.groupFit) : null,
        rivalFit: horse.rivalFit !== null && horse.rivalFit !== undefined && Number.isFinite(Number(horse.rivalFit)) ? Number(horse.rivalFit) : null,
        timeFit: Number.isFinite(Number(horse.timePace)) && Number(horse.timePace) > 0 && medianTimePace !== null
          ? Math.max(0, Math.min(100, Math.round((50 + (medianTimePace - Number(horse.timePace)) / medianTimePace * 400) * 10) / 10))
          : null,
        classHistory: horse.classHistoryScore !== null && horse.classHistoryScore !== undefined && Number.isFinite(Number(horse.classHistoryScore)) ? Number(horse.classHistoryScore) : null,
        venueFit: horse.venueFit !== null && horse.venueFit !== undefined && Number.isFinite(Number(horse.venueFit)) ? Number(horse.venueFit) : null,
        weatherFit: horse.weatherFit !== null && horse.weatherFit !== undefined && Number.isFinite(Number(horse.weatherFit)) ? Number(horse.weatherFit) : null,
        trackFit: horse.trackFit !== null && horse.trackFit !== undefined && Number.isFinite(Number(horse.trackFit)) ? Number(horse.trackFit) : null,
        jockeyFit: horse.jockeyFit !== null && horse.jockeyFit !== undefined && Number.isFinite(Number(horse.jockeyFit)) ? Number(horse.jockeyFit) : null,
        jockeyPairFit: horse.jockeyPairFit !== null && horse.jockeyPairFit !== undefined && Number.isFinite(Number(horse.jockeyPairFit)) ? Number(horse.jockeyPairFit) : null,
        jockeyVenueFit: horse.jockeyVenueFit !== null && horse.jockeyVenueFit !== undefined && Number.isFinite(Number(horse.jockeyVenueFit)) ? Number(horse.jockeyVenueFit) : null,
        distanceFit: horse.distanceFit !== null && horse.distanceFit !== undefined && Number.isFinite(Number(horse.distanceFit)) ? Number(horse.distanceFit) : null,
        dosageDistanceFit: horse.dosageDistanceFit !== null && horse.dosageDistanceFit !== undefined && Number.isFinite(Number(horse.dosageDistanceFit)) ? Number(horse.dosageDistanceFit) : null,
        // Gün sayısı bültendeki KGS'den (daysSinceLastRace) ya da arşiv bağlamından (restDays)
        // gelir; formül tek yerde (restFitScore) durur.
        restFit: (() => {
          const days = [horse.daysSinceLastRace, horse.restDays]
            .find((value) => value !== null && value !== undefined && value !== ''
              && Number.isFinite(Number(value)) && Number(value) >= 0);
          if (days !== undefined) return restFitScore(days);
          return horse.restFit !== null && horse.restFit !== undefined && Number.isFinite(Number(horse.restFit))
            ? Number(horse.restFit)
            : null;
        })(),
        weightFit: horse.weightFit !== null && horse.weightFit !== undefined && Number.isFinite(Number(horse.weightFit))
          ? Number(horse.weightFit)
          : middleWeight !== null && Number.isFinite(Number(horse.weight ?? horse.assignedWeight))
            ? Math.max(35, Math.min(65, 50 + (middleWeight - Number(horse.weight ?? horse.assignedWeight)) * 2.5))
            : null,
        workoutFit: [horse.workoutFit, horse.trainingFit, horse.idmanScore].find((value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))) !== undefined
          ? Number([horse.workoutFit, horse.trainingFit, horse.idmanScore].find((value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))))
          : null,
        marketMovementFit: horse.marketMovementFit !== null && horse.marketMovementFit !== undefined && Number.isFinite(Number(horse.marketMovementFit))
          ? Number(horse.marketMovementFit)
          : marketMovementScore(horse),
        tackFit: horse.tackFit !== null && horse.tackFit !== undefined && Number.isFinite(Number(horse.tackFit)) ? Number(horse.tackFit) : null
      };
      const scoreResult = weightedFeatureScore(features, weights, weights, marketAgreement);
      const independentKeys = Object.keys(weights).filter((key) => key !== "market" && Number.isFinite(features[key]) && Number(weights[key]) > 0);
      const independentWeight = independentKeys.reduce((sum, key) => sum + Number(weights[key]), 0);
      const performanceScore = independentWeight ? independentKeys.reduce((sum, key) => sum + features[key] * Number(weights[key]), 0) / independentWeight : null;
      const independentCoverage = Math.round(Math.min(1, independentWeight / Math.max(0.01, totalWeight - Number(weights.market || 0))) * 100);
      const missingSignals = Object.keys(weights).filter((key) => Number(weights[key]) > 0 && !Number.isFinite(features[key])).map((key) => FEATURE_LABELS[key] || key);
      const marketConflict = marketAgreement !== null && marketAgreement < 40;
      const coverage = Math.round(scoreResult.coverage);
      let confidence = coverage >= 70 && independentCoverage >= 60
        ? "Yüksek"
        : coverage >= 50 && independentCoverage >= 35
          ? "Orta"
          : "Düşük";
      if (marketConflict) confidence = confidence === "Yüksek" ? "Orta" : "Düşük";
      const rawScore = scoreResult.rawScore;
      const score = scoreResult.score;
      const signal = independentKeys.length < 2 || independentCoverage < 35 || coverage < 40 || performanceScore === null || features.market === null
        ? "Veri yetersiz"
        : performanceScore - features.market >= 12
          ? "Sürpriz adayı"
          : features.market - performanceScore >= 15
            ? "Favori riski"
            : "Sinyaller uyumlu";
      return { ...horse, score: Math.round(score * 10) / 10, rawScore: Math.round(rawScore * 10) / 10, features, pedigreeSource, performanceScore, marketScore: features.market, marketAgreement, marketConflict, missingSignals, coverage, independentCoverage, confidence, signal };
    });
    const shares = softmaxScores(ranked, weights);
    return ranked
      .map((horse, index) => ({ ...horse, modelShare: shares[index] }))
      .sort(compareRankedHorses);
  }

  function buildScoreBreakdown(horse) {
    const features = horse.features || {};
    const round = (value) => Number.isFinite(value) ? Math.round(value * 10) / 10 : null;
    const originValues = ['pedigree', 'dosageDistanceFit', 'trackFit', 'distanceFit'].map((key) => features[key]).filter(Number.isFinite);
    return {
      agf: round(features.market),
      hp: round(features.rating),
      form: round(features.form),
      bestTime: round(features.bestTimeFit),
      originTrack: originValues.length ? round(originValues.reduce((sum, value) => sum + value, 0) / originValues.length) : null,
      total: round(horse.score)
    };
  }

  function analyzeRace(race, options = {}) {
    const contextKeys = raceContextKeys(race);
    const contextualWeights = contextKeys.map((key) => options.contextWeights?.[key]).find(Boolean) || {};
    const countryKey = String(race?.countryCode || race?.country || '').trim().toLocaleUpperCase('tr-TR');
    const hasCountryContext = Boolean(countryKey && contextKeys.some((key) => key.startsWith(`${countryKey}|`) && options.contextWeights?.[key]));
    const savedWeights = { ...(options.modelWeights || {}), ...contextualWeights };
    const initialWeights = Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, savedWeights[key] ?? BASE_WEIGHTS[key]]));
    const initialScored = scoreRaceWithWeights(race, initialWeights, options.profileScore, options.sireProfileScore);
  const minutesToPost = options.disableDynamicWeights
  ? null
  : options.minutesToPost !== null && options.minutesToPost !== undefined && options.minutesToPost !== '' && Number.isFinite(Number(options.minutesToPost))
    ? Number(options.minutesToPost)
    : minutesUntilPost(race, options.now || new Date());
    const dynamic = normalizeDynamicWeights(initialWeights, initialScored.map((horse) => horse.features), minutesToPost);
    const weights = dynamic.weights;
    const scored = scoreRaceWithWeights(race, weights, options.profileScore, options.sireProfileScore);
    const pace = detectPaceScenario(race, scored);
    const theoretical = theoreticalWinProbabilities(scored, weights, pace);
    const rankForScenario = (scenarioWeights) => new Map([...scored]
      .sort((a, b) => (weightedFeatureScore(b.features, scenarioWeights, scenarioWeights, b.marketAgreement).score
        - weightedFeatureScore(a.features, scenarioWeights, scenarioWeights, a.marketAgreement).score)
        || String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR')
        || (horseNumber(a) ?? Number.MAX_SAFE_INTEGER) - (horseNumber(b) ?? Number.MAX_SAFE_INTEGER))
      .map((horse, index) => [horse, index + 1]));
    const baselineRanks = rankForScenario(BASE_WEIGHTS);
    const noMarketRanks = rankForScenario({ ...weights, market: 0 });
    const marketRanks = new Map(scored
      .filter((horse) => Number.isFinite(horse.marketScore))
      .sort((a, b) => b.marketScore - a.marketScore)
      .map((horse, index) => [horse, index + 1]));

    return scored.map((horse, index) => {
      const baseRank = baselineRanks.get(horse) || index + 1;
      const withoutMarketRank = noMarketRanks.get(horse) || index + 1;
      const marketRank = marketRanks.get(horse) || null;
      const marketLift = withoutMarketRank > index + 1;
      const rankShift = Math.max(Math.abs(index + 1 - baseRank), Math.abs(index + 1 - withoutMarketRank));
      const drivers = Object.entries(horse.features)
        .filter(([key, value]) => Number.isFinite(value) && Number(weights[key]) > 0)
        .map(([key, value]) => {
          const marketFactor = key === 'market' && Number.isFinite(horse.marketAgreement)
            ? Math.max(0.15, horse.marketAgreement / 100)
            : 1;
          return { key, label: FEATURE_LABELS[key] || key, value, impact: (value - 50) * Number(weights[key]) * marketFactor };
        });
      const positiveDrivers = drivers.filter((driver) => driver.impact > 0).sort((a, b) => b.impact - a.impact).slice(0, 3);
      const counterSignals = drivers.filter((driver) => driver.impact < 0).sort((a, b) => a.impact - b.impact).slice(0, 3);
      const riskFlags = [];
      if (countryKey && !hasCountryContext) riskFlags.push('Bu ülke için doğrulanmış ayrı model ağırlığı yok; genel model kullanılıyor.');
      if (horse.independentCoverage < 35) riskFlags.push('Piyasa dışı bağımsız kanıt sınırlı.');
      if (horse.coverage < 50) riskFlags.push('Toplam veri kapsamı düşük; skor daha belirsiz.');
      if (horse.marketConflict) riskFlags.push('AGF ile oran ayrışıyor; piyasa etkisi azaltıldı.');
      if (marketLift) riskFlags.push(`Piyasa etkisi toplam sıralamayı öne taşıyor; piyasa hariç model sırası #${withoutMarketRank}.`);
      if (marketRank !== null && Math.abs(marketRank - withoutMarketRank) >= 2) riskFlags.push(`Piyasa sırası #${marketRank} ile piyasa hariç model sırası #${withoutMarketRank} ayrışıyor; favori/sürpriz riski izlenmeli.`);
      if (rankShift >= 2) riskFlags.push(`Ağırlık/piyasa duyarlılık testinde sıra ${rankShift} basamağa kadar değişiyor.`);
      if (horse.missingSignals.length) riskFlags.push(`Eksik sinyaller: ${horse.missingSignals.join(', ')}.`);
      const confidence = marketLift && horse.independentCoverage < 60 ? 'Düşük' : horse.confidence;
      const evidence = [];
      if (Number.isFinite(horse.features.pedigree)) evidence.push(`Pedigri uyumu ${horse.features.pedigree.toFixed(1)}/100 (${horse.pedigreeSource}); bu pist/mesafe için mevcut eşleşmiş soy verisine dayanır.`);
      if (Number.isFinite(horse.features.weightFit) && Number.isFinite(Number(horse.weight ?? horse.assignedWeight))) evidence.push(`${Number(horse.weight ?? horse.assignedWeight).toLocaleString('tr-TR')} kg sıklet, saha medyanına göre sınırlı bir göreli sinyaldir (${horse.features.weightFit.toFixed(1)}/100); tek başına kazanç garantisi değildir.`);
      if (Number.isFinite(horse.features.rating) && Number(horse.hp ?? horse.handicapPoints)) evidence.push(`HP ${Number(horse.hp ?? horse.handicapPoints)} sınıf göstergesi olarak puanlandı; tek başına sınıf üstünlüğünü kanıtlamaz.`);
      if (Number.isFinite(horse.features.workoutFit)) evidence.push(`İdman sinyali ${horse.features.workoutFit.toFixed(1)}/100 olarak modele katıldı.`);
      if (Number.isFinite(horse.features.speed)) evidence.push(`Bültendeki temel hız verisi saha içinde normalize edildi (${horse.features.speed.toFixed(1)}/100).`);
      const summary = [
        positiveDrivers.length ? `Olumlu sürücüler: ${positiveDrivers.map((driver) => driver.label).join(', ')}.` : '50 nötr çizgisinin üzerinde güçlü bir model sinyali yok.',
        counterSignals.length ? `Karşı sinyaller: ${counterSignals.map((driver) => driver.label).join(', ')}.` : 'Mevcut veride belirgin negatif model sinyali yok.',
        `Birincilik olasılığı, her atın bağımsız normal performans dağılımı varsayımı altında sayısal integralle hesaplanmıştır: %${(theoretical[index] * 100).toFixed(1)}. Bu varsayıma dayalı model tahminidir; tarihsel olarak kalibre edilmiş kesin yarış olasılığı veya kazanç garantisi değildir.`
      ].join(' ');
      return {
        ...horse,
        confidence,
        marketRank,
        marketLift,
        modelShare: theoretical[index],
        theoreticalProbability: theoretical[index],
        paceScenario: pace.scenario,
        dynamicWeightMode: dynamic.mode,
        countryContextAvailable: hasCountryContext,
        breakdown: buildScoreBreakdown(horse),
        reasoning: {
          summary,
          evidence,
          positiveDrivers,
          counterSignals,
          riskFlags,
          rankStability: Math.round(Math.min(
            Math.max(0, 100 - rankShift * 25),
            horse.coverage,
            horse.independentCoverage
          )),
          baseRank,
          withoutMarketRank,
          marketRank,
          marketLift,
          rankShift,
          paceScenario: pace.scenario,
          frontRunnerCount: pace.frontCount,
          dynamicWeightMode: dynamic.mode
        }
      };
    }).sort(compareRankedHorses);
  }

  function analyzeBulletinRace(race, historicalSignals = [], options = {}) {
    const source = race && typeof race === 'object' ? race : {};
    const bulletinFields = ['no', 'date', 'city', 'country', 'countryCode', 'venueConfig', 'courseConfig', 'trackConfiguration', 'time', 'distance', 'surface', 'type', 'raceType', 'raceCategory', 'title', 'breed', 'weather', 'trackCondition', 'surfaceChange', 'paceScenario'];
    const bulletinRace = Object.fromEntries(bulletinFields.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]));
    bulletinRace.horses = (Array.isArray(source.horses) ? source.horses : []).map((horse, index) => {
      const runner = horse && typeof horse === 'object' ? horse : {};
      const fields = ['number', 'horseNumber', 'no', 'name', 'sire', 'dam', 'damSire', 'origin', 'hp', 'handicapPoints', 'form', 'last6', 'agf', 'agfPrevious', 'agfValues', 'odds', 'oddsPrevious', 'weight', 'weightExtra', 'timePace', 'daysSinceLastRace', 'restDays', 'bestTime', 's20', 'age', 'sex', 'couplingGroup', 'startStall', 'owner', 'jockey', 'trainer', 'tack', 'scratched', 'speed', 'basicSpeed', 'speedRating', 'workoutFit', 'workout', 'workoutTime', 'workoutSignal', 'runningStyle', 'style', 'runningType', 'styleConfidence'];
      const safeRunner = Object.fromEntries(fields.filter((key) => runner[key] !== undefined).map((key) => [key, runner[key]]));
      // Bültende kapı numarası "St" sütununda `programStartNumber` olarak durur; model ise
      // `startStall` okur. Eşleme yoksa yapıştırılan kartta kapı sinyali sessizce ölü kalıyordu
      // (arşivde alan %88 dolu, canlı kartta %0).
      if (safeRunner.startStall === undefined && runner.programStartNumber !== undefined) {
        safeRunner.startStall = runner.programStartNumber;
      }
      const history = historicalSignals[index] && typeof historicalSignals[index] === 'object' ? historicalSignals[index] : {};
      const signalFields = ['pedigreeFit', 'dosageDistanceFit', 'groupFit', 'classHistoryScore', 'formScore', 'timePace', 'rivalFit', 'venueFit', 'weatherFit', 'trackFit', 'jockeyFit', 'jockeyPairFit', 'jockeyVenueFit', 'distanceFit', 'daysSinceLastRace', 'restDays', 'restFit', 'weightFit', 'tackFit', 'workoutFit', 'speed', 'basicSpeed', 'speedRating', 'startStall', 'owner', 'jockey', 'trainer', 'tack', 'age', 'sex', 'weightExtra', 's20'];
      for (const key of signalFields) {
        const value = history[key];
        if (value !== null && value !== undefined && Number.isFinite(Number(value))) safeRunner[key] = Number(value);
      }
      return safeRunner;
    });
    return analyzeRace(bulletinRace, {
      modelWeights: options.modelWeights || BASE_WEIGHTS,
      contextWeights: options.contextWeights || {},
      disableDynamicWeights: true,
      profileScore: () => null,
      sireProfileScore: options.sireProfileScore
    })
      .map((horse) => ({ ...horse, features: { ...horse.features, analystFit: null } }));
  }

  return { BASE_WEIGHTS, BASE_WEIGHT_POINTS, restFitScore, FEATURE_LABELS, PROBABILITY_SHRINK, MIN_STYLE_COVERAGE, MIN_STYLE_CONFIDENCE, MARKET_AGF_WEIGHT, MARKET_ODDS_WEIGHT, calibrateProbabilities, distanceBand, raceContextKeys, minutesUntilPost, normalizeDynamicWeights, detectPaceScenario, theoreticalWinProbabilities, raceWinProbabilities, weightedFeatureScore, weightedFeatureScoreGradient, softmaxScores, horseNumber, projectWeights, brierScore, rankForWeights, sortByMarketRank, leaderConfidence, analyzeRace, analyzeBulletinRace };

});
