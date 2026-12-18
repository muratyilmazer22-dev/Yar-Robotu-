// ============================================================================
// MODÜL 2 — ALT ANALİZ ROBOTLARI YEREL KALKANI (window.RaceAnalysisGuard)
// ----------------------------------------------------------------------------
// Puanlama çıktısını üst katmana göndermeden önce kendi içinde denetler:
//   1) Dinamik ağırlık: eksik (N/A) kriterlerin ağırlığını o koşudaki AKTİF kriterlere
//      orantılı dağıtır; toplam ağırlık her zaman %100'dür.
//   2) Eksik veri "0 puan" değildir: HP=0/boş, boş idman, ilk start tayda Son 6/Derece
//      yoksa alan "N/A" olarak işaretlenir.
//   3) Skor 0-100 dışındaysa (NaN, null, negatif, sonsuz) normalize edilir; modelShare
//      toplamı 1 değilse yeniden normalize edilir. Hatalı veri üst katmana gitmez.
//   4) Sınırlı form/KGS mantığı: maiden yıpranma cezası, taze tabela bonusu, KGS > 60
//      kademeli ceza, KGS >= 120 + AGF < %25 skor tavanı ve "Uzun Ara Riskli" etiketi,
//      handikap/şartlıda yükselen/düşen form.
// Saf modül: DOM, ağ, depolama ve Math.random YOKTUR.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../scoring'));
  } else {
    root.RaceAnalysisGuard = factory(root.RaceScoring);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (scoring) {
  const VERSION = 'analysis-guard-1.0.0';
  const NA = 'N/A';
  const SIGNAL_PASS = 'LOCAL_GUARD_PASS';
  const SIGNAL_FAIL = 'LOCAL_GUARD_FAIL';
  const MAX_SIDE_DELTA = 4;
  const KGS_CEILING = 55;
  const KGS_CEILING_AGF = 25;

  function finite(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function round1(value) {
    return Math.round(Number(value) * 10) / 10;
  }

  function fold(value) {
    return String(value ?? '')
      .replace(/İ/g, 'i')
      .replace(/I/g, 'i')
      .toLocaleLowerCase('tr-TR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ş/g, 's')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c');
  }

  function raceText(race) {
    return fold([race?.raceTypeCategory, race?.raceType?.label, race?.raceType?.key, race?.raceType, race?.title, race?.type]
      .filter((value) => typeof value === 'string')
      .join(' '));
  }

  function isMaidenRace(race) {
    return /maiden|bakire/.test(raceText(race));
  }

  function isHandicapOrSartli(race) {
    return /handikap|handicap|sartli|şartlı/.test(raceText(race));
  }

  function formDigits(horse) {
    const raw = String(horse?.form ?? horse?.last6 ?? horse?.lastSix ?? '').replace(/[^0-9]/g, '');
    return raw.split('').map(Number);
  }

  function startsOf(horse) {
    for (const key of ['startStarts', 'historicalStarts', 'careerStarts', 'starts', 'startCount']) {
      const value = finite(horse?.[key]);
      if (value !== null && value >= 0) return value;
    }
    const digits = formDigits(horse);
    const finishes = digits.filter((place) => place >= 1 && place <= 9);
    // TJK "Son 6" altı haneye kadar basar; altı hane "6+" demektir (0 = koşmadı).
    if (digits.length >= 6 && finishes.length > 0) return 6;
    return finishes.length;
  }

  function winsOf(horse) {
    return formDigits(horse).filter((place) => place === 1).length;
  }

  function agfOf(horse) {
    const value = finite(horse?.agf ?? horse?.agfPercent ?? horse?.features?.marketAgf);
    return value !== null && value > 0 ? value : null;
  }

  function kgsOf(horse, race) {
    for (const value of [horse?.daysSinceLastRace, horse?.kgs, race?.kgs, race?.daysSinceLastRace]) {
      const number = finite(value);
      if (number !== null && number >= 0) return number;
    }
    return null;
  }

  function featureValue(horse, key) {
    const direct = finite(horse?.features?.[key]);
    if (direct !== null) return direct;
    if (key === 'rating') return finite(horse?.handicapPoints ?? horse?.hp);
    if (key === 'form') return String(horse?.form || '').trim() ? finite(horse?.features?.form) : null;
    return null;
  }

  // Eksik veri işaretleme: 0 puan değil, N/A. Yalnız gerçekten veri yoksa işaretlenir.
  function missingData(horse, race) {
    const missing = [];
    const hp = finite(horse?.handicapPoints ?? horse?.hp ?? horse?.features?.rating);
    if (hp === null || hp === 0) missing.push('HP');
    const workout = finite(horse?.workoutFit ?? horse?.features?.workoutFit);
    const workoutTime = String(horse?.workoutTime ?? '').trim();
    const speed = finite(horse?.speed ?? horse?.features?.speed);
    if (workout === null && !workoutTime && speed === null) missing.push('İdman');
    const formText = String(horse?.form ?? horse?.last6 ?? '').trim();
    const starts = startsOf(horse);
    if (!formText && starts <= 2) missing.push('Son 6 Yarış');
    const bestTime = String(horse?.bestTime ?? '').trim();
    if (!bestTime) missing.push('Derece');
    const pedigree = finite(horse?.features?.pedigree) ?? finite(horse?.pedigreeScore);
    if (pedigree === null && !String(horse?.sire || '').trim() && !String(horse?.dam || '').trim()) missing.push('Pedigri');
    return missing;
  }

  // Dinamik ağırlık denetimi: aktif kriterlerin ağırlığı 1'e normalize edilir (toplam %100).
  function dynamicWeights(races, options = {}) {
    const list = Array.isArray(races) ? races : [];
    const weights = options.weights && typeof options.weights === 'object' ? options.weights : scoring.BASE_WEIGHTS;
    const keys = Object.keys(weights).filter((key) => Number(weights[key]) > 0);
    const active = [];
    const inactive = [];
    for (const key of keys) {
      const hasData = list.some((race) => (Array.isArray(race?.horses) ? race.horses : []).some((horse) => featureValue(horse, key) !== null));
      if (hasData) active.push(key);
      else inactive.push(key);
    }
    const rawTotal = active.reduce((sum, key) => sum + Number(weights[key]), 0);
    const normalized = {};
    for (const key of active) normalized[key] = rawTotal > 0 ? Number(weights[key]) / rawTotal : 0;
    const total = Object.values(normalized).reduce((sum, value) => sum + value, 0);
    return {
      active,
      inactive,
      rawTotal,
      total: Math.round(total * 1e9) / 1e9,
      normalized,
      ok: active.length > 0 && Math.abs(total - 1) < 1e-9
    };
  }

  function clampScore(value) {
    return Math.max(0, Math.min(100, value));
  }

  // Sınırlı form/KGS mantığı. `coreScores` verilmezse girdi puanları çekirdek kabul edilir.
  // Yan sinyal deltaları en fazla ±4 puandır; KGS >= 120 + AGF < %25 tavanı ayrı bir
  // "kondisyon filtresi"dir (kullanıcı isteği) ve `enforceKgsCeiling:false` ile kapatılabilir.
  function protectRanking(race, ranked, options = {}) {
    const units = Array.isArray(ranked) ? ranked : [];
    if (!units.length) return { ranked, changes: [], labels: [] };
    const coreList = Array.isArray(options.coreScores) ? options.coreScores : units;
    const coreMap = new Map();
    for (const unit of coreList) {
      const number = Number(unit?.number ?? unit?.no ?? unit?.horseNumber);
      if (Number.isSafeInteger(number) && Number.isFinite(Number(unit?.score))) coreMap.set(number, Number(unit.score));
    }
    const maiden = isMaidenRace(race);
    const handicap = isHandicapOrSartli(race);
    const enforceCeiling = options.enforceKgsCeiling !== false;
    const changes = [];
    const labels = [];
    let changed = false;
    const adjusted = units.map((unit) => {
      const number = Number(unit?.number ?? unit?.no ?? unit?.horseNumber);
      const core = coreMap.has(number) ? coreMap.get(number) : Number(unit?.score);
      if (!Number.isFinite(core)) return unit;
      const starts = startsOf(unit);
      const wins = winsOf(unit);
      const agf = agfOf(unit);
      const kgs = kgsOf(unit, race);
      const digits = formDigits(unit);
      let delta = 0;
      const unitLabels = [];
      if (maiden && starts >= 6 && wins === 0 && agf !== null && agf >= 25) {
        delta -= 3;
        unitLabels.push('Maiden yıpranma cezası');
      }
      if (starts >= 1 && starts <= 3 && digits.some((place) => place === 1 || place === 2 || place === 3)) {
        delta += 2;
        unitLabels.push('Taze tabela bonusu');
      }
      if (kgs !== null && kgs > 60) {
        if (kgs >= 120) delta -= 3;
        else if (kgs >= 91) delta -= 2;
        else delta -= 1;
        unitLabels.push(`KGS ${Math.round(kgs)} gün kondisyon cezası`);
      }
      if (handicap && digits.length >= 3) {
        const finishes = digits.filter((place) => place >= 1 && place <= 9);
        if (finishes.length >= 3) {
          const recent = finishes.slice(0, 2).reduce((sum, place) => sum + place, 0) / 2;
          const older = finishes.slice(2, 4);
          const olderAverage = older.length ? older.reduce((sum, place) => sum + place, 0) / older.length : null;
          if (olderAverage !== null && recent < olderAverage) {
            delta += 1.5;
            unitLabels.push('Yükselen form');
          } else if (olderAverage !== null && recent > olderAverage) {
            delta -= 1.5;
            unitLabels.push('Düşen form');
          }
        }
      }
      delta = Math.max(-MAX_SIDE_DELTA, Math.min(MAX_SIDE_DELTA, delta));
      let score = clampScore(core + delta);
      let ceilingApplied = false;
      if (enforceCeiling && kgs !== null && kgs >= 120 && agf !== null && agf < KGS_CEILING_AGF && score > KGS_CEILING) {
        score = KGS_CEILING;
        ceilingApplied = true;
        unitLabels.push('Uzun Ara Riskli');
      }
      if (delta === 0 && !ceilingApplied) return unit;
      changed = true;
      const entry = {
        number: Number.isSafeInteger(number) ? number : null,
        name: unit?.name || '',
        core: round1(core),
        score: round1(score),
        delta: round1(score - core),
        labels: unitLabels
      };
      changes.push(entry);
      labels.push(...unitLabels);
      return {
        ...unit,
        score: round1(score),
        // Olasılık hesabı `adjustedScore` varsa onu kullanır; güncellenmezse eski puan
        // olasılığa sızardı. Skorla birlikte güncellenir.
        adjustedScore: round1(score),
        analysisGuard: { delta: round1(score - core), labels: unitLabels, coreScore: round1(core) }
      };
    });
    if (!changed) return { ranked, changes: [], labels: [] };
    const weights = options.weights && typeof options.weights === 'object' ? options.weights : scoring.BASE_WEIGHTS;
    const probabilities = scoring.theoreticalWinProbabilities(adjusted, weights);
    const next = adjusted.map((unit, index) => ({ ...unit, modelShare: probabilities[index] }));
    next.sort((a, b) => Number(b.modelShare) - Number(a.modelShare)
      || Number(b.score) - Number(a.score)
      || String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR')
      || (Number(a.number) || 0) - (Number(b.number) || 0));
    return { ranked: next, changes, labels: [...new Set(labels)] };
  }

  // Skor ve olasılık normalizasyonu: hatalı veri üst katmana gitmez.
  function validateRanked(ranked, options = {}) {
    const units = Array.isArray(ranked) ? ranked : [];
    const repairs = [];
    const annotated = units.map((unit) => {
      let score = finite(unit?.score);
      if (score === null) {
        repairs.push(`${unit?.number ?? '?'} ${unit?.name || 'at'}: geçersiz skor 50'ye çekildi.`);
        score = 50;
      }
      const clamped = clampScore(score);
      if (clamped !== score) repairs.push(`${unit?.number ?? '?'} ${unit?.name || 'at'}: skor 0-100 aralığına çekildi.`);
      const missing = options.annotate === false ? null : missingData(unit, options.race);
      return {
        ...unit,
        score: clamped,
        ...(Number.isFinite(Number(unit?.adjustedScore)) ? { adjustedScore: clamped } : {}),
        ...(missing ? { missingData: missing, naFields: missing, dataStatus: missing.length ? NA : 'OK' } : {})
      };
    });
    let shares = annotated.map((unit) => {
      const value = finite(unit?.modelShare);
      return value !== null && value >= 0 ? value : 0;
    });
    const sum = shares.reduce((total, value) => total + value, 0);
    if (sum <= 0) {
      const uniform = annotated.length ? 1 / annotated.length : 0;
      shares = annotated.map(() => uniform);
      if (annotated.length) repairs.push('modelShare toplamı 0; eşit dağıtıldı.');
    } else if (Math.abs(sum - 1) > 1e-6) {
      shares = shares.map((value) => value / sum);
      repairs.push(`modelShare toplamı ${sum.toFixed(6)}; 1'e normalize edildi.`);
    }
    const hasTheoretical = annotated.some((unit) => finite(unit?.theoreticalProbability) !== null);
    let theoretical = null;
    if (hasTheoretical) {
      theoretical = annotated.map((unit) => {
        const value = finite(unit?.theoreticalProbability);
        return value !== null && value >= 0 ? value : 0;
      });
      const total = theoretical.reduce((acc, value) => acc + value, 0);
      if (total > 0 && Math.abs(total - 1) > 1e-6) theoretical = theoretical.map((value) => value / total);
    }
    const next = annotated.map((unit, index) => ({
      ...unit,
      modelShare: shares[index],
      ...(theoretical ? { theoreticalProbability: theoretical[index] } : {})
    }));
    return { ranked: next, repairs };
  }

  function guardRanking(race, ranked, options = {}) {
    const units = Array.isArray(ranked) ? ranked : [];
    const errors = [];
    if (!units.length) errors.push('Puanlanacak koşabilir at yok.');
    const weights = dynamicWeights([{ horses: units }], options);
    if (!weights.ok) errors.push('Dinamik ağırlık toplamı %100 değil veya aktif kriter yok.');
    const protectedResult = protectRanking(race, units, options);
    const validated = validateRanked(protectedResult.ranked, { ...options, race });
    const missing = {};
    for (const unit of validated.ranked) {
      const number = Number(unit?.number ?? unit?.no);
      if (Number.isSafeInteger(number)) missing[number] = unit.missingData || [];
    }
    const ok = errors.length === 0;
    const report = {
      version: VERSION,
      ok,
      signal: ok ? SIGNAL_PASS : SIGNAL_FAIL,
      code: ok ? 'ANALYSIS_OK' : (errors[0] || 'ANALYSIS_FAIL'),
      errors,
      repairs: [...protectedResult.changes.map((change) => `${change.number} ${change.name}: ${change.labels.join(', ')} (${change.delta > 0 ? '+' : ''}${change.delta})`), ...validated.repairs],
      changes: protectedResult.changes,
      labels: protectedResult.labels,
      weights: {
        active: weights.active,
        inactive: weights.inactive,
        total: weights.total,
        normalized: weights.normalized
      },
      missing,
      stats: { horses: validated.ranked.length, adjusted: protectedResult.changes.length }
    };
    return { ranked: validated.ranked, report };
  }

  // Birden çok koşu için toplu denetim (test ve rapor yolu).
  function guard(races, options = {}) {
    const list = Array.isArray(races) ? races : [];
    const errors = [];
    const repairs = [];
    const weights = dynamicWeights(list, options);
    if (!weights.ok) errors.push('Dinamik ağırlık toplamı %100 değil veya aktif kriter yok.');
    const perRace = list.map((race) => {
      const result = guardRanking(race, race?.horses || [], options);
      errors.push(...result.report.errors);
      repairs.push(...result.report.repairs);
      return result.report;
    });
    const ok = errors.length === 0;
    return {
      ok,
      signal: ok ? SIGNAL_PASS : SIGNAL_FAIL,
      code: ok ? 'ANALYSIS_OK' : (errors[0] || 'ANALYSIS_FAIL'),
      errors,
      repairs,
      weights,
      races: perRace,
      report: { version: VERSION, ok, signal: ok ? SIGNAL_PASS : SIGNAL_FAIL, errors, repairs, weights, races: perRace }
    };
  }

  return {
    VERSION,
    NA,
    SIGNAL_PASS,
    SIGNAL_FAIL,
    MAX_SIDE_DELTA,
    KGS_CEILING,
    missingData,
    startsOf,
    winsOf,
    dynamicWeights,
    protectRanking,
    validateRanked,
    guardRanking,
    guard
  };
});
