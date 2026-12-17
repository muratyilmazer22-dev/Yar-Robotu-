// v301 — Çapraz mesafe / eksik derece tahmini.
//
// Sorun: bültende `En İyi D.` boş olan at "derecesiz" görünür. v300 puanlaması eksik özelliği
// sıfır SAYMAZ (ağırlık dışı bırakıp yeniden normalize eder), ama atın hızı hakkında hiçbir
// sinyal kullanılmaz. Bu modül iki kademeli bir tahmin üretir:
//   1) Arşivde farklı mesafe/pistte derece varsa saniye/km hızına çevrilip hedef mesafeye uyarlanır.
//   2) Arşiv kaydı yoksa HP ve s20'den (saha medyanına göre) tahmini hız tabanı üretilir.
// Tahmin yalnızca `features.timeFit` BOŞ olan atlarda ve sınırlı puanla (Maiden/Şartlı 1'de 6,
// diğerlerinde 4) uygulanır; veri dolu atlarda hiçbir şey değişmez. İzole, deterministik, ağsız.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../scoring'));
  } else {
    root.RaceDistanceEstimate = factory(root.RaceScoring);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (scoring) {
  const VERSION = 'v302.0';
  const DEFAULT_PACE = 60; // saniye/km; yalnız hiçbir referans yoksa kullanılan nötr taban.
  const BONUS_CAP = Object.freeze({ primary: 6, secondary: 4 });

  function num(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }
  function round1(value) {
    return Math.round(value * 10) / 10;
  }
  function round2(value) {
    return Math.round(value * 100) / 100;
  }
  function clamp(value, lo, hi) {
    return Math.max(lo, Math.min(hi, value));
  }
  function normalizeName(value) {
    return String(value || '')
      .toLocaleLowerCase('tr-TR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ı/g, 'i')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }
  function normalizeSurface(value) {
    const text = String(value || '').toLocaleLowerCase('tr-TR');
    if (/kum|dirt|sand/.test(text)) return 'kum';
    if (/çim|cim|turf|grass/.test(text)) return 'cim';
    if (/sentetik|tapeta|poly/.test(text)) return 'sentetik';
    return text.trim();
  }
  function daysBetween(from, to) {
    if (!from || !to) return null;
    const start = Date.parse(`${String(from).slice(0, 10)}T00:00:00Z`);
    const end = Date.parse(`${String(to).slice(0, 10)}T00:00:00Z`);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
    return Math.round((end - start) / 86400000);
  }
  function parseTimeToSeconds(value) {
    const raw = String(value ?? '').trim().replace(/\s+/g, '').replace(/,/g, '.');
    const three = raw.match(/^(\d{1,2})[.:](\d{1,2})[.:](\d{1,2})$/);
    if (three) {
      const total = Number(three[1]) * 60 + Number(three[2]) + Number(three[3]) / 100;
      return total > 0 ? total : null;
    }
    const two = raw.match(/^(\d{1,3})[.:](\d{1,2})$/);
    if (two) {
      const first = Number(two[1]);
      const second = Number(two[2]);
      const total = first <= 5 && second < 60 ? first * 60 + second : first + second / 100;
      return total > 0 ? total : null;
    }
    return null;
  }
  function weightedPercentile(entries, percentile) {
    if (!entries.length) return null;
    const sorted = [...entries].sort((a, b) => a.value - b.value);
    const total = sorted.reduce((sum, entry) => sum + entry.weight, 0);
    if (!total) return sorted[Math.floor((sorted.length - 1) * percentile)]?.value ?? null;
    const target = total * percentile;
    let running = 0;
    for (const entry of sorted) {
      running += entry.weight;
      if (running >= target) return entry.value;
    }
    return sorted.at(-1).value;
  }

  // Arşiv startlarından hedef mesafeye hız projeksiyonu (saniye/km).
  function crossDistanceEstimate(starts, target = {}) {
    const list = Array.isArray(starts) ? starts : [];
    const targetDistance = num(target.distance);
    const targetSurface = normalizeSurface(target.surface);
    const entries = [];
    for (const start of list) {
      const distance = num(start?.distance);
      let pace = num(start?.timePace);
      if (!(pace > 0)) {
        const seconds = num(start?.timeSeconds) ?? parseTimeToSeconds(start?.finishTime);
        if (seconds > 0 && distance > 0) pace = seconds * 1000 / distance;
      }
      if (!(pace > 0) || pace < 35 || pace > 110) continue;
      const age = daysBetween(start?.date, target.date);
      if (age !== null && age < 0) continue;
      const distanceWeight = distance && targetDistance ? 1 / (1 + Math.abs(distance - targetDistance) / 800) : 0.8;
      const recencyWeight = age === null ? 0.7 : Math.max(0.3, 1 / (1 + age / 180));
      const startSurface = normalizeSurface(start?.surface);
      const surfaceWeight = targetSurface && startSurface ? (startSurface === targetSurface ? 1.1 : 0.95) : 1;
      entries.push({ value: pace, weight: distanceWeight * recencyWeight * surfaceWeight, distance });
    }
    if (!entries.length) return null;
    const pace = weightedPercentile(entries, 0.5);
    const confidence = clamp(entries.length / 3, 0.35, 1) * (entries.length >= 2 ? 1 : 0.6);
    return {
      pace: round2(pace),
      samples: entries.length,
      distances: [...new Set(entries.map((entry) => entry.distance))].sort((a, b) => b - a),
      confidence: round2(confidence),
      source: 'cross-distance'
    };
  }

  function fieldStats(values) {
    const clean = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
    if (!clean.length) return { median: null, spread: 0 };
    const middle = Math.floor(clean.length / 2);
    const median = clean.length % 2 ? clean[middle] : (clean[middle - 1] + clean[middle]) / 2;
    return { median, spread: clean[clean.length - 1] - clean[0] };
  }

  // HP ve s20'den tahmini hız tabanı: saha medyanına göre yüksek HP/s20 daha hızlı (düşük pace).
  function hpS20Estimate(horse, baselinePace, field = {}) {
    const hp = num(horse?.hp ?? horse?.handicapPoints);
    const s20 = num(horse?.s20);
    if (hp === null && s20 === null) return null;
    const baseline = num(baselinePace) > 0 ? num(baselinePace) : DEFAULT_PACE;
    let pace = baseline;
    let signals = 0;
    const hpStats = field.hp || { median: null, spread: 0 };
    if (hp !== null && hpStats.median !== null) {
      const spread = hpStats.spread > 0 ? hpStats.spread : Math.max(1, Math.abs(hpStats.median) * 0.1);
      pace *= 1 - clamp((hp - hpStats.median) / spread, -2, 2) * 0.025;
      signals += 1;
    }
    const s20Stats = field.s20 || { median: null, spread: 0 };
    if (s20 !== null && s20Stats.median !== null) {
      const spread = s20Stats.spread > 0 ? s20Stats.spread : Math.max(1, Math.abs(s20Stats.median) * 0.1);
      pace *= 1 - clamp((s20 - s20Stats.median) / spread, -2, 2) * 0.012;
      signals += 1;
    }
    if (!signals) return null;
    return {
      pace: round2(clamp(pace, 40, 90)),
      samples: signals,
      confidence: signals >= 2 ? 0.5 : 0.35,
      source: 'hp-s20'
    };
  }

  function raceTypeText(race) {
    return [
      race?.raceTypeCategory,
      race?.raceType?.label,
      race?.raceType?.key,
      typeof race?.raceType === 'string' ? race.raceType : '',
      race?.title,
      race?.type
    ].filter((value) => typeof value === 'string').join(' ');
  }
  function isMaidenOrSartliOne(race) {
    return /maiden|bakire|şartlı\s*[-]?\s*1\b|sartli\s*[-]?\s*1\b/i.test(raceTypeText(race));
  }

  // At nesnelerine tahmini hız alanlarını yazar (mutasyon). Yabancı bültende no-op.
  function attachToRaces(races, options = {}) {
    const summary = { version: VERSION, races: 0, horses: 0, crossDistance: 0, hpS20: 0, foreign: Boolean(options.foreign) };
    if (options.foreign) return summary;
    const startsFor = typeof options.startsFor === 'function' ? options.startsFor : () => [];
    for (const race of Array.isArray(races) ? races : []) {
      const horses = Array.isArray(race?.horses) ? race.horses : [];
      if (!horses.length) continue;
      const target = { distance: race.distance, surface: race.surface, date: options.raceDate || race.date };
      const hpStats = fieldStats(horses.map((horse) => num(horse?.hp ?? horse?.handicapPoints)));
      const s20Stats = fieldStats(horses.map((horse) => num(horse?.s20)));
      const estimates = new Map();
      for (const horse of horses) {
        if (String(horse?.bestTime ?? '').trim()) continue;
        // Yapıştırılan idman zaten doğrudan hız sinyali; tahminle ikinci kez sayılmaz.
        if (horse?.workoutSource === 'paste') continue;
        const starts = startsFor(horse?.name, race) || [];
        const cross = crossDistanceEstimate(starts, target);
        if (cross) {
          estimates.set(horse, cross);
          summary.crossDistance += 1;
        }
      }
      const baseline = fieldStats([...estimates.values()].map((estimate) => estimate.pace)).median;
      for (const horse of horses) {
        if (estimates.has(horse)) continue;
        if (String(horse?.bestTime ?? '').trim()) continue;
        if (horse?.workoutSource === 'paste') continue;
        const fallback = hpS20Estimate(horse, baseline, { hp: hpStats, s20: s20Stats });
        if (!fallback) continue;
        estimates.set(horse, fallback);
        summary.hpS20 += 1;
      }
      if (!estimates.size) continue;
      const stats = fieldStats([...estimates.values()].map((estimate) => estimate.pace));
      const comparable = estimates.size >= 2 && stats.spread > 0;
      for (const [horse, estimate] of estimates) {
        // Düşük pace daha hızlıdır: fit = 50 + (medyan − pace)/yayılım × 50.
        const fit = comparable ? clamp(50 + ((stats.median - estimate.pace) / stats.spread) * 50, 0, 100) : 50;
        horse.estimatedTimePace = estimate.pace;
        horse.estimatedPaceSource = estimate.source;
        horse.estimatedPaceConfidence = estimate.confidence;
        horse.estimatedPaceSamples = estimate.samples;
        horse.estimatedTimeFit = round1(fit);
        horse.estimatedTimeComparable = comparable;
        summary.horses += 1;
      }
      summary.races += 1;
    }
    return summary;
  }

  function horseKey(horse) {
    const number = Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
    const name = normalizeName(horse?.name || '');
    return Number.isSafeInteger(number) && number > 0 ? `no:${number}|${name}` : `name:${name}`;
  }

  function estimateBonus(horse, race) {
    const fit = num(horse?.estimatedTimeFit);
    if (fit === null || horse?.estimatedTimeComparable === false) {
      return { points: 0, fit: null, source: '', confidence: 0 };
    }
    const cap = isMaidenOrSartliOne(race) ? BONUS_CAP.primary : BONUS_CAP.secondary;
    const confidence = num(horse?.estimatedPaceConfidence) ?? 0.35;
    const points = round1(clamp((fit - 50) / 50, -1, 1) * cap * clamp(confidence, 0.2, 1));
    return { points, fit, source: horse?.estimatedPaceSource || '', confidence };
  }

  // Puan katmanı: yalnız `features.timeFit` BOŞ ve En İyi Derece'si BOŞ atlara sınırlı delta.
  function protectRanking(race, ranked, options = {}) {
    const list = Array.isArray(ranked) ? ranked : [];
    if (options.enabled === false || !list.length) return ranked;
    const rawHorses = Array.isArray(race?.horses) ? race.horses : [];
    const byKey = new Map();
    for (const horse of rawHorses) {
      if (num(horse?.estimatedTimeFit) === null) continue;
      byKey.set(horseKey(horse), horse);
      const name = normalizeName(horse?.name || '');
      if (name) byKey.set(`name:${name}`, horse);
    }
    if (!byKey.size) return ranked;
    const weights = options.weights && typeof options.weights === 'object' ? options.weights : scoring.BASE_WEIGHTS;

    let changed = false;
    const adjusted = list.map((horse) => {
      if (horse?.scratched === true) return horse;
      // Arşiv/ölçülmüş derece varsa tahmin kullanılmaz.
      if (num(horse?.features?.timeFit) !== null) return horse;
      if (String(horse?.bestTime ?? '').trim()) return horse;
      const raw = byKey.get(horseKey(horse)) || byKey.get(`name:${normalizeName(horse?.name || '')}`);
      if (!raw) return horse;
      const bonus = estimateBonus(raw, race);
      if (!bonus.points) return horse;
      changed = true;
      const base = num(horse?.score) ?? 50;
      const score = round1(clamp(base + bonus.points, 0, 100));
      return {
        ...horse,
        score,
        adjustedScore: score,
        v301: {
          ...(horse.v301 || {}),
          estimatedTime: { delta: bonus.points, fit: bonus.fit, source: bonus.source, confidence: bonus.confidence }
        }
      };
    });
    if (!changed) return list;

    const activeAdjusted = adjusted.filter((horse) => horse?.scratched !== true);
    const scratchedHorses = adjusted.filter((horse) => horse?.scratched === true);
    const probabilities = scoring.theoreticalWinProbabilities(activeAdjusted, weights);
    const withShares = activeAdjusted.map((horse, index) => ({ ...horse, modelShare: probabilities[index] }));
    withShares.sort((a, b) => (num(b.score) ?? 0) - (num(a.score) ?? 0)
      || String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR')
      || (num(a.number) ?? Number.MAX_SAFE_INTEGER) - (num(b.number) ?? Number.MAX_SAFE_INTEGER));
    const result = scratchedHorses.length ? [...withShares, ...scratchedHorses] : withShares;
    result.estimateBoost = { version: VERSION, adjusted: activeAdjusted.filter((horse) => horse.v301?.estimatedTime).length };
    return result;
  }

  function signalBadge(horse) {
    const estimate = horse?.v301?.estimatedTime;
    if (!estimate || !estimate.delta) return null;
    return {
      label: `Tahmini derece ${Number(estimate.fit).toFixed(0)} · ${estimate.delta > 0 ? '+' : ''}${estimate.delta.toFixed(1)} puan`,
      tone: estimate.delta > 0 ? 'good' : 'warn',
      title: estimate.source === 'cross-distance'
        ? 'En İyi Derece boş; arşivdeki farklı mesafe/pist dereceleri saniye/km hızına çevrilip hedef mesafeye uyarlandı.'
        : 'En İyi Derece boş; HP ve s20 değerlerinden tahmini hız tabanı üretildi.'
    };
  }

  return {
    VERSION,
    DEFAULT_PACE,
    BONUS_CAP,
    parseTimeToSeconds,
    crossDistanceEstimate,
    hpS20Estimate,
    isMaidenOrSartliOne,
    attachToRaces,
    estimateBonus,
    protectRanking,
    signalBadge,
    normalizeName,
    normalizeSurface
  };
});
