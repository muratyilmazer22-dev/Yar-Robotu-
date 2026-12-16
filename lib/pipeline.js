(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./coupon-optimizer'),
      require('./ekuri'),
      require('../scoring'),
      require('../parser'),
      require('./race-edge-protection'),
      require('./maiden-protection'),
      require('./v290-locks')
    );
  } else {
    root.RacePipeline = factory(root.CouponOptimizer, root.RaceEkuri, root.RaceScoring, root.RaceParser, root.RaceEdgeProtection, root.RaceMaidenProtection, root.RaceV290Locks);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (coupon, ekuri, scoring, parser, edge, maiden, v290) {
  // Ordered description of the deterministic analysis pipeline. Each stage names the module and
  // entry point that actually runs it; lib/pipeline.test.js fails if the manifest drifts.
  const ANALYSIS_STAGES = [
    { key: 'parse', file: 'parser.js', entry: 'parseRacesDetailed', role: 'Bülteni koşu ve at satırlarına çözer.' },
    { key: 'score', file: 'scoring.js', entry: 'analyzeBulletinRace', role: 'Ağırlıklı skoru ve kalibre olasılığı üretir.' },
    { key: 'units', file: 'lib/ekuri.js', entry: 'selectionUnits', role: 'Eküri gruplarını seçim birimlerine çevirir.' },
    { key: 'prioritize', file: 'lib/coupon-optimizer.js', entry: 'prioritizeCoverageCandidate', role: 'Piyasa ve kapsam adayını önceliklendirir.' },
    { key: 'union', file: 'lib/coupon-optimizer.js', entry: 'buildMarketModelUnion', role: 'Piyasa ve model ilk sıralarını tek kupon sırasında birleştirir.' },
    { key: 'classify', file: 'lib/coupon-optimizer.js', entry: 'classifyRaceDifficulty', role: 'Ayak zorluğunu sınıflandırır.' },
    { key: 'mode', file: 'lib/coupon-optimizer.js', entry: 'selectCouponMode', role: 'Dengeli veya 6/6 avcısı modunu seçer.' },
    { key: 'plan', file: 'lib/coupon-optimizer.js', entry: 'getFlexibleCouponPlan', role: 'Bütçe içinde kolon dağıtır.' },
    { key: 'verify', file: 'lib/coupon-optimizer.js', entry: 'verifyCouponPlan', role: 'Kolon, tutar ve bütçe değişmezlerini doğrular.' }
  ];

  function buildCouponLeg(race, rankedUnits, options = {}) {
    const marketFirst = Boolean(options.marketFirst);
    const foreignContext = Boolean(options.foreignContext);
    const units = Array.isArray(rankedUnits) ? rankedUnits : [];
    const prioritized = coupon.prioritizeCoverageCandidate(units, { foreignContext });
    const union = coupon.buildMarketModelUnion(units, { foreignContext });
    // The union order is what the coupon actually uses, so every index that the planner or the
    // UI compares against a pick count must be an index into that order, not the prioritized one.
    const coverageCandidateIndex = prioritized.candidate
      ? union.ranked.findIndex((unit) => ekuri.sameSelection(unit, prioritized.candidate))
      : -1;
    return {
      race,
      difficulty: coupon.classifyRaceDifficulty(union.ranked),
      ...prioritized,
      ranked: union.ranked,
      marketFavorite: union.marketFavorite || prioritized.marketFavorite,
      marketFavoriteIndex: union.marketFavoriteIndex >= 0 ? union.marketFavoriteIndex : prioritized.marketFavoriteIndex,
      marketContender: union.marketContender || prioritized.marketContender,
      marketContenderIndex: union.marketContenderIndex,
      marketContenderIndices: union.marketContenderIndices,
      coverageCandidate: prioritized.candidate,
      coverageCandidateIndex,
      candidateIndex: coverageCandidateIndex,
      marketFloorApplied: true,
      marketFirst,
    };
  }

  function legsToPicks(openLegs) {
    return (Array.isArray(openLegs) ? openLegs : []).map(({ race, ranked, candidate, candidateIndex, marketFavorite, marketFavoriteIndex, marketContender, marketContenderIndex, marketContenderIndices, difficulty, marketFloorApplied, marketFirst }) => ({
      no: race.no,
      ranked,
      difficulty,
      marketFavorite,
      marketFavoriteIndex,
      marketContender,
      marketContenderIndex,
      marketContenderIndices,
      coverageCandidate: candidate,
      coverageCandidateIndex: candidateIndex,
      coverageBonus: candidate ? coupon.SURPRISE_COVERAGE_UTILITY_BONUS : 0,
      marketFloorApplied,
      marketFirst,
      count: 1,
      singleEligible: coupon.isValidatedSingle(ranked)
    }));
  }

  function planCoupon(picks, budget, unit, mode = 'auto', options = {}) {
    const modeSelection = mode === 'auto'
      ? coupon.selectCouponMode(picks, budget, unit)
      : { mode, reason: '' };
    const breakMode = Boolean(options.breakMode) && Number.isFinite(Number(budget)) && Number(budget) > 0;
    // v262: breakMode'da piyasa favorisi 1. siraya TASINMAZ. Once `ranked.splice/unshift` ile
    // favori basa aliniyordu; tek secimli ayakta modelin en yuksek puanli ati kupon disinda
    // kalabiliyordu. Artik sira model skorudur; tek at yalnizca banko sartlari saglanirsa yazilir.
    let selectedMode = breakMode ? 'break' : modeSelection.mode;
    let modeReason = breakMode
      ? 'Kırılma kurgusu: güvenli ayaklar tek ata indirildi, kolonlar kırılma ayaklarına yığıldı.'
      : modeSelection.reason;
    let plan = breakMode
      ? coupon.getBreakPlan(picks, budget, unit)
      : selectedMode === 'sixHunter'
        ? coupon.getSixHunterPlan(picks, budget, unit)
        : coupon.getFlexibleCouponPlan(picks, budget, unit);
    if (plan.error && breakMode) {
      plan = coupon.getFlexibleCouponPlan(picks, budget, unit);
      selectedMode = 'balanced';
      modeReason = 'Kırılma kurgusu uygulanamadı; dengeli plana geçildi.';
    }
    if (plan.error && selectedMode === 'sixHunter') {
      const fallback = coupon.getFlexibleCouponPlan(picks, budget, unit);
      if (!fallback.error) {
        plan = fallback;
        selectedMode = 'balanced';
        modeReason = `${modeSelection.reason} 6/6 avcısı planı uygulanamadı; dengeli plana geçildi.`.trim();
      }
    }
    if (plan.error) return { ok: false, error: plan.error };
    if (!breakMode && (options.smallSix === 'form' || options.smallSix === 'form+surprise' || options.smallSix === 'surprise')) {
      const wildcardPlan = coupon.applyFormWildcard(picks, plan, budget, unit, true);
      const wildcardVerification = coupon.verifyCouponPlan(picks, wildcardPlan, budget, unit);
      if (wildcardVerification.ok) plan = wildcardPlan;
    }
    if (!breakMode && (options.smallSix === 'form+surprise' || options.smallSix === 'surprise')) {
      const surpriseCount = Number(options.surpriseCount) > 0 ? Number(options.surpriseCount) : 2;
      const surprisePlan = coupon.applySurpriseWildcard(picks, plan, budget, unit, { count: surpriseCount });
      const surpriseVerification = coupon.verifyCouponPlan(picks, surprisePlan, budget, unit);
      if (surpriseVerification.ok) plan = surprisePlan;
    }
    picks.forEach((pick, index) => { pick.count = plan.counts[index]; });
    const verification = coupon.verifyCouponPlan(picks, plan, budget, unit);
    if (!verification.ok) return { ok: false, error: `Kupon doğrulanamadı: ${verification.error}` };
    return { ok: true, plan, selectedMode, modeReason, modeSelection, verification };
  }

  function runAnalysisPipeline(input, options = {}) {
    const stageErrors = [];
    let detailed;
    try {
      detailed = options.races
        ? { races: options.races, warnings: [] }
        : parser.parseRacesDetailed(String(input || ''));
    } catch (error) {
      const message = error?.message || String(error);
      return { ok: false, error: `Bülten ayrıştırılamadı: ${message}`, races: [], warnings: [], rankings: [], legs: [], picks: [], stageErrors: [{ stage: 'parse', message }] };
    }
    const modelWeights = options.modelWeights || scoring.BASE_WEIGHTS;
    // Bağlam özellikleri (jokey, mesafe, sınıf, pist...) yarış tarihinden ÖNCEKİ arşivden gelir.
    // `analyzeBulletinRace` bunları yalnızca açık sinyal dizisinden okur (at üzerindeki alanları
    // bilinçli olarak yok sayar). Bu yüzden dönüşümü tek kompozisyon noktası olan burada yapıyoruz:
    // çağıran ya `historicalSignals` verir ya da bağlamı atlara yazmış olur (arşiv yolu).
    const CONTEXT_KEYS = ['pedigreeFit', 'dosageDistanceFit', 'classHistoryScore', 'groupFit', 'rivalFit', 'formScore', 'venueFit', 'weatherFit', 'trackFit', 'jockeyFit', 'jockeyPairFit', 'jockeyVenueFit', 'distanceFit', 'daysSinceLastRace', 'restFit', 'weightFit', 'tackFit', 'timePace', 'startStall', 's20', 'age', 'sex'];
    const signalsFor = (race) => {
      const explicit = options.historicalSignals?.[race?.no] || race?.historicalSignals;
      if (Array.isArray(explicit) && explicit.length) return explicit;
      return (Array.isArray(race?.horses) ? race.horses : []).map((horse) => {
        const signals = {};
        for (const key of CONTEXT_KEYS) {
          const value = horse?.[key];
          if (value !== null && value !== undefined && Number.isFinite(Number(value))) signals[key] = Number(value);
        }
        return signals;
      });
    };
    const scoreFn = options.scoreFn || ((race) => scoring.analyzeBulletinRace(race, signalsFor(race), { modelWeights }));
    const rankings = [];
    const legs = [];
    // Tek kupon yolu: canlı uygulama `coupon-protection` (planProtected) kullanır. Altın snapshot ve
    // duman testi de AYNI yolu doğrulasın diye runAnalysisPipeline buradan o planlayıcıyı çağırır.
    // coupon-protection modül yüklenirken pipeline'ı require ettiği için üst-düzey require döngü
    // yaratırdı; bu yüzden lazy çözülür. Tarayıcıda (runAnalysisPipeline çağrılmaz ama) global'e düşer.
    const protection = typeof require === 'function'
      ? require('./coupon-protection')
      : (typeof globalThis !== 'undefined' ? globalThis.RaceCouponProtection : null);
    if (!protection) throw new Error('coupon-protection modülü yüklenemedi');
    for (const race of detailed.races) {
      let ranking;
      try {
        ranking = scoreFn(race);
      } catch (error) {
        const message = error?.message || String(error);
        stageErrors.push({ stage: 'score', race: race?.no ?? null, message });
        const horses = Array.isArray(race?.horses) ? race.horses : [];
        rankings.push(horses.map((horse) => ({ number: horse.number ?? horse.no, name: horse.name, score: 50, modelShare: horses.length ? 1 / horses.length : 0, features: {} })));
        continue;
      }
      // Canlı sıra: çekirdek → maiden koruması → kenar koruması. Maiden katmanı varsayılan
      // kapalıdır (altın/smoke yolu onu ayrıca doğrular); simülasyon `maidenProtection:true`
      // ile üretimdeki sırayı birebir çalıştırır.
      if (options.maidenProtection === true && maiden?.protectRanking) {
        try {
          ranking = maiden.protectRanking(race, ranking, { weights: modelWeights });
        } catch (error) {
          stageErrors.push({ stage: 'maiden-ranking', race: race?.no ?? null, message: error?.message || String(error) });
        }
      }
      // Kenar koruması (yabancı Gny modu, eküri birleşik AGF, kazanma alışkanlığı,
      // maiden/KGS pedigri). Varsayılan açık; `raceEdgeProtection:false` eski davranışı
      // bayt-eşit korur. Kurallar tetiklenmezse çıktı değişmez (altın kart böyledir).
      if (options.raceEdgeProtection !== false && edge?.protectRanking) {
        try {
          const foreignContext = typeof options.foreignContext === 'function' ? options.foreignContext(race) : options.foreignContext;
          ranking = edge.protectRanking(race, ranking, { weights: modelWeights, foreign: foreignContext === true });
        } catch (error) {
          stageErrors.push({ stage: 'edge-ranking', race: race?.no ?? null, message: error?.message || String(error) });
        }
      }
      // v290 kilit ve zeka katmani (deger bonusu, sahte favori cezasi, tempo cakismasi). Izole ve
      // deterministik; hicbir kural tetiklenmezse siralama bayt-esit kalir. `v290Scoring:false`
      // eski davranisi birebir korur; hata onceki siralama ile yutulur.
      if (options.v290Scoring !== false && v290?.protectRanking) {
        try {
          ranking = v290.protectRanking(race, ranking, { weights: modelWeights });
        } catch (error) {
          stageErrors.push({ stage: 'v290-ranking', race: race?.no ?? null, message: error?.message || String(error) });
        }
      }
      rankings.push(ranking);
      try {
        const foreignContext = typeof options.foreignContext === 'function' ? options.foreignContext(race) : options.foreignContext;
        let leg = protection.buildLeg(
          race,
          ekuri.selectionUnits(ranking),
          {
            foreignContext,
            marketFirst: options.marketFirst
          }
        );
        if (options.raceEdgeProtection !== false && edge?.protectLeg) {
          try {
            leg = edge.protectLeg(race, leg, { foreign: foreignContext === true });
          } catch (error) {
            stageErrors.push({ stage: 'edge-leg', race: race?.no ?? null, message: error?.message || String(error) });
          }
        }
        legs.push(leg);
      } catch (error) {
        stageErrors.push({ stage: 'legs', race: race?.no ?? null, message: error?.message || String(error) });
      }
    }
    // Picks are derived from the WHOLE pool in one call. Calling legsToPicks([leg]) per leg makes
    // chaosFlagsFor see a single-leg pool, which marks every leg chaos and forces singleEligible
    // false — the pipeline then never exercises the real banko/chaos rules the live path uses.
    let picks = protection.legsToPicks(legs);
    if (options.raceEdgeProtection !== false && edge?.applyToPicks) {
      try {
        picks = edge.applyToPicks(legs, picks);
      } catch (error) {
        stageErrors.push({ stage: 'edge-picks', message: error?.message || String(error) });
      }
    }
    let planned;
    try {
      planned = protection.planCoupon(picks, options.budget, options.unit, options.mode || 'auto', {});
    } catch (error) {
      const message = error?.message || String(error);
      stageErrors.push({ stage: 'plan', message });
      planned = { ok: false, error: `Kupon planı oluşturulamadı: ${message}` };
    }
    return { races: detailed.races, warnings: detailed.warnings, rankings, legs, picks, ...planned, stageErrors };
  }

  return { ANALYSIS_STAGES, buildCouponLeg, legsToPicks, planCoupon, runAnalysisPipeline };
});
