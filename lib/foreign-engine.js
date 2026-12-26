// ============================================================================
// v321.0 — İZOLE YABANCI YARIŞ MOTORU (FOREIGN_ENGINE_LOCK)
//
// Yerli çekirdeğe (scoring.js, coupon-protection.js, column-allocation.js, eküri,
// KURAL A bütçe hesabı, arşiv modülleri) HİÇ dokunmaz. Yalnız `isForeign === true`
// olan kartlarda devreye girer; yerli kartta girdiyi AYNI referansla döndürür.
//
// Dört kural:
//   1. Gny otoritesi: HP ağırlığı %60 düşürülür; Gny >= 900 (ör. 999.99) "yurt dışı
//      oranı henüz açılmamış" sayılır ve AGF + Son 6'ya dönülür. Geçerli Gny <= 3.50
//      en yüksek taban puanı, Gny <= 5.50 güçlü ikincil bonus alır (AGF 4./5. olsa
//      bile havuzun üst sıralarına taşınır).
//   2. HP = 0 koruması: yabancıda HP 0/boş ceza almaz; geçerli Gny <= 4.50 ise
//      "ilk kez start alan güçlü tay" bonusu alır.
//   3. KGS yumuşatma: 60+ gün ara cezası %75 azaltılır; 60-180 gün arası ve geçerli
//      Gny <= 6.00 olan atlara KGS cezası kesilmez.
//   4. Veri eksik modu / satış koşusu kalkanı: bu ayaklar "Daha net/Tek" sınıfına
//      girmez; bütçe elverdiğince en az 3-4 at taranır. Tek/Banko yalnızca sahadaki AGF
//      payı %55 ve üstü olan lider için yazılır (v350; kör test: 328 koşuda %55,5 isabet).
//      Eski şart (Gny <= 2.20 ve AGF >= %35) gerçek arşivde yalnız %44 tutuyordu.
//
// Modül DOM/ağ/depolama/Math.random kullanmaz; deterministiktir.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../scoring'));
  else root.RaceForeignEngine = factory(root.RaceScoring);
})(typeof globalThis === 'undefined' ? this : globalThis, function (scoring) {
  const VERSION = 'foreign-engine-1.2.0';
  const TR_COUNTRY = /^(?:tr|turkiye|turkey)$/;

  const HP_WEIGHT_CUT = 0.6;
  const ODDS_PENDING_MIN = 900;
  const PRIMARY_ODDS_MAX = 3.5;
  const SECONDARY_ODDS_MAX = 5.5;
  const HP_ZERO_ODDS_MAX = 4.5;
  const KGS_SOFT_ODDS_MAX = 6.0;
  const KGS_MIN_DAYS = 60;
  const KGS_SOFT_WINDOW = [60, 180];
  const KGS_NOMINAL_PENALTY = 6;
  const KGS_SOFT_FACTOR = 0.25;
  const SECONDARY_BONUS = 6;
  const HP_ZERO_BONUS = 5;
  const POOL_LIFT_TOP = 3;
  const PRIMARY_LIFT = 6;
  const SECONDARY_LIFT = 2;
  const DOMINANT_AGF_MIN = 55;
  // Yabancı kartta kural bonus/cezalarının TOPLAM tavanı (puan).
  const RULE_TOTAL_CAP = 5;
  const SHIELD_MIN_PICKS = 3;
  const SHIELD_MAX_PICKS = 4;

  // v321.1 — Yabancı yarış mikro-robotları. Hepsi yalnız `isForeign === true` kartta
  // çalışır; yerli kartta INACTIVE döner ve hiçbir puan/kupon kuralına dokunmaz.
  const FOREIGN_BOTS = [
    {
      id: 'gny-otorite',
      name: 'GnyOtoriteBot',
      label: 'Gny Otorite Robotu · AKTİF',
      inactiveLabel: 'Gny Otorite Robotu · INACTIVE',
      rule: 'Gny <= 3.50 / <= 5.50 favori koruması; Gny >= 900 (999.99) → AGF + Son 6 yedeği'
    },
    {
      id: 'satis-kalkan',
      name: 'SatisKalkanBot',
      label: 'Satış & Kaos Kalkanı Robotu · AKTİF',
      inactiveLabel: 'Satış & Kaos Kalkanı Robotu · INACTIVE',
      rule: 'SATIŞ/MAIDEN SATIŞ veya veri eksik modu → tek at yasağı, 3-5 at taraması'
    },
    {
      id: 'ilk-tay',
      name: 'IlkTayBot',
      label: 'İlk Tay (HP=0) Keşif Robotu · AKTİF',
      inactiveLabel: 'İlk Tay (HP=0) Keşif Robotu · INACTIVE',
      rule: 'HP = 0 + Gny <= 4.50 → ceza yok, hazır tay bonusu'
    },
    {
      id: 'yabanci-kgs',
      name: 'YabanciKgsBot',
      label: 'Yabancı KGS Tolerans Robotu · AKTİF',
      inactiveLabel: 'Yabancı KGS Tolerans Robotu · INACTIVE',
      rule: '60-180 gün ara + Gny <= 6.00 → yerli KGS cezası kesilmez'
    },
    {
      id: 'kulvar-pist',
      name: 'KulvarPistBot',
      label: 'Kulvar & Pist Uyum Robotu · AKTİF',
      inactiveLabel: 'Kulvar & Pist Uyum Robotu · INACTIVE',
      rule: '1400m altı Start >= 11 dış kulvar törpülenir; Start 2-7 ve Off Turf/Tapeta/Sentetik değişimi sigortalanır'
    }
  ];

  // Yabancı kartta veri taşımayan (o kartlarda boş) çekirdek ölçütler. HP (rating)
  // sıfırlanmaz: kural 1 gereği %60 düşürülür, %40 kalır.
  const ZEROED_WEIGHTS = [
    'classHistory', 'groupFit', 'timeFit', 'distanceFit', 'trackFit', 'drawFit',
    'jockeyPairFit', 'pedigree', 'dosageDistanceFit', 'rivalFit', 'venueFit',
    'weatherFit', 'restFit', 'tackFit', 'speed', 'workoutFit', 'marketMovementFit'
  ];

  function fold(value) {
    return String(value || '')
      .toLocaleUpperCase('tr-TR')
      .replace(/İ/g, 'I')
      .replace(/Ş/g, 'S')
      .replace(/Ğ/g, 'G')
      .replace(/Ü/g, 'U')
      .replace(/Ö/g, 'O')
      .replace(/Ç/g, 'C')
      .replace(/[^A-Z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function numeric(value) {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(String(value).replace('%', '').replace(',', '.').trim());
    return Number.isFinite(parsed) ? parsed : null;
  }

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function horseNumber(horse) {
    const value = Number(horse?.horseNumber ?? horse?.number ?? horse?.no);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  function isScratched(horse) {
    if (!horse) return false;
    if (horse.scratched === true || horse.isScratched === true) return true;
    return /kosmaz/i.test(fold(horse.name));
  }

  // Yabancı kart: ülke kodu TR değilse, kart foreignCard ise veya çağıran açıkça
  // `foreign: true` verdiyse. Yerli kartta her zaman false.
  function isForeignRace(race, options = {}) {
    if (options?.enabled === false) return false;
    if (options?.foreign === true) return true;
    if (race?.foreignCard === true) return true;
    const code = String(race?.countryCode || race?.country || '').trim();
    if (!code) return false;
    return !TR_COUNTRY.test(fold(code).replace(/[^A-Z]/g, '').toLowerCase());
  }

  function oddsOf(horse) {
    const direct = numeric(horse?.odds);
    if (direct !== null && direct > 0) return direct;
    return numeric(horse?.oddsRaw);
  }

  // 999.99 gibi yer tutucular "kötü ganyan" değil, "yurt dışı oranı henüz açılmamış"tır.
  function isOddsPending(horse) {
    const raw = numeric(horse?.oddsRaw);
    const direct = numeric(horse?.odds);
    return (raw !== null && raw >= ODDS_PENDING_MIN) || (direct !== null && direct >= ODDS_PENDING_MIN);
  }

  function validOdds(horse) {
    const odds = oddsOf(horse);
    if (odds === null) return null;
    return odds > 1 && odds < ODDS_PENDING_MIN ? odds : null;
  }

  // Hangi ölçüt gerçekten veri taşıyor? (kapsama % = özelliği sonlu olan at oranı)
  function featureCoverage(list) {
    const units = (Array.isArray(list) ? list : []).filter((unit) => unit && !isScratched(unit));
    const coverage = {};
    if (!units.length) return coverage;
    const keys = new Set();
    for (const unit of units) {
      const features = unit?.features && typeof unit.features === 'object' ? unit.features : {};
      Object.keys(features).forEach((key) => keys.add(key));
    }
    for (const key of keys) {
      const present = units.filter((unit) => Number.isFinite(Number(unit?.features?.[key]))).length;
      coverage[key] = (present / units.length) * 100;
    }
    return coverage;
  }

  function hpOf(horse) {
    return numeric(horse?.handicapPoints ?? horse?.hp);
  }

  function kgsOf(horse) {
    return numeric(horse?.daysSinceLastRace ?? horse?.kgs ?? horse?.restDays);
  }

  function agfOf(horse) {
    return numeric(horse?.agf);
  }

  // HP ağırlığını %60 düşürür; kalan kütleyi piyasa (AGF+Gny) %60 / Son 6 formu %40
  // olarak dağıtır. Yabancı kartta veri taşımayan ölçütler sıfırlanır. Girdi değişmez.
  // v346 — KOŞULLU AĞIRLIK SIFIRLAMA: eskiden liste koşulsuz sıfırlanıyordu; yabancı kartta
  // derece/mesafe/pist verisi VARSA bile ağırlıkları atılıyordu. Artık bir ölçüt yalnız
  // GERÇEKTEN veri taşımıyorsa (kapsama %0) çıkarılır. `options.coverage` verilmezse eski
  // davranış (tüm liste) korunur (geriye uyum).
  function adjustedWeights(weights, options = {}) {
    const source = weights && typeof weights === 'object' ? weights : (scoring?.BASE_WEIGHTS || {});
    const next = { ...source };
    const coverage = options && typeof options.coverage === 'object' ? options.coverage : null;
    const hasData = (key) => {
      if (!coverage) return false;
      const value = Number(coverage[key]);
      return Number.isFinite(value) && value > 0;
    };
    let mass = 0;
    for (const key of ZEROED_WEIGHTS) {
      const value = Math.max(0, Number(next[key]) || 0);
      if (coverage && hasData(key)) continue;
      mass += value;
      next[key] = 0;
    }
    const rating = Math.max(0, Number(next.rating) || 0);
    const removedHp = rating * HP_WEIGHT_CUT;
    next.rating = rating - removedHp;
    mass += removedHp;
    if (mass > 0) {
      next.market = (Number(next.market) || 0) + mass * 0.6;
      next.form = (Number(next.form) || 0) + mass * 0.4;
    }
    return next;
  }

  // v322.0 — her yabancı robotun KENDİ hata sınırı. Bir kural hata verirse yalnız o
  // kural atlanır; diğer kurallar ve puanlama devam eder. `failed` listesi rapora yazılır.
  function safeRule(id, fn, ctx, failed) {
    try {
      fn(ctx);
    } catch (error) {
      failed.push(id);
      ctx.reasons.push(`${id}-rule-failed`);
    }
  }

  function ruleTier(ctx) {
    if (ctx.pending) {
      ctx.reasons.push('gny-pending');
      return;
    }
    if (ctx.odds === null) return;
    if (ctx.odds <= PRIMARY_ODDS_MAX) { ctx.tier = 'primary'; ctx.reasons.push('gny<=3.5'); }
    else if (ctx.odds <= SECONDARY_ODDS_MAX) { ctx.tier = 'secondary'; ctx.reasons.push('gny<=5.5'); }
  }

  function ruleHpZero(ctx) {
    const hp = hpOf(ctx.horse);
    ctx.zeroHp = hp === null || hp === 0;
    if (ctx.zeroHp) ctx.reasons.push('hp-zero-no-penalty');
    if (ctx.zeroHp && ctx.odds !== null && ctx.odds <= HP_ZERO_ODDS_MAX) {
      ctx.score += HP_ZERO_BONUS;
      ctx.reasons.push('hp-zero-ready');
    }
  }

  function ruleSecondary(ctx) {
    if (ctx.tier !== 'secondary') return;
    ctx.score += SECONDARY_BONUS;
    ctx.reasons.push('gny-secondary-bonus');
  }

  function ruleKgs(ctx) {
    const kgs = kgsOf(ctx.horse);
    if (kgs === null || kgs < KGS_MIN_DAYS) return;
    const softWindow = ctx.odds !== null && ctx.odds <= KGS_SOFT_ODDS_MAX
      && kgs >= KGS_SOFT_WINDOW[0] && kgs <= KGS_SOFT_WINDOW[1];
    if (softWindow) {
      ctx.kgsPolicy = 'soft-window';
      ctx.reasons.push('kgs-no-penalty');
      return;
    }
    ctx.score -= KGS_NOMINAL_PENALTY * KGS_SOFT_FACTOR;
    ctx.kgsPolicy = 'softened';
    ctx.reasons.push('kgs-75-softened');
  }

  // v322.0 — KulvarPistBot: kısa mesafede dış kulvar törpülenir, dengeli start ve
  // pist değişimi sigortalanır. Yer tutucu oran (999.99) sahte oran sayılmaz.
  function ruleKulvarPist(ctx) {
    const stall = numeric(ctx.horse?.startStall ?? ctx.horse?.stall ?? ctx.horse?.gate);
    const distance = numeric(ctx.race?.distance);
    const surfaceText = fold([ctx.race?.surface, ctx.race?.trackCondition, ctx.race?.surfaceChange].filter(Boolean).join(' '));
    if (distance !== null && distance < 1400 && stall !== null && stall >= 11) {
      ctx.score -= 2;
      ctx.reasons.push('kulvar-dis-11+');
    } else if (stall !== null && stall >= 2 && stall <= 7) {
      ctx.score += 1;
      ctx.reasons.push('kulvar-balanced');
    }
    if (/off turf|tapeta|sentetik|synthetic/.test(surfaceText)) {
      ctx.score += 1;
      ctx.reasons.push('pist-uyum');
    }
    const raw = numeric(ctx.horse?.oddsRaw);
    if (ctx.odds === null && raw !== null && raw >= ODDS_PENDING_MIN) {
      ctx.reasons.push('odds-pending-no-fake');
    }
  }

  function scoreHorse(horse, weights, race = null) {
    const features = horse?.features && typeof horse.features === 'object' ? horse.features : {};
    const result = scoring.weightedFeatureScore(features, weights, weights, horse?.marketAgreement);
    const initial = Number(result.score);
    const ctx = {
      horse,
      race: race || {},
      score: Number.isFinite(initial) ? initial : 50,
      reasons: [],
      odds: validOdds(horse),
      pending: isOddsPending(horse),
      tier: 'none',
      zeroHp: false,
      kgsPolicy: 'none',
      failed: []
    };
    safeRule('gny-otorite', ruleTier, ctx, ctx.failed);
    safeRule('ilk-tay', ruleHpZero, ctx, ctx.failed);
    safeRule('gny-otorite', ruleSecondary, ctx, ctx.failed);
    safeRule('yabanci-kgs', ruleKgs, ctx, ctx.failed);
    safeRule('kulvar-pist', ruleKulvarPist, ctx, ctx.failed);
    // v346 BONUS TAVANI: kural bonus/cezaları tek bir toplam tavanla sınırlanır (yerli
    // karttaki ±4 yan sinyal kuralının yabancı karşılığı). Kontrolsüz +6/+8 birikmesi biter.
    const rawDelta = ctx.score - (Number.isFinite(initial) ? initial : 50);
    if (Math.abs(rawDelta) > RULE_TOTAL_CAP) {
      ctx.score = (Number.isFinite(initial) ? initial : 50) + Math.sign(rawDelta) * RULE_TOTAL_CAP;
      ctx.reasons.push('bonus-cap');
    }
    return {
      score: clamp(ctx.score, 0, 100),
      rawScore: result.rawScore,
      coverage: result.coverage,
      odds: ctx.odds,
      pending: ctx.pending,
      tier: ctx.tier,
      zeroHp: ctx.zeroHp,
      kgsPolicy: ctx.kgsPolicy,
      reasons: ctx.reasons,
      failedRules: ctx.failed
    };
  }

  function sortKey(entry) {
    const odds = entry.meta.odds === null ? Number.POSITIVE_INFINITY : entry.meta.odds;
    const agf = agfOf(entry.horse);
    return [odds, -(agf === null ? 0 : agf), String(entry.horse?.name || ''), horseNumber(entry.horse) ?? Number.MAX_SAFE_INTEGER];
  }

  function compareBy(a, b) {
    const left = sortKey(a);
    const right = sortKey(b);
    if (left[0] !== right[0]) return left[0] - right[0];
    if (left[1] !== right[1]) return left[1] - right[1];
    const name = left[2].localeCompare(right[2], 'tr-TR');
    if (name) return name;
    return left[3] - right[3];
  }

  // Yabancı sıralamayı yeniden puanlar: HP %60 düşük, Gny/AGF/Son 6 ağırlıklı; kural
  // 1-3 bonus/cezaları uygulanır. Gny <= 3.50 atlar en üst tabana, Gny <= 5.50 ve
  // HP=0 + Gny <= 4.50 atlar havuzun ilk 4 sırasına çekilir. modelShare aynı puanla
  // yeniden hesaplanır; dizi modelShare azalan sırada döner.
  function applyToRanked(race, ranked, options = {}) {
    const list = Array.isArray(ranked) ? ranked : [];
    if (options?.enabled === false || !list.length) return ranked;
    if (!isForeignRace(race, options)) return ranked;
    const weights = adjustedWeights(options.weights || scoring?.BASE_WEIGHTS || {}, { coverage: featureCoverage(list) });
    const entries = list.map((horse) => ({ horse, meta: scoreHorse(horse, weights, race) }));
    const active = entries.filter((entry) => !isScratched(entry.horse));
    const primary = active.filter((entry) => entry.meta.tier === 'primary').sort(compareBy);
    if (primary.length) {
      // v346 SINIRLI TERFİ: Gny <= 3.50 at ZORLA "diğerlerinin üstüne" çekilmez. Puanı
      // yalnız en fazla +PRIMARY_LIFT kadar artar ve sahanın en iyi puanını en fazla
      // PRIMARY_LIFT kadar geçebilir; model sıralaması ezilmez.
      const othersMax = Math.max(0, ...active.filter((entry) => entry.meta.tier !== 'primary').map((entry) => entry.meta.score));
      primary.forEach((entry, index) => {
        const lift = Math.min(entry.meta.score + PRIMARY_LIFT, othersMax + PRIMARY_LIFT - index * 0.1);
        if (lift > entry.meta.score) entry.meta.score = lift;
        entry.meta.poolLift = 'primary';
      });
    }
    const secondary = active
      .filter((entry) => entry.meta.tier === 'secondary' || (entry.meta.zeroHp && entry.meta.odds !== null && entry.meta.odds <= HP_ZERO_ODDS_MAX))
      .filter((entry) => entry.meta.poolLift !== 'primary')
      .sort(compareBy);
    if (secondary.length && active.length > POOL_LIFT_TOP) {
      const sorted = [...active].sort((a, b) => b.meta.score - a.meta.score);
      const threshold = sorted[POOL_LIFT_TOP - 1]?.meta.score ?? sorted[sorted.length - 1]?.meta.score ?? 0;
      // İkincil grup, kendi dışındaki (primary olmayan) en yüksek puanın üstüne çekilir;
      // böylece Gny <= 5.50 atı AGF'de 4./5. olsa bile havuzun ilk sıralarına girer.
      const outside = active.filter((entry) => entry.meta.tier !== 'primary' && !secondary.includes(entry));
      const outsideMax = outside.length ? Math.max(...outside.map((entry) => entry.meta.score)) : threshold;
      const base = Math.max(threshold, outsideMax);
      secondary.forEach((entry, index) => {
        const lift = Math.min(100, base + SECONDARY_LIFT - index * 0.05);
        if (lift > entry.meta.score) entry.meta.score = lift;
        entry.meta.poolLift = entry.meta.poolLift || 'secondary';
      });
    }
    const withScores = entries.map(({ horse, meta }) => {
      const finalScore = round1(clamp(meta.score, 0, 100));
      return {
        ...horse,
        score: finalScore,
        adjustedScore: finalScore,
        foreignEngine: {
          version: VERSION,
          score: finalScore,
          odds: meta.odds,
          oddsPending: meta.pending,
          gnyTier: meta.tier,
          hpZero: meta.zeroHp,
          kgsPolicy: meta.kgsPolicy,
          reasons: meta.reasons,
          failedRules: meta.failedRules || [],
          poolLift: meta.poolLift || null
        }
      };
    });
    let shares = [];
    try {
      shares = scoring.theoreticalWinProbabilities(withScores, weights);
    } catch {
      shares = withScores.map(() => 1 / withScores.length);
    }
    const total = shares.reduce((sum, value) => sum + (Number(value) || 0), 0) || 1;
    const scored = withScores.map((horse, index) => ({
      ...horse,
      modelShare: (Number(shares[index]) || 0) / total
    }));
    scored.sort((a, b) => (Number(b.modelShare) || 0) - (Number(a.modelShare) || 0)
      || (Number(b.score) || 0) - (Number(a.score) || 0)
      || String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR')
      || (horseNumber(a) ?? Number.MAX_SAFE_INTEGER) - (horseNumber(b) ?? Number.MAX_SAFE_INTEGER));
    if (Array.isArray(ranked) && ranked.marketFirst === true) scored.marketFirst = true;
    scored.foreignFailedRules = [...new Set(entries.flatMap((entry) => entry.meta.failedRules || []))];
    return scored;
  }

  function raceOf(entry) {
    if (!entry) return {};
    return entry.race && typeof entry.race === 'object' ? entry.race : entry;
  }

  function isClaimingRace(race) {
    if (race?.foreignClaiming?.isClaiming === true || race?.claiming?.isClaiming === true) return true;
    const text = fold([race?.raceTypeCategory, race?.raceType?.label, race?.raceType?.key, race?.raceType, race?.title, race?.type, race?.foreignClaiming?.label]
      .filter((value) => typeof value === 'string')
      .join(' '));
    return /satis|claiming|sales/.test(text.toLowerCase());
  }

  // Veri eksik modu (yabancı kart) veya satış/claiming koşusu: ayak kalkan altındadır.
  function isShieldRace(race, options = {}) {
    if (isClaimingRace(race)) return true;
    if (options?.thinData === false) return false;
    return isForeignRace(race, options);
  }

  function dominantLeader(pick) {
    const leader = Array.isArray(pick?.ranked) ? pick.ranked[0] : null;
    // Oranı AGF'siyle çelişen şişkin favoriye (tuzak) tek at yazılmaz.
    if (!leader || isScratched(leader) || leader.overbetRisk?.preventSingle === true) return null;
    const values = pick.ranked.filter((unit) => !isScratched(unit)).map((unit) => Math.max(0, agfOf(unit) ?? 0));
    const mass = values.reduce((sum, value) => sum + value, 0);
    const agf = agfOf(leader);
    if (agf === null || mass < 50 || agf < Math.max(...values)) return null;
    return (agf / mass) * 100 >= DOMINANT_AGF_MIN ? leader : null;
  }

  // KURAL 4: kalkan ayaklarına tek at yasak, bütçe elverdikçe 3-4 at taranır. Tabanlar
  // bütçeye göre hesaplanır (bütçe yetmiyorsa 2'de kalır) ve deterministiktir.
  function applyToPicks(races, picks, options = {}) {
    const legs = Array.isArray(picks) ? picks : [];
    if (options?.enabled === false || !legs.length) return picks;
    const raceList = Array.isArray(races) ? races : [];
    const maxColumns = Number(options?.maxColumns);
    const budgetLimit = Number.isFinite(maxColumns) && maxColumns > 0 ? Math.floor(maxColumns) : Number.POSITIVE_INFINITY;
    const shields = [];
    const dominant = [];
    // Kenar koruması/banko tavanı daha önce taban yazmış olabilir: yabancı motor tabanı
    // yalnız YÜKSELTİR, asla düşürmez (altın kart ve düşük bütçe davranışı korunur).
    const existing = legs.map((pick) => Math.max(0, Number(pick?.minPicks) || 0));
    legs.forEach((pick, index) => {
      const race = raceOf(raceList[index]);
      const shield = isShieldRace(race, options);
      const leader = dominantLeader(pick);
      pick.foreignShield = shield;
      pick.foreignDominant = Boolean(leader);
      if (leader) {
        dominant.push(index);
        pick.singleEligible = true;
        pick.noSingle = false;
        pick.bankoLocked = true;
        pick.bankoCandidate = true;
        pick.bankoCandidateReason = `Sıra ve AGF lideri aynı at; AGF payı %${DOMINANT_AGF_MIN} eşiğinin üstünde`;
        pick.riskDonor = true;
        pick.riskLeg = false;
        pick.minPicks = 1;
        existing[index] = 1;
        pick.difficulty = { key: 'banko', label: 'Banko ayak (tek at)', foreignDominant: true };
      } else if (shield) {
        shields.push(index);
        pick.singleEligible = false;
        pick.bankoLocked = false;
        pick.bankoCandidate = false;
        pick.noSingle = true;
        pick.riskLeg = true;
        pick.minPicks = Math.max(2, existing[index]);
        pick.difficulty = { key: 'hard', label: 'Zorlu ayak', foreignShield: true };
      }
    });
    if (!shields.length) return picks;
    const lengths = legs.map((pick) => Math.max(1, Array.isArray(pick?.ranked) ? pick.ranked.length : 1));
    const floors = legs.map((pick, index) => {
      if (dominant.includes(index)) return Math.min(Math.max(1, existing[index]), lengths[index]);
      if (shields.includes(index)) return Math.min(Math.max(2, existing[index]), lengths[index]);
      return Math.min(Math.max(1, existing[index]), lengths[index]);
    });
    // KURAL B aynı kalkan ayaklarını kaos kümesine kattığı için güvenli taban her ayakta
    // en az 2'dir; bütçe kontrolü bunu hesaba katar (aksi hâlde plan tabanı bütçeyi aşar).
    const product = (list) => list.reduce((value, floor) => value * Math.max(2, floor), 1);
    // En dağınık (ilk-2 AGF payı en düşük) kalkan ayaklarına önce ek at hakkı verilir.
    const ordered = [...shields].sort((a, b) => coverageOf(legs[a]) - coverageOf(legs[b]) || a - b);
    for (const target of [SHIELD_MIN_PICKS, SHIELD_MAX_PICKS]) {
      for (const index of ordered) {
        if (floors[index] >= target) continue;
        if (lengths[index] < target) continue;
        const candidate = floors.slice();
        candidate[index] = target;
        if (product(candidate) <= budgetLimit) floors[index] = target;
      }
    }
    shields.forEach((index) => {
      const floor = Math.min(floors[index], lengths[index]);
      legs[index].minPicks = floor;
      legs[index].noSingle = floor >= 2;
      legs[index].riskLeg = true;
      legs[index].singleEligible = false;
      legs[index].difficulty = floor >= 4
        ? { key: 'chaos', label: 'Kaos ayak', foreignShield: true }
        : { key: 'hard', label: 'Zorlu ayak', foreignShield: true };
    });
    return legs;
  }

  function coverageOf(pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    const values = ranked.map((unit) => Math.max(0, agfOf(unit) ?? 0));
    const mass = values.reduce((sum, value) => sum + value, 0);
    if (mass <= 0) return 100;
    const topTwo = values.slice().sort((a, b) => b - a).slice(0, 2).reduce((sum, value) => sum + value, 0);
    return (topTwo / mass) * 100;
  }

  // Plan üretildikten sonra yalnız ETİKET düzeltmesi: kalkan ayağı asla "Daha net ayak"
  // veya "Tek" yazmaz. Sayaç/kolon/kupon matematiği değişmez.
  function applyPlanPolicy(picks) {
    const legs = Array.isArray(picks) ? picks : [];
    legs.forEach((pick) => {
      if (!pick?.foreignShield) return;
      const count = Number(pick.count);
      if (pick.foreignDominant && count === 1) {
        pick.difficulty = { key: 'banko', label: 'Banko ayak (tek at)', foreignDominant: true };
        return;
      }
      if (!Number.isFinite(count)) return;
      if (count >= 4) pick.difficulty = { key: 'chaos', label: 'Kaos ayak', foreignShield: true };
      else if (count === 3) pick.difficulty = { key: 'hard', label: 'Zorlu ayak', foreignShield: true };
      else pick.difficulty = { key: 'risk', label: 'Yüksek riskli ayak (kalkan)', foreignShield: true };
    });
    return legs;
  }

  function botReport(races, options = {}) {
    const list = Array.isArray(races) ? races : [];
    const foreign = list.some((race) => isForeignRace(race, options))
      || (options?.foreign === true && list.length > 0);
    const horses = list.flatMap((race) => (Array.isArray(race?.horses) ? race.horses : []));
    const hits = {
      'gny-otorite': horses.filter((horse) => {
        if (isOddsPending(horse)) return true;
        const odds = validOdds(horse);
        return odds !== null && odds <= SECONDARY_ODDS_MAX;
      }).length,
      'satis-kalkan': list.filter((race) => isClaimingRace(race, options)).length,
      'ilk-tay': horses.filter((horse) => {
        const hp = hpOf(horse);
        const odds = validOdds(horse);
        return (hp === null || hp === 0) && odds !== null && odds <= HP_ZERO_ODDS_MAX;
      }).length,
      'yabanci-kgs': horses.filter((horse) => {
        const kgs = kgsOf(horse);
        const odds = validOdds(horse);
        return kgs !== null && kgs >= KGS_SOFT_WINDOW[0] && kgs <= KGS_SOFT_WINDOW[1]
          && odds !== null && odds <= KGS_SOFT_ODDS_MAX;
      }).length,
      'kulvar-pist': horses.filter((horse) => {
        const stall = numeric(horse?.startStall ?? horse?.stall ?? horse?.gate);
        const raw = numeric(horse?.oddsRaw);
        return (stall !== null && (stall >= 11 || (stall >= 2 && stall <= 7)))
          || (validOdds(horse) === null && raw !== null && raw >= ODDS_PENDING_MIN);
      }).length
    };
    const statuses = FOREIGN_BOTS.map((bot) => ({
      id: bot.id,
      name: bot.name,
      rule: bot.rule,
      status: foreign ? 'PASS' : 'INACTIVE',
      active: foreign,
      label: foreign ? bot.label : bot.inactiveLabel,
      hits: foreign ? (hits[bot.id] || 0) : 0
    }));
    return {
      foreign,
      activeCount: foreign ? statuses.length : 0,
      total: statuses.length,
      summary: foreign ? `Yabancı Mikro-Robotlar · ${statuses.length}/${statuses.length} AKTİF` : 'Yabancı Mikro-Robotlar · INACTIVE',
      statuses
    };
  }

  function describe(race, ranked) {
    const foreign = isForeignRace(race);
    if (!foreign) return { foreign: false, badge: '🇹🇷 Yerli Analiz Robotu · Çekirdek Kilitli' };
    const list = Array.isArray(ranked) ? ranked : [];
    const pending = list.filter((horse) => horse?.foreignEngine?.oddsPending).length;
    const primary = list.filter((horse) => horse?.foreignEngine?.gnyTier === 'primary').length;
    return {
      foreign: true,
      badge: '🌍 Yabancı Analiz Robotu · Gny/Satış Kalkanı Aktif',
      pendingOdds: pending,
      primaryOdds: primary
    };
  }

  return {
    VERSION,
    HP_WEIGHT_CUT,
    ODDS_PENDING_MIN,
    PRIMARY_ODDS_MAX,
    SECONDARY_ODDS_MAX,
    HP_ZERO_ODDS_MAX,
    KGS_SOFT_ODDS_MAX,
    DOMINANT_AGF_MIN,
    SHIELD_MIN_PICKS,
    SHIELD_MAX_PICKS,
    isForeignRace,
    oddsOf,
    isOddsPending,
    validOdds,
    hpOf,
    kgsOf,
    adjustedWeights,
    scoreHorse,
    applyToRanked,
    applyToPicks,
    applyPlanPolicy,
    isClaimingRace,
    isShieldRace,
    FOREIGN_BOTS,
    botReport,
    describe
  };
});
