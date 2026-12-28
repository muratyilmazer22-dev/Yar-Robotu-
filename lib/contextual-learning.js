// v334.0 — KENDİ KENDİNE ÖĞRENEN BAĞLAM HAFIZASI (contextual-learning)
//
// Bağlamsal muhakeme katmanının hangi sinyalinin kazandırıp kaybettirdiğini yarış
// sonuçlarından sayar ve sınırlı bir çarpan üretir. Çarpan YALNIZ bağlamsal katmanın
// "ek kapsama adayı / banko önerisi" sıralamasını etkiler; çekirdek puanlama ağırlıkları,
// kupon matematiği, kolon dağıtımı ve bütçe kuralları DEĞİŞMEZ.
//
// Sınırlar: en az 12 örneklem, Laplacian düzeltme, çarpan [0.5, 1.5]. Saat/DOM/ağ/
// rastgelelik yoktur; tarih çağıran taraftan ISO metni olarak verilir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceContextualLearning = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const CONTEXTUAL_LEARNING_VERSION = 'contextual-learning-1.0.0';
  const MIN_SAMPLES = 12;
  const MIN_MULTIPLIER = 0.5;
  const MAX_MULTIPLIER = 1.5;
  const NEUTRAL_RATE = 0.5;

  const SIGNALS = Object.freeze([
    { id: 'agf_inflated', label: 'Şişkin AGF (Ganyan uzun)', direction: 'avoid' },
    { id: 'market_underpriced', label: 'Gizli piyasa (kısa Ganyan)', direction: 'include' },
    { id: 'banko_lock', label: 'Agresif banko', direction: 'include' },
    { id: 'kgs_extreme', label: 'KGS / uzun ara riski', direction: 'avoid' },
    { id: 'ekuri_efficiency', label: 'Eküri verimliliği', direction: 'include' },
    { id: 'class_drop', label: 'Sınıf düşüşü (üst sınıfta tutunmuş)', direction: 'include' },
    { id: 'class_rise', label: 'Sınıf çıkışı', direction: 'avoid' },
    { id: 'pool_depth', label: 'Havuz derinliği (ilk-2 AGF)', direction: 'include' }
  ]);

  function num(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function emptyBucket() {
    return { samples: 0, hits: 0, domestic: { samples: 0, hits: 0 }, foreign: { samples: 0, hits: 0 }, updatedAt: null };
  }

  function emptyMemory(nowIso = null) {
    const signals = {};
    for (const signal of SIGNALS) signals[signal.id] = emptyBucket();
    return { version: 1, signals, updatedAt: typeof nowIso === 'string' ? nowIso : null };
  }

  function normalizeBucket(raw) {
    const bucket = emptyBucket();
    if (!raw || typeof raw !== 'object') return bucket;
    bucket.samples = Math.max(0, Math.round(num(raw.samples) || 0));
    bucket.hits = Math.min(bucket.samples, Math.max(0, Math.round(num(raw.hits) || 0)));
    for (const scope of ['domestic', 'foreign']) {
      const part = raw[scope];
      bucket[scope].samples = Math.max(0, Math.round(num(part && part.samples) || 0));
      bucket[scope].hits = Math.min(bucket[scope].samples, Math.max(0, Math.round(num(part && part.hits) || 0)));
    }
    bucket.updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : null;
    return bucket;
  }

  function normalizeMemory(raw) {
    const memory = emptyMemory();
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    for (const signal of SIGNALS) memory.signals[signal.id] = normalizeBucket(source.signals && source.signals[signal.id]);
    memory.updatedAt = typeof source.updatedAt === 'string' ? source.updatedAt : null;
    return memory;
  }

  // Sinyalin "haklı çıkıp çıkmadığı". Yön 'avoid' ise işaretlenen at KAYBETTİĞİNDE doğrudur.
  function signalCorrect(signal, winnerNumber) {
    const numbers = Array.isArray(signal.numbers) ? signal.numbers.map(Number) : [];
    if (!numbers.length) return null;
    const winner = num(winnerNumber);
    if (winner === null) return null;
    const includesWinner = numbers.includes(winner);
    const definition = SIGNALS.find((item) => item.id === signal.id);
    if (!definition) return null;
    return definition.direction === 'avoid' ? !includesWinner : includesWinner;
  }

  function evaluateOutcome(outcome) {
    const contextual = outcome && outcome.contextual && typeof outcome.contextual === 'object' ? outcome.contextual : null;
    if (!contextual || !Array.isArray(contextual.signals) || !contextual.signals.length) return [];
    const winner = num(outcome.winner);
    if (winner === null) return [];
    const results = [];
    for (const signal of contextual.signals) {
      const correct = signalCorrect(signal, winner);
      if (correct === null) continue;
      results.push({ id: String(signal.id || ''), correct });
    }
    return results;
  }

  function isForeignOutcome(outcome) {
    if (outcome?.foreign === true) return true;
    const code = String((outcome && (outcome.countryCode || outcome.country)) || '').toLocaleUpperCase('tr-TR');
    return Boolean(code) && !['TR', 'TÜRKİYE', 'TURKIYE', 'TURKEY'].includes(code);
  }

  function recordOutcome(memory, outcome, nowIso = null) {
    const next = normalizeMemory(memory);
    const results = evaluateOutcome(outcome);
    if (!results.length) return { memory: next, recorded: 0 };
    const scope = isForeignOutcome(outcome) ? 'foreign' : 'domestic';
    for (const result of results) {
      const bucket = next.signals[result.id];
      if (!bucket) continue;
      bucket.samples += 1;
      bucket[scope].samples += 1;
      if (result.correct) {
        bucket.hits += 1;
        bucket[scope].hits += 1;
      }
      bucket.updatedAt = typeof nowIso === 'string' ? nowIso : bucket.updatedAt;
    }
    next.updatedAt = typeof nowIso === 'string' ? nowIso : next.updatedAt;
    return { memory: next, recorded: results.length };
  }

  function recordOutcomes(memory, outcomes, nowIso = null) {
    let next = normalizeMemory(memory);
    let recorded = 0;
    for (const outcome of Array.isArray(outcomes) ? outcomes : []) {
      const step = recordOutcome(next, outcome, nowIso);
      next = step.memory;
      recorded += step.recorded;
    }
    return { memory: next, recorded };
  }

  function bucketCalibration(bucket, minSamples = MIN_SAMPLES) {
    const samples = Math.max(0, Math.round(num(bucket && bucket.samples) || 0));
    const hits = Math.min(samples, Math.max(0, Math.round(num(bucket && bucket.hits) || 0)));
    const ready = samples >= minSamples;
    const rate = (hits + 1) / (samples + 2);
    const multiplier = ready ? clamp(rate / NEUTRAL_RATE, MIN_MULTIPLIER, MAX_MULTIPLIER) : 1;
    return { samples, hits, ready, rate: Math.round(rate * 1000) / 1000, multiplier: Math.round(multiplier * 1000) / 1000 };
  }

  function calibrate(memory, options = {}) {
    const source = normalizeMemory(memory);
    const minSamples = Number.isFinite(Number(options.minSamples)) ? Math.max(1, Math.round(Number(options.minSamples))) : MIN_SAMPLES;
    const table = {};
    for (const signal of SIGNALS) table[signal.id] = bucketCalibration(source.signals[signal.id], minSamples);
    return table;
  }

  // Öğrenilen çarpanla aday sıralaması: güvenilir sinyal öne, sonra harman payı, sonra numara.
  function rankCandidates(memory, candidates, options = {}) {
    const table = calibrate(memory, options);
    const list = (Array.isArray(candidates) ? candidates : []).filter((candidate) => candidate && Number.isFinite(Number(candidate.number)));
    return [...list].sort((left, right) => {
      const leftMultiplier = table[left.signalId] ? table[left.signalId].multiplier : 1;
      const rightMultiplier = table[right.signalId] ? table[right.signalId].multiplier : 1;
      if (rightMultiplier !== leftMultiplier) return rightMultiplier - leftMultiplier;
      const leftBlend = num(left.blend) || 0;
      const rightBlend = num(right.blend) || 0;
      if (rightBlend !== leftBlend) return rightBlend - leftBlend;
      return Number(left.number) - Number(right.number);
    });
  }

  function summarize(memory) {
    const source = normalizeMemory(memory);
    const table = calibrate(source);
    const rows = SIGNALS.map((signal) => ({
      id: signal.id,
      label: signal.label,
      direction: signal.direction,
      ...table[signal.id]
    }));
    const totalSamples = rows.reduce((sum, row) => sum + row.samples, 0);
    const calibrated = rows.filter((row) => row.ready).length;
    return { rows, totalSamples, calibrated, ready: calibrated > 0, updatedAt: source.updatedAt };
  }

  return {
    CONTEXTUAL_LEARNING_VERSION,
    MIN_SAMPLES,
    MIN_MULTIPLIER,
    MAX_MULTIPLIER,
    SIGNALS,
    emptyMemory,
    normalizeMemory,
    evaluateOutcome,
    recordOutcome,
    recordOutcomes,
    calibrate,
    rankCandidates,
    summarize
  };
});
