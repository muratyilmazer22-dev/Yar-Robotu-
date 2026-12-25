// ============================================================================
// v333.0 — İZOLE YABANCI PUANLAMA DÜZELTMESİ (foreign-scoring-helper)
//
// Yerli çekirdeğe (scoring.js, analysis-guard.js, coupon-protection.js,
// column-allocation.js, coupon-optimizer.js) HİÇ dokunmaz. Yalnız
// `isForeignRace(race) === true` olan kartta devreye girer; yerli kartta
// `applyRanking` girdiyi AYNI referansla döndürür ve `enforceFullCoverage`
// hiçbir şey yapmaz (applied:false).
//
// Dört kural:
//   1. KGS (aradan dönüş) koruması — KGS 45-120 gün arasındaki ceza puanı
//      sıfırlanır (yabancı motorun 60+ gün için kestiği %25 ceza geri eklenir).
//      Aynı pencerede HP'si grup ortalamasının üstünde VEYA son 2 yarışında
//      1./2. olan ata +6 "Dinçlik Bonusu".
//   2. AGF/HP dengesi — AGF (market) ağırlığı %25 azaltılır; payın yarısı HP'ye
//      (rating), yarısı Son 6 formuna aktarılır. HP'si grupta ilk 3'te olup
//      AGF'si %15'in altında kalan ata +8 "Gizli Kalite Bonusu".
//   3. Eksik veri koruması — yabancı Maiden / HP=0 / Galop boş atlarda kapsam
//      cezası (puana 50'ye doğru çekilme) uygulanmaz; mevcut özellikler
//      (orijin, jokey, antrenör, piyasa, sıklet) üzerinden normalize edilmiş
//      taban puan kullanılır.
//   4. "Son 1 atı dışarıda bırakma" kilidi — aktif at sayısı <= 6 olan ayakta
//      plan N-1 at seçiyorsa ayak HEPSİ (H) olarak tamamlanır (bütçe yetiyorsa).
//
// Kural 1'in "Dinçlik Bonusu" kısmı kural başlığı gereği KGS 45-120 penceresine
// (aradan dönen ata) bağlıdır; penceresi dışındaki ata bonus verilmez.
//
// Puan etkisi: temel puan farkı (ağırlık kayması + eksik veri normalizasyonu)
// sınırsızdır çünkü puanın kendisidir; kural bonusları (1a/1b/2b) toplamda en
// fazla +20 puandır. Nihai puan 0-100 aralığına kırpılır.
//
// Modül DOM/ağ/depolama/Math.random kullanmaz; deterministiktir.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../scoring'), require('./foreign-engine'), require('./form-parser'));
  else root.RaceForeignScoringHelper = factory(root.RaceScoring, root.RaceForeignEngine, root.RaceFormParser);
})(typeof globalThis === 'undefined' ? this : globalThis, function (scoring, engine, formParser) {
  const VERSION = 'foreign-scoring-helper-1.0.0';
  const TR_COUNTRY = /^(?:tr|turkiye|turkey)$/;

  const KGS_PROTECT_MIN = 45;
  const KGS_PROTECT_MAX = 120;
  // Yabancı motor 60+ gün için 6 puanın %25'ini keser (bkz. foreign-engine ruleKgs).
  const KGS_SOFT_PENALTY = 1.5;
  const FRESH_BONUS = 6;
  const AGF_CUT_RATIO = 0.25;
  const HP_SHARE_OF_CUT = 0.5;
  const FORM_SHARE_OF_CUT = 0.5;
  const HIDDEN_QUALITY_BONUS = 8;
  const HIDDEN_QUALITY_AGF_MAX = 15;
  const HIDDEN_QUALITY_HP_TOP = 3;
  // v346 — TEK TOPLAM BONUS TAVANI (yerli karttaki ±4 yan sinyal kuralının yabancı
  // karşılığı). Eskiden +6 (Dinçlik) ve +8 (Gizli Kalite) birikip 20'ye çıkabiliyordu.
  const BONUS_CAP = 5;
  const FULL_COVERAGE_MAX_RUNNERS = 6;
  const ALL_LABEL = 'HEPSİ (H)';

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
    return Math.round(Number(value) * 10) / 10;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function isScratched(horse) {
    if (!horse) return false;
    if (horse.scratched === true || horse.isScratched === true) return true;
    return /kosmaz/i.test(fold(horse.name));
  }

  // Yabancı kart: ülke kodu TR değilse / kart foreignCard ise / çağıran açıkça
  // `foreign: true` verdiyse. Tek kaynak `lib/foreign-engine.js`; motor yoksa
  // aynı kural burada yedeklenir (yerli kart her koşulda false).
  function isForeignRace(race, options = {}) {
    if (options?.enabled === false) return false;
    if (engine?.isForeignRace) return engine.isForeignRace(race, options);
    if (options?.foreign === true) return true;
    if (race?.foreignCard === true) return true;
    const code = String(race?.countryCode || race?.country || '').trim();
    if (!code) return false;
    return !TR_COUNTRY.test(fold(code).replace(/[^A-Z]/g, '').toLowerCase());
  }

  function hpOf(horse) {
    return numeric(horse?.handicapPoints ?? horse?.hp);
  }

  function agfOf(horse) {
    return numeric(horse?.agf);
  }

  function kgsOf(horse) {
    return numeric(horse?.daysSinceLastRace ?? horse?.kgs ?? horse?.restDays);
  }

  function horseNumber(horse) {
    const value = Number(horse?.number ?? horse?.no ?? horse?.horseNumber);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  function unitKey(horse) {
    const number = horseNumber(horse);
    return number === null ? `name:${String(horse?.name || '')}` : `no:${number}`;
  }

  // Son 6'nın İLK İKİ hanesi (en yeni yarışlar). `0` "koşmadı" demektir, 1./2.
  // sayılmaz; bu yüzden scoring.formPlaces (0'ları atar) yerine ham haneler okunur.
  // v346 FORM YÖNÜ: TJK "Son 6" dizisinde SAĞDAKİ hane en son koşudur. Dinçlik Bonusu
  // EN GÜNCEL son iki koşuya bakar (eski kod soldaki iki haneyi okuyordu → yanlış at).
  function lastTwoPlaces(horse) {
    const value = horse?.form ?? horse?.last6 ?? '';
    if (formParser?.lastPlaces) return formParser.lastPlaces(value, 2);
    const digits = String(value).replace(/[^0-9]/g, '').slice(-2);
    return digits.split('').map(Number).filter((place) => Number.isFinite(place)).reverse();
  }

  function isMaidenRace(race) {
    const text = fold([race?.type, race?.raceType, race?.title, race?.raceTypeCategory].filter(Boolean).join(' '));
    return /maiden/.test(text.toLowerCase());
  }

  // Koşudaki ölçüt kapsaması (yabancı motor artık ağırlığı yalnız veri yokken sıfırlar).
  function featureCoverageOf(list) {
    const units = (Array.isArray(list) ? list : []).filter((unit) => !isScratched(unit));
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

  // Yabancı motorun ürettiği ağırlıklar (HP %60 düşük, Gny/AGF/Son 6 ağırlıklı).
  function engineWeights(input, coverage = null) {
    const source = input && typeof input === 'object' ? input : (scoring?.BASE_WEIGHTS || {});
    return engine?.adjustedWeights ? engine.adjustedWeights(source, { coverage }) : { ...source };
  }

  // KURAL 2a: AGF ağırlığı %25 azaltılır; payın yarısı HP'ye, yarısı Son 6'ya.
  function foreignWeights(input, coverage = null) {
    const weights = { ...engineWeights(input, coverage) };
    const market = Math.max(0, Number(weights.market) || 0);
    const cut = market * AGF_CUT_RATIO;
    weights.market = market - cut;
    weights.rating = Math.max(0, Number(weights.rating) || 0) + cut * HP_SHARE_OF_CUT;
    weights.form = Math.max(0, Number(weights.form) || 0) + cut * FORM_SHARE_OF_CUT;
    return weights;
  }

  // Sıralamayı yeniden puanlar. Girdi dizisi DEĞİŞTİRİLMEZ; yeni dizi döner.
  // Yerli kartta `ranked` AYNI referansla döner (çekirdek dokunulmaz).
  function applyRanking(race, ranked, options = {}) {
    const list = Array.isArray(ranked) ? ranked : [];
    if (options?.enabled === false || !list.length) return ranked;
    if (!isForeignRace(race, options)) return ranked;
    const coverage = featureCoverageOf(list);
    const oldWeights = engineWeights(options.weights, coverage);
    const newWeights = foreignWeights(options.weights, coverage);
    const active = list.filter((unit) => !isScratched(unit));
    const hpValues = active.map(hpOf).filter((value) => value !== null);
    const hpAverage = hpValues.length >= 2
      ? hpValues.reduce((sum, value) => sum + value, 0) / hpValues.length
      : null;
    const hpOrder = [...active]
      .filter((unit) => hpOf(unit) !== null)
      .sort((a, b) => hpOf(b) - hpOf(a) || (horseNumber(a) ?? 0) - (horseNumber(b) ?? 0));
    const hpRank = new Map(hpOrder.map((unit, index) => [unitKey(unit), index + 1]));
    const maiden = isMaidenRace(race);
    const applied = [];
    const withScores = list.map((unit) => {
      if (isScratched(unit)) return unit;
      const features = unit?.features && typeof unit.features === 'object' ? unit.features : null;
      if (!features) return unit;
      const agreement = unit?.marketAgreement;
      const before = scoring.weightedFeatureScore(features, oldWeights, oldWeights, agreement);
      const after = scoring.weightedFeatureScore(features, newWeights, newWeights, agreement);
      const labels = [];
      // KURAL 2a — ağırlık kaymasının birebir puan karşılığı.
      let delta = after.score - before.score;
      if (Math.abs(delta) >= 0.05) labels.push('AGF→HP/Son 6 dengesi (yabancı)');
      // KURAL 3 — eksik veri: kapsam cezası (50'ye çekilme) uygulanmaz.
      const hp = hpOf(unit);
      const workoutRaw = unit?.workoutFit;
      const workoutMissing = workoutRaw === null || workoutRaw === undefined || workoutRaw === '';
      const thin = maiden || hp === null || hp === 0 || workoutMissing;
      if (thin && after.coverage < 100) {
        // v346.1: puan artık 50'ye çekilmediği için geri eklenecek bir "kapsam cezası" yok
        // (rawScore === score). Koruma yapısal olarak sağlanır: etiket yine yazılır, delta 0'dır.
        const unshrink = after.rawScore - after.score;
        if (Math.abs(unshrink) >= 0.05) delta += unshrink;
        labels.push('Eksik veri koruması (yabancı)');
      }
      let bonus = 0;
      const kgs = kgsOf(unit);
      const inKgsWindow = kgs !== null && kgs >= KGS_PROTECT_MIN && kgs <= KGS_PROTECT_MAX;
      // KURAL 1a — 45-120 gün arası KGS cezası sıfır.
      if (inKgsWindow && unit?.foreignEngine?.kgsPolicy === 'softened') {
        bonus += KGS_SOFT_PENALTY;
        labels.push('KGS 45–120 koruması (yabancı)');
      }
      // KURAL 1b — Dinçlik Bonusu (aradan dönen at: KGS 45-120 penceresi).
      if (inKgsWindow) {
        const aboveAverage = hpAverage !== null && hp !== null && hp > hpAverage;
        const recentTop2 = lastTwoPlaces(unit).some((place) => place === 1 || place === 2);
        if (aboveAverage || recentTop2) {
          bonus += FRESH_BONUS;
          labels.push('Dinçlik Bonusu');
        }
      }
      // KURAL 2b — Gizli Kalite Bonusu: HP grupta ilk 3, AGF %15'in altında.
      const agf = agfOf(unit);
      const hpTop3 = (hpRank.get(unitKey(unit)) || Number.MAX_SAFE_INTEGER) <= HIDDEN_QUALITY_HP_TOP;
      if (hpTop3 && agf !== null && agf < HIDDEN_QUALITY_AGF_MAX) {
        bonus += HIDDEN_QUALITY_BONUS;
        labels.push('Gizli Kalite Bonusu');
      }
      if (bonus !== 0) delta += clamp(bonus, 0, BONUS_CAP);
      if (!labels.length) return unit;
      const baseScore = Number.isFinite(Number(unit?.score)) ? Number(unit.score) : before.score;
      const nextScore = round1(clamp(baseScore + delta, 0, 100));
      applied.push({
        number: horseNumber(unit),
        name: unit?.name || '',
        base: round1(baseScore),
        score: nextScore,
        delta: round1(nextScore - baseScore),
        labels
      });
      return {
        ...unit,
        score: nextScore,
        adjustedScore: nextScore,
        foreignHelper: { version: VERSION, delta: round1(nextScore - baseScore), labels }
      };
    });
    let shares = [];
    try {
      shares = scoring.theoreticalWinProbabilities(withScores, newWeights);
    } catch {
      shares = withScores.map(() => 1 / Math.max(1, withScores.length));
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
    scored.foreignHelperApplied = applied;
    return scored;
  }

  // KURAL 4 — "Son 1 atı dışarıda bırakma" kilidi. Plan hazır olduktan SONRA çağrılır:
  // aktif at sayısı N <= 6 olan ayakta plan N-1 at seçtiyse ayak N ata tamamlanır ve
  // HEPSİ (H) etiketi alır. Bütçe yetmiyorsa o ayak dokunulmadan bırakılır (not döner).
  function enforceFullCoverage(input = {}) {
    const picks = Array.isArray(input.picks) ? input.picks : [];
    const plan = input.plan && typeof input.plan === 'object' ? input.plan : null;
    const unit = Number(input.unit);
    const budget = Number(input.budget);
    // Yalnız yabancı kart: çağıran `foreign:true` vermezse hiçbir şey yapılmaz.
    if (input?.foreign !== true) return { applied: false, picks, plan, notes: [], enforced: [] };
    if (!picks.length || !plan || !Array.isArray(plan.counts) || !Number.isFinite(unit) || unit <= 0) {
      return { applied: false, picks, plan, notes: [], enforced: [] };
    }
    const counts = plan.counts.map((value) => Math.max(1, Math.floor(Number(value) || 1)));
    const notes = [];
    const enforced = [];
    picks.forEach((pick, index) => {
      const active = (Array.isArray(pick?.ranked) ? pick.ranked : []).filter((unitRow) => !isScratched(unitRow));
      const runners = active.length;
      if (runners < 2 || runners > FULL_COVERAGE_MAX_RUNNERS) return;
      if (counts[index] !== runners - 1) return;
      const candidate = counts.slice();
      candidate[index] = runners;
      const columns = candidate.reduce((product, value) => product * value, 1);
      const total = Math.round(columns * unit * 100) / 100;
      if (Number.isFinite(budget) && budget > 0 && total > budget + 1e-9) {
        notes.push({ leg: index + 1, race: pick?.no ?? null, runners, reason: 'budget', neededTotal: total });
        return;
      }
      counts[index] = runners;
      enforced.push({ leg: index + 1, race: pick?.no ?? null, runners });
    });
    if (!enforced.length) return { applied: false, picks, plan, notes, enforced };
    const columns = counts.reduce((product, value) => product * value, 1);
    const total = Math.round(columns * unit * 100) / 100;
    const enforcedLegs = new Set(enforced.map((entry) => entry.leg));
    picks.forEach((pick, index) => {
      pick.count = counts[index];
      if (!enforcedLegs.has(index + 1)) return;
      pick.foreignAll = true;
      pick.label = ALL_LABEL;
      pick.difficulty = { key: 'all', label: ALL_LABEL, foreignAll: true };
    });
    const coverage = typeof input.marketCoverage === 'function'
      ? picks.map((pick, index) => {
        const value = input.marketCoverage(pick?.ranked, counts[index]);
        return Number.isFinite(value) && value > 0 ? Math.min(1, value / 100) : null;
      })
      : null;
    const calibration = Number(input.calibration);
    const sixLegProbability = coverage && coverage.every((value) => value !== null) && Number.isFinite(calibration)
      ? coverage.reduce((product, value) => product * value, 1) * calibration
      : (plan.sixLegProbability ?? null);
    const unusedBudget = Number.isFinite(budget) && budget > 0
      ? Math.round((budget - total) * 100) / 100
      : plan.unusedBudget;
    return {
      applied: true,
      picks,
      notes,
      enforced,
      plan: { ...plan, counts, columns, total, unusedBudget, sixLegProbability, foreignFullCoverage: enforced }
    };
  }

  function describe() {
    return {
      version: VERSION,
      rules: [
        { id: 'kgs-45-120', label: 'KGS 45–120 koruması (yabancı)', bonus: 0 },
        { id: 'dinc-lik', label: 'Dinçlik Bonusu', bonus: FRESH_BONUS },
        { id: 'agf-hp-dengesi', label: 'AGF→HP/Son 6 dengesi (yabancı)', cut: AGF_CUT_RATIO },
        { id: 'gizli-kalite', label: 'Gizli Kalite Bonusu', bonus: HIDDEN_QUALITY_BONUS },
        { id: 'eksik-veri', label: 'Eksik veri koruması (yabancı)', bonus: 0 },
        { id: 'hepsi-h', label: ALL_LABEL, maxRunners: FULL_COVERAGE_MAX_RUNNERS }
      ]
    };
  }

  return {
    VERSION,
    KGS_PROTECT_MIN,
    KGS_PROTECT_MAX,
    KGS_SOFT_PENALTY,
    FRESH_BONUS,
    AGF_CUT_RATIO,
    HIDDEN_QUALITY_BONUS,
    HIDDEN_QUALITY_AGF_MAX,
    HIDDEN_QUALITY_HP_TOP,
    BONUS_CAP,
    FULL_COVERAGE_MAX_RUNNERS,
    ALL_LABEL,
    isForeignRace,
    engineWeights,
    foreignWeights,
    applyRanking,
    enforceFullCoverage,
    describe
  };
});
