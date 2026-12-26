(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./pipeline'), require('./coupon-optimizer'), require('./ekuri'), require('./chaos-legs'), require('./column-allocation'), require('./v290-locks'), require('./banko-decision'));
  } else {
    root.RaceCouponProtection = factory(root.RacePipeline, root.CouponOptimizer, root.RaceEkuri, root.RaceChaosLegs, root.RaceColumnAllocation, root.RaceV290Locks, root.RaceBankoDecision);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (pipeline, coupon, ekuri, chaosLegs, allocation, v290, bankoDecision) {
  const MARKET_CALIBRATION = 0.75;
  const MINIMUM_AGF_MASS = chaosLegs.MINIMUM_AGF_MASS;
  const CHAOS_LEG_COUNT = chaosLegs.CHAOS_LEG_COUNT;
  // SLOT DEVRİ (v319.1): net banko eşiği. AGF'si bu eşiğin üstündeki bir ayak, bankosuz
  // Maiden ayağına 1 slot verebilir; böylece küçük bütçede 3. slot robot terfisi kapanmaz.
  const CLEAR_FAVORITE_AGF = 45;
  // v329 — DOMİNANT FAVORİ: AGF lideri ≥ %70 ve çekirdek puan farkı ≥ 12 olan ayak, yapay
  // maiden/koruyucu tabanlarla 2 ata çıkarılıp bütçeyi çalmaz. Bu ayak tek ata iner ve
  // tasarruf edilen kolonlar zorlu/kaos ayaklara (4-6 at taraması) aktarılır. Eşik altın
  // kartta hiç tetiklenmez (en yüksek AGF %62), böylece altın/smoke planı birebir korunur.
  const DOMINANT_FAVORITE_AGF = 70;
  const DOMINANT_FAVORITE_GAP = 12;

  // Çekirdek (yan sinyalsiz) puan: capSideSignals `edgeProtection.coreScore` yazar. Yoksa
  // (sentetik testler) mevcut puan kullanılır.
  function coreScoreOf(unit) {
    const value = Number(unit?.edgeProtection?.coreScore ?? unit?.coreScore);
    return Number.isFinite(value) ? value : Number(unit?.score);
  }

  function dominantFavoriteOf(pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    if (ranked.length < 2) return { dominant: false, leaderShare: ranked.length ? 100 : 0, gap: null };
    // Yalnız SINIFLI koşularda (Maiden/Şartlı/Handikap/KV/Grup/Satış) uygulanır. Açık
    // koşularda koruyucu taban/maiden kilidi zaten yoktur; oradaki planlar birebir korunur
    // (ölçüm: dondurulmuş kupon kartı tümüyle "Açık" ve planı değişmiyor).
    const raceType = String(pick?.raceType ?? '').toLocaleLowerCase('tr-TR');
    const classed = /maiden|şartlı|sartli|handikap|kv|grup|satış|satis/.test(raceType)
      && !/^açık$|^acik$/.test(raceType);
    if (!classed) return { dominant: false, leaderShare: 0, gap: null };
    const agf = ranked.map((unit) => Math.max(0, Number(unit.agf) || 0));
    const mass = agf.reduce((sum, value) => sum + value, 0);
    const leaderShare = mass > 0 ? (agf[0] / mass) * 100 : 0;
    const gap = coreScoreOf(ranked[0]) - coreScoreOf(ranked[1]);
    return {
      dominant: leaderShare >= DOMINANT_FAVORITE_AGF && Number.isFinite(gap) && gap >= DOMINANT_FAVORITE_GAP,
      leaderShare,
      gap: Number.isFinite(gap) ? gap : null
    };
  }

  // TEK KAOS KAYNAĞI (v262): lib/chaos-legs.js. Kart etiketi, selectCouponMode, banko tabanı,
  // getMinimumSafeColumns ve KURAL B aynı tanımı kullanır; ikinci bir tanım yoktur.
  const topTwoAgfCoverage = chaosLegs.topTwoAgfCoverage;
  const chaosFlagsFor = chaosLegs.chaosFlagsFor;

  function isChaos(pick) {
    return chaosLegs.shapeChaos(pick) || pick?.difficulty?.relativeChaos === true;
  }

  // The allocation is coverage-first: every leg starts at one pick and columns are added where
  // they buy the most AGF coverage per column. A strong favourite therefore stays at one or two
  // picks while a wide/chaos leg is pushed to five or six. The model order is never changed, so
  // the first N horses of a leg are still its top N.
  //
  // Two exceptions keep the coupon consistent with its own ranking and with the archive:
  // 1) when the model's #2 is also the market's #2 and the top two AGF horses hold at least 60%
  //    of the leg, the #2 gets a second slot (a 52% favourite leg was cut to one and dropped it);
  // 2) on 1900 m+ dirt races the highest-handicap horse wins 16.9% (1.8x the field) and the model
  //    still ranks it outside the top two 46% of the time, so it may never be dropped by the
  //    allocation. The floor is its model position, so the model order is preserved.
  // ADIM 3 (BANKO KİLİDİ + ZORLU AYAĞA YÜKLEN). Ölçüm (290 havuz, 300 TL, dış örneklem):
  // banko kilidi tek başına no-op'tur (kapsam-öncelikli dağıtıcı zaten net ayakları 1-2 atta
  // bırakıyor); kazancı yaratan şey tasarruf edilen kolonun ZORLU ayaklara yazılmasıdır:
  // 4/6+ 45,0→45,4 (test 40,4→44,1) · 5/6+ 17,7→18,3 (17,0→17,8) · 6/6 2,6→4,6 (2,8→5,3).
  // Net üstünlük iki ölçütten biriyle tanımlanır: piyasa lideri ≥ %45 veya model farkı ≥ 25
  // (ve piyasa lideri ≥ %40). Kaos/sürpriz ayak (KURAL B) ve noSingle ayak kilitlenmez.
  function bankoLockOf(pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    // v346 BANKO KİLİDİ TEK KAYNAK (lib/banko-decision.js): AGF payı %45 ve üzerinde olsa
    // bile at MODEL PUANINDA 1. değilse veya 2. atla farkı sıfır/negatifse banko kilidi
    // AÇILMAZ. Yakın fark (<= NEAR_TIE) "Eşit Rakip" sayılır ve tek at yazılmaz.
    const decision = bankoDecision?.evaluate
      ? bankoDecision.evaluate(ranked)
      : (() => {
        if (ranked.length <= 1) return { locked: false, leaderShare: ranked.length ? 100 : 0, gap: null };
        const agf = ranked.map((unit) => Math.max(0, Number(unit.agf) || 0));
        const mass = agf.reduce((sum, value) => sum + value, 0);
        const leaderShare = mass > 0 ? (agf[0] / mass) * 100 : 0;
        const gap = Number(ranked[0]?.score) - Number(ranked[1]?.score);
        const locked = Number.isFinite(gap) && gap > 6 && (gap >= 12 || leaderShare >= 45);
        return { locked, leaderShare, gap: Number.isFinite(gap) ? gap : null };
      })();
    return {
      locked: Boolean(decision.locked),
      leaderShare: decision.leaderShare,
      gap: decision.gap,
      nearTie: Boolean(decision.nearTie),
      modelLeader: decision.modelLeader !== false
    };
  }

  // Tek at meşruiyeti TEK yerden okunur: v290 doğrulaması veya banko kilidi (kendi kanıtıyla).
  // Slot devri alıcısı (riskDonor) net favori ise (AGF >= %45) tek at meşrudur.
  function isValidatedSingle(pick) {
    return Boolean(pick?.singleEligible) || Boolean(pick?.bankoLocked)
      || (pick?.riskDonor === true && isClearFavorite(pick));
  }

  function isClearFavorite(pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    if (ranked.length <= 1) return false;
    return ranked.some((unit) => Math.max(0, Number(unit?.agf) || 0) >= CLEAR_FAVORITE_AGF);
  }

  function singleFloorOf(pick, chaos = false) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    if (ranked.length <= 1) return 1;
    // Donor (slot devri): net favori ayağı, korunan "2. at" tabanını bırakıp 1 slota inebilir;
    // böylece tasarruf edilen slot bankosuz Maiden ayağına (en az 3 seçim) gider.
    // KURAL B (kaos) ve noSingle yasağı donor için de geçerlidir.
    const donor = pick?.riskDonor === true && pick?.noSingle !== true && !chaos && isClearFavorite(pick);
    let floor = 1;
    const agf = ranked.map((unit) => Math.max(0, Number(unit.agf) || 0));
    const mass = agf.reduce((sum, value) => sum + value, 0);
    if (mass > 0 && !donor) {
      const topTwoShare = ((agf[0] + (agf[1] || 0)) / mass) * 100;
      const marketSecond = [...ranked].sort((a, b) => (Number(b.agf) || 0) - (Number(a.agf) || 0))[1];
      const secondIsMarketSecond = marketSecond && Number(marketSecond.number) === Number(ranked[1]?.number);
      if (topTwoShare >= 60 && secondIsMarketSecond) floor = 2;
    }
    const distance = Number(pick?.distance);
    const surface = String(pick?.surface || '').toLowerCase();
    if (Number.isFinite(distance) && distance >= 1900 && /kum/.test(surface)) {
      let bestHp = -Infinity;
      let bestIndex = -1;
      ranked.forEach((unit, index) => {
        const hp = Number(unit.handicapPoints);
        if (Number.isFinite(hp) && hp > bestHp) {
          bestHp = hp;
          bestIndex = index;
        }
      });
      if (bestIndex >= 0) floor = Math.max(floor, bestIndex + 1);
    }
    // KURAL B: kaos/sürpriz ayağa tek at (banko) yazılmaz. Bütçe tabanı karşılamıyorsa taban
    // en büyükten küçüğe gevşetilir; tek at yalnızca bütçe gerçekten yetmediğinde ve plan
    // "ekonomik / yüksek risk" olarak etiketlendiğinde kullanılır.
    // Maiden satış / overbet / kapsanması zorunlu erken favori ayağı da tek ata inmez.
    if (pick?.noSingle) floor = Math.max(floor, 2);
    if (chaos) floor = Math.max(floor, 2);
    // Kenar koruması (lib/race-edge-protection.js) 1-2 startlı ağır favoride en az 3 seçim
    // isteyebilir; taban yine en fazla listenin uzunluğu kadardır ve bütçe yetmezse
    // optimizeCounts tabanları en büyükten küçüğe gevşetir.
    if (Number(pick?.minPicks) > 1) floor = Math.max(floor, Math.floor(Number(pick.minPicks)));
    // BANKO KİLİDİ (v262): puan farkı + kapsam + piyasa şartları (coupon.isValidatedSingle)
    // sağlanmıyorsa ayağa tek at yazılmaz. İstisna: ayakta tek koşabilir at (yukarıda 1 döner).
    // Banko kilidi (bankoLocked) doğrulanmış tek at sayılır: net üstünlük varsa ayak 1 ata iner
    // ve tasarruf edilen kolonlar `optimizeCounts` içinde zorlu ayaklara aktarılır.
    if (!chaos && !pick?.singleEligible && !pick?.bankoLocked && !donor) floor = Math.max(floor, 2);
    // v329 — DOMİNANT FAVORİ: %70+ AGF ve +12 çekirdek puan farkı olan ayak, model-#2 koruma
    // tabanı / maiden tabanı yüzünden 2 ata çıkarılmaz. Kaos ve noSingle ayaklar ile kenar
    // korumasının gerçek `minPicks` talebi (≥2) bu istisnanın dışındadır.
    if (dominantFavoriteOf(pick).dominant && !chaos && pick?.noSingle !== true && !(Number(pick?.minPicks) > 1)) floor = 1;
    return Math.min(floor, ranked.length);
  }

  function finiteOr(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  // Sıralama NaN-güvenlidir: geçersiz skor -Infinity sayılır (listenin sonuna düşer) ve
  // eşitlik ad + numara + özgün indeksle her zaman çözülür. Önceki kod `Number(undefined)`
  // ile NaN üretiyor, NaN karşılaştırması sıralamayı ortamın sort davranışına bırakıyordu.
  // SIRA TEK KURALI (v330): kupon sırası **kartta gösterilen PUAN** azalan sırada; model payı
  // yalnız eşit puanda eşitlik kırıcıdır. Böylece "PUAN'ı yüksek at neden kuponda arkada"
  // çelişkisi oluşamaz. Ölçüm (290 havuz, kazanan gizli, `npm run coupon:gate`): 4/6+ %48,73 ·
  // 5/6+ %20,73 · 6/6 %4,73 (v328 modelShare-sırası: 48,19 / 19,93 / 4,71) — sıra değişikliği
  // performanstan çalmıyor.
  function rankUnits(units) {
    return (Array.isArray(units) ? units : [])
      .map((unit, index) => ({ unit, index }))
      // v330 — PUAN sütunu ile kupon sırası aynı kaynaktan: birincil anahtar gösterilen PUAN,
      // ikincil anahtar model payı. (Önce modelShare birincildi; 48.9 puanlı at 50.1'in üstüne
      // çıkabiliyor ve kart kendi puanıyla çelişiyordu.)
      .sort((a, b) => finiteOr(b.unit?.score, -Infinity) - finiteOr(a.unit?.score, -Infinity)
        || finiteOr(b.unit?.modelShare, -Infinity) - finiteOr(a.unit?.modelShare, -Infinity)
        || String(a.unit?.name || '').localeCompare(String(b.unit?.name || ''), 'tr-TR')
        || a.index - b.index)
      .map(({ unit }, index) => ({
        ...unit,
        modelRank: index + 1,
        members: (Array.isArray(unit.members) && unit.members.length ? unit.members : [unit])
          .map((horse) => ({ ...horse, modelRank: index + 1 }))
      }));
  }

  // YD morning-line (1)/(2) horses are must-include coupon candidates: keep the model #1 in
  // front and move every must-include unit directly behind it, so a 2-pick floor covers them.
  function promoteRequired(ranked) {
    if (!ranked.some((unit) => unit.mustInclude === true)) return ranked;
    const first = ranked[0];
    const tail = ranked.slice(1);
    const ordered = [first, ...tail.filter((unit) => unit.mustInclude === true), ...tail.filter((unit) => unit.mustInclude !== true)];
    return ordered.map((unit, index) => ({
      ...unit,
      modelRank: index + 1,
      members: (Array.isArray(unit.members) && unit.members.length ? unit.members : [unit])
        .map((horse) => ({ ...horse, modelRank: index + 1 }))
    }));
  }

  function protectLeg(leg) {
    const ranked = promoteRequired(rankUnits(leg?.ranked));
    const findAnchor = (anchor) => (anchor
      ? ranked.findIndex((unit) => ekuri.sameSelection(unit, anchor))
      : -1);
    const favoriteIndex = ranked.findIndex((unit) => unit.marketFavorite);
    const contenderIndex = ranked.findIndex((unit) => unit.marketContender);
    const candidateIndex = findAnchor(leg?.coverageCandidate);
    const marketContenderIndices = ranked
      .map((unit, index) => (unit.marketContender ? index : -1))
      .filter((index) => index >= 0);
    return {
      ...leg,
      ranked,
      difficulty: coupon.classifyRaceDifficulty(ranked),
      marketFavoriteIndex: favoriteIndex,
      marketContenderIndex: contenderIndex,
      marketContenderIndices,
      marketFavorite: favoriteIndex >= 0 ? ranked[favoriteIndex] : leg?.marketFavorite,
      marketContender: contenderIndex >= 0 ? ranked[contenderIndex] : leg?.marketContender,
      coverageCandidate: candidateIndex >= 0 ? ranked[candidateIndex] : leg?.coverageCandidate,
      coverageCandidateIndex: candidateIndex,
      candidateIndex,
      marketFloorApplied: false,
      rankingRule: 'top-n'
    };
  }

  function buildLeg(race, rankedUnits, options = {}) {
    // Cikti / Kosmaz atlar kupona asla girmez: en basta suzulur (puanlama ve secim disi).
    const activeUnits = Array.isArray(rankedUnits)
      ? rankedUnits.filter((unit) => !(unit && unit.scratched === true))
      : rankedUnits;
    let base;
    try {
      base = pipeline.buildCouponLeg(race, activeUnits, options);
    } catch (error) {
      // Keep the model order even when the legacy leg builder fails: the coupon must never
      // silently fall back to a market/list order that can drop the rank-1 horse.
      base = {
        no: race?.no,
        ranked: Array.isArray(activeUnits) ? activeUnits : [],
        marketFavoriteIndex: -1,
        marketContenderIndex: -1,
        marketContenderIndices: [],
        marketFavorite: null,
        marketContender: null,
        coverageCandidate: null,
        coverageCandidateIndex: -1,
        candidateIndex: -1,
        legFallback: true,
        legFallbackReason: error?.message || String(error)
      };
    }
    return protectLeg(base);
  }

  function legsToPicks(openLegs) {
    const legs = Array.isArray(openLegs) ? openLegs : [];
    const picks = pipeline.legsToPicks(legs).map((pick, index) => {
      const race = legs[index]?.race || {};
      const raceText = [race.raceTypeCategory, race.raceType?.label, race.raceType?.key, race.raceType, race.title, race.type]
        .filter((value) => typeof value === 'string')
        .join(' ');
      const maidenClaiming = /maiden|bakire/i.test(raceText) && /sat[ıi]ş|satis|claiming/i.test(raceText);
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      const top = ranked[0];
      const overbet = top?.overbetRisk?.risk === 'Yüksek' || top?.overbetRisk?.preventSingle === true;
      const requiredOutsideTop = ranked.slice(1).some((unit) => unit.mustInclude === true);
      // Genel satış koşusu (maiden şartı aranmaz) ve hazırlıksız uzun ara (KGS >= 90)
      // doğrudan tek-at yasağı üretir; overbetRisk/AGF null olsa bile koruma çalışır.
      const claiming = legs[index]?.race?.foreignClaiming || legs[index]?.race?.claiming || pick?.race?.foreignClaiming || null;
      const claimingAvoidSingle = claiming?.avoidSingle === true || claiming?.isClaiming === true;
      const longBreak = ranked.some((unit) => unit?.preventSingle === true || unit?.longBreakSignal?.preventSingle === true);
      return {
        ...pick,
        singleEligible: Boolean(pick.singleEligible),
        noSingle: Boolean(maidenClaiming || claimingAvoidSingle || longBreak || overbet || requiredOutsideTop),
        raceType: legs[index]?.race?.raceType || legs[index]?.race?.type || legs[index]?.raceType || '',
        distance: Number(legs[index]?.race?.distance) || 0,
        surface: legs[index]?.race?.surface || '',
        fieldSize: Array.isArray(pick.ranked) ? pick.ranked.length : 0
      };
    });
    // Kaos bilgisi tek kaynaktan: `flags` = gerçek piyasa dağınıklığı (v330 etiket kaynağı),
    // `effectiveFlags` = dağınıklık + tek at yasağı (taban/doğrulama matematiği, eskisiyle aynı).
    const chaosInfo = chaosFlagsFor(picks);
    const flags = chaosInfo.flags;
    return picks.map((pick, index) => {
      // v290 BANKO GÜVEN EŞİĞİ (Adım 1): tek at ("Banko ayak") yalnızca dört şartın TAMAMI
      // sağlanırsa yazılır — puan farkı >= 12, maiden/şartlı-1/14+ handikap değil, sahte favori
      // riski yok. Aksi hâlde singleEligible false olur ve taban en az 2 ata çıkar ("Daha net ayak").
      const banko = v290 && v290.bankoConditions ? v290.bankoConditions(legs[index]?.race, pick) : { ok: true, reasons: [] };
      const lock = bankoLockOf(pick);
      const bankoLocked = lock.locked && !flags[index] && !pick.noSingle;
      // v307: kilitli banko ayağı `bankoCandidate` olarak işaretlenir ve dağıtıcı onun
      // genişlemesini geri plana atar. Geniş Maiden/Şartlı 1 ayağı ekstra kolon hakkı alır.
      // Kaos ayaklara ayrıca ağırlık VERİLMEZ: ölçümde (290 havuz, 300 TL) kaos önceliği
      // 5/6+ 20,41 → 18,03 ve 6/6 4,76 → 3,74 düşürdü; kapsam-öncelikli dağıtıcı onları
      // zaten kendi başına besliyor.
      const hardLeg = hardLegOf({ ...pick, raceType: legs[index]?.race?.raceType || legs[index]?.race?.type || pick.raceType, fieldSize: pick.fieldSize });
      const riskTier = !bankoLocked && hardLeg;
      // Banko ayağı tahsiste geri plana atılır — ancak ayakta KORUMALI TABAN yoksa (ör. güçlü
      // favoride model #2 koruması ya da 1900m kum HP tabanı). Korumalı ayağı 1 ata indirmek
      // altın kartta 432 kolonu 324'e düşürüyordu; koruma her zaman önceliklidir.
      const protectiveFloor = singleFloorOf({ ...pick, singleEligible: true, bankoLocked: false }, flags[index] === true);
      const bankoPriority = bankoLocked && protectiveFloor === 1;
      // v329 — dominant favori: dağıtıcı bu ayağa 2. atı geri eklemesin (maxPicks=1) ve
      // tasarruf edilen kolonlar öteki (zorlu/kaos) ayaklara gitsin.
      const dominant = dominantFavoriteOf(pick);
      const dominantSingle = dominant.dominant && !flags[index] && pick.noSingle !== true;
      return {
        ...pick,
        bankoV290: banko,
        bankoLock: lock,
        ...(dominantSingle ? { dominantFavorite: true, dominantFavoriteShare: Math.round(dominant.leaderShare * 10) / 10, maxPicks: 1 } : {}),
        // Kilit yalnız KURAL B'yi ihlal etmeyen ayaklarda geçerlidir (kaos ve noSingle dışarıda).
        bankoLocked,
        // Kilitli banko ayağı "Banko Adayı" olarak da işaretlenir: dağıtıcı 3. atı 0,25 katsayısıyla
        // geri plana atar ve ayak en fazla 3 at taşır; tasarruf zorlu ayağa gider.
        ...(bankoPriority ? { bankoCandidate: true, bankoCandidateShare: lock.leaderShare, allocationTier: 'banko' } : {}),
        ...(riskTier ? { riskLeg: true, riskLegReason: pick.riskLegReason || (flags[index] ? 'Kaos ayak: ekstra kolon' : 'Zorlu ayak: geniş Maiden/Şartlı 1 (ekstra kolon)'), allocationTier: 'hard' } : {}),
        singleEligible: Boolean(pick.singleEligible) && !flags[index] && !pick.noSingle && banko.ok,
        chaosLeg: flags[index]
      };
    });
  }

  // The rule floors are best-effort: when the budget cannot afford them the allocator falls back
  // to one pick per leg instead of refusing the whole pool, so the hard minimum stays one column.
  function getMinimumSafeColumns(picks, chaosFlags) {
    const legs = Array.isArray(picks) ? picks : [];
    const info = Array.isArray(chaosFlags) ? null : chaosFlagsFor(legs);
    const flags = Array.isArray(chaosFlags) ? chaosFlags : (info.effectiveFlags || info.flags);
    return legs.reduce((product, pick, index) => product
      * Math.min(Math.max(1, singleFloorOf(pick, flags[index])), Math.max(1, pick?.ranked?.length || 1)), 1);
  }

  // Coverage-first expansion. Every leg starts at one pick; each step adds the horse that buys
  // the most AGF coverage per extra column, so wide/chaos legs absorb the budget and strong
  // favourites stay at one or two picks. The model order is untouched: the first N horses of a
  // leg are always its top N.
  // Column allocation. Coverage-first and MONOTONE in the budget.
  //
  // The previous greedy re-scored every candidate expansion against the RUNNING total columns
  // (`nextColumns - columns` in the denominator). That made the expansion order depend on the
  // budget ceiling, so a bigger budget could re-rank the steps and SHRINK a leg: measured on the
  // real card, leg 1 had 8 picks at 200 TL, 6 at 300 TL, 8 at 400 TL and 6 at 600 TL, and over
  // 290 archive pools the counts dropped 360 times as the budget grew. Rule A (a higher budget
  // only ever ADDS horses) was therefore violated.
  //
  // The fix keeps the same coverage-first priority but makes the step list budget-independent:
  //   priority = log(cov(k+1)/cov(k)) / log((k+1)/k)   (coverage gain per relative column cost)
  // Steps are consumed in that fixed order and the walk STOPS at the first step that does not
  // fit. Because the order never depends on the budget, a larger ceiling can only continue the
  // same prefix: counts are component-wise non-decreasing in the budget by construction.
  // Skipping an unaffordable step and taking a cheaper one later would fill more columns, but it
  // is exactly what made the plan non-monotone, so it is deliberately not done.
  // ADIM 2b (v307) — BANKO KİLİDİNİ GERÇEKTEN UYGULA + ZORLU AYAĞA YÜKLE.
  // Kilit yalnız TABANI 1'e indiriyordu; kapsam-öncelikli dağıtıcı aynı ayağa 2. atı hemen geri
  // eklediği için orta bütçede (ör. 180 TL) plan [2,2,2,3,3,2] gibi düz yayılıyor ve kartta
  // "Banko: Yok" görünüyordu. Kilitli ayak `bankoCandidate` olarak işaretlenir: dağıtıcı o ayağın
  // genişlemesini 0,25 katsayısıyla geri plana atar (en fazla 3 at) ve tasarruf edilen kolonlar
  // zorlu ayaklara (riskLeg, 2,5 katsayısı) gider. Her iki katsayı da bütçeden bağımsızdır ⇒
  // KURAL A (monotonluk) korunur. Korumalı taban (ör. güçlü favoride model #2) her zaman üstündür.
  function hardLegOf(pick) {
    if (!pick || pick.bankoCandidate) return false;
    const raceText = [pick.raceType, pick.raceClassLabel, pick.raceClass]
      .filter((value) => typeof value === 'string')
      .join(' ')
      .toLocaleLowerCase('tr-TR');
    if (!/maiden|bakire|şartlı\s*1\b|sartli\s*1\b/.test(raceText)) return false;
    // Yalnız GENİŞ Maiden/Şartlı 1 ayağı ekstra kolon alır (ilk-2 AGF payı < %55). Piyasa zaten
    // derişikse kapsam-öncelikli dağıtıcı doğru kararı veriyor; sınıf adına göre zorlamak
    // ölçümde 4/6+ ve 6/6'yı düşürüyordu (290 havuz: 300 TL 5/6+ 21,77 → 19,39).
    const agf = (Array.isArray(pick.ranked) ? pick.ranked : []).map((unit) => Math.max(0, Number(unit.agf) || 0));
    const mass = agf.reduce((sum, value) => sum + value, 0);
    if (!(mass > 0)) return false;
    const topTwoShare = ((agf[0] || 0) + (agf[1] || 0)) / mass * 100;
    return topTwoShare < 55;
  }

  function optimizeCounts(picks, maxColumns, options = {}) {
    const legs = Array.isArray(picks) ? picks : [];
    if (!legs.length) return null;
    const chaos = Array.isArray(options.chaosFlags) && options.chaosFlags.length === legs.length
      ? options.chaosFlags
      : (() => { const info = chaosFlagsFor(legs); return info.effectiveFlags || info.flags; })();
    const baseFloors = legs.map((pick, index) => Math.min(
      Math.max(1, singleFloorOf(pick, chaos[index])),
      Math.max(1, pick?.ranked?.length || 1)
    ));
    // Tabanlar BÜTÇEDEN BAĞIMSIZ olmak zorunda: bütçeye göre taban değiştirmek genişleme
    // dizisinin başlangıcını kaydırır ve KURAL A'yı bozar (ölçüldü: Tampa 240→300 TL'de 4. ayak
    // 4→3 düştü). Ayrıca tabanı koşulsuz 3'e çıkarmak ince (yabancı) kartlarda güvenli tabanı
    // 300 TL'ye fırlatıp 80-240 TL'de kuponu imkânsız kılıyor. Bu yüzden zorlu ayağa yüklenme
    // TABANLA değil, `column-allocation` içindeki sabit `RISK_PRIORITY` çarpanıyla yapılır
    // (bütçeden bağımsız ⇒ KURAL A korunur).
    const floors = baseFloors;
    // TEK ALGORİTMA (v262): lib/column-allocation.js. Adım listesi bütçeden bağımsızdır;
    // bütçeye sığmayan ilk adımda durulur, böylece sayaçlar bütçeyle monoton artar (KURAL A).
    // v307: kilitli banko ayağı `bankoCandidate` olarak işaretlendiği için dağıtıcı onun
    // genişlemesini geri plana atar; ek bir kısıt gerekmez.
    const result = allocation.allocate(legs, maxColumns, floors);
    if (!result) return null;
    return { counts: result.counts, columns: result.columns, chaosFlags: chaos, nextStep: result.nextStep || null };
  }

  function legCoverage(picks, counts) {
    const marketCoverageByLeg = counts.map((count, index) => coupon.marketCoverage(picks[index]?.ranked, count));
    const coverageByLeg = counts.map((count, index) => Math.min(1, (picks[index]?.ranked || [])
      .slice(0, count)
      .reduce((sum, unit) => sum + Math.max(0, Number(unit.modelShare) || 0), 0)));
    const marketMass = picks.map((pick) => (pick?.ranked || [])
      .reduce((sum, unit) => sum + Math.max(0, Number(unit.agf) || 0), 0));
    const marketUsable = marketMass.every((mass) => mass >= MINIMUM_AGF_MASS)
      && marketCoverageByLeg.every((value) => Number.isFinite(value) && value > 0);
    const probabilityByLeg = marketUsable
      ? marketCoverageByLeg.map((value) => Math.min(1, value / 100))
      : coverageByLeg;
    const calibration = marketUsable ? MARKET_CALIBRATION : 1;
    const pickedAgf = counts.map((count, index) => {
      const values = (picks[index]?.ranked || []).slice(0, count)
        .map((unit) => (Array.isArray(unit?.members) && unit.members.length
          ? unit.members.reduce((sum, member) => sum + Math.max(0, Number(member.agf) || 0), 0)
          : Math.max(0, Number(unit?.agf) || 0)))
        .filter((value) => Number.isFinite(value) && value > 0);
      return values.length ? { best: Math.max(...values), worst: Math.min(...values) } : null;
    });
    const payoutRange = marketUsable && pickedAgf.every(Boolean)
      ? {
        best: pickedAgf.reduce((product, leg) => product * (leg.best / 100), 1),
        worst: pickedAgf.reduce((product, leg) => product * (leg.worst / 100), 1)
      }
      : null;
    return {
      marketCoverageByLeg,
      coverageByLeg,
      payoutRange,
      // Olasılık etiketi ile sayı AYNI kaynaktan: marketUsable false ise sayı model kapsamından
      // gelir ve etiket de "model kapsamına göre" demek zorundadır.
      probabilitySource: marketUsable ? 'market' : 'model',
      sixLegProbability: probabilityByLeg.reduce((product, value) => product * value, 1) * calibration
    };
  }

  function verifyPlan(picks, plan, budget, unit) {
    const legs = Array.isArray(picks) ? picks : [];
    const counts = Array.isArray(plan?.counts) ? plan.counts : [];
    if (legs.length !== 6 || counts.length !== legs.length) return { ok: false, error: 'Kupon 6 ayak olmalıdır.' };
    const raceNumbers = legs.map((leg) => Number(leg?.no));
    if (raceNumbers.every(Number.isSafeInteger) && new Set(raceNumbers).size !== raceNumbers.length) {
      return { ok: false, error: 'Kupon ayaklarında tekrarlanan koşu var.' };
    }
    const columns = counts.reduce((product, count) => product * count, 1);
    if (!Number.isSafeInteger(columns) || columns <= 0) return { ok: false, error: 'Kolon sayısı geçersiz.' };
    if (Number.isFinite(Number(plan.columns)) && Number(plan.columns) !== columns) return { ok: false, error: 'Kolon sayısı tutarsız.' };
    const total = Math.round(columns * Number(unit) * 100) / 100;
    if (!Number.isFinite(total) || total < 0) return { ok: false, error: 'Kupon tutarı geçersiz.' };
    if (Number.isFinite(Number(plan.total)) && Math.abs(Number(plan.total) - total) > 0.009) return { ok: false, error: 'Kupon tutarı tutarsız.' };
    if (Number.isFinite(Number(budget)) && Number(budget) > 0 && total > Number(budget) + 1e-9) return { ok: false, error: 'Kupon tutarı bütçeyi aşıyor.' };
    // Bütçe şeffaflığı: kartta yazan kullanılmayan tutar gerçek fark olmalı.
    if (Number.isFinite(Number(budget)) && Number(budget) > 0 && plan.unusedBudget != null) {
      const expectedUnused = Math.round((Number(budget) - total) * 100) / 100;
      if (Math.abs(Number(plan.unusedBudget) - expectedUnused) > 0.01) {
        return { ok: false, error: 'Kullanılmayan bütçe tutarsız (bütçe - tutar).' };
      }
    }
    for (let index = 0; index < legs.length; index += 1) {
      const count = counts[index];
      const ranked = Array.isArray(legs[index].ranked) ? legs[index].ranked : [];
      if (!Number.isInteger(count) || count < 1 || count > ranked.length) return { ok: false, error: `${index + 1}. ayak seçim sayısı geçersiz.` };
      // KURAL B: kaos/sürpriz ayağa tek at (banko) yazılmaz.
      if (Array.isArray(plan.chaosFlags) && plan.chaosFlags[index] && count < 2 && ranked.length > 1) {
        return { ok: false, error: `${index + 1}. ayak kaos/sürpriz ayağı; tek at (banko) yazılamaz.` };
      }
      // At numarası olmayan (no: null) seçim oynanamaz: numarasız hayalet kupon üretilmez.
      for (let slot = 0; slot < count; slot += 1) {
        const unit = ranked[slot];
        const members = Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit];
        for (const member of members) {
          // Program numarası alanları: no / horseNumber / number (scoring.horseNumber ile aynı set).
          const programNumber = member?.no ?? member?.horseNumber ?? member?.number;
          const parsed = Number(programNumber);
          if (programNumber === null || programNumber === undefined || programNumber === ''
            || !Number.isSafeInteger(parsed) || parsed < 1) {
            return { ok: false, error: `${index + 1}. ayakta at numarası (N) okunamayan seçim var; bu kupon oynanamaz.` };
          }
        }
      }
      // Dominant favori kilidi: dağıtıcı bu ayağa maxPicks'ten fazla at yazamaz.
      const maxPicks = Number(picks[index]?.maxPicks);
      if (Number.isFinite(maxPicks) && maxPicks >= 1 && count > maxPicks) {
        return { ok: false, error: `${index + 1}. ayak dominant favori kilidi (en fazla ${maxPicks} at) aşıldı.` };
      }
      // Maiden satış / overbet / kapsanması zorunlu erken favori ayağı tek ata inmez.
      if (count === 1 && ranked.length > 1 && picks[index]?.noSingle) {
        return { ok: false, error: `${index + 1}. ayak (maiden satış / overbet / erken favori) tek ata indirilemez.` };
      }
      // BANKO KİLİDİ: tek at yalnızca doğrulanmış banko adayında (puan farkı >= 12,5 + kapsam
      // düzeltmesi, güçlü piyasa favorisi, lider piyasa favorisi, rakip oranı yeterince uzak).
      if (count === 1 && ranked.length > 1 && !plan.chaosFlags?.[index] && !isValidatedSingle(picks[index])) {
        return { ok: false, error: `${index + 1}. ayak tek ata indirildi ama banko şartları sağlanmıyor.` };
      }
    }
    return { ok: true, columns, total };
  }

  // Kaos bayrağı + zorluk etiketi: iki planlayıcı yolu (varsayılan ve opt-in tam dolgu) AYNI
  // damgayı kullanır; ikinci bir tanım yoktur.
  function stampChaosDifficulty(legs, chaos) {
    legs.forEach((pick, index) => {
      if (!pick || typeof pick !== 'object') return;
      const wide = Boolean(chaos.flags[index]);
      const current = pick.difficulty || {};
      pick.difficulty = wide
        ? { ...current, key: 'chaos', label: 'Kaos ayak', relativeChaos: true, topTwoAgfCoverage: chaos.coverage[index] }
        : { ...current, key: current.key === 'chaos' ? 'hard' : current.key || 'hard', label: current.key === 'chaos' ? 'Zorlu ayak' : current.label || 'Zorlu ayak', relativeChaos: false, topTwoAgfCoverage: chaos.coverage[index] };
    });
  }

  // Plan nesnesi TEK yerde kurulur: sayaçlar, etiket (v290 etiket↔at sayısı kilidi), kapsam,
  // olasılık ve bütçe kullanım bilgisi. Varsayılan ve tam dolgu planı aynı şekli taşır.
  function assemblePlan(legs, counts, chaos, unit, options = {}) {
    const referenceBudget = Number(options.referenceBudget) || 0;
    const columns = counts.reduce((product, count) => product * count, 1);
    const total = Math.round(columns * unit * 100) / 100;
    legs.forEach((pick, index) => { pick.count = counts[index]; });
    // v290 ETİKET <-> AT SAYISI KİLİDİ (Adım 2): etiket yazılan at sayısından türetilir; böylece
    // kart ile kupon asla çelişmez. "Kaos ayak" yalnızca >=4 atta, "Banko ayak" yalnızca 1 atta,
    // "Daha net ayak" 2-3, "Zorlu ayak" 3-4 aralığında görünür.
    legs.forEach((pick, index) => {
      if (!pick || typeof pick !== 'object') return;
      const shaped = pick.difficulty || {};
      const label = v290 && v290.labelForCount
        ? v290.labelForCount(counts[index], {
          chaos: chaos.flags[index],
          // v330: tek at yasağı ayrı etiket — "Kaos ayak" ile karıştırılmaz.
          singleBanned: chaos.singleBanned ? chaos.singleBanned[index] === true : pick.noSingle === true,
          shape: shaped,
          // Tek atlı ayağın nedeni etikete yazılır: doğrulanmış banko mu, bütçe zorlaması mı,
          // sahadaki tek at mı? Kupon matematiği değişmez, yalnız etiket doğru kaynağı söyler.
          validated: isValidatedSingle(pick),
          onlyOneHorse: (pick.ranked?.length || 0) === 1
        })
        : null;
      if (label) pick.difficulty = { ...shaped, key: label.key, label: label.label };
    });
    const coverage = legCoverage(legs, counts);
    const nextStep = options.nextStep
      ? {
        leg: options.nextStep.index + 1,
        from: options.nextStep.from,
        to: options.nextStep.to,
        columns: options.nextStep.columns,
        cost: Math.round(options.nextStep.columns * unit * 100) / 100
      }
      : null;
    return {
      counts,
      columns,
      total,
      maxColumns: options.maxColumns,
      minimumColumns: options.minimumColumns,
      referenceBudget,
      budgetExceeded: referenceBudget > 0 && total > referenceBudget,
      budgetNarrowed: counts.some((count, index) => count < (legs[index]?.ranked?.length || 0)),
      budgetCoverageLimited: false,
      // Doğrulama (verifyPlan) `chaosFlags` üzerinden çalışır: dağınıklık + tek at yasağı.
      chaosFlags: (chaos.numericFlags || chaos.flags).slice(),
      // Etiket/gösterim: yalnız gerçek piyasa dağınıklığı (v330).
      chaosLegs: chaos.flags.map((flag, index) => (flag ? index + 1 : null)).filter(Boolean),
      singleBannedLegs: (Array.isArray(chaos.singleBanned) ? chaos.singleBanned : [])
        .map((flag, index) => (flag ? index + 1 : null)).filter(Boolean),
      bankoLegs: counts.map((count, index) => (count === 1 ? index + 1 : null)).filter(Boolean),
      ...coverage,
      rankingRule: 'top-n',
      mode: 'break',
      breakMode: true,
      // BÜTÇE ŞEFFAFLIĞI (P0-1): kullanılmayan tutar ve KURAL A yürüyüşünün durduğu adım.
      unusedBudget: referenceBudget > 0 ? Math.max(0, Math.round((referenceBudget - total) * 100) / 100) : null,
      nextStep,
      ...(options.extra || {})
    };
  }

  // OPSİYONEL TAM DOLGU (P0-1, varsayılan KAPALI). Hedef bütçeye en yakın yüksek kapsamlı
  // dağıtım: `optimizeCouponCounts` tohumu + `fillAllocate` (sığmayan adımı atlar). KURAL A bu
  // modda bilinçli olarak feda edilir; varsayılan plan hâlâ `planProtected`tır.
  function fullFillPlan(picks, budget, unit, options = {}) {
    if (!Number.isFinite(unit) || unit <= 0) return null;
    const legs = Array.isArray(picks) ? picks : [];
    if (!legs.length) return null;
    if (legs.some((pick) => !Array.isArray(pick?.ranked) || !pick.ranked.length)) return null;
    const referenceBudget = Number.isFinite(Number(budget)) && Number(budget) > 0 ? Number(budget) : 0;
    // Bütçe yoksa tam dolgu anlamsızdır; varsayılan (sınırsız) plana düşülür.
    if (!(referenceBudget > 0)) return null;
    const rawColumnLimit = referenceBudget / unit;
    const maxColumns = Math.floor(rawColumnLimit + Number.EPSILON * Math.max(1, Math.abs(rawColumnLimit)) * 4);
    const chaos = chaosFlagsFor(legs);
    // Sayı/doğrulama tarafı `numericChaos` kullanır (dağınıklık + tek at yasağı = eski davranış).
    // Etiket tarafı yalnız `chaos.flags` (gerçek piyasa dağınıklığı) görür: v330.
    const numericChaos = chaos.effectiveFlags || chaos.flags;
    stampChaosDifficulty(legs, chaos);
    const minimumColumns = getMinimumSafeColumns(legs, numericChaos);
    if (maxColumns < minimumColumns) return null;
    const floors = legs.map((pick, index) => Math.min(
      Math.max(1, singleFloorOf(pick, numericChaos[index])),
      Math.max(1, pick?.ranked?.length || 1)
    ));
    // Tohum: tek at cezasız en yüksek kapsamlı başlangıç (maxSingles = 0 ⇒ KURAL B ihlali yok).
    let seedCounts = null;
    try {
      const seed = coupon.optimizeCouponCounts(legs, maxColumns, 0, false);
      if (seed && Array.isArray(seed.counts) && seed.counts.length === legs.length) seedCounts = seed.counts;
    } catch (error) {
      seedCounts = null;
    }
    const filled = allocation.fillAllocate(legs, maxColumns, floors, seedCounts);
    if (!filled) return null;
    const plan = assemblePlan(legs, filled.counts, chaos, unit, {
      maxColumns,
      minimumColumns,
      referenceBudget,
      extra: { fullFill: true, mode: 'fullfill', fillSeed: seedCounts ? 'optimizeCouponCounts' : 'floors' }
    });
    const verification = verifyPlan(legs, plan, budget, unit);
    if (!verification.ok) return null;
    return {
      ok: true,
      plan,
      selectedMode: 'fullfill',
      modeReason: `Bütçeyi tam doldur (maksimum kapsam): kolonlar hedef bütçeye kadar kullanıldı (${plan.columns} kolon / ${plan.total.toFixed(2)} TL). Bu modda bütçe artışı sayaçları tek yönlü artırmayabilir (KURAL A varsayılan planda korunur).`,
      modeSelection: { mode: 'fullfill', reason: 'Kullanıcı “Bütçeyi tam doldur” seçeneğini açtı.', metrics: null },
      verification
    };
  }

  function planProtected(picks, budget, unit, options = {}) {
    if (!Number.isFinite(unit) || unit <= 0) return { ok: false, error: 'Kolon fiyatı sıfırdan büyük olmalıdır.' };
    const legs = Array.isArray(picks) ? picks : [];
    if (!legs.length) return { ok: false, error: 'Kupon için ayak bulunamadı.' };
    if (legs.some((pick) => !Array.isArray(pick?.ranked) || !pick.ranked.length)) {
      return { ok: false, error: 'Açık ayaklardan birinde koşabilir at bulunamadı.' };
    }
    const referenceBudget = Number.isFinite(Number(budget)) && Number(budget) > 0 ? Number(budget) : 0;
    const rawColumnLimit = referenceBudget > 0 ? referenceBudget / unit : Number.POSITIVE_INFINITY;
    const maxColumns = Number.isFinite(rawColumnLimit)
      ? Math.floor(rawColumnLimit + Number.EPSILON * Math.max(1, Math.abs(rawColumnLimit)) * 4)
      : Number.MAX_SAFE_INTEGER;
    // Kaos/sürpriz ayaklar havuzun piyasa bakımından en dağınık iki ayağıdır; kart etiketi de
    // bu kümeyi gösterir, böylece "kaos" yazan bir ayak kuponda tek ata inmez.
    const chaos = chaosFlagsFor(legs);
    // Sayı/doğrulama tarafı `numericChaos` kullanır (dağınıklık + tek at yasağı = eski davranış).
    // Etiket tarafı yalnız `chaos.flags` (gerçek piyasa dağınıklığı) görür: v330.
    const numericChaos = chaos.effectiveFlags || chaos.flags;
    stampChaosDifficulty(legs, chaos);
    const minimumColumns = getMinimumSafeColumns(legs, numericChaos);
    const floorCost = Math.round(minimumColumns * unit * 100) / 100;
    if (maxColumns < minimumColumns) {
      return {
        ok: false,
        error: `Girilen bütçe güvenli tabanı karşılamıyor; en az ${floorCost.toFixed(2)} TL (${minimumColumns} kolon) gerekir.`,
        maxColumns,
        minimumColumns,
        referenceBudget,
        chaosFlags: numericChaos
      };
    }
    const allocation = optimizeCounts(legs, maxColumns, { chaosFlags: numericChaos });
    if (!allocation) {
      return {
        ok: false,
        error: `Girilen bütçe güvenli tabanı karşılamıyor; en az ${floorCost.toFixed(2)} TL (${minimumColumns} kolon) gerekir.`,
        maxColumns,
        minimumColumns,
        referenceBudget,
        chaosFlags: numericChaos
      };
    }
    const plan = assemblePlan(legs, allocation.counts, { ...chaos, numericFlags: numericChaos }, unit, {
      maxColumns,
      minimumColumns,
      referenceBudget,
      nextStep: allocation.nextStep || null
    });
    const verification = verifyPlan(legs, plan, budget, unit);
    if (!verification.ok) return { ok: false, error: `Kupon doğrulanamadı: ${verification.error}` };
    return {
      ok: true,
      plan,
      selectedMode: 'guarded',
      modeReason: 'Kupon koruması: model sıralaması sabit; kolonlar en geniş/kaos ayağa yığılır, güçlü favoriler tek-iki ata iner.',
      modeSelection: { mode: 'guarded', reason: 'Koruma kuralları açık.', metrics: null },
      verification
    };
  }

  function planCoupon(picks, budget, unit, mode = 'auto', options = {}) {
    try {
      // OPSİYONEL TAM DOLGU (P0-1): varsayılan KAPALI. Açıksa hedef bütçeye en yakın yüksek
      // kapsamlı plan üretilir; üretilemezse (taban yetmiyor, doğrulama geçmiyor) sessizce
      // varsayılan korumalı plana düşülür ve plan.fullFill yokluğu bunu söyler.
      if (options.fullFill === true) {
        const filled = fullFillPlan(picks, budget, unit, options);
        if (filled && filled.ok) return filled;
      }
      return planProtected(picks, budget, unit, options);
    } catch (error) {
      return {
        ok: false,
        error: `Kupon koruma katmanı hesaplanamadı: ${error?.message || String(error)}`,
        fallback: true
      };
    }
  }

  // Cross-call guard: the protected planner is monotone by construction, but a future change
  // must not silently shrink a leg when the budget grows. The UI can log or refuse this.
  function budgetScalingViolations(previousCounts, nextCounts) {
    const previous = Array.isArray(previousCounts) ? previousCounts : [];
    const next = Array.isArray(nextCounts) ? nextCounts : [];
    return next.map((count, index) => ({
      index,
      previous: Number(previous[index]),
      next: Number(count)
    })).filter((entry) => Number.isFinite(entry.previous) && Number.isFinite(entry.next) && entry.next < entry.previous);
  }

  return {
    isChaos,
    singleFloorOf,
    bankoLockOf,
    isValidatedSingle,
    isClearFavorite,
    CLEAR_FAVORITE_AGF,
    topTwoAgfCoverage,
    chaosFlagsFor,
    CHAOS_LEG_COUNT,
    rankUnits,
    protectLeg,
    buildLeg,
    legsToPicks,
    getMinimumSafeColumns,
    assemblePlan,
    optimizeCounts,
    planProtected,
    fullFillPlan,
    planCoupon,
    verifyPlan,
    budgetScalingViolations
  };
});
