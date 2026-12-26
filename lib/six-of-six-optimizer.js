// ============================================================================
// v328.0 — 6/6 KAPSAMA VE "5/6'DA KALMA" ÖNLEYİCİ (window.RaceSixOfSixOptimizer)
// ----------------------------------------------------------------------------
// İkramiye avı değil, kuponu yatırmamayı hedefler:
//   * Yabancı / Maiden / Handikap ayaklarda tek at (banko) yalnızca çekirdek ve
//     öğrenme motoru AGF mutabakatı eziciyse izinlidir.
//   * Riskli ayaklarda hedef 4–6 at; arşivde kazananın 4./5./6. sırada kaldığı
//     gerçek 5/6 vakalarından türetilen derinlik kadar kapsama ister.
//   * Koşmaz / AGF / jokey değişimi geldiğinde mevcut kuponu bozmadan yalnız
//     kapsama önerisini tazeler.
//
// KIRMIZI ÇİZGİ: puanlama ağırlığı, KURAL A bütçe dağıtımı, kupon matematiği ve
// arşiv şeması değişmez. Bu modül yalnız okur, analiz eder ve öneri üretir.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.RaceSixOfSixOptimizer = factory(root);
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'six-of-six-optimizer-1.0.0';
  const MIN_SAMPLES = 3;
  const MIN_TARGET = 3;
  const MAX_TARGET = 6;
  const RISK_TARGET = 4;
  const OVERWHELMING_AGF = 45;
  const OVERWHELMING_TOP2 = 65;

  function num(value) {
    // Eksik veri 0 değildir (Number(null) === 0).
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function round(value, digits = 3) {
    const factor = 10 ** digits;
    return Math.round(Number(value) * factor) / factor;
  }

  function fold(value) {
    return String(value ?? '')
      .toLocaleLowerCase('tr-TR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'genel';
  }

  function isForeignRace(race = {}) {
    const code = String(race.countryCode || '').toLocaleUpperCase('tr-TR');
    if (race.foreign === true || race.isForeign === true) return true;
    if (code && code !== 'TR') return true;
    return /yabanci|foreign|abd|usa|gb|ire|aus|arg|chl|zaf|fra|uae/i.test(String(race.country || ''));
  }

  function isRiskType(race = {}) {
    return /maiden|handikap|sartli\s*1|satis|claiming/i.test(String(race.type || race.raceType || ''));
  }

  function isRiskLeg(race = {}) {
    return isForeignRace(race) || isRiskType(race);
  }

  function agfStats(ranked = []) {
    const values = ranked
      .map((horse) => ({ horse, agf: num(horse?.agf) }))
      .filter((entry) => entry.agf !== null && entry.agf > 0)
      .sort((a, b) => b.agf - a.agf);
    const mass = values.reduce((sum, entry) => sum + entry.agf, 0);
    const top1 = values[0] || null;
    const top2 = values.slice(0, 2).reduce((sum, entry) => sum + entry.agf, 0);
    return {
      mass,
      leader: top1?.horse || null,
      leaderAgf: top1?.agf ?? null,
      top2Share: mass > 0 ? round(top2 / mass, 4) : null
    };
  }

  function modelLeader(ranked = []) {
    return ranked.slice().sort((a, b) => (num(b?.score) ?? -Infinity) - (num(a?.score) ?? -Infinity)
      || Number(a?.number ?? 0) - Number(b?.number ?? 0))[0] || null;
  }

  function agreement(race, ranked) {
    const market = agfStats(ranked);
    const leader = modelLeader(ranked);
    const sameLeader = Boolean(market.leader && leader && Number(market.leader.number) === Number(leader.number));
    const overwhelming = Boolean(market.leaderAgf !== null && market.leaderAgf >= OVERWHELMING_AGF
      && market.top2Share !== null && market.top2Share >= OVERWHELMING_TOP2 / 100
      && sameLeader);
    return { market, leader, sameLeader, overwhelming };
  }

  function singleDecision(race, ranked) {
    const stats = agreement(race, ranked);
    if (!isRiskLeg(race)) return { blocked: false, reason: 'riskli ayak değil', ...stats };
    if (stats.overwhelming) return { blocked: false, reason: 'AGF ve model lideri ezici mutabık', ...stats };
    return { blocked: true, reason: 'riskli ayakta AGF/model mutabakatı ezici değil', ...stats };
  }

  function contextOf(race = {}) {
    return [fold(race.city || race.venue), fold(race.surface), fold(race.type || race.raceType), isForeignRace(race) ? 'yabanci' : 'yerli'].join('|');
  }

  function depthFromOutcomes(outcomes, race) {
    const context = contextOf(race);
    const same = (Array.isArray(outcomes) ? outcomes : []).filter((outcome) => contextOf(outcome) === context);
    const ranks = same
      .map((outcome) => num(outcome?.winnerRank ?? outcome?.predictionAccuracy?.winnerRank))
      .filter((rank) => rank !== null && rank > 0);
    if (ranks.length < MIN_SAMPLES) return { samples: ranks.length, depth: null, fiveOfSix: 0, ranks };
    const sorted = ranks.slice().sort((a, b) => a - b);
    const p75 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.75))];
    const fiveOfSix = ranks.filter((rank) => rank > 3 && rank <= 6).length;
    return { samples: ranks.length, depth: Math.max(MIN_TARGET, Math.min(MAX_TARGET, Math.round(p75))), fiveOfSix, ranks };
  }

  function targetForLeg(race, ranked, outcomes) {
    const depth = depthFromOutcomes(outcomes, race);
    const single = singleDecision(race, ranked);
    const base = isRiskLeg(race) ? RISK_TARGET : MIN_TARGET;
    const target = Math.max(base, depth.depth || 0);
    return {
      target: Math.min(MAX_TARGET, target),
      risk: isRiskLeg(race),
      singleBlocked: single.blocked,
      reason: single.blocked ? single.reason : (depth.depth ? 'arşiv derinliği' : 'güvenli taban'),
      depth,
      agreement: { sameLeader: single.sameLeader, leaderAgf: single.market.leaderAgf, top2Share: single.market.top2Share }
    };
  }

  function currentPicksFor(coupons, raceNo) {
    for (const coupon of Array.isArray(coupons) ? coupons : []) {
      const pick = (Array.isArray(coupon?.picks) ? coupon.picks : []).find((entry) => Number(entry?.no) === Number(raceNo));
      if (pick) return { count: Math.max(0, Math.round(num(pick.count) || 0)), horses: Array.isArray(pick.horses) ? pick.horses.slice() : [] };
    }
    return null;
  }

  function analyze(options = {}) {
    const races = Array.isArray(options.races) ? options.races : [];
    const rankedByRace = options.rankedByRace || {};
    const outcomes = Array.isArray(options.outcomes) ? options.outcomes : [];
    const coupons = Array.isArray(options.coupons) ? options.coupons : [];
    const legs = [];
    for (const race of races) {
      const raceNo = Number(race?.no);
      if (!Number.isSafeInteger(raceNo) || raceNo < 1) continue;
      const ranked = Array.isArray(rankedByRace[raceNo]) ? rankedByRace[raceNo] : (Array.isArray(rankedByRace[String(raceNo)]) ? rankedByRace[String(raceNo)] : []);
      if (ranked.length < 2) continue;
      const advice = targetForLeg(race, ranked, outcomes);
      const current = currentPicksFor(coupons, raceNo);
      legs.push({
        raceNo,
        city: String(race.city || ''),
        type: String(race.type || race.raceType || ''),
        surface: String(race.surface || ''),
        foreign: isForeignRace(race),
        risk: advice.risk,
        target: advice.target,
        current: current?.count ?? null,
        missing: current ? Math.max(0, advice.target - current.count) : advice.target,
        singleBlocked: advice.singleBlocked,
        reason: advice.reason,
        depth: advice.depth,
        agreement: advice.agreement
      });
    }
    const riskLegs = legs.filter((leg) => leg.risk);
    const recommendedColumns = legs.reduce((product, leg) => product * Math.max(1, leg.target), 1);
    return {
      version: VERSION,
      legs,
      riskLegs: riskLegs.length,
      blockedSingles: legs.filter((leg) => leg.singleBlocked).length,
      fiveOfSixSamples: legs.reduce((sum, leg) => sum + (leg.depth?.fiveOfSix || 0), 0),
      recommendedColumns,
      totalTargets: legs.reduce((sum, leg) => sum + leg.target, 0),
      updatedAt: typeof options.now === 'string' ? options.now : null
    };
  }

  function liveRefresh(options = {}) {
    const race = options.race || {};
    const ranked = Array.isArray(options.ranked) ? options.ranked : [];
    const advice = targetForLeg(race, ranked, options.outcomes || []);
    return {
      raceNo: Number(race.no) || null,
      target: advice.target,
      singleBlocked: advice.singleBlocked,
      reason: advice.reason,
      changed: options.previous ? Number(options.previous.target) !== Number(advice.target) || Boolean(options.previous.singleBlocked) !== Boolean(advice.singleBlocked) : true,
      updatedAt: typeof options.now === 'string' ? options.now : null
    };
  }

  function summarize(advice) {
    if (!advice) return { label: '6/6 kapsama önerisi yok', riskLegs: 0, blockedSingles: 0, recommendedColumns: 0, legs: [] };
    return {
      label: advice.riskLegs
        ? `${advice.riskLegs} riskli ayak · ${advice.blockedSingles} tek at engeli · hedef ${advice.recommendedColumns.toLocaleString('tr-TR')} kolon`
        : `Riskli ayak yok · hedef ${advice.recommendedColumns.toLocaleString('tr-TR')} kolon`,
      riskLegs: advice.riskLegs,
      blockedSingles: advice.blockedSingles,
      recommendedColumns: advice.recommendedColumns,
      legs: advice.legs
    };
  }

  return {
    VERSION,
    MIN_SAMPLES,
    OVERWHELMING_AGF,
    OVERWHELMING_TOP2,
    isForeignRace,
    isRiskType,
    isRiskLeg,
    agfStats,
    agreement,
    singleDecision,
    depthFromOutcomes,
    targetForLeg,
    analyze,
    liveRefresh,
    summarize
  };
});
