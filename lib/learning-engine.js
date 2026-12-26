// ============================================================================
// v326.0 — ARŞİV TABANLI GERÇEK İSTATİSTİKSEL ÖĞRENME (window.RaceLearningEngine)
// ----------------------------------------------------------------------------
// Yalnız doğrulanmış arşiv kayıtlarını (kayıtlı tahmin + gerçek sonuç) ve karar
// defterini (robot telemetrisi) kullanır. Uydurma veri üretmez.
//
//   * Robot karnesi: hipodrom · pist · koşu sınıfı bağlamında isabet / ilk-3.
//   * EWMA güncellemesi: her adım ±%15, nihai katsayı 0.50–1.50.
//   * En az 3 örneklem: 3 yarıştan önce katsayı agresif değişmez (1.00 kalır).
//   * Baş Orkestratör denetimi: alt robot kazananı bulduğu hâlde kupona
//     alınmadıysa "Orkestratör Sapması"; yanlış tek/banko ayrı sayılır.
//   * Kök neden: yatan ayakta ağır sıklet, uzun ara, takı değişikliği, maiden
//     sürprizi, piyasa dışı at gibi gerçek alanlardan teşhis.
//
// KIRMIZI ÇİZGİ: bu modül scoring.js ağırlıklarını, KURAL A bütçe dağıtımını,
// arşiv şemasını ve kupon matematiğini DEĞİŞTİRMEZ. Ürettiği katsayılar ayrı
// öğrenme durumunda tutulur; canlı çekirdeğe yalnız açık bir bayrakla ve yine
// ±%15 sınırıyla uygulanabilir.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.RaceLearningEngine = factory(root);
})(typeof globalThis === 'undefined' ? this : globalThis, function (root) {
  const isNode = typeof module === 'object' && module.exports;
  const telemetry = (() => {
    try { return isNode ? require('./robot-telemetry') : root.RaceRobotTelemetry; } catch { return null; }
  })();
  const storage = (() => {
    try { return isNode ? require('./learning-storage') : root.RaceLearningStorage; } catch { return null; }
  })();

  const VERSION = 'learning-engine-1.0.0';
  const EWMA_ALPHA = 0.25;
  const MIN_SAMPLES = 3;
  const MAX_STEP = 0.15;
  const FACTOR_MIN = 0.5;
  const FACTOR_MAX = 1.5;
  const BASE_TOP1_PRIOR = 0.3;
  const MAX_CONTEXTS = 240;
  const FEATURE_KEYS = Object.freeze((telemetry?.FEATURE_KEYS || [
    'market', 'rating', 'form', 'timeFit', 'workoutFit', 'pedigree', 'classHistory',
    'groupFit', 'venueFit', 'trackFit', 'distanceFit', 'jockeyFit', 'weightFit',
    'restFit', 'tackFit', 'rivalFit', 'weatherFit', 'drawFit'
  ]).slice());
  const BOT_FEATURE_MAP = Object.freeze(telemetry?.BOT_FEATURE_MAP || {
    'workout-linker': 'workoutFit', 'gallop-quality': 'workoutFit', 'form-momentum': 'form',
    'last6-context': 'form', 'equipment-pedigree': 'pedigree', 'pedigree-track': 'pedigree',
    'track-weather': 'trackFit', 'trackside-micro': 'venueFit', 'jockey-apprentice': 'jockeyFit',
    'apprentice-weight': 'weightFit', 'domestic-weight': 'weightFit', 'class-delta': 'classHistory',
    handicap: 'rating', conditional: 'groupFit', stakes: 'groupFit', 'value-hunter': 'market',
    'market-liquidity': 'market', 'price-classifier': 'market', timing: 'market',
    'bulletin-drift': 'market', 'pace-style': 'timeFit', maiden: 'pedigree', sales: 'classHistory'
  });
  const BOT_LABELS = telemetry?.BOT_LABELS || {};

  const FEATURE_BOTS = (() => {
    const map = {};
    for (const [botId, feature] of Object.entries(BOT_FEATURE_MAP)) {
      if (!FEATURE_KEYS.includes(feature)) continue;
      (map[feature] = map[feature] || []).push(botId);
    }
    return map;
  })();

  function num(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function round(value, digits = 3) {
    const factor = 10 ** digits;
    return Math.round(Number(value) * factor) / factor;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function clampFactor(value) {
    return round(clamp(num(value) ?? 1, FACTOR_MIN, FACTOR_MAX), 3);
  }

  // Tek güncelleme adımı ±%15'i aşamaz; ani sapma yok.
  function stepFactor(previous, target) {
    const prev = clampFactor(previous);
    const boundedTarget = clamp(num(target) ?? 1, prev * (1 - MAX_STEP), prev * (1 + MAX_STEP));
    return round(clamp(boundedTarget, FACTOR_MIN, FACTOR_MAX), 3);
  }

  function fold(value) {
    return String(value ?? '')
      .toLocaleLowerCase('tr-TR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'genel';
  }

  function scopeOf(source = {}) {
    const countryCode = String(source.countryCode || '').toLocaleUpperCase('tr-TR');
    return source.foreign === true || (countryCode && countryCode !== 'TR') ? 'foreign' : 'domestic';
  }

  function contextOf(source = {}) {
    return [fold(source.venue ?? source.city), fold(source.surface), fold(source.raceType ?? source.type), scopeOf(source) === 'foreign' ? 'yabanci' : 'yerli'].join('|');
  }

  function contextLabel(key) {
    const [venue, surface, type, scope] = String(key || '').split('|');
    return [venue, surface, type, scope].filter(Boolean).join(' · ');
  }

  function emptyBucket() {
    return { samples: 0, hits: 0, top3: 0, factor: 1, updatedAt: null };
  }

  function emptyPool() {
    return { robotScorecards: {}, orchestrator: { contexts: {}, overall: null }, riskThresholds: {}, samples: { races: 0, outcomes: 0, bots: 0 } };
  }

  function ensurePool(state, scope) {
    state.pools = state.pools || {};
    if (!state.pools[scope]) state.pools[scope] = emptyPool();
    return state.pools[scope];
  }

  function ensurePoolScorecard(pool, botId) {
    const card = pool.robotScorecards[botId] || { botId, contexts: {}, overall: emptyBucket() };
    card.contexts = card.contexts || {};
    card.overall = normalizeBucket(card.overall);
    pool.robotScorecards[botId] = card;
    return card;
  }

  function normalizeBucket(raw) {
    if (!raw || typeof raw !== 'object') return emptyBucket();
    return {
      samples: Math.max(0, Math.round(num(raw.samples) ?? 0)),
      hits: Math.max(0, Math.round(num(raw.hits) ?? 0)),
      top3: Math.max(0, Math.round(num(raw.top3) ?? 0)),
      ...(num(raw.expected) === null ? {} : { expected: Math.max(0, Number(raw.expected)) }),
      factor: clampFactor(raw.factor),
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null
    };
  }

  function rate(bucket, key = 'hits') {
    if (!bucket || !bucket.samples) return null;
    return round((num(bucket[key]) ?? 0) / bucket.samples, 4);
  }

  function updateBucket(bucketRaw, { hit, top3, prior = 0.5, expected = null, now, weight = 1 } = {}) {
    const bucket = normalizeBucket(bucketRaw);
    bucket.samples += 1;
    if (hit) bucket.hits += 1;
    if (top3) bucket.top3 += 1;
    // `expected`: robot atları rastgele işaretleseydi beklenen isabet. Çok at işaretleyen robot
    // yüksek ham isabet alır ama şansın üstüne çıkmaz; katsayı farka göre değişir.
    const chance = Number.isFinite(expected) ? expected : prior;
    const expectedBefore = Number.isFinite(bucket.expected) ? bucket.expected : prior * (bucket.samples - 1);
    bucket.expected = round(expectedBefore + chance, 4);
    bucket.updatedAt = now;
    if (bucket.samples < MIN_SAMPLES) {
      // Örneklem dolmadan katsayı agresif değişmez.
      bucket.factor = 1;
      return bucket;
    }
    const observed = bucket.hits / bucket.samples;
    const target = clamp(1 + (observed - bucket.expected / bucket.samples) * 0.5 * weight, FACTOR_MIN, FACTOR_MAX);
    const next = bucket.factor + (target - bucket.factor) * EWMA_ALPHA;
    bucket.factor = stepFactor(bucket.factor, next);
    return bucket;
  }

  function ensureScorecard(state, botId) {
    const card = state.robotScorecards[botId] || { botId, contexts: {}, overall: emptyBucket() };
    card.contexts = card.contexts || {};
    card.overall = normalizeBucket(card.overall);
    state.robotScorecards[botId] = card;
    return card;
  }

  function trimContexts(card) {
    const keys = Object.keys(card.contexts);
    if (keys.length > MAX_CONTEXTS) {
      keys.sort((a, b) => String(card.contexts[a].updatedAt || '').localeCompare(String(card.contexts[b].updatedAt || '')));
      for (const key of keys.slice(0, keys.length - MAX_CONTEXTS)) delete card.contexts[key];
    }
  }

  function updateRobot(state, botId, context, observation, now, scope = 'domestic') {
    if (!botId) return;
    const card = ensureScorecard(state, botId);
    if (!card.contexts[context]) card.contexts[context] = emptyBucket();
    card.contexts[context] = updateBucket(card.contexts[context], { ...observation, now });
    card.overall = updateBucket(card.overall, { ...observation, now });
    trimContexts(card);
    const pool = ensurePool(state, scope);
    const poolCard = ensurePoolScorecard(pool, botId);
    if (!poolCard.contexts[context]) poolCard.contexts[context] = emptyBucket();
    poolCard.contexts[context] = updateBucket(poolCard.contexts[context], { ...observation, now });
    poolCard.overall = updateBucket(poolCard.overall, { ...observation, now });
    trimContexts(poolCard);
  }

  function updateOrchestrator(state, context, observation, now, scope = 'domestic') {
    if (!state.orchestrator || typeof state.orchestrator !== 'object') state.orchestrator = { contexts: {}, overall: null };
    state.orchestrator.contexts = state.orchestrator.contexts || {};
    if (!state.orchestrator.contexts[context]) state.orchestrator.contexts[context] = emptyBucket();
    state.orchestrator.contexts[context] = updateBucket(state.orchestrator.contexts[context], { ...observation, prior: BASE_TOP1_PRIOR, now, weight: 0.8 });
    state.orchestrator.overall = updateBucket(state.orchestrator.overall, { ...observation, prior: BASE_TOP1_PRIOR, now, weight: 0.8 });
    const pool = ensurePool(state, scope);
    pool.orchestrator.contexts = pool.orchestrator.contexts || {};
    if (!pool.orchestrator.contexts[context]) pool.orchestrator.contexts[context] = emptyBucket();
    pool.orchestrator.contexts[context] = updateBucket(pool.orchestrator.contexts[context], { ...observation, prior: BASE_TOP1_PRIOR, now, weight: 0.8 });
    pool.orchestrator.overall = updateBucket(pool.orchestrator.overall, { ...observation, prior: BASE_TOP1_PRIOR, now, weight: 0.8 });
  }

  function featureValues(horses, key) {
    return horses
      .map((horse) => ({ horse, value: num(horse?.features?.[key]) }))
      .filter((entry) => entry.value !== null);
  }

  // Bir koşuda her özellik için kazananın saha ortalamasına göre konumu.
  // "hit" = kazanan bu özellikte saha ortalamasının üstünde (yön: yüksek = iyi).
  function buildFeatureObservations(prediction, winnerNumber) {
    const horses = Array.isArray(prediction?.horses) ? prediction.horses : [];
    const winner = horses.find((horse) => Number(horse?.number) === Number(winnerNumber)) || null;
    if (!winner) return [];
    const observations = [];
    for (const key of FEATURE_KEYS) {
      const entries = featureValues(horses, key);
      if (entries.length < 3) continue;
      const winnerEntry = entries.find((entry) => Number(entry.horse?.number) === Number(winnerNumber));
      if (!winnerEntry) continue;
      const sorted = entries.slice().sort((a, b) => b.value - a.value);
      const mean = entries.reduce((sum, entry) => sum + entry.value, 0) / entries.length;
      const rank = sorted.findIndex((entry) => Number(entry.horse?.number) === Number(winnerNumber)) + 1;
      observations.push({ key, hit: winnerEntry.value > mean, top3: rank > 0 && rank <= 3, rank, mean, value: winnerEntry.value });
    }
    return observations;
  }

  function rankByScore(horses) {
    return (Array.isArray(horses) ? horses : [])
      .slice()
      .sort((a, b) => (num(b?.score) ?? -Infinity) - (num(a?.score) ?? -Infinity)
        || String(a?.name || '').localeCompare(String(b?.name || ''), 'tr')
        || Number(a?.number ?? 0) - Number(b?.number ?? 0));
  }

  function rootCauseOfLoss({ prediction, winnerNumber, winnerRank, context }) {
    const horses = Array.isArray(prediction?.horses) ? prediction.horses : [];
    const winner = horses.find((horse) => Number(horse?.number) === Number(winnerNumber));
    const reasons = [];
    if (!winner) return { context, winnerRank, reasons: ['kazanan tahminde yok'] };
    const features = winner.features || {};
    const weights = horses.map((horse) => num(horse?.weight)).filter((value) => value !== null);
    const meanWeight = weights.length ? weights.reduce((sum, value) => sum + value, 0) / weights.length : null;
    const weightFit = num(features.weightFit);
    if ((weightFit !== null && weightFit <= 35) || (meanWeight !== null && num(winner.weight) !== null && num(winner.weight) >= meanWeight + 1.5)) reasons.push('ağır sıklet');
    if (num(features.restFit) !== null && num(features.restFit) < 40) reasons.push('uzun ara / hazırlıksız');
    if (num(features.tackFit) !== null && num(features.tackFit) < 40) reasons.push('takı değişikliği');
    if (/maiden/i.test(String(prediction?.type || '')) && (num(features.market) ?? 100) < 20) reasons.push('Maiden sürprizi');
    if ((num(features.market) ?? 100) < 35) reasons.push('piyasa dışı at');
    if (num(features.distanceFit) !== null && num(features.distanceFit) < 35) reasons.push('mesafe uyumsuzluğu');
    if (winnerRank === 2) reasons.push('tek/banko yanlış ata');
    else if (winnerRank >= 4) reasons.push('model sıralaması geride');
    return { context, winnerRank, reasons };
  }

  // Aynı koşu iki kaynaktan (arşiv + karar defteri) gelir; ortak anahtar iki kez saymayı önler.
  function raceKeyOf(date, city, raceNo) {
    return `race:${String(date || '').slice(0, 10)}|${fold(city)}|${Number(raceNo)}`;
  }

  // Robotun bir koşudaki gerçek kararı: puan verdiği atlar "beğendi" sayılır; yalnız ceza kestiyse
  // ceza almayanlar. expected = beğenilen atların sahaya oranı (rastgele işaretleme isabeti).
  function signalObservation(signal, horses, winner) {
    const numbers = horses.map((horse) => Number(horse.number)).filter((number) => number > 0);
    const deltaOf = (number) => num(signal?.byHorse?.[number]) ?? 0;
    const touched = numbers.filter((number) => deltaOf(number) !== 0);
    if (!touched.length || !numbers.includes(winner)) return null;
    const boosted = numbers.some((number) => deltaOf(number) > 0);
    const liked = numbers.filter((number) => (boosted ? deltaOf(number) > 0 : deltaOf(number) === 0));
    if (!liked.length || liked.length === numbers.length) return null;
    const hit = liked.includes(winner);
    return { hit, top3: hit, expected: liked.length / numbers.length };
  }

  function riskKey(prediction) {
    return [fold(prediction?.type || prediction?.raceType), fold(prediction?.surface), fold(prediction?.city)].join('|');
  }

  function updateRiskThreshold(state, prediction, loss, now, scope = 'domestic') {
    const localKey = riskKey(prediction);
    const key = `${scope}|${localKey}`;
    const current = state.riskThresholds[key] || { minPicks: 2, samples: 0, losses: 0, updatedAt: null };
    current.samples += 1;
    if (loss) current.losses += 1;
    current.updatedAt = now;
    if (current.samples >= MIN_SAMPLES && current.losses / current.samples >= 0.6) current.minPicks = 3;
    state.riskThresholds[key] = current;
    const pool = ensurePool(state, scope);
    const poolCurrent = pool.riskThresholds[localKey] || { minPicks: 2, samples: 0, losses: 0, updatedAt: null };
    poolCurrent.samples += 1;
    if (loss) poolCurrent.losses += 1;
    poolCurrent.updatedAt = now;
    if (poolCurrent.samples >= MIN_SAMPLES && poolCurrent.losses / poolCurrent.samples >= 0.6) poolCurrent.minPicks = 3;
    pool.riskThresholds[localKey] = poolCurrent;
  }

  function defaultScore(features, weights) {
    let weighted = 0;
    let totalWeight = 0;
    let allWeight = 0;
    for (const key of Object.keys(weights || {})) {
      const weight = Math.max(0, num(weights[key]) ?? 0);
      allWeight += weight;
      const value = num(features?.[key]);
      if (value === null || weight <= 0) continue;
      weighted += value * weight;
      totalWeight += weight;
    }
    if (!totalWeight) return 50;
    const raw = weighted / totalWeight;
    const coverage = allWeight > 0 ? totalWeight / allWeight : 1;
    return round(50 + (raw - 50) * Math.sqrt(clamp(coverage, 0, 1)), 2);
  }

  function baseWeightsOf(options) {
    const weights = options.baseWeights || root?.RaceScoring?.BASE_WEIGHTS || null;
    if (!weights || typeof weights !== 'object') return null;
    return { ...weights };
  }

  // ---------------------------------------------------------------- learning
  function learnFromArchive(options = {}) {
    const storageLib = options.storage || storage;
    const state = storageLib ? storageLib.normalizeLearningState(options.previousState) : (options.previousState || { robotScorecards: {}, orchestrator: { contexts: {}, overall: null }, riskThresholds: {}, samples: {} });
    const now = typeof options.now === 'string' ? options.now : new Date(num(options.now) || Date.now()).toISOString();
    const predictions = Array.isArray(options.predictions) ? options.predictions : [];
    const outcomes = Array.isArray(options.outcomes) ? options.outcomes : [];
    const predictionIndex = new Map();
    for (const prediction of predictions) {
      const key = `${prediction.date || ''}|${fold(prediction.city)}|${Number(prediction.no)}|${prediction.runId || ''}`;
      predictionIndex.set(key, prediction);
      if (!predictionIndex.has(`${prediction.date || ''}|${fold(prediction.city)}|${Number(prediction.no)}|`)) {
        predictionIndex.set(`${prediction.date || ''}|${fold(prediction.city)}|${Number(prediction.no)}|`, prediction);
      }
    }
    let processed = 0;
    let skipped = 0;
    let robotUpdates = 0;
    const drift = { excludedWinners: 0, wrongSingles: 0 };
    const missed = [];
    const processedSet = new Set(Array.isArray(state.processed) ? state.processed : []);
    const ledgerRaces = new Set((Array.isArray(options.ledger?.entries) ? options.ledger.entries : [])
      .filter((entry) => entry?.bots && Object.keys(entry.bots).length)
      .map((entry) => raceKeyOf(entry.date, entry.city, entry.raceNo)));
    for (const outcome of outcomes) {
      const winner = Number(outcome?.winner);
      if (!Number.isSafeInteger(winner)) { skipped += 1; continue; }
      const outcomeKey = `outcome:${outcome.sourceKey || `${outcome.date || ''}|${fold(outcome.city)}|${Number(outcome.raceNo)}|${winner}`}`;
      if (processedSet.has(outcomeKey)) { skipped += 1; continue; }
      const key = `${outcome.date || ''}|${fold(outcome.city)}|${Number(outcome.raceNo)}|${outcome.predictionRunId || ''}`;
      const prediction = predictionIndex.get(key)
        || predictionIndex.get(`${outcome.date || ''}|${fold(outcome.city)}|${Number(outcome.raceNo)}|`)
        || null;
      if (!prediction || !Array.isArray(prediction.horses) || prediction.horses.length < 2) { skipped += 1; continue; }
      const ranked = rankByScore(prediction.horses);
      const winnerRank = ranked.findIndex((horse) => Number(horse?.number) === winner) + 1;
      if (!winnerRank) { skipped += 1; continue; }
      const context = contextOf({ city: prediction.city || outcome.city, surface: prediction.surface, raceType: prediction.type, countryCode: prediction.countryCode, foreign: prediction.foreign || outcome.foreign });
      const scope = scopeOf({ city: prediction.city || outcome.city, countryCode: prediction.countryCode, foreign: prediction.foreign || outcome.foreign });
      const raceKey = raceKeyOf(outcome.date, outcome.city, outcome.raceNo);
      const counted = processedSet.has(raceKey);
      if (!counted) updateOrchestrator(state, context, { hit: winnerRank === 1, top3: winnerRank <= 3 }, now, scope);
      // Orkestratör sapması: kazanan ilk-3 dışında ama bir robot sinyali onu işaret etti.
      const observations = buildFeatureObservations(prediction, winner);
      for (const observation of observations) {
        // Karar defteri olan koşuda robotun kendi kararı ölçülür; özellik vekili kullanılmaz.
        for (const botId of ledgerRaces.has(raceKey) ? [] : FEATURE_BOTS[observation.key] || []) {
          updateRobot(state, botId, context, { hit: observation.hit, top3: observation.top3 }, now, scope);
          robotUpdates += 1;
        }
        if (winnerRank > 3 && observation.rank > 0 && observation.rank <= 2) drift.excludedWinners += 1;
      }
      const gap = ranked.length > 1 ? (num(ranked[0].score) ?? 0) - (num(ranked[1].score) ?? 0) : 0;
      if (winnerRank > 1 && gap >= 12) drift.wrongSingles += 1;
      if (!counted) updateRiskThreshold(state, prediction, winnerRank > 1, now, scope);
      if (winnerRank > 1) missed.push(rootCauseOfLoss({ prediction, winnerNumber: winner, winnerRank, context }));
      processedSet.add(outcomeKey);
      processedSet.add(raceKey);
      processed += 1;
    }
    state.processed = [...processedSet].slice(-5000);
    state.samples = state.samples || { races: 0, outcomes: 0, bots: 0 };
    state.samples.races = Math.max(num(state.samples.races) ?? 0, predictions.length);
    state.samples.outcomes = Math.max(num(state.samples.outcomes) ?? 0, outcomes.length);
    state.samples.bots = Object.keys(state.robotScorecards).length;
    for (const scopeKey of ['domestic', 'foreign']) {
      const pool = ensurePool(state, scopeKey);
      pool.samples.races = Math.max(num(pool.samples.races) ?? 0, predictions.filter((prediction) => scopeOf({ city: prediction.city, countryCode: prediction.countryCode, foreign: prediction.foreign }) === scopeKey).length);
      pool.samples.outcomes = Math.max(num(pool.samples.outcomes) ?? 0, outcomes.filter((outcome) => scopeOf({ city: outcome.city, countryCode: outcome.countryCode, foreign: outcome.foreign }) === scopeKey).length);
      pool.samples.bots = Object.keys(pool.robotScorecards).length;
    }
    state.updatedAt = now;
    return {
      ok: processed > 0,
      state,
      report: {
        processed,
        skipped,
        robotUpdates,
        orchestrator: orchestratorReport(state),
        drift,
        riskThresholds: Object.keys(state.riskThresholds).length,
        rootCauses: summarizeRootCauses(missed)
      }
    };
  }

  function summarizeRootCauses(missed) {
    const counts = {};
    for (const entry of missed) {
      for (const reason of entry.reasons) counts[reason] = (counts[reason] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([reason, count]) => ({ reason, count }));
  }

  // Karar defteri + sonuçlar: her robotun kazananı işaretleyip işaretlemediği.
  function learnFromTelemetry(options = {}) {
    const storageLib = options.storage || storage;
    const state = storageLib ? storageLib.normalizeLearningState(options.previousState) : (options.previousState || {});
    const now = typeof options.now === 'string' ? options.now : new Date(num(options.now) || Date.now()).toISOString();
    const ledger = options.ledger || {};
    const outcomes = Array.isArray(options.outcomes) ? options.outcomes : [];
    const outcomeIndex = new Map();
    for (const outcome of outcomes) {
      const winner = Number(outcome?.winner);
      if (!Number.isSafeInteger(winner)) continue;
      outcomeIndex.set(`${outcome.date || ''}|${fold(outcome.city)}|${Number(outcome.raceNo)}`, winner);
    }
    let processed = 0;
    let robotUpdates = 0;
    const drift = { excludedWinners: 0, wrongSingles: 0 };
    const missed = [];
    const processedSet = new Set(Array.isArray(state.processed) ? state.processed : []);
    for (const entry of Array.isArray(ledger.entries) ? ledger.entries : []) {
      const winner = outcomeIndex.get(`${entry.date || ''}|${fold(entry.city)}|${Number(entry.raceNo)}`);
      if (!Number.isSafeInteger(winner)) continue;
      const entryKey = `ledger:${entry.date || ''}|${fold(entry.city)}|${Number(entry.raceNo)}|${winner}`;
      if (processedSet.has(entryKey)) continue;
      const context = contextOf({ city: entry.city, surface: entry.surface, raceType: entry.raceType, foreign: entry.foreign, countryCode: entry.countryCode });
      const scope = scopeOf({ city: entry.city, foreign: entry.foreign, countryCode: entry.countryCode });
      const horses = Array.isArray(entry.horses) ? entry.horses : [];
      const ranked = horses.slice().sort((a, b) => (num(b.score) ?? -Infinity) - (num(a.score) ?? -Infinity));
      const winnerRank = ranked.findIndex((horse) => Number(horse.number) === winner) + 1;
      if (!winnerRank) continue;
      const coupon = (Array.isArray(ledger.coupons) ? ledger.coupons : []).find((record) => String(record.date || '') === String(entry.date || '') && String(record.city || '') === String(entry.city || '') && record.picks?.some((pick) => Number(pick.raceNo) === Number(entry.raceNo)));
      const picked = coupon?.picks?.find((pick) => Number(pick.raceNo) === Number(entry.raceNo)) || null;
      for (const [botId, signal] of Object.entries(entry.bots || {})) {
        const observation = signalObservation(signal, horses, winner);
        if (!observation) continue;
        updateRobot(state, botId, context, observation, now, scope);
        robotUpdates += 1;
        if (observation.hit && picked && !picked.horses?.includes(winner)) drift.excludedWinners += 1;
      }
      if (picked && picked.count === 1 && !picked.horses?.includes(winner)) drift.wrongSingles += 1;
      const raceKey = raceKeyOf(entry.date, entry.city, entry.raceNo);
      if (!processedSet.has(raceKey)) {
        updateOrchestrator(state, context, { hit: winnerRank === 1, top3: winnerRank <= 3 }, now, scope);
        updateRiskThreshold(state, { type: entry.raceType, surface: entry.surface, city: entry.city }, winnerRank > 1, now, scope);
        processedSet.add(raceKey);
      }
      if (winnerRank > 1) {
        missed.push({ context, winnerRank, reasons: winnerRank >= 4 ? ['model sıralaması geride'] : ['tek/banko yanlış ata'] });
      }
      processedSet.add(entryKey);
      processed += 1;
    }
    state.processed = [...processedSet].slice(-5000);
    state.samples = state.samples || { races: 0, outcomes: 0, bots: 0 };
    state.samples.races = Math.max(num(state.samples.races) ?? 0, Array.isArray(ledger.entries) ? ledger.entries.length : 0);
    state.samples.outcomes = Math.max(num(state.samples.outcomes) ?? 0, processed);
    state.samples.bots = Object.keys(state.robotScorecards || {}).length;
    for (const scopeKey of ['domestic', 'foreign']) {
      const pool = ensurePool(state, scopeKey);
      pool.samples.races = Math.max(num(pool.samples.races) ?? 0, Array.isArray(ledger.entries) ? ledger.entries.filter((entry) => scopeOf({ city: entry.city, foreign: entry.foreign, countryCode: entry.countryCode }) === scopeKey).length : 0);
      pool.samples.outcomes = Math.max(num(pool.samples.outcomes) ?? 0, Array.isArray(ledger.entries) ? ledger.entries.filter((entry) => scopeOf({ city: entry.city, foreign: entry.foreign, countryCode: entry.countryCode }) === scopeKey).length : 0);
      pool.samples.bots = Object.keys(pool.robotScorecards || {}).length;
    }
    state.updatedAt = now;
    return {
      ok: processed > 0,
      state,
      report: { processed, robotUpdates, drift, rootCauses: summarizeRootCauses(missed), orchestrator: orchestratorReport(state) }
    };
  }

  // ------------------------------------------------------------- calibration
  function confidenceFor(state, botId, context) {
    const scope = String(context || '').endsWith('|yabanci') ? 'foreign' : 'domestic';
    const source = state?.pools?.[scope] || state;
    const card = source?.robotScorecards?.[botId];
    if (!card) return 1;
    const bucket = card.contexts?.[context] || card.overall;
    if (!bucket || bucket.samples < MIN_SAMPLES) return 1;
    return clampFactor(bucket.factor);
  }

  function compensationFor(prediction = {}, horses = []) {
    const list = Array.isArray(horses) ? horses : [];
    const foreign = scopeOf({ countryCode: prediction.countryCode, foreign: prediction.foreign, country: prediction.country }) === 'foreign';
    const coverage = {};
    for (const key of ['rating', 'workoutFit', 'market', 'form', 'jockeyFit', 'restFit', 'drawFit']) {
      const present = list.filter((horse) => {
        const value = horse?.features?.[key];
        return value !== null && value !== undefined && Number.isFinite(Number(value));
      }).length;
      coverage[key] = list.length ? round(present / list.length, 3) : 0;
    }
    const missing = ['rating', 'workoutFit'].filter((key) => coverage[key] < 0.5);
    return {
      foreign,
      missing,
      coverage,
      note: foreign && missing.length
        ? `Yabancı kartta ${missing.map((key) => key === 'rating' ? 'HP' : 'İdman/Galop').join(' ve ')} eksik; ağırlık AGF/Ganyan, Son 6, Jokey/Antrenör, KGS ve Kulvar/St gerçek verilerine devredildi.`
        : foreign ? 'Yabancı kartta HP/İdman kapsamı yeterli; ek kompanzasyon yok.' : 'Yerli kart; yabancı kompanzasyonu uygulanmaz.'
    };
  }

  function compensateWeights(baseWeights, compensation) {
    const output = { ...(baseWeights || {}) };
    if (!compensation?.foreign || !Array.isArray(compensation.missing) || !compensation.missing.length) return output;
    let released = 0;
    for (const key of compensation.missing) {
      released += Math.max(0, num(output[key]) ?? 0);
      output[key] = 0;
    }
    if (released <= 0) return output;
    const shares = [['market', 0.5], ['form', 0.2], ['jockeyFit', 0.15], ['restFit', 0.1], ['drawFit', 0.05]];
    for (const [key, share] of shares) output[key] = round((num(output[key]) ?? 0) + released * share, 8);
    return output;
  }

  function featureFactors(state, context) {
    const factors = {};
    for (const key of FEATURE_KEYS) {
      const bots = FEATURE_BOTS[key] || [];
      const values = bots.map((botId) => confidenceFor(state, botId, context)).filter((value) => Number.isFinite(value));
      factors[key] = values.length ? round(values.reduce((sum, value) => sum + value, 0) / values.length, 3) : 1;
    }
    return factors;
  }

  function applyFactorsToWeights(baseWeights, factors) {
    const output = {};
    for (const [key, value] of Object.entries(baseWeights || {})) {
      const factor = num(factors?.[key]) ?? 1;
      output[key] = round(Math.max(0, (num(value) ?? 0) * factor), 8);
    }
    return output;
  }

  function orchestratorReport(state, scope = null) {
    const source = scope ? (state?.pools?.[scope] || emptyPool()) : state;
    const overall = normalizeBucket(source?.orchestrator?.overall);
    return {
      samples: overall.samples,
      hits: overall.hits,
      top3: overall.top3,
      top1Rate: rate(overall),
      top3Rate: rate(overall, 'top3'),
      factor: clampFactor(overall.factor),
      contexts: Object.entries(source?.orchestrator?.contexts || {}).map(([key, bucket]) => ({
        key,
        label: contextLabel(key),
        samples: bucket.samples,
        top1Rate: rate(bucket),
        top3Rate: rate(bucket, 'top3'),
        factor: clampFactor(bucket.factor)
      })).sort((a, b) => b.samples - a.samples)
    };
  }

  function scorecardTable(state, scope = null) {
    const source = scope ? (state?.pools?.[scope] || emptyPool()) : state;
    const rows = [];
    for (const [botId, card] of Object.entries(source?.robotScorecards || {})) {
      const overall = normalizeBucket(card.overall);
      const contexts = Object.entries(card.contexts || {})
        .map(([key, bucket]) => ({ key, label: contextLabel(key), samples: bucket.samples, hitRate: rate(bucket), factor: clampFactor(bucket.factor) }))
        .filter((entry) => entry.samples >= MIN_SAMPLES)
        .sort((a, b) => (b.hitRate ?? 0) - (a.hitRate ?? 0) || b.samples - a.samples);
      rows.push({
        botId,
        label: BOT_LABELS[botId] || botId,
        feature: BOT_FEATURE_MAP[botId] || null,
        samples: overall.samples,
        hitRate: rate(overall),
        expectedRate: overall.samples && Number.isFinite(overall.expected) ? round(overall.expected / overall.samples, 4) : null,
        top3Rate: rate(overall, 'top3'),
        factor: clampFactor(overall.factor),
        bestContext: contexts[0] || null
      });
    }
    return rows.sort((a, b) => (b.hitRate ?? 0) - (a.hitRate ?? 0) || b.samples - a.samples);
  }

  function summarizeState(state) {
    const cards = scorecardTable(state);
    const poolSummary = (scope) => {
      const pool = state?.pools?.[scope] || emptyPool();
      const poolCards = scorecardTable(state, scope);
      return {
        samples: pool.samples,
        robots: poolCards.length,
        calibratedRobots: poolCards.filter((row) => row.samples >= MIN_SAMPLES).length,
        orchestrator: orchestratorReport(state, scope),
        riskThresholds: Object.keys(pool.riskThresholds || {}).length,
        topRobots: poolCards.filter((row) => row.samples >= MIN_SAMPLES).slice(0, 6)
      };
    };
    return {
      version: VERSION,
      updatedAt: state?.updatedAt || null,
      samples: state?.samples || { races: 0, outcomes: 0, bots: 0 },
      robots: cards.length,
      calibratedRobots: cards.filter((row) => row.samples >= MIN_SAMPLES).length,
      orchestrator: orchestratorReport(state),
      riskThresholds: Object.keys(state?.riskThresholds || {}).length,
      bulletins: Array.isArray(state?.bulletins) ? state.bulletins.length : 0,
      linkedBulletins: Array.isArray(state?.bulletins) ? state.bulletins.filter((row) => row.resultLinked).length : 0,
      pools: { domestic: poolSummary('domestic'), foreign: poolSummary('foreign') },
      topRobots: cards.filter((row) => row.samples >= MIN_SAMPLES).slice(0, 8)
    };
  }

  // Arşiv karnesi: her ölçüt tek başına sıralasaydı kazananı ne sıklıkta ilk 1 / ilk 3'e koyardı?
  // Girdi, `date < yarış tarihi` kuralıyla puanlanmış arşiv sonuçlarıdır; sonuç yalnız kıyas içindir.
  // Türetilir ve saklanmaz, ağırlık değiştirmez.
  function archiveScorecard(outcomes) {
    const rows = new Map();
    const add = (key, label, entries, winner) => {
      if (entries.length < 3) return;
      const ordered = entries.slice().sort((a, b) => b.value - a.value || a.number - b.number);
      const winnerEntry = ordered.find((entry) => entry.number === winner);
      if (!winnerEntry) return;
      const ahead = ordered.filter((entry) => entry.value > winnerEntry.value).length;
      const tied = ordered.filter((entry) => entry.value === winnerEntry.value).length;
      const within = (limit) => Math.max(0, Math.min(1, (limit - ahead) / tied));
      const row = rows.get(key) || { key, label, samples: 0, top1: 0, top3: 0, expected3: 0 };
      row.samples += 1;
      row.top1 += within(1);
      row.top3 += within(3);
      row.expected3 += Math.min(3, ordered.length) / ordered.length;
      rows.set(key, row);
    };
    let races = 0;
    for (const outcome of Array.isArray(outcomes) ? outcomes : []) {
      const winner = Number(outcome?.winner);
      const horses = Array.isArray(outcome?.horses) ? outcome.horses : [];
      if (!Number.isSafeInteger(winner) || horses.length < 3) continue;
      races += 1;
      const valuesOf = (read) => horses.map((horse) => ({ number: Number(horse.number), raw: read(horse) }))
        .filter((entry) => entry.raw !== null && entry.raw !== undefined && Number.isFinite(Number(entry.raw)))
        .map((entry) => ({ number: entry.number, value: Number(entry.raw) }));
      add('final', 'Baş Orkestratör (son puan)', valuesOf((horse) => horse.score), winner);
      for (const key of FEATURE_KEYS) add(key, key, valuesOf((horse) => horse.features?.[key]), winner);
    }
    return {
      races,
      rows: [...rows.values()].filter((row) => row.samples >= 30).map((row) => ({
        key: row.key,
        label: row.label,
        samples: row.samples,
        top1Rate: round(row.top1 / row.samples, 4),
        top3Rate: round(row.top3 / row.samples, 4),
        chanceTop3: round(row.expected3 / row.samples, 4),
        lift: round(row.top3 / row.expected3, 2)
      })).sort((a, b) => b.top3Rate - a.top3Rate)
    };
  }

  // ----------------------------------------------------------- walk-forward
  function pairOutcomes(predictions, outcomes) {
    const index = new Map();
    for (const prediction of predictions) {
      index.set(`${prediction.date || ''}|${fold(prediction.city)}|${Number(prediction.no)}|${prediction.runId || ''}`, prediction);
      index.set(`${prediction.date || ''}|${fold(prediction.city)}|${Number(prediction.no)}|`, prediction);
    }
    const pairs = [];
    for (const outcome of outcomes) {
      const winner = Number(outcome?.winner);
      if (!Number.isSafeInteger(winner)) continue;
      const prediction = index.get(`${outcome.date || ''}|${fold(outcome.city)}|${Number(outcome.raceNo)}|${outcome.predictionRunId || ''}`)
        || index.get(`${outcome.date || ''}|${fold(outcome.city)}|${Number(outcome.raceNo)}|`);
      if (!prediction || !Array.isArray(prediction.horses) || prediction.horses.length < 2) continue;
      pairs.push({ prediction, outcome, winner, date: String(outcome.date || prediction.date || '') });
    }
    return pairs.sort((a, b) => a.date.localeCompare(b.date) || Number(a.outcome.raceNo) - Number(b.outcome.raceNo));
  }

  function evaluatePair(pair, weights, marketWeight) {
    const horses = pair.prediction.horses;
    const compensation = compensationFor(pair.prediction, horses);
    const effectiveWeights = weights ? compensateWeights(weights, compensation) : null;
    const scored = horses.map((horse) => {
      const base = num(horse.score) ?? 0;
      const model = effectiveWeights ? defaultScore(horse.features, effectiveWeights) : base;
      const market = num(horse.marketScore);
      const learned = market === null ? model : model * (1 - marketWeight) + market * marketWeight;
      return { horse, base, learned };
    });
    const raw = scored.slice().sort((a, b) => b.base - a.base || Number(a.horse.number) - Number(b.horse.number));
    const learned = scored.slice().sort((a, b) => b.learned - a.learned || Number(a.horse.number) - Number(b.horse.number));
    const rankOf = (list) => list.findIndex((entry) => Number(entry.horse.number) === pair.winner) + 1;
    return { rawRank: rankOf(raw), learnedRank: rankOf(learned) };
  }

  function metrics(ranks) {
    const n = ranks.length;
    if (!n) return { races: 0, top1: null, top2: null, top3: null };
    const hits = (limit) => ranks.filter((rank) => rank > 0 && rank <= limit).length;
    return {
      races: n,
      top1: round(hits(1) / n, 4),
      top2: round(hits(2) / n, 4),
      top3: round(hits(3) / n, 4)
    };
  }

  function walkForward(options = {}) {
    const predictions = Array.isArray(options.predictions) ? options.predictions : [];
    const outcomes = Array.isArray(options.outcomes) ? options.outcomes : [];
    const allPairs = pairOutcomes(predictions, outcomes);
    const pairs = options.scope
      ? allPairs.filter((pair) => scopeOf({ city: pair.prediction.city, countryCode: pair.prediction.countryCode, foreign: pair.prediction.foreign }) === options.scope)
      : allPairs;
    const minTrain = Math.max(MIN_SAMPLES, Math.round(num(options.minTrain) ?? 3));
    if (pairs.length < minTrain + 1) {
      return { ok: false, reason: 'yetersiz_orneklem', pairs: pairs.length, minTrain };
    }
    const splitRatio = clamp(num(options.splitRatio) ?? 0.7, 0.5, 0.9);
    const splitAt = Math.max(minTrain, Math.min(pairs.length - 1, Math.round(pairs.length * splitRatio)));
    const train = pairs.slice(0, splitAt);
    const test = pairs.slice(splitAt);
    const baseWeights = baseWeightsOf(options);
    const learned = learnFromArchive({
      predictions: train.map((pair) => pair.prediction),
      outcomes: train.map((pair) => pair.outcome),
      previousState: options.previousState,
      now: options.now,
      storage: options.storage
    });
    const rawRanks = [];
    const learnedRanks = [];
    let marketWeighted = 0;
    for (const pair of test) {
      const context = contextOf({ city: pair.prediction.city, surface: pair.prediction.surface, raceType: pair.prediction.type, countryCode: pair.prediction.countryCode });
      const factors = featureFactors(learned.state, context);
      const weights = baseWeights ? applyFactorsToWeights(baseWeights, factors) : null;
      const orchestrator = normalizeBucket(learned.state?.orchestrator?.contexts?.[context] || learned.state?.orchestrator?.overall);
      const marketWeight = orchestrator.samples >= MIN_SAMPLES ? clamp(1 - clampFactor(orchestrator.factor), 0, 0.3) : 0;
      if (marketWeight > 0) marketWeighted += 1;
      const evaluated = evaluatePair(pair, weights, marketWeight);
      rawRanks.push(evaluated.rawRank);
      learnedRanks.push(evaluated.learnedRank);
    }
    const raw = metrics(rawRanks);
    const learnedMetrics = metrics(learnedRanks);
    const improvement = {
      top1: raw.top1 === null ? null : round(learnedMetrics.top1 - raw.top1, 4),
      top2: raw.top2 === null ? null : round(learnedMetrics.top2 - raw.top2, 4),
      top3: raw.top3 === null ? null : round(learnedMetrics.top3 - raw.top3, 4)
    };
    return {
      ok: true,
      pairs: pairs.length,
      trainRaces: train.length,
      testRaces: test.length,
      splitRatio,
      raw,
      learned: learnedMetrics,
      improvement,
      marketWeightedRaces: marketWeighted,
      learnedState: learned.state,
      report: learned.report,
      robots: scorecardTable(learned.state)
    };
  }

  return {
    VERSION,
    EWMA_ALPHA,
    MIN_SAMPLES,
    MAX_STEP,
    FACTOR_MIN,
    FACTOR_MAX,
    FEATURE_KEYS,
    BOT_FEATURE_MAP,
    FEATURE_BOTS,
    scopeOf,
    raceKeyOf,
    contextOf,
    contextLabel,
    clampFactor,
    stepFactor,
    defaultScore,
    updateBucket,
    buildFeatureObservations,
    rootCauseOfLoss,
    learnFromArchive,
    learnFromTelemetry,
    confidenceFor,
    featureFactors,
    applyFactorsToWeights,
    compensationFor,
    compensateWeights,
    orchestratorReport,
    scorecardTable,
    archiveScorecard,
    summarizeState,
    pairOutcomes,
    walkForward,
    rate
  };
});
