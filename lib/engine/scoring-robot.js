// ============================================================================
// DO NOT MODIFY WITHOUT REGRESSION TEST
// Modül 2/3 · Deterministik Puanlama Robotu (lib/engine/scoring-robot.js)
// verify-engine.test.js + lib/engine/scoring-robot.test.js yeşil olmadan değiştirilmez.
// ============================================================================
//
// Sorumluluk: yalnızca saf matematik ve SABİT ağırlık hiyerarşisi ile atları puanlar.
//   * Bütçe, kolon sayısı, ayak sayısı veya kupon bilgisi GÖRMEZ (API'sinde yoktur).
//   * Rastgelelik yoktur; aynı girdi her zaman aynı sıralamayı üretir.
//   * NaN/Infinity üretilmez: geçersiz skor nötr (50) kabul edilir ve raporlanır.
//   * Eksik veri 0'a düşürülmez (Modül 1 sözleşmesi); ağırlık yeniden normalize edilir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../../scoring'), require('./normalize'));
  } else {
    root.RaceEngineScoring = factory(root.RaceScoring, root.RaceEngineNormalize);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (scoring, normalize) {
  const SCORING_VERSION = 'scoring-robot-1.0.0';
  const NEUTRAL_SCORE = 50;

  function horseNumber(horse) {
    const number = Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
    return Number.isSafeInteger(number) && number > 0 ? number : Number.MAX_SAFE_INTEGER;
  }

  // scoring.compareRankedHorses ile birebir aynı toplam sıra: eşitlik her zaman çözülür.
  function compareRankedHorses(a, b) {
    const shareDifference = (Number(b?.modelShare) || 0) - (Number(a?.modelShare) || 0);
    if (Math.abs(shareDifference) > 1e-12) return shareDifference;
    const agfDifference = (Number(b?.agf) || 0) - (Number(a?.agf) || 0);
    if (agfDifference) return agfDifference;
    const nameOrder = String(a?.name || '').localeCompare(String(b?.name || ''), 'tr-TR');
    if (nameOrder) return nameOrder;
    return horseNumber(a) - horseNumber(b);
  }

  function neutralRanking(race, reason) {
    const horses = Array.isArray(race?.horses) ? race.horses : [];
    const share = horses.length ? 1 / horses.length : 0;
    const ranking = horses.map((horse) => ({
      ...horse,
      number: Number(horse?.number ?? horse?.horseNumber ?? horse?.no) || null,
      name: String(horse?.name || ''),
      score: NEUTRAL_SCORE,
      modelShare: share,
      features: {},
      engineNeutral: true
    }));
    ranking.sort(compareRankedHorses);
    ranking.engineDiagnostics = [{ stage: 'score', message: reason }];
    return ranking;
  }

  // Sıralamayı NaN/Infinity'den arındırır. Onarım yoksa scoring'in dizisini AYNEN döndürür,
  // böylece canlı davranış bit düzeyinde değişmez.
  function sanitizeRanking(ranking, diagnostics) {
    const list = Array.isArray(ranking) ? ranking : [];
    let repaired = false;
    let shareTotal = 0;
    const cleaned = list.map((horse) => {
      const next = { ...(horse && typeof horse === 'object' ? horse : {}) };
      const score = Number(next.score);
      if (!Number.isFinite(score)) {
        next.score = NEUTRAL_SCORE;
        diagnostics.push({ stage: 'score', horse: next.name || next.number || null, message: 'score_non_finite' });
        repaired = true;
      }
      const share = Number(next.modelShare);
      if (!Number.isFinite(share) || share < 0) {
        next.modelShare = 0;
        diagnostics.push({ stage: 'share', horse: next.name || next.number || null, message: 'share_non_finite' });
        repaired = true;
      }
      shareTotal += Number(next.modelShare) || 0;
      return next;
    });
    if (!cleaned.length) return { ranking: cleaned, repaired };
    if (!(shareTotal > 0)) {
      const uniform = 1 / cleaned.length;
      cleaned.forEach((horse) => { horse.modelShare = uniform; });
      diagnostics.push({ stage: 'share', message: 'share_total_zero_renormalized' });
      repaired = true;
    } else if (Math.abs(shareTotal - 1) > 1e-9) {
      cleaned.forEach((horse) => { horse.modelShare = Number(horse.modelShare) / shareTotal; });
      diagnostics.push({ stage: 'share', message: 'share_total_renormalized' });
      repaired = true;
    }
    if (repaired) cleaned.sort(compareRankedHorses);
    return { ranking: cleaned, repaired };
  }

  function rankRaceDetailed(race, historicalSignals = [], options = {}) {
    const diagnostics = [];
    let source;
    try {
      // Modül 1 yalnızca doğrular/raporlar; puanlayıcıya ÖZGÜN koşu gider (bit düzeyinde aynı yol).
      // Modül 1'in sözleşmesi: eksik veri null kalır, 0'a düşmez; geçersiz sayı null olur.
      source = normalize.normalizeRace(race);
      const ranking = scoring.analyzeBulletinRace(race, Array.isArray(historicalSignals) ? historicalSignals : [], options);
      const sanitized = sanitizeRanking(ranking, diagnostics);
      const result = sanitized.ranking;
      for (const note of source?.diagnostics || []) diagnostics.push({ stage: 'normalize', message: note });
      result.engineDiagnostics = diagnostics;
      result.engineVersion = SCORING_VERSION;
      return { ranking: result, diagnostics };
    } catch (error) {
      const message = error?.message || String(error);
      return { ranking: neutralRanking(source || race, message), diagnostics: [{ stage: 'score', message }] };
    }
  }

  // Canlı yolun kullandığı giriş: doğrudan sıralama dizisi döner (script.js uyumluluğu).
  function rankRace(race, historicalSignals = [], options = {}) {
    return rankRaceDetailed(race, historicalSignals, options).ranking;
  }

  function isFiniteRanking(ranking) {
    return (Array.isArray(ranking) ? ranking : []).every((horse) => Number.isFinite(Number(horse?.score)) && Number.isFinite(Number(horse?.modelShare)));
  }

  return { SCORING_VERSION, NEUTRAL_SCORE, compareRankedHorses, rankRace, rankRaceDetailed, sanitizeRanking, isFiniteRanking };
});
