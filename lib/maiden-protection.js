// ============================================================================
// Maiden / uzun ara (KGS) / elit eküri koruma katmanı (izole, çekirdek dışı).
//
// AMAÇ: 2 yaşlı Maiden ve uzun aradan (KGS >= 120) dönen atların "veri yok" diye
// gözden kaçmasını önleyen SINIRLI koruyucu katsayılar. Çekirdek puanlama
// (scoring.js), kupon dağıtımı (lib/coupon-protection.js) ve 6/6 matematiği
// DEĞİŞMEZ; bu katman yalnızca nihai at sıralamasına ve kupon tek-at yasağına
// sınırlı, deterministik bir düzeltme ekler.
//
// KURAL 2 uyumu: `enabled:false` iken çıktı girdiyle bayt-eşittir. Hata
// durumunda script.js `RaceErrorBoundary.guard` ile girdiyi aynen kullanır.
//
// Katsayılar (hepsi sınırlı):
//   * Nötr taban: Maiden/Şartlı 1'de HP veya En İyi Derece boşsa, atın puanı
//     koşu ortalamasının %85'inin altına düşürülmez.
//   * KGS hafifletme: 2-3 yaş + KGS >= 120 + s20 >= 18 ise dinlenme cezasının
//     %70'i silinir (ceza yoksa etki yok).
//   * Elit eküri: sahip/antrenör elit listede ve pedigri ilk 3'te ise +6.
//   * Kanıtlanmış anne hattı: anadan kardeş HP >= 65 veya grup tabelası varsa +5.
//   * Sürpriz/kapatma: AGF ilk 6 ve AGF >= %5 ama model ilk 5 dışında ise +2 ve
//     "Sürpriz / Kapatma Adayı" etiketi.
//   * Maiden kaos: Maiden'de 2+ at startsız veya KGS > 120 ise ayak tek ata
//     indirilemez; AGF ilk 6 + s20 >= 18 atlar +2,5 ile öne alınır.
// Toplam pozitif bonus en fazla +15,5 puan; nötr taban ayrı bir tabandır.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../scoring'), require('./rules-config'), require('./start-experience'));
  } else {
    root.RaceMaidenProtection = factory(root.RaceScoring, root.RaceRulesConfig, root.RaceStartExperience);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (scoring, rulesConfig, startExperience) {
  const PROTECTION_VERSION = 'maiden-protection-1.0.0';

  const NEUTRAL_FACTOR = 0.85;
  const LONG_REST_DAYS = 120;
  const LONG_REST_RELIEF = 0.70;
  // Çekirdek restFitScore KGS >= 90 + s20 >= 16 atı zaten "hazır" (65) sayıyor; bu yüzden
  // ceza çoğu zaman yoktur. Ceza varsa %70'i silinir, yoksa hazırlık teyidi olarak sınırlı
  // +1,5 puan eklenir (2-3 yaş, KGS >= 120, s20 >= 18).
  const KGS_READY_BONUS = 1.5;
  const READY_S20 = 18;
  const SURPRISE_NUDGE = 2;
  const MAIDEN_CHAOS_NUDGE = 2.5;
  const DAM_LINE_BONUS = 5;
  const MAX_BONUS = 15.5;
  const SURPRISE_AGF_MIN = 5;
  const SURPRISE_AGF_RANK = 6;
  const MODEL_TOP = 5;
  const MAIDEN_CHAOS_MIN_RISK = 2;

  // v346 — İSME BAĞLI SABİT BONUS KALDIRILDI. Eskiden koda gömülü dört sahip/eküri adı
  // eşleşince pedigri ilk-3 şartıyla +6 puan veriliyordu; bu, veriye değil listeye dayanan
  // bir avantajdı. Artık ELITE_STABLES yoktur; arşiv istatistiğine dayalı, tavanlı bir oran
  // beslenirse (`horse.stableWinRate` + en az 20 start) sınırlı bonus verilir.
  const ELITE_SAMPLE_MIN = 20;
  const ELITE_RATE_MIN = 0.2;
  const ELITE_RATE_BONUS = 3;

  function fold(value) {
    return String(value ?? '')
      .toLocaleLowerCase('tr-TR')
      .replace(/ı/g, 'i')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ş/g, 's')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c');
  }

  function token(value) {
    return fold(value).replace(/[^a-z0-9]/g, '');
  }

  function finiteOrNull(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function ageValue(horse) {
    const raw = horse?.age;
    if (raw === null || raw === undefined || raw === '') return null;
    const match = String(raw).match(/\d{1,2}/);
    return match ? Number(match[0]) : null;
  }

  function raceText(race) {
    return [
      race?.type,
      race?.raceType,
      race?.raceType?.label,
      race?.raceType?.key,
      race?.raceTypeCategory,
      race?.raceCategory,
      race?.title,
      race?.name
    ].filter((value) => typeof value === 'string').join(' ');
  }

  function isMaidenRace(race) {
    const text = fold(raceText(race));
    return /maiden|bakire/.test(text) || /\bsartli\s*1\b/.test(text);
  }

  function isLongRest(horse) {
    const kgs = finiteOrNull(horse?.daysSinceLastRace ?? horse?.restDays);
    return kgs !== null && kgs >= LONG_REST_DAYS;
  }

  function hasNoStarts(horse) {
    const starts = finiteOrNull(horse?.startStarts);
    if (starts !== null) return starts <= 0;
    // v300 TEK SAYAÇ: "0" koşmadı demektir, start sayılmaz (önceden "000000" 6 start sayılıyordu).
    const counted = shortFormStarts(horse);
    return counted === null || counted <= 0;
  }

  // v300 AZ KOŞULU KORUMASI (config/rules.json → shortFormProtection).
  // 1-3 startlı ve Son 6'sında 1.lik/2.lik bulunan at SADECE Maiden'de değil; Şartlı,
  // Handikap, KV ve Grup koşularında da korunur. Start sayısı sistemdeki TEK sayaçtan
  // (lib/start-experience.js, yalnız 1-9 bitirişleri) okunur.
  function shortFormRule() {
    const configured = typeof rulesConfig?.shortFormProtection === 'function'
      ? rulesConfig.shortFormProtection()
      : (rulesConfig?.shortFormProtection || {});
    return {
      enabled: configured?.enabled !== false,
      minStarts: Number.isFinite(Number(configured?.minStarts)) ? Number(configured.minStarts) : 1,
      maxStarts: Number.isFinite(Number(configured?.maxStarts)) ? Number(configured.maxStarts) : 3,
      requireWinOrPlace: configured?.requireWinOrPlace !== false,
      applyToAllRaceTypes: configured?.applyToAllRaceTypes !== false,
      forceIncludeInPool: configured?.forceIncludeInPool !== false,
      freshWinnerBonus: Number.isFinite(Number(configured?.freshWinnerBonus)) ? Number(configured.freshWinnerBonus) : 8,
      maxPerRace: Number.isFinite(Number(configured?.maxPerRace)) ? Number(configured.maxPerRace) : 1
    };
  }

  function shortFormStarts(horse) {
    const shared = startExperience?.careerStarts;
    if (typeof shared === 'function') {
      const counted = shared(horse?.form ?? horse?.last6 ?? '');
      if (counted?.known) return Number(counted.starts) || 0;
    }
    const explicit = finiteOrNull(horse?.startStarts);
    return explicit === null ? null : Math.max(0, explicit);
  }

  function shortFormMatch(horse, rule) {
    const starts = shortFormStarts(horse);
    if (starts === null || starts < rule.minStarts || starts > rule.maxStarts) return null;
    const form = String(horse?.form ?? horse?.last6 ?? '');
    if (rule.requireWinOrPlace && !/[12]/.test(form)) return null;
    return { starts };
  }

  function missingHp(horse) {
    return finiteOrNull(horse?.hp ?? horse?.handicapPoints) === null;
  }

  function missingBestTime(horse) {
    return !String(horse?.bestTime ?? '').trim();
  }

  function pedigreeTopThree(ranked) {
    const entries = ranked
      .map((horse) => ({ horse, value: finiteOrNull(horse?.features?.pedigree) }))
      .filter((entry) => entry.value !== null)
      .sort((a, b) => b.value - a.value || Number(a.horse?.number || 0) - Number(b.horse?.number || 0));
    return new Set(entries.slice(0, 3).map((entry) => entry.horse));
  }

  function agfRankMap(ranked) {
    const entries = ranked
      .map((horse) => ({ horse, agf: finiteOrNull(horse?.agf) }))
      .filter((entry) => entry.agf !== null && entry.agf > 0)
      .sort((a, b) => b.agf - a.agf || Number(a.horse?.number || 0) - Number(b.horse?.number || 0));
    return new Map(entries.map((entry, index) => [entry.horse, index + 1]));
  }

  function compareHorses(a, b) {
    const share = (Number(b?.modelShare) || 0) - (Number(a?.modelShare) || 0);
    if (Math.abs(share) > 1e-12) return share;
    const agf = (Number(b?.agf) || 0) - (Number(a?.agf) || 0);
    if (agf) return agf;
    const name = String(a?.name || '').localeCompare(String(b?.name || ''), 'tr-TR');
    if (name) return name;
    return Number(a?.number || Number.MAX_SAFE_INTEGER) - Number(b?.number || Number.MAX_SAFE_INTEGER);
  }

  function scoreWith(features, weights, marketAgreement) {
    return scoring.weightedFeatureScore(features, weights, weights, marketAgreement).score;
  }

  function describe(race, ranked, info) {
    const labels = [];
    if (info.maiden) labels.push('Maiden/Şartlı 1');
    if (info.maidenChaos) labels.push('Maiden kaos ayağı (tek at yasak)');
    if (info.neutralApplied) labels.push(`${info.neutralApplied} at nötr tabana çekildi`);
    if (info.kgsRelieved) labels.push(`${info.kgsRelieved} at uzun ara hafifletmesi`);
    if (info.eliteBonus) labels.push(`${info.eliteBonus} at elit eküri bonusu`);
    if (info.damLineBonus) labels.push(`${info.damLineBonus} at kanıtlanmış anne hattı +${DAM_LINE_BONUS}`);
    if (info.surprise) labels.push(`${info.surprise} at sürpriz/kapatma adayı`);
    if (info.shortFormProtected) labels.push(`${info.shortFormProtected} at az koşulu kazanan/plase koruması (1-3 start)`);
    return { raceNo: Number(race?.no) || null, labels, ...info };
  }

  // Ana giriş: at sıralamasını koruyucu katsayılarla yeniden puanlar.
  // Girdi dizisi DEĞİŞTİRİLMEZ; yeni dizi döner. `enabled:false` → aynı dizi.
  function protectRanking(race, ranked, options = {}) {
    const list = Array.isArray(ranked) ? ranked : [];
    if (options.enabled === false || !list.length) return ranked;
    const weights = options.weights && typeof options.weights === 'object' ? options.weights : scoring.BASE_WEIGHTS;
    const maiden = isMaidenRace(race);
    const riskCount = maiden
      ? list.filter((horse) => hasNoStarts(horse) || isLongRest(horse)).length
      : 0;
    const maidenChaos = maiden && riskCount >= MAIDEN_CHAOS_MIN_RISK;
    const scores = list.map((horse) => finiteOrNull(horse?.score)).filter((value) => value !== null);
    const averageScore = scores.length ? scores.reduce((sum, value) => sum + value, 0) / scores.length : 50;
    const neutralFloor = averageScore * NEUTRAL_FACTOR;
    const pedigreeTop = pedigreeTopThree(list);
    const agfRanks = agfRankMap(list);
    const info = {
      maiden,
      maidenChaos,
      riskCount,
      averageScore: Math.round(averageScore * 10) / 10,
      neutralFloor: Math.round(neutralFloor * 10) / 10,
      neutralApplied: 0,
      kgsRelieved: 0,
      eliteBonus: 0,
      damLineBonus: 0,
      surprise: 0,
      chaosPriority: 0,
      shortFormProtected: 0
    };
    const shortForm = shortFormRule();
    // Maiden kısıtı yalnız `applyToAllRaceTypes:false` iken uygulanır; varsayılan tüm koşu türleri.
    const shortFormScope = shortForm.enabled && (shortForm.applyToAllRaceTypes || maiden);
    // Koruma havuzu sınırlıdır: en yüksek puanlı hak kazanan at(lar) korunur. Sınırsız kural
    // Maiden'de alanın yarısını `mustInclude` yapıp asıl korunacak atı 2 atlık tabandan dışarı atar.
    const shortFormProtected = shortFormScope
      ? list
        .map((horse, index) => ({ horse, index }))
        .filter(({ horse }) => shortFormMatch(horse, shortForm) !== null)
        .sort((a, b) => (finiteOrNull(b.horse?.score) ?? 0) - (finiteOrNull(a.horse?.score) ?? 0) || a.index - b.index)
        .slice(0, shortForm.maxPerRace > 0 ? shortForm.maxPerRace : undefined)
        .map(({ horse }) => horse)
      : [];
    const shortFormSet = new Set(shortFormProtected);

    let changed = false;
    const adjusted = list.map((horse, index) => {
      const features = horse?.features && typeof horse.features === 'object' ? horse.features : {};
      const originalScore = finiteOrNull(horse?.score) ?? 50;
      const protection = { applied: [] };
      let score = originalScore;

      // 1) Nötr taban (Maiden/Şartlı 1 + HP veya En İyi Derece boş).
      if (maiden && (missingHp(horse) || missingBestTime(horse)) && score < neutralFloor) {
        score = neutralFloor;
        protection.neutralBase = Math.round(neutralFloor * 10) / 10;
        protection.applied.push('neutralBase');
        info.neutralApplied += 1;
      }

      // 2) Uzun ara hafifletmesi (2-3 yaş, KGS >= 120, s20 >= 18).
      const age = ageValue(horse);
      const s20 = finiteOrNull(horse?.s20);
      const restFit = finiteOrNull(features.restFit);
      let bonus = 0;
      // v292: dinlenme cezasının %70'ini silme kolu KALDIRILDI. İki nedenle hiçbir zaman
      // çalışamıyordu: (a) restFit ağırlığı 0 (gürültü temizliği), yani cezayı silmek skoru
      // değiştirmiyor; (b) hazır at (s20 >= 16) artık ceza almıyor (restFit 65). Geriye yalnız
      // sınırlı hazırlık teyidi kalır.
      if (age !== null && age >= 2 && age <= 3 && isLongRest(horse) && s20 !== null && s20 >= READY_S20) {
        if (restFit !== null && restFit >= 50) {
          bonus += KGS_READY_BONUS;
          protection.kgsReady = KGS_READY_BONUS;
          protection.restFitBefore = restFit;
          protection.applied.push('kgsReady');
          info.kgsRelieved += 1;
        }
      }

      // 3) Arşiv istatistiğine dayalı eküri oranı (isim listesi DEĞİL). Veri yoksa susar.
      const stableStarts = finiteOrNull(horse?.stableStarts);
      const stableWinRate = finiteOrNull(horse?.stableWinRate);
      if (stableStarts !== null && stableStarts >= ELITE_SAMPLE_MIN
        && stableWinRate !== null && stableWinRate >= ELITE_RATE_MIN && pedigreeTop.has(horse)) {
        bonus += ELITE_RATE_BONUS;
        protection.stableRate = { starts: stableStarts, winRate: stableWinRate };
        protection.eliteBonus = ELITE_RATE_BONUS;
        protection.applied.push('stableRateBonus');
        info.eliteBonus += 1;
      }

      // 3b) v300 az koşulu kazanan/plase koruması (tüm koşu türleri).
      const shortFormHit = shortFormSet.has(horse) ? shortFormMatch(horse, shortForm) : null;
      if (shortFormHit) {
        bonus += shortForm.freshWinnerBonus;
        protection.shortForm = { starts: shortFormHit.starts, bonus: shortForm.freshWinnerBonus };
        protection.label = protection.label || 'Az koşulu kazanan/plase';
        protection.applied.push('shortForm');
        // Koruma havuzu: `promoteRequired` bu atı model #1'in arkasına taşır, 2 atlık tabanda
        // bile kupon kapsamına girer (YD morning-line ile aynı mekanizma).
        if (shortForm.forceIncludeInPool) protection.mustInclude = true;
        info.shortFormProtected += 1;
      }

      // 4) Piyasa-model uyumsuzluğu → sürpriz/kapatma adayı.
      const agf = finiteOrNull(horse?.agf);
      const agfRank = agfRanks.get(horse) || null;
      if (agf !== null && agf >= SURPRISE_AGF_MIN && agfRank !== null && agfRank <= SURPRISE_AGF_RANK
        && index + 1 > MODEL_TOP) {
        bonus += SURPRISE_NUDGE;
        protection.surpriseCapping = true;
        protection.surpriseNudge = SURPRISE_NUDGE;
        protection.label = 'Sürpriz / Kapatma Adayı';
        protection.applied.push('surprise');
        info.surprise += 1;
      }

      // 5) Maiden kaos ayağında yüksek s20'li piyasa atını öne al.
      if (maidenChaos && s20 !== null && s20 >= READY_S20 && agfRank !== null && agfRank <= SURPRISE_AGF_RANK) {
        bonus += MAIDEN_CHAOS_NUDGE;
        protection.maidenChaosPriority = MAIDEN_CHAOS_NUDGE;
        protection.applied.push('maidenChaos');
        info.chaosPriority += 1;
        // Mevcut `promoteRequired` mekanizması (YD morning-line) ile aynı desen: model #1'in
        // hemen arkasına alınır, böylece 2 atlık tabanda bile kupon kapsamına girer.
        protection.mustInclude = true;
      }

      if (horse?.damLineProven === true) {
        bonus += DAM_LINE_BONUS;
        protection.damLineBonus = DAM_LINE_BONUS;
        protection.applied.push('damLine');
        info.damLineBonus += 1;
      }

      if (bonus > 0) {
        score += Math.min(MAX_BONUS, bonus);
        protection.bonus = Math.round(Math.min(MAX_BONUS, bonus) * 10) / 10;
      }

      const finalScore = Math.max(0, Math.min(100, Math.round(score * 10) / 10));
      if (Math.abs(finalScore - originalScore) > 1e-9) changed = true;
      protection.originalScore = Math.round(originalScore * 10) / 10;
      protection.finalScore = finalScore;
      protection.originalRank = index + 1;
      return {
        ...horse,
        score: finalScore,
        adjustedScore: finalScore,
        protection,
        protectionLabel: protection.label || null,
        maidenProtection: info,
        mustInclude: protection.mustInclude === true ? true : horse?.mustInclude,
        marketConflict: protection.surpriseCapping ? false : horse?.marketConflict
      };
    });

    // Skor değişmediyse modelShare'e DOKUNMA: çekirdek sıralama ve kupon bayt-eşit kalır.
    const scored = changed
      ? (() => {
        const probabilities = scoring.theoreticalWinProbabilities(adjusted, weights);
        const next = adjusted.map((horse, index) => ({ ...horse, modelShare: probabilities[index] }));
        next.sort(compareHorses);
        return next;
      })()
      : adjusted.slice();
    scored.maidenProtection = describe(race, list, info);
    scored.protectionVersion = PROTECTION_VERSION;
    return scored;
  }

  // Kupon ayağı: Maiden kaos ayağı tek ata indirilemez (KURAL B ile aynı sonucu üretir).
  // Sıralamayı `promoteRequired` zaten yapar: `mustInclude` işaretli s20-yüksek at model #1'in
  // hemen arkasına taşınır, böylece 2 atlık tabanda bile kupon kapsamına girer.
  function protectLeg(race, leg) {
    if (!leg || typeof leg !== 'object') return leg;
    const maiden = isMaidenRace(race || leg.race || {});
    const ranked = Array.isArray(leg.ranked) ? leg.ranked : [];
    const riskCount = ranked.filter((unit) => hasNoStarts(unit) || isLongRest(unit)).length;
    if (!(maiden && riskCount >= MAIDEN_CHAOS_MIN_RISK)) return leg;
    return { ...leg, noSingle: true, maidenChaos: true, maidenChaosRisk: riskCount };
  }

  // Kupon seçimleri: `pick.noSingle` ve `pick.maidenChaos` işaretlenir; planProtected bunları
  // tek-at yasağı olarak okur (singleFloorOf + verifyPlan).
  function applyToPicks(legs, picks) {
    const legList = Array.isArray(legs) ? legs : [];
    const pickList = Array.isArray(picks) ? picks : [];
    return pickList.map((pick, index) => {
      const leg = legList[index];
      if (!leg || !leg.maidenChaos) return pick;
      return { ...pick, noSingle: true, maidenChaos: true, maidenChaosRisk: leg.maidenChaosRisk || null };
    });
  }

  return {
    PROTECTION_VERSION,
    NEUTRAL_FACTOR,
    LONG_REST_DAYS,
    LONG_REST_RELIEF,
    KGS_READY_BONUS,
    READY_S20,
    SURPRISE_NUDGE,
    MAIDEN_CHAOS_NUDGE,
    DAM_LINE_BONUS,
    MAX_BONUS,
    SURPRISE_AGF_MIN,
    SURPRISE_AGF_RANK,
    MODEL_TOP,
    fold,
    isMaidenRace,
    isLongRest,
    hasNoStarts,
    shortFormRule,
    shortFormMatch,
    protectRanking,
    protectLeg,
    applyToPicks
  };
});
