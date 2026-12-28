(function (root, factory) {
  const engine = factory();
  if (typeof module === 'object' && module.exports) module.exports = engine;
  else root.RaceScoring = engine;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  // v346 — FORM TEK KAYNAK: "Son 6" dizisinin yönü (sağdaki hane = en son koşu) ve
  // ağırlıklı/küçük-örneklem düzeltmeli form puanı lib/form-parser.js'ten okunur. Modül
  // yüklenmemişse aşağıdaki yerel yedek yalnız ESKİ davranışı korur (yön yine doğrudur).
  function formParserModule() {
    if (typeof require === 'function') {
      try { return require('./lib/form-parser'); } catch { /* tarayıcı */ }
    }
    return globalThis.RaceFormParser || null;
  }
  const FORM_PARSER = formParserModule();
  function distanceBand(distance) {
    const value = Number(distance);
    if (!Number.isFinite(value) || value <= 0) return 'mesafe-belirsiz';
    if (value <= 1300) return 'kisa';
    if (value < 1800) return 'orta';
    return 'uzun';
  }

  function raceContextKeys(race) {
    const surface = String(race?.surface || '').trim();
    const type = String(race?.type || '').trim();
    const broad = `${surface}|${type}`;
    const city = String(race?.city || '').trim().toLocaleUpperCase('tr-TR');
    const normalizedCity = city.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');
    const turkishCourses = new Set(['adana', 'ankara', 'antalya', 'bursa', 'diyarbakir', 'elazig', 'istanbul', 'izmir', 'kocaeli', 'sanliurfa']);
    const country = String(race?.countryCode || race?.country || (turkishCourses.has(normalizedCity) ? 'TR' : '')).trim().toLocaleUpperCase('tr-TR');
    const venueConfig = String(race?.venueConfig || race?.courseConfig || race?.trackConfiguration || '').trim().toLocaleUpperCase('tr-TR');
    const band = distanceBand(race?.distance);
    const keys = [];
    if (country && city && venueConfig) keys.push(`${country}|${city}|${venueConfig}|${broad}|${band}`, `${country}|${city}|${venueConfig}|${broad}`);
    if (country && city) keys.push(`${country}|${city}|${broad}|${band}`, `${country}|${city}|${broad}`);
    if (country) keys.push(`${country}|${broad}|${band}`, `${country}|${broad}`);
    if (city && venueConfig && !country) keys.push(`${city}|${venueConfig}|${broad}|${band}`, `${city}|${venueConfig}|${broad}`);
    if (city && !country) keys.push(`${city}|${broad}|${band}`, `${city}|${broad}`);
    keys.push(`${broad}|${band}`, broad);
    return [...new Set(keys)];
  }
  // On the 1,251 fully priced archive races the single-race odds rank the favourite better than
  // AGF (33.25% vs 30.30%, McNemar +72/-35 p<0.001), so the market feature is odds-heavy. AGF
  // keeps a share because it also carries the coupon-pool preference the odds do not.
  const MARKET_AGF_WEIGHT = 0.35;
  const MARKET_ODDS_WEIGHT = 0.65;
  // Yurt dışı bültenlerde TJK'nın erken/düşük hacimli Gny oranı güvenilmez; AGF % ve AGF
  // sırası ana referanstır. Bu yüzden yabancı yarışta piyasa gücü AGF %90 + Gny %10'dur.
  // Yerli formül (0.35 / 0.65) değişmez.
  const FOREIGN_MARKET_AGF_WEIGHT = 0.90;
  const FOREIGN_MARKET_ODDS_WEIGHT = 0.10;
  const DOMESTIC_COUNTRY = /^(TR|TÜRKİYE|TURKIYE|TURKEY)$/i;

  function isForeignMarket(race) {
    if (race?.foreign === true) return true;
    const code = String(race?.countryCode || '').trim().toUpperCase();
    if (code) return !DOMESTIC_COUNTRY.test(code);
    const country = String(race?.country || '').trim().toUpperCase();
    if (country) return !DOMESTIC_COUNTRY.test(country);
    const currency = String(race?.currency || '').trim();
    return currency === '$' || currency === '£' || currency === '€';
  }

  function marketWeightsFor(race) {
    return isForeignMarket(race)
      ? { agf: FOREIGN_MARKET_AGF_WEIGHT, odds: FOREIGN_MARKET_ODDS_WEIGHT, foreign: true }
      : { agf: MARKET_AGF_WEIGHT, odds: MARKET_ODDS_WEIGHT, foreign: false };
  }
  // Relative points, normalized once so the published weights are real shares of the score.
  // A second, near-identical "bulletin" weight set used to live here; it was never reached
  // because every caller passes explicit weights, so tuning it changed nothing in production.
  // Piyasa agirligi mevcut agirliklarin en fazla %30'u olabilir (eski dinamik agirlik
  // makinesinin HER ZAMAN uygulanan kismi). v262: uzak-vade/son-dakika modlari kaldirildi,
  // tavan korundu ki puanlama degismesin.
  const MARKET_SHARE_CAP = 0.3;

  // v292 GÜRÜLTÜ TEMİZLİĞİ (anti-noise): arşivde bilgi taşımayan ölçütlerin ağırlığı SIFIRLANDI.
  // Ölçüm (1.341 koşu, kazanan gizli, sonuç alanları silinmiş; `npm run weight:audit`):
  //   mevcut top-1 %30,35 · top-3 %60,48 · Brier 0,8510
  //   gürültü kapalı top-1 %30,43 · top-3 %60,70 · Brier 0,8478   (tarih bölmesi: +0,30 / +0,15)
  // Sıfırlananlar ve arşivdeki tek başına AUC'leri: groupFit 0,514 · pedigree 0,538 ·
  // dosageDistanceFit 0,53 · restFit 0,493 · weatherFit 0,617 (ama %8 kapsama) · venueFit/rivalFit/
  // tackFit (ağırlık 1, tek başına kapsama düşük) · marketMovementFit (arşivde önceki fiyat yok).
  // Altın kart planı ve ilk-5 sırası BİREBİR aynı kaldı ([3,3,2,4,2,3] · 432 kolon / 540 TL).
  // NOT: `pedigree` ağırlığı 0 olsa da özellik hesaplanmaya devam eder; ilk-start tabanı
  // (startFallbackFromFeatures) ve maiden kan hattı bonusu ham değeri kullanır, yani
  // "sıfır veri" maidenlerinde pedigri sinyali kaybolmaz.
  const CORE_WEIGHT_CONFIG = Object.freeze({
    version: 2,
    // Aktif ölçütler 100 puana ölçeklendi (ağırlıkların birbirine ORANI ölçülen konfigürasyonla
    // birebir aynı; yalnız sunum okunabilir kaldı). Birincil omurga %78,4 · ikincil %21,6.
    primary: Object.freeze({
      rating: 18.7,
      classHistory: 8.2,
      groupFit: 0,
      form: 11.7,
      s20Fit: 4.7,
      timeFit: 11.7,
      distanceFit: 7,
      trackFit: 4.7,
      weightFit: 7,
      drawFit: 4.7
    }),
    secondary: Object.freeze({
      market: 11.7,
      jockeyFit: 4.7,
      jockeyPairFit: 3.5,
      pedigree: 0,
      dosageDistanceFit: 0,
      rivalFit: 0,
      venueFit: 0,
      weatherFit: 0,
      restFit: 0,
      tackFit: 0,
      speed: 0.5,
      workoutFit: 1.2,
      marketMovementFit: 0
    }),
    total: 100
  });

  const BASE_WEIGHT_POINTS = { ...CORE_WEIGHT_CONFIG.primary, ...CORE_WEIGHT_CONFIG.secondary };
  const BASE_WEIGHT_TOTAL = Object.values(BASE_WEIGHT_POINTS).reduce((sum, value) => sum + value, 0);
  const BASE_WEIGHTS = Object.fromEntries(Object.entries(BASE_WEIGHT_POINTS).map(([key, value]) => [key, value / BASE_WEIGHT_TOTAL]));
  const FEATURE_LABELS = {
    rating: "HP", form: "Son form", market: "AGF/oran", pedigree: "Pedigri kalitesi", dosageDistanceFit: "Dosaj mesafe uyumu", groupFit: "Grup gücü",
    classHistory: "Sınıf kalitesi", timeFit: "Geçmiş derece", rivalFit: "Rakip geçmişi", venueFit: "Hipodrom",
    weatherFit: "Hava", trackFit: "Pist", jockeyFit: "Jokey/antrenör", jockeyPairFit: "At-jokey uyumu", distanceFit: "Geçmiş mesafe",
    restFit: "Dinlenme aralığı", weightFit: "Sıklet", tackFit: "Takı geçmişi", speed: "Temel hız", workoutFit: "İdman", marketMovementFit: "Anlık piyasa hareketi",
    s20Fit: "s20 idman", drawFit: "Kulvar (St/DS)", familyFit: "Aile/ekip bağı", couplingFit: "Gizli eküri", siblingFit: "Kardeşlik"
  };

  // Dinlenme sinyali. Ölçüm (1.349 koşu, kazanma katı): ≤15 gün 0,96x · 16-30 0,97x ·
  // 31-60 1,08x · 61-120 1,07x. Eski formül 28 günü zirve sayıyordu; veri tersini söylüyor
  // (AUC 0,493) ve uzun arayı cezalandırıyordu. Eğim bu katlardan türetildi, 120 günde düzleşir.
  function restFitScore(days, options = {}) {
    // Savunma: `null` ikinci argüman varsayılanı atlar ve `options.s20` okunurken patlardı.
    const opts = options && typeof options === 'object' ? options : {};
    if (days === null || days === undefined || days === '') return null;
    const value = Number(days);
    if (!Number.isFinite(value) || value < 0) return null;
    if (value >= 90) {
      const rawS20 = opts.s20;
      const hasS20 = rawS20 !== null && rawS20 !== undefined && rawS20 !== '' && Number.isFinite(Number(rawS20));
      const s20 = hasS20 ? Number(rawS20) : null;
      // v330 — Number(null) = 0 tuzağı: HP/medyan yoksa 0 sayılıp "5 puan üstünde" yanlış
      // hazırlık teyidi verebiliyordu. Eksik veri null kalır, teyit yalnız iki değer de gerçekse.
      const hpRaw = opts.hp;
      const medianRaw = opts.hpMedian;
      const hp = hpRaw === null || hpRaw === undefined || hpRaw === '' ? null : Number(hpRaw);
      const hpMedian = medianRaw === null || medianRaw === undefined || medianRaw === '' ? null : Number(medianRaw);
      const ready = (hasS20 && s20 >= 16)
        || (Number.isFinite(hp) && Number.isFinite(hpMedian) && hp >= hpMedian + 5);
      if (ready) return 65;
      // v292 HAYALET CEZA DÜZELTMESİ: eskiden s20 bültende HİÇ YOKKEN (undefined) "hazır değil"
      // sayılıp 35 ceza veriliyordu. Eksik veri ceza değildir; ceza yalnız s20 gerçekten
      // ölçülmüş ve < 13 ise uygulanır, aksi hâlde nötr 50 döner.
      if (hasS20 && s20 < 13) return 35;
      return 50;
    }
    return Math.max(35, Math.min(70, 50 + (Math.min(value, 120) - 28) * 0.15));
  }

  function s20FitScore(value, min, max) {
    if (value === null || value === undefined || value === '') return null;
    const s20 = Number(value);
    if (!Number.isFinite(s20)) return null;
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return 50;
    return Math.max(0, Math.min(100, 50 + (s20 - min) / (max - min) * 50));
  }

  // Eksik değer 0 değildir (`Number(null) === 0`): ölçülemeyen ölçüt `null` döner ve hesaba girmez.
  function measured(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function drawFitScore(horse, distance, fieldSize) {
    const raw = horse?.programStartNumber ?? horse?.startStall ?? horse?.start;
    const match = String(raw ?? '').match(/\d{1,2}/);
    const start = match ? Number(match[0]) : null;
    if (!Number.isSafeInteger(start) || start <= 0) return null;
    const short = Number(distance) > 0 && Number(distance) <= 1600;
    // v329 — MESAFE BAZLI KULVAR DENGESİ. 1300 m sprint ile 2000 m uzun mesafe aynı dış kulvar
    // cezasını yiyordu (St 10+ / DS için 50 → 32). Uzun mesafede dış kapının etkisi belirgin
    // biçimde azalır, bu yüzden ceza %60'a iner. Ancak bu yalnız pist/mesafe GEÇMİŞİ OLMAYAN
    // atlarda uygulanır: arşiv bağlamı (distanceFit/trackFit ölçülmüş) varsa veri kulvarı zaten
    // fiyatlar ve altın kart/arşiv yolu birebir korunur (ölçüm: altın kart skorları aynı).
    const longRace = Number(distance) >= 1900;
    const hasContext = measured(horse?.distanceFit) !== null || measured(horse?.trackFit) !== null;
    const penaltyScale = longRace && !hasContext ? 0.6 : 1;
    const tack = Array.isArray(horse?.tack) ? horse.tack.map((code) => String(code).toUpperCase()) : [];
    const ds = tack.includes('DS') || /DS/i.test(String(raw ?? ''));
    let score = 50;
    if (start <= 4) score += short ? 12 : 6;
    else if (start >= 10) score -= (short ? 12 : 6) * penaltyScale;
    if (ds) score -= 8 * penaltyScale;
    if (Number(fieldSize) >= 12 && start >= 10) score -= 4 * penaltyScale;
    return Math.max(0, Math.min(100, score));
  }

  function weightedFeatureScore(features, weights, referenceWeights = weights, marketAgreement = null) {
    const effectiveWeights = { ...weights };
    if (Number.isFinite(marketAgreement)) effectiveWeights.market = Number(weights.market || 0) * Math.max(0.15, marketAgreement / 100);
    const available = Object.entries(features || {}).filter(([key, value]) => Number.isFinite(value) && Number(effectiveWeights[key]) > 0);
    const availableWeight = available.reduce((sum, [key]) => sum + Number(effectiveWeights[key]), 0);
    const referenceWeight = Object.values(referenceWeights || {}).reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0);
    const rawScore = availableWeight
      ? available.reduce((sum, [key, value]) => sum + value * Number(effectiveWeights[key]), 0) / availableWeight
      : 50;
    const coverage = referenceWeight ? Math.min(1, availableWeight / referenceWeight) : 0;
    // v346 EKSİK VERİ DÜZELTMESİ: puan artık 50'ye ÇEKİLMEZ. Eksik özellikler `available`
    // süzgecinden düştüğü için ağırlıklar zaten mevcut bileşenler arasında orantılı dağılır;
    // puan bu bileşenlerin ağırlıklı ortalamasıdır (ham). Eksik verinin bedeli puana değil
    // OLASILIĞA yazılır: `raceWinProbabilities` sapması kapsamla büyür (7 + (100-kapsam)×0,08),
    // yani az verili at aynı puanda daha geniş bir dağılım alır. Böylece karekök çekmenin
    // "zayıf atı 50'ye şişirme" etkisi de, eksik veriyi cezalandırma etkisi de kalkar.
    const score = rawScore;
    return { score, rawScore, coverage: coverage * 100, availableWeight, referenceWeight };
  }

  function horseNumber(horse) {
    const value = Number(horse?.number ?? horse?.no ?? horse?.horseNumber);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  // TJK form dizisinde "0" 10. ve gerisidir. Puan hattı onu saymaz: sayan aday
  // (`npm run blind:gate -- --candidate=form-tenth`) kör kapıdan kaldı; bkz. lib/form-parser.js.
  function formPlaces(value) {
    if (FORM_PARSER?.placesOf) return FORM_PARSER.placesOf(value);
    if (value === null || value === undefined || value === '') return [];
    return String(value).replace(/[^0-9]/g, '').slice(0, 6).split('')
      .map(Number)
      .filter((place) => place >= 1 && place <= 9);
  }

  // v346 — Ağırlıklı form puanı (en son koşu en yüksek ağırlık, n/(n+2) örneklem düzeltmesi).
  function formScore(value) {
    if (FORM_PARSER?.weightedScore) return FORM_PARSER.weightedScore(value);
    const places = formPlaces(value);
    if (!places.length) return null;
    const mean = places.reduce((sum, place) => sum + ((10 - place) / 9) * 100, 0) / places.length;
    const confidence = places.length / (places.length + 2);
    return Math.round((50 + (mean - 50) * confidence) * 10) / 10;
  }

  function clampScore(value) {
    return Math.max(0, Math.min(100, value));
  }

  // Aile/ekip, gizli eküri ve kardeşlik sinyalleri ayrı bir "ilişki" katmanıdır: 23 çekirdek
  // ağırlığa dokunmaz, sınırlı bir üst sınırla (en fazla +3,0 puan) nihai puana eklenir.
  function relationshipBonus(horse) {
    const sibling = Number(horse?.siblingFit);
    const coupling = Number(horse?.couplingFit);
    const family = Number(horse?.familyFit);
    let bonus = 0;
    if (Number.isFinite(sibling)) bonus += Math.max(0, Math.min(100, sibling)) / 100 * 1.5;
    if (Number.isFinite(coupling)) bonus += Math.max(0, Math.min(100, coupling)) / 100 * 1.0;
    if (Number.isFinite(family)) bonus += Math.max(0, Math.min(100, family)) / 100 * 0.75;
    return Math.min(3, bonus);
  }

  // v346 — FORM YÖNÜ (sınırlı yan sinyal): "Son 6" yönü tek kaynaktan (lib/form-parser.js) okunur.
  // Formu iyileşen at (son 1-2 koşu daha eskilere göre daha iyi) küçük bir pozitif, kötüleşen at
  // küçük bir negatif düzeltme alır. Toplam yan sinyal tavanı ±4 puanı AŞMAZ (v307 `capSideSignals`
  // ile aynı sınıf) ve çekirdek ağırlıklara dokunmaz.
  // v346.2 — VARSAYILAN KAPALI: arşivde "Son 6" kapsamı 0/14.680 olduğu için bu ±3 düzeltmenin
  // isabete katkısı ÖLÇÜLEMİYOR (yakınlık ağırlığı `features.form` içinde zaten var). Ölçüm kapısı
  // geçilene kadar yalnız `globalThis.RACE_FORM_TREND_BONUS === true` ile (lib/feature-flags.js
  // `formTrendBonus`) devreye girer.
  const FORM_TREND_BONUS = 3;
  function formTrendAdjustment(horse) {
    if (globalThis.RACE_FORM_TREND_BONUS !== true) return 0;
    const trend = FORM_PARSER?.trend ? FORM_PARSER.trend(horse?.last6 ?? horse?.form) : null;
    if (trend === 'up') return FORM_TREND_BONUS;
    if (trend === 'down') return -FORM_TREND_BONUS;
    return 0;
  }

  // İlk start / az start atı yalnız drawFit + weightFit ile 50'de kilitlememek için
  // startClass fallback'i (varsa) veya mevcut s20/pedigri/piyasa özelliklerinden türetilen
  // taban, sınırlı bir pozitif katkı olarak eklenir (en fazla +4,0 puan).
  function startFallbackFromFeatures(features) {
    const components = [
      ['market', 0.28],
      ['pedigree', 0.34],
      ['s20Fit', 0.25],
      ['jockeyFit', 0.10],
      ['drawFit', 0.08]
    ];
    let weighted = 0;
    let total = 0;
    for (const [key, weight] of components) {
      const value = measured(features?.[key]);
      if (value === null) continue;
      weighted += value * weight;
      total += weight;
    }
    return total > 0 ? weighted / total : null;
  }

  function debutBaseBonus(horse, features) {
    const starts = measured(horse?.startStarts);
    if (!Number.isSafeInteger(starts) || starts < 0 || starts > 2) return 0;
    const fallback = measured(horse?.startFallbackScore) ?? startFallbackFromFeatures(features);
    if (!Number.isFinite(fallback)) return 0;
    const gap = Math.max(0, fallback - 50);
    return Math.min(4, gap * (starts === 0 ? 0.35 : 0.25));
  }

  function projectWeights(weights) {
    const positive = Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, BASE_WEIGHTS[key] > 0 ? Math.max(0, Number(weights?.[key]) || 0) : 0]));
    const total = Object.values(positive).reduce((sum, weight) => sum + weight, 0);
    if (!(total > 0)) return { ...BASE_WEIGHTS };
    return Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, positive[key] / total]));
  }

  function brierScore(races, weights) {
    if (!races?.length) return Infinity;
    return races.reduce((total, race) => {
      const probabilities = raceWinProbabilities(race.horses, weights);
      const winner = horseNumber({ number: race.winner });
      return total + probabilities.reduce((sum, probability, index) => sum + (probability - (horseNumber(race.horses[index]) === winner ? 1 : 0)) ** 2, 0);
    }, 0) / races.length;
  }

  function rankForWeights(horses, weights) {
    return [...(horses || [])].sort((a, b) => {
      const score = (horse) => weightedFeatureScore(horse.features, weights, weights, horse.marketAgreement).score;
      return score(b) - score(a)
        || String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR')
        || (horseNumber(a) ?? Number.MAX_SAFE_INTEGER) - (horseNumber(b) ?? Number.MAX_SAFE_INTEGER);
    });
  }

  function weightedFeatureScoreGradient(features, weights, marketAgreement = null) {
    const referenceWeight = Object.values(weights || {}).reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0);
    const marketFactor = Number.isFinite(marketAgreement) ? Math.max(0.15, marketAgreement / 100) : 1;
    const available = Object.entries(features || {}).filter(([key, value]) => {
      const weight = Number(weights?.[key]);
      const effectiveWeight = weight * (key === 'market' ? marketFactor : 1);
      return Number.isFinite(value) && Number.isFinite(effectiveWeight) && effectiveWeight > 0;
    }).map(([key, value]) => ({
      key,
      value,
      factor: key === 'market' ? marketFactor : 1,
      effectiveWeight: Number(weights[key]) * (key === 'market' ? marketFactor : 1)
    }));
    const availableWeight = available.reduce((sum, item) => sum + item.effectiveWeight, 0);
    if (!availableWeight || !referenceWeight) return Object.fromEntries(Object.keys(weights || {}).map((key) => [key, 0]));

    const rawScore = available.reduce((sum, item) => sum + item.value * item.effectiveWeight, 0) / availableWeight;
    const coverage = Math.min(1, availableWeight / referenceWeight);
    if (!(coverage > 0)) return Object.fromEntries(Object.keys(weights || {}).map((key) => [key, 0]));

    const present = new Map(available.map((item) => [item.key, item]));
    return Object.fromEntries(Object.keys(weights || {}).map((key) => {
      const item = present.get(key);
      const effectiveFactor = item?.factor || 0;
      const rawDerivative = item ? effectiveFactor * (item.value - rawScore) / availableWeight : 0;
      // v346.1: puan 50'ye çekilmediği için türevde kapsam (coverage) terimi YOKTUR; puan
      // yalnız mevcut bileşenlerin ağırlıklı ortalamasıdır (ağırlık artışı ortalamayı
      // (değer − ortalama)/Σw kadar kaydırır). Öğrenme gradyanı da bunu izlemek zorunda,
      // yoksa `Math.sqrt` terimi eski formüle göre yanlış yön verir.
      const scoreDerivative = rawDerivative;
      return [key, Number.isFinite(scoreDerivative) ? scoreDerivative : 0];
    }));
  }

  function softmaxScores(horses, weights) {
    const scores = horses.map((horse) => Number.isFinite(horse?.adjustedScore)
      ? horse.adjustedScore
      : weightedFeatureScore(horse.features, weights, weights, horse.marketAgreement).score);
    const logits = scores.map((score) => score / 12.5);
    const maximum = Math.max(...logits);
    const exponentials = logits.map((value) => Math.exp(value - maximum));
    const total = exponentials.reduce((sum, value) => sum + value, 0) || 1;
    return exponentials.map((value) => value / total);
  }

  function normalCdf(value) {
    const sign = value < 0 ? -1 : 1;
    const absolute = Math.abs(value) / Math.sqrt(2);
    const t = 1 / (1 + 0.3275911 * absolute);
    const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-absolute * absolute);
    return 0.5 * (1 + sign * erf);
  }

  // Archive backtests show the raw normal model is overconfident: its leader averages
  // ~47% win probability while actually winning ~18%. Shrinking toward uniform at 0.75
  // lowered leave-one-date-out log loss from 2.80 to 2.23 on the 127-race archive.
  const PROBABILITY_SHRINK = 0.75;

  function calibrateProbabilities(probabilities, shrink = PROBABILITY_SHRINK) {
    if (!Array.isArray(probabilities) || probabilities.length < 2) return probabilities;
    const uniform = 1 / probabilities.length;
    // Small fields stay sharper; the archive calibration is based on 8+ runner fields.
    const factor = Math.max(0, Math.min(shrink, shrink * (probabilities.length - 2) / 6));
    return probabilities.map((probability) => (1 - factor) * probability + factor * uniform);
  }

  function capMarketShare(weights, featuresByHorse) {

    const adjusted = { ...weights };

    const available = new Set(featuresByHorse.flatMap((features) => Object.keys(features).filter((key) => Number.isFinite(features[key]))));

    const marketKeys = ['market', 'marketMovementFit'].filter((key) => available.has(key) && Number(adjusted[key]) > 0);

    const totalAdjusted = Object.keys(adjusted).filter((key) => available.has(key)).reduce((sum, key) => sum + Math.max(0, Number(adjusted[key]) || 0), 0);

    const marketTotal = marketKeys.reduce((sum, key) => sum + Number(adjusted[key]), 0);

    if (totalAdjusted > marketTotal && marketTotal / totalAdjusted > MARKET_SHARE_CAP) {

      const factor = MARKET_SHARE_CAP * (totalAdjusted - marketTotal) / ((1 - MARKET_SHARE_CAP) * marketTotal);

      for (const key of marketKeys) adjusted[key] *= factor;

    }

    return adjusted;

  }


  function theoreticalWinProbabilities(horses, weights, intervals = 1200) {
    if (!horses.length) return [];
    if (horses.length === 1) return [1];
    const requestedIntervals = Math.max(2, Math.min(10000, Math.floor(Number(intervals) || 1200)));
    const intervalCount = requestedIntervals % 2 === 0 ? requestedIntervals : requestedIntervals + 1;
    const distributions = horses.map((horse) => {
      const base = Number.isFinite(horse?.adjustedScore)
        ? horse.adjustedScore
        : weightedFeatureScore(horse.features, weights, weights, horse.marketAgreement).score;
      const mean = Math.max(0, Math.min(100, base));
      const coverage = Number(horse.coverage) || 0;
      return { mean, deviation: 7 + (100 - coverage) * 0.08 };
    });
    const lower = Math.min(...distributions.map(({ mean, deviation }) => mean - 9 * deviation));
    const upper = Math.max(...distributions.map(({ mean, deviation }) => mean + 9 * deviation));
    const step = (upper - lower) / intervalCount;
    const integrals = distributions.map(() => 0);
    for (let point = 0; point <= intervalCount; point += 1) {
      const x = lower + point * step;
      const weight = point === 0 || point === intervalCount ? 1 : point % 2 ? 4 : 2;
      const cdfs = distributions.map((other) => normalCdf((x - other.mean) / other.deviation));
      const prefix = [1];
      for (let index = 0; index < cdfs.length; index += 1) prefix.push(prefix[index] * cdfs[index]);
      let suffix = 1;
      for (let index = distributions.length - 1; index >= 0; index -= 1) {
        const { mean, deviation } = distributions[index];
        const z = (x - mean) / deviation;
        const density = Math.exp(-0.5 * z * z) / (deviation * Math.sqrt(2 * Math.PI));
        integrals[index] += weight * density * prefix[index] * suffix;
        suffix *= cdfs[index];
      }
    }
    const probabilities = integrals.map((integral) => integral * step / 3);
    const total = probabilities.reduce((sum, probability) => sum + probability, 0);
    return calibrateProbabilities(probabilities.map((probability) => total > 0 ? probability / total : 1 / horses.length));
  }

  // Single entry point for the probability model the app ships: same normal-integral means,
  // coverage-derived deviation and uniform shrink. Coverage must be re-derived for the weight
  // set being scored; a stored value can come from a different weight set and would otherwise
  // bias every comparison. Stored coverage is only a fallback when features are unavailable.
  function raceWinProbabilities(horses, weights) {
    const prepared = (Array.isArray(horses) ? horses : []).map((horse) => {
      const stored = Number(horse?.coverage);
      const derived = weightedFeatureScore(horse?.features, weights, weights, horse?.marketAgreement).coverage;
      const coverage = derived > 0 ? Math.round(derived) : Number.isFinite(stored) && stored > 0 ? stored : 0;
      return { ...horse, coverage };
    });
    return theoreticalWinProbabilities(prepared, weights);
  }

  function marketMovementScore(horse) {
    const rawAgf = horse.agf;
    const rawPreviousAgf = horse.agfPrevious ?? (Array.isArray(horse.agfValues) ? horse.agfValues.at(-2) : null);
    if (rawAgf !== null && rawAgf !== undefined && rawAgf !== '' && rawPreviousAgf !== null && rawPreviousAgf !== undefined && rawPreviousAgf !== '') {
      const agf = Number(rawAgf);
      const previousAgf = Number(rawPreviousAgf);
      if (Number.isFinite(agf) && Number.isFinite(previousAgf)) return Math.max(0, Math.min(100, 50 + (agf - previousAgf) * 2));
    }
    const odds = Number(horse.odds);
    const previousOdds = Number(horse.oddsPrevious);
    if (horse.odds === null || horse.odds === undefined || horse.oddsPrevious === null || horse.oddsPrevious === undefined
      || !Number.isFinite(odds) || odds <= 0 || !Number.isFinite(previousOdds) || previousOdds <= 0) return null;
    return Math.max(0, Math.min(100, 50 + ((previousOdds - odds) / previousOdds) * 25));
  }

  function compareRankedHorses(a, b) {
    const shareDifference = (Number(b.modelShare) || 0) - (Number(a.modelShare) || 0);
    if (Math.abs(shareDifference) > 1e-12) return shareDifference;
    const agfDifference = (Number(b.agf) || 0) - (Number(a.agf) || 0);
    if (agfDifference) return agfDifference;
    const nameOrder = String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR');
    if (nameOrder) return nameOrder;
    const aNumber = Number.isSafeInteger(a.number) && a.number > 0 ? a.number : Number.MAX_SAFE_INTEGER;
    const bNumber = Number.isSafeInteger(b.number) && b.number > 0 ? b.number : Number.MAX_SAFE_INTEGER;
    return aNumber - bNumber;
  }

  function sortByMarketRank(horses) {
    return [...(Array.isArray(horses) ? horses : [])].sort((a, b) => {
      const aRank = Number(a?.marketRank);
      const bRank = Number(b?.marketRank);
      const aHas = Number.isFinite(aRank) && aRank > 0;
      const bHas = Number.isFinite(bRank) && bRank > 0;
      if (aHas && bHas && aRank !== bRank) return aRank - bRank;
      if (aHas !== bHas) return aHas ? -1 : 1;
      return (Number(b?.score) || 0) - (Number(a?.score) || 0)
        || String(a?.name || '').localeCompare(String(b?.name || ''), 'tr-TR')
        || (horseNumber(a) ?? Number.MAX_SAFE_INTEGER) - (horseNumber(b) ?? Number.MAX_SAFE_INTEGER);
    });
  }

  // v346 — TEK BANKO EŞİĞİ: 12 / 12,5 / 15 / 25 çelişkisi kaldırıldı. Lider güveni ve banko
  // kararı aynı kaynaktan (`lib/banko-decision.js` CONFIG) okunur; modül yoksa CONFIG'in
  // yayınlanmış varsayılanları kullanılır (tarayıcıda modül index.html'de scoring.js'ten önce
  // yüklenir). Yakın fark bandındaki (±NEAR_TIE) lider "eşit rakip" sayılır ve banko sayılmaz.
  const BANKO_DECISION = (() => {
    try { return require('./lib/banko-decision'); } catch { /* tarayıcı */ }
    return typeof globalThis !== 'undefined' ? globalThis.RaceBankoDecision : null;
  })();
  const BANKO_CONFIG = BANKO_DECISION?.CONFIG || {};
  const LEADER_HIGH_GAP = BANKO_CONFIG.HARD_LOCK_GAP ?? 15;
  const LEADER_GAP = BANKO_CONFIG.SINGLE_GAP ?? 12;
  const LEADER_NEAR_TIE = BANKO_CONFIG.NEAR_TIE ?? 6;
  const LEADER_COVERAGE_MIN = 50;

  function leaderConfidence(horses) {
    const sorted = [...(Array.isArray(horses) ? horses : [])].sort((a, b) => (Number(b?.score) || 0) - (Number(a?.score) || 0));
    if (!sorted.length) return { level: 'unknown', label: 'Belirsiz', gap: null, coverage: null, leader: null };
    const leader = sorted[0];
    const gap = sorted.length > 1 ? (Number(leader.score) || 0) - (Number(sorted[1].score) || 0) : 0;
    const coverage = Number(leader.independentCoverage) || 0;
    const level = gap >= LEADER_HIGH_GAP && coverage >= LEADER_COVERAGE_MIN
      ? 'high'
      : gap >= LEADER_GAP && coverage >= LEADER_COVERAGE_MIN ? 'medium-high' : 'low';
    const label = level === 'high'
      ? 'Yüksek güven'
      : level === 'medium-high' ? 'Orta-yüksek güven' : 'Düşük güven';
    const equalRival = !(gap > LEADER_NEAR_TIE);
    return { level, label, gap, coverage, leader, equalRival, bankoLock: level !== 'low' && !equalRival };
  }

  function scoreRaceWithWeights(race, weights, profileScoreFn, sireProfileScoreFn) {
    const active = (Array.isArray(race?.horses) ? race.horses : []).filter((horse) => !horse.scratched).map((horse) => ({
      ...horse,
      number: (() => {
        const value = horse.number ?? horse.horseNumber ?? horse.no;
        const parsed = value === null || value === undefined || value === "" ? null : Number(value);
        return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
      })(),
      hp: Number(horse.hp ?? horse.handicapPoints) || null,
      agf: Number(horse.agf) || null,
      odds: Number(horse.odds) || null,
      last6: String(horse.last6 ?? horse.form ?? "")
    }));
    if (!active.length) return [];
    const timePaces = active.map((horse) => Number(horse.timePace)).filter((pace) => Number.isFinite(pace) && pace > 0).sort((a, b) => a - b);
    const middlePace = Math.floor(timePaces.length / 2);
    const medianTimePace = timePaces.length >= 2
      ? timePaces.length % 2 ? timePaces[middlePace] : (timePaces[middlePace - 1] + timePaces[middlePace]) / 2
      : null;
    const bestTimeSeconds = (value) => {
      const parts = String(value ?? '').trim().split('.').filter((part) => /^\d+$/.test(part));
      if (parts.length < 2) return null;
      const seconds = Number(parts[0]) * 60 + Number(parts[1]) + (parts[2] ? Number(`0.${parts[2]}`) : 0);
      return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
    };
    // v346 — BÜLTEN "En İyi Derece" AKTİF KULLANIM: geçmiş derece (timePace) yoksa aynı
    // yarıştaki atların En İyi Derece'si yarış içi normalize edilir (en hızlı 100, en yavaş 0).
    // En az 3 atın derecesi yoksa sinyal susar (uydurma yok).
    const bulletinTimes = active
      .map((horse) => bestTimeSeconds(horse.bestTime ?? horse.bulletinWorkoutTime))
      .filter((value) => value !== null);
    const bestTimeMin = bulletinTimes.length >= 3 ? Math.min(...bulletinTimes) : null;
    const bestTimeMax = bulletinTimes.length >= 3 ? Math.max(...bulletinTimes) : null;
    const maxHp = Math.max(1, ...active.map((horse) => horse.hp || 0));
    const hpValues = active.map((horse) => horse.hp)
      .filter((value) => value !== null && value !== undefined && value !== '')
      .map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    const hpMedian = hpValues.length
      ? (hpValues.length % 2 ? hpValues[(hpValues.length - 1) / 2] : (hpValues[hpValues.length / 2 - 1] + hpValues[hpValues.length / 2]) / 2)
      : null;
    const s20Values = active.map((horse) => horse.s20)
      .filter((value) => value !== null && value !== undefined && value !== '')
      .map(Number).filter(Number.isFinite);
    const minS20 = s20Values.length ? Math.min(...s20Values) : null;
    const maxS20 = s20Values.length ? Math.max(...s20Values) : null;
    const maxAgf = Math.max(1, ...active.map((horse) => horse.agf || 0));
    const speeds = active.map((horse) => measured(horse.basicSpeed ?? horse.speedRating ?? horse.speed)).filter((value) => value !== null);
    const minimumSpeed = speeds.length ? Math.min(...speeds) : null;
    const maximumSpeed = speeds.length ? Math.max(...speeds) : null;
    const weightsInKg = active.map((horse) => {
      const base = Number(horse.weight ?? horse.assignedWeight);
      const extra = Number(horse.weightExtra || 0);
      return Number.isFinite(base) ? base + (Number.isFinite(extra) ? extra : 0) : null;
    }).filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
    const middleWeight = weightsInKg.length ? weightsInKg[Math.floor(weightsInKg.length / 2)] : null;
    const validOdds = active.map((horse) => horse.odds).filter((odds) => odds > 0);
    const favoriteOdds = Math.min(...validOdds);
    const totalWeight = Object.values(weights).reduce((sum, weight) => sum + weight, 0) || 1;
    const marketWeights = marketWeightsFor(race);
    const ranked = active.map((horse) => {
      const getProfileScore = profileScoreFn || (() => null);
      const sire = horse.sire ? getProfileScore(horse.sire, race.distance) : null;
      const dam = horse.dam ? getProfileScore(horse.dam, race.distance) : null;
      const damSire = horse.damSire ? getProfileScore(horse.damSire, race.distance) : null;
      const learnedPedigree = horse.pedigreeFit !== null && horse.pedigreeFit !== undefined && Number.isFinite(Number(horse.pedigreeFit)) ? Number(horse.pedigreeFit) : null;
      const learnedForm = horse.formScore !== null && horse.formScore !== undefined && Number.isFinite(Number(horse.formScore)) ? Number(horse.formScore) : null;
      const rawWeight = horse.weight ?? horse.assignedWeight;
      const weightBase = rawWeight === null || rawWeight === undefined || rawWeight === '' ? null : Number(rawWeight);
      const weightExtra = Number(horse.weightExtra || 0);
      const weightTotal = Number.isFinite(weightBase) ? weightBase + (Number.isFinite(weightExtra) ? weightExtra : 0) : null;
      const sireDatabaseRaw = typeof sireProfileScoreFn === "function" ? sireProfileScoreFn(horse, race) : null;
      const sireDatabaseValue = sireDatabaseRaw === null || sireDatabaseRaw === undefined || sireDatabaseRaw === "" ? null : Number(sireDatabaseRaw);
      const sireDatabasePedigree = Number.isFinite(sireDatabaseValue) ? sireDatabaseValue : null;
      const profileLines = [[sire, 0.45], [dam, 0.3], [damSire, 0.25]].filter(([value]) => value !== null);
      const profilePedigree = profileLines.length
        ? profileLines.reduce((sum, [value, weight]) => sum + value * weight, 0) / profileLines.reduce((sum, [, weight]) => sum + weight, 0)
        : null;
      const pedigreeSource = horse.pedigreeAnalysis?.matched ? horse.pedigreeAnalysis.source : learnedPedigree !== null ? "Arşiv soy hattı" : sireDatabasePedigree !== null ? "Aygır veri tabanı" : profilePedigree !== null ? "Genel soy profili" : "Veri yok";
      const agfScore = horse.agf > 0 ? horse.agf / maxAgf * 100 : null;
      const oddsScore = horse.odds > 0 && Number.isFinite(favoriteOdds) ? favoriteOdds / horse.odds * 100 : null;
      const market = agfScore !== null && oddsScore !== null ? agfScore * marketWeights.agf + oddsScore * marketWeights.odds : agfScore ?? oddsScore;
      const marketAgreement = agfScore !== null && oddsScore !== null ? Math.max(0, 100 - Math.abs(agfScore - oddsScore)) : null;
      const features = {
        rating: horse.hp ? horse.hp / maxHp * 100 : null,
        // v346 ÖLÇEK EŞİTLEME: hız alt puanı da diğer ölçütler gibi 0-100 ölçeğindedir
        // (eskiden 50-100'e sıkıştırılıyordu; yayınlanan ağırlık yüzdesiyle uyuşmuyordu).
        speed: measured(horse.basicSpeed ?? horse.speedRating ?? horse.speed) !== null && minimumSpeed !== null
          ? maximumSpeed === minimumSpeed ? 50 : Math.round((Number(horse.basicSpeed ?? horse.speedRating ?? horse.speed) - minimumSpeed) / (maximumSpeed - minimumSpeed) * 1000) / 10
          : null,
        form: (() => {
          const computed = formScore(horse.last6 ?? horse.form);
          return computed !== null ? computed : learnedForm;
        })(),
        s20Fit: s20FitScore(horse.s20, minS20, maxS20),
        drawFit: drawFitScore(horse, race?.distance, active.length),
        market,
        pedigree: learnedPedigree ?? sireDatabasePedigree ?? profilePedigree,
        groupFit: horse.groupFit !== null && horse.groupFit !== undefined && Number.isFinite(Number(horse.groupFit)) ? Number(horse.groupFit) : null,
        rivalFit: horse.rivalFit !== null && horse.rivalFit !== undefined && Number.isFinite(Number(horse.rivalFit)) ? Number(horse.rivalFit) : null,
        timeFit: Number.isFinite(Number(horse.timePace)) && Number(horse.timePace) > 0 && medianTimePace !== null
          ? Math.max(0, Math.min(100, Math.round((50 + (medianTimePace - Number(horse.timePace)) / medianTimePace * 400) * 10) / 10))
          : (() => {
            // v346: En İyi Derece de 0-100 ölçeğinde (en hızlı 100, en yavaş 0) — `timePace`
            // yolunun simetrik ölçeğiyle aynı; yayınlanan ağırlık yüzdesi gerçeği yansıtır.
            const seconds = bestTimeSeconds(horse.bestTime ?? horse.bulletinWorkoutTime);
            if (seconds === null || bestTimeMin === null || bestTimeMax === null) return null;
            const span = bestTimeMax - bestTimeMin;
            return span > 0 ? Math.round(((bestTimeMax - seconds) / span) * 100 * 10) / 10 : 50;
          })(),
        bestTimeFit: (() => {
          const seconds = bestTimeSeconds(horse.bestTime ?? horse.bulletinWorkoutTime);
          if (seconds === null || bestTimeMin === null || bestTimeMax === null) return null;
          const span = bestTimeMax - bestTimeMin;
          return span > 0 ? Math.round((50 + ((bestTimeMax - seconds) / span) * 50) * 10) / 10 : 50;
        })(),
        classHistory: horse.classHistoryScore !== null && horse.classHistoryScore !== undefined && Number.isFinite(Number(horse.classHistoryScore)) ? Number(horse.classHistoryScore) : null,
        venueFit: horse.venueFit !== null && horse.venueFit !== undefined && Number.isFinite(Number(horse.venueFit)) ? Number(horse.venueFit) : null,
        weatherFit: horse.weatherFit !== null && horse.weatherFit !== undefined && Number.isFinite(Number(horse.weatherFit)) ? Number(horse.weatherFit) : null,
        trackFit: horse.trackFit !== null && horse.trackFit !== undefined && Number.isFinite(Number(horse.trackFit)) ? Number(horse.trackFit) : null,
        jockeyFit: horse.jockeyFit !== null && horse.jockeyFit !== undefined && Number.isFinite(Number(horse.jockeyFit)) ? Number(horse.jockeyFit) : null,
        jockeyPairFit: horse.jockeyPairFit !== null && horse.jockeyPairFit !== undefined && Number.isFinite(Number(horse.jockeyPairFit)) ? Number(horse.jockeyPairFit) : null,
        distanceFit: horse.distanceFit !== null && horse.distanceFit !== undefined && Number.isFinite(Number(horse.distanceFit)) ? Number(horse.distanceFit) : null,
        dosageDistanceFit: horse.dosageDistanceFit !== null && horse.dosageDistanceFit !== undefined && Number.isFinite(Number(horse.dosageDistanceFit)) ? Number(horse.dosageDistanceFit) : null,
        // Gün sayısı bültendeki KGS'den (daysSinceLastRace) ya da arşiv bağlamından (restDays)
        // gelir; formül tek yerde (restFitScore) durur.
        restFit: (() => {
          // v346 KGS EZİLME KORUMASI: bültende geçerli KGS varsa arşiv türevi (restDays)
          // onun üzerine YAZMAZ; arşiv yalnız bülten değeri yokken kullanılır.
          const days = [horse.daysSinceLastRace, horse.restDays]
            .find((value) => value !== null && value !== undefined && value !== ''
              && Number.isFinite(Number(value)) && Number(value) >= 0);
          if (days !== undefined) return restFitScore(days, { s20: horse.s20, hp: horse.hp, hpMedian });
          return horse.restFit !== null && horse.restFit !== undefined && Number.isFinite(Number(horse.restFit))
            ? Number(horse.restFit)
            : null;
        })(),
        weightFit: (() => {
          const current = middleWeight !== null && weightTotal !== null
            ? Math.max(35, Math.min(65, 50 + (middleWeight - weightTotal) * 2.5))
            : null;
          const context = horse.weightFit !== null && horse.weightFit !== undefined && Number.isFinite(Number(horse.weightFit))
            ? Number(horse.weightFit)
            : null;
          if (current !== null && context !== null) return Math.round((current * 0.85 + context * 0.15) * 10) / 10;
          return current ?? context;
        })(),
        workoutFit: [horse.workoutFit, horse.trainingFit, horse.idmanScore].find((value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))) !== undefined
          ? Number([horse.workoutFit, horse.trainingFit, horse.idmanScore].find((value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))))
          : null,
        marketMovementFit: horse.marketMovementFit !== null && horse.marketMovementFit !== undefined && Number.isFinite(Number(horse.marketMovementFit))
          ? Number(horse.marketMovementFit)
          : marketMovementScore(horse),
        tackFit: horse.tackFit !== null && horse.tackFit !== undefined && Number.isFinite(Number(horse.tackFit)) ? Number(horse.tackFit) : null
      };
      // v346 — EN İYİ DERECE artık `timeFit` içinde doğrudan kullanılır (yukarıdaki geri dönüş).
      // ±12 tavanlı vekil katmanı KALDIRILDI: aynı veriyi iki farklı ölçekle ikinci kez sayıyordu.
      const scoreResult = weightedFeatureScore(features, weights, weights, marketAgreement);
      const relationship = relationshipBonus(horse);
      const debutBase = debutBaseBonus(horse, features);
      const formTrend = formTrendAdjustment(horse);
      // Çekirdek ağırlıklara girmeyen, sınırlı yan katkıların TOPLAMI. Saha ortalaması öncülü
      // (aşağıda) yalnız ham puanı çeker; bu toplam öncülden SONRA eklenir.
      const sideBonus = relationship + debutBase + formTrend;
      const adjustedScore = clampScore(scoreResult.score + sideBonus);
      const independentKeys = Object.keys(weights).filter((key) => key !== "market" && Number.isFinite(features[key]) && Number(weights[key]) > 0);
      const independentWeight = independentKeys.reduce((sum, key) => sum + Number(weights[key]), 0);
      const performanceScore = independentWeight ? independentKeys.reduce((sum, key) => sum + features[key] * Number(weights[key]), 0) / independentWeight : null;
      const independentCoverage = Math.round(Math.min(1, independentWeight / Math.max(0.01, totalWeight - Number(weights.market || 0))) * 100);
      const missingSignals = Object.keys(weights).filter((key) => Number(weights[key]) > 0 && !Number.isFinite(features[key])).map((key) => FEATURE_LABELS[key] || key);
      const marketConflict = marketAgreement !== null && marketAgreement < 40;
      const coverage = Math.round(scoreResult.coverage);
      let confidence = coverage >= 70 && independentCoverage >= 60
        ? "Yüksek"
        : coverage >= 50 && independentCoverage >= 35
          ? "Orta"
          : "Düşük";
      if (marketConflict) confidence = confidence === "Yüksek" ? "Orta" : "Düşük";
      const rawScore = scoreResult.rawScore;
      const score = adjustedScore;
      const signal = independentKeys.length < 2 || independentCoverage < 35 || coverage < 40 || performanceScore === null || features.market === null
        ? "Veri yetersiz"
        : performanceScore - features.market >= 12
          ? "Sürpriz adayı"
          : features.market - performanceScore >= 15
            ? "Favori riski"
            : "Sinyaller uyumlu";
      return { ...horse, score: Math.round(score * 10) / 10, adjustedScore: Math.round(adjustedScore * 10) / 10, rawScore: Math.round(rawScore * 10) / 10, relationshipBonus: Math.round(relationship * 10) / 10, debutBaseBonus: Math.round(debutBase * 10) / 10, formTrendBonus: formTrend, sideBonus, features, pedigreeSource, performanceScore, marketScore: features.market, marketAgreement, marketConflict, missingSignals, coverage, independentCoverage, confidence, signal };
    });
    // v346.1 — EKSİK VERİ: 50'ye çekme yerine SAHA ORTALAMASINA çekme. Puan, mevcut
    // bileşenlerin orantılı ağırlıklı ortalamasıdır (rawScore, yukarıda); burada yalnız
    // kapsamı %100'ün altındaki at, GÜVENİLİR ATLARIN (kapsam >= %50) saha ortalamasına
    // doğru kapsam oranında çekilir. Böylece (a) tek güçlü özelliği olan az verili at
    // 100 puana fırlayıp "sahte favori" olmaz, (b) ortalamanın altındaki az verili at
    // eksik veriden puan KAYBETMEZ (50 sabitine değil sahanın kendi ortalamasına çekilir),
    // (c) tam verili at hiç değişmez. Belirsizlik ayrıca olasılık sapmasına yazılır.
    const reliableScores = ranked.filter((horse) => Number(horse.coverage) >= 50).map((horse) => Number(horse.rawScore)).filter(Number.isFinite);
    const fieldMean = reliableScores.length
      ? reliableScores.reduce((sum, value) => sum + value, 0) / reliableScores.length
      : (ranked.map((horse) => Number(horse.rawScore)).filter(Number.isFinite).reduce((sum, value, _, list) => sum + value / list.length, 0) || null);
    // Saha ortalaması öncülü en az 3 atlı saha ister: 2 atlı kenar kartta "saha ortalaması"
    // tek bilgili atın kendisi olur ve eksik verili atı ona eşitler; o yüzden 2 atlı saha
    // puanı orantılı ortalama (raw) kalır.
    const priorUsable = ranked.length >= 3;
    const adjusted = priorUsable && Number.isFinite(fieldMean)
      ? ranked.map((horse) => {
        const coverageFactor = Math.min(1, Math.max(0, (Number(horse.coverage) || 0) / 100));
        // Hiç ölçülebilir özelliği olmayan at (%0 kapsam) saha ortalamasını DEVRALMAZ: o at
        // için puan nötr tabandır (rawScore = 50) ve belirsizlik olasılık sapmasındadır.
        if (!(coverageFactor > 0) || !(coverageFactor < 1)) return horse;
        const raw = Number(horse.rawScore);
        // Yalnız ORTALAMANIN ÜSTÜNDEKİ sapma kapsam oranında ortalamaya çekilir; ortalamanın
        // altındaki at ASLA yukarı çekilmez (eksik veriden puan kazanmaz).
        const compressed = raw > fieldMean ? fieldMean + (raw - fieldMean) * coverageFactor : raw;
        // v346.2 — SESSİZ BONUS KAYBI ONARIMI: v346.1 bonusu `adjustedScore - score` farkından
        // okuyordu; ikisi yukarıda AYNI değerle yazıldığı için fark her zaman 0'dı ve aile/eküri/
        // kardeşlik (≤ +3) ile ilk start (≤ +4) katkıları kapsamı %100'ün altındaki her atta
        // skordan siliniyordu. Katkı artık açık `sideBonus` alanından eklenir.
        const withBonus = Math.round(clampScore(compressed + (Number(horse.sideBonus) || 0)) * 10) / 10;
        return {
          ...horse,
          score: withBonus,
          adjustedScore: withBonus,
          fieldMean: Math.round(fieldMean * 10) / 10
        };
      })
      : ranked;
    const shares = softmaxScores(adjusted, weights);
    return adjusted
      .map((horse, index) => ({ ...horse, modelShare: shares[index] }))
      .sort(compareRankedHorses);
  }

  function buildScoreBreakdown(horse) {
    const features = horse.features || {};
    const round = (value) => Number.isFinite(value) ? Math.round(value * 10) / 10 : null;
    const originValues = ['pedigree', 'dosageDistanceFit', 'trackFit', 'distanceFit'].map((key) => features[key]).filter(Number.isFinite);
    return {
      agf: round(features.market),
      hp: round(features.rating),
      form: round(features.form),
      originTrack: originValues.length ? round(originValues.reduce((sum, value) => sum + value, 0) / originValues.length) : null,
      total: round(horse.score)
    };
  }

  function analyzeRace(race, options = {}) {
    const contextKeys = raceContextKeys(race);
    const contextualWeights = contextKeys.map((key) => options.contextWeights?.[key]).find(Boolean) || {};
    const countryKey = String(race?.countryCode || race?.country || '').trim().toLocaleUpperCase('tr-TR');
    const hasCountryContext = Boolean(countryKey && contextKeys.some((key) => key.startsWith(`${countryKey}|`) && options.contextWeights?.[key]));
    const savedWeights = { ...(options.modelWeights || {}), ...contextualWeights };
    const initialWeights = Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key) => [key, savedWeights[key] ?? BASE_WEIGHTS[key]]));
    const initialScored = scoreRaceWithWeights(race, initialWeights, options.profileScore, options.sireProfileScore);
  // v262: dinamik agirlik (uzak-vade/son-dakika) ve tempo bonusu kaldirildi. Ikisi de
        // hicbir uretim yolunda veri bulamiyordu (parser runningStyle uretmiyor; kartta post saati
        // yok). Agirliklar BASE_WEIGHTS'tir; skor ve olasilik ayni kalir.
        const weights = capMarketShare(initialWeights, initialScored.map((horse) => horse.features));
        const scored = scoreRaceWithWeights(race, weights, options.profileScore, options.sireProfileScore);
        const theoretical = theoreticalWinProbabilities(scored, weights);
    const rankForScenario = (scenarioWeights) => new Map([...scored]
      .sort((a, b) => (weightedFeatureScore(b.features, scenarioWeights, scenarioWeights, b.marketAgreement).score
        - weightedFeatureScore(a.features, scenarioWeights, scenarioWeights, a.marketAgreement).score)
        || String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR')
        || (horseNumber(a) ?? Number.MAX_SAFE_INTEGER) - (horseNumber(b) ?? Number.MAX_SAFE_INTEGER))
      .map((horse, index) => [horse, index + 1]));
    const baselineRanks = rankForScenario(BASE_WEIGHTS);
    const noMarketRanks = rankForScenario({ ...weights, market: 0 });
    const marketRanks = new Map(scored
      .filter((horse) => Number.isFinite(horse.marketScore))
      .sort((a, b) => b.marketScore - a.marketScore)
      .map((horse, index) => [horse, index + 1]));

    return scored.map((horse, index) => {
      const baseRank = baselineRanks.get(horse) || index + 1;
      const withoutMarketRank = noMarketRanks.get(horse) || index + 1;
      const marketRank = marketRanks.get(horse) || null;
      const marketLift = withoutMarketRank > index + 1;
      const rankShift = Math.max(Math.abs(index + 1 - baseRank), Math.abs(index + 1 - withoutMarketRank));
      const drivers = Object.entries(horse.features)
        .filter(([key, value]) => Number.isFinite(value) && Number(weights[key]) > 0)
        .map(([key, value]) => {
          const marketFactor = key === 'market' && Number.isFinite(horse.marketAgreement)
            ? Math.max(0.15, horse.marketAgreement / 100)
            : 1;
          return { key, label: FEATURE_LABELS[key] || key, value, impact: (value - 50) * Number(weights[key]) * marketFactor };
        });
      const positiveDrivers = drivers.filter((driver) => driver.impact > 0).sort((a, b) => b.impact - a.impact).slice(0, 3);
      const counterSignals = drivers.filter((driver) => driver.impact < 0).sort((a, b) => a.impact - b.impact).slice(0, 3);
      const riskFlags = [];
      if (countryKey && !hasCountryContext) riskFlags.push('Bu ülke için doğrulanmış ayrı model ağırlığı yok; genel model kullanılıyor.');
      if (horse.independentCoverage < 35) riskFlags.push('Piyasa dışı bağımsız kanıt sınırlı.');
      if (horse.coverage < 50) riskFlags.push('Toplam veri kapsamı düşük; skor daha belirsiz.');
      if (horse.marketConflict) riskFlags.push('AGF ile oran ayrışıyor; piyasa etkisi azaltıldı.');
      if (marketLift) riskFlags.push(`Piyasa etkisi toplam sıralamayı öne taşıyor; piyasa hariç model sırası #${withoutMarketRank}.`);
      if (marketRank !== null && Math.abs(marketRank - withoutMarketRank) >= 2) riskFlags.push(`Piyasa sırası #${marketRank} ile piyasa hariç model sırası #${withoutMarketRank} ayrışıyor; favori/sürpriz riski izlenmeli.`);
      if (rankShift >= 2) riskFlags.push(`Ağırlık/piyasa duyarlılık testinde sıra ${rankShift} basamağa kadar değişiyor.`);
      if (horse.missingSignals.length) riskFlags.push(`Eksik sinyaller: ${horse.missingSignals.join(', ')}.`);
      const confidence = marketLift && horse.independentCoverage < 60 ? 'Düşük' : horse.confidence;
      const evidence = [];
      if (Number.isFinite(horse.features.pedigree)) evidence.push(`Pedigri uyumu ${horse.features.pedigree.toFixed(1)}/100 (${horse.pedigreeSource}); bu pist/mesafe için mevcut eşleşmiş soy verisine dayanır.`);
      if (Number.isFinite(horse.features.weightFit) && Number.isFinite(Number(horse.weight ?? horse.assignedWeight))) evidence.push(`${Number(horse.weight ?? horse.assignedWeight).toLocaleString('tr-TR')} kg sıklet, saha medyanına göre sınırlı bir göreli sinyaldir (${horse.features.weightFit.toFixed(1)}/100); tek başına kazanç garantisi değildir.`);
      if (Number.isFinite(horse.features.rating) && Number(horse.hp ?? horse.handicapPoints)) evidence.push(`HP ${Number(horse.hp ?? horse.handicapPoints)} sınıf göstergesi olarak puanlandı; tek başına sınıf üstünlüğünü kanıtlamaz.`);
      if (Number.isFinite(horse.features.workoutFit)) evidence.push(`İdman sinyali ${horse.features.workoutFit.toFixed(1)}/100 olarak modele katıldı.`);
      if (Number.isFinite(horse.features.speed)) evidence.push(`Bültendeki temel hız verisi saha içinde normalize edildi (${horse.features.speed.toFixed(1)}/100).`);
      const summary = [
        positiveDrivers.length ? `Olumlu sürücüler: ${positiveDrivers.map((driver) => driver.label).join(', ')}.` : '50 nötr çizgisinin üzerinde güçlü bir model sinyali yok.',
        counterSignals.length ? `Karşı sinyaller: ${counterSignals.map((driver) => driver.label).join(', ')}.` : 'Mevcut veride belirgin negatif model sinyali yok.',
        `Birincilik olasılığı, her atın bağımsız normal performans dağılımı varsayımı altında sayısal integralle hesaplanmıştır: %${(theoretical[index] * 100).toFixed(1)}. Bu varsayıma dayalı model tahminidir; tarihsel olarak kalibre edilmiş kesin yarış olasılığı veya kazanç garantisi değildir.`
      ].join(' ');
      return {
        ...horse,
        confidence,
        marketRank,
        marketLift,
        modelShare: theoretical[index],
        theoreticalProbability: theoretical[index],
        countryContextAvailable: hasCountryContext,
        breakdown: buildScoreBreakdown(horse),
        reasoning: {
          summary,
          evidence,
          positiveDrivers,
          counterSignals,
          riskFlags,
          rankStability: Math.round(Math.min(
            Math.max(0, 100 - rankShift * 25),
            horse.coverage,
            horse.independentCoverage
          )),
          baseRank,
          withoutMarketRank,
          marketRank,
          marketLift,
          rankShift,
        }
      };
    }).sort(compareRankedHorses);
  }

  function analyzeBulletinRace(race, historicalSignals = [], options = {}) {
    const source = race && typeof race === 'object' ? race : {};
    const bulletinFields = ['no', 'date', 'city', 'country', 'countryCode', 'venueConfig', 'courseConfig', 'trackConfiguration', 'time', 'distance', 'surface', 'type', 'raceType', 'raceCategory', 'title', 'breed', 'weather', 'trackCondition', 'surfaceChange'];
    const bulletinRace = Object.fromEntries(bulletinFields.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]));
    bulletinRace.horses = (Array.isArray(source.horses) ? source.horses : []).map((horse, index) => {
      const runner = horse && typeof horse === 'object' ? horse : {};
      const fields = ['number', 'horseNumber', 'no', 'name', 'sire', 'dam', 'damSire', 'origin', 'hp', 'handicapPoints', 'form', 'last6', 'agf', 'agfPrevious', 'agfValues', 'odds', 'oddsPrevious', 'weight', 'weightExtra', 'timePace', 'daysSinceLastRace', 'restDays', 'bestTime', 's20', 'age', 'sex', 'couplingGroup', 'startStall', 'owner', 'jockey', 'trainer', 'tack', 'scratched', 'speed', 'basicSpeed', 'speedRating', 'workoutFit', 'workout', 'workoutTime', 'workoutSignal', 'runningStyle', 'style', 'runningType', 'styleConfidence',
        // v300: KORUMA BAYRAKLARI BEYAZ LİSTEDE. Önce `mustInclude` bu listede olmadığı için
        // `foreignRaceAnalyzer.markMorningLine` (YD morning-line) ve koruma katmanlarının yazdığı
        // işaret puanlama çıkışında siliniyordu; `coupon-protection.promoteRequired` korunacak atı
        // hiç göremiyor, `singleFloorOf` da tek-at yasağını okuyamıyordu.
        'mustInclude', 'parentheticalHorseNumber', 'preventSingle', 'longBreakSignal', 'overbetRisk', 'firstTimeTrack', 'agfPool', 'marketFavorite', 'marketContender', 'isCoupled', 'ekuriNote'];
      const safeRunner = Object.fromEntries(fields.filter((key) => runner[key] !== undefined).map((key) => [key, runner[key]]));
      // Bültende kapı numarası "St" sütununda `programStartNumber` olarak durur; model ise
      // `startStall` okur. Eşleme yoksa yapıştırılan kartta kapı sinyali sessizce ölü kalıyordu
      // (arşivde alan %88 dolu, canlı kartta %0).
      if (safeRunner.startStall === undefined && runner.programStartNumber !== undefined) {
        safeRunner.startStall = runner.programStartNumber;
      }
      const history = historicalSignals[index] && typeof historicalSignals[index] === 'object' ? historicalSignals[index] : {};
      const signalFields = ['pedigreeFit', 'dosageDistanceFit', 'groupFit', 'classHistoryScore', 'formScore', 'timePace', 'rivalFit', 'venueFit', 'weatherFit', 'trackFit', 'jockeyFit', 'jockeyPairFit', 'distanceFit', 'daysSinceLastRace', 'restDays', 'restFit', 'weightFit', 'tackFit', 'workoutFit', 'speed', 'basicSpeed', 'speedRating', 'startStall', 'owner', 'jockey', 'trainer', 'tack', 'age', 'sex', 'weightExtra', 's20', 'startFallbackScore', 'startStarts', 'familyFit', 'couplingFit', 'siblingFit'];
      for (const key of signalFields) {
        const value = history[key];
        if (value === null || value === undefined || !Number.isFinite(Number(value))) continue;
        // v346 KGS EZİLME KORUMASI: bültende geçerli bir KGS (daysSinceLastRace) varsa
        // arşiv türevi (restDays) onun yerine geçmez.
        if (key === 'restDays' && safeRunner.daysSinceLastRace !== undefined && safeRunner.daysSinceLastRace !== null
          && Number.isFinite(Number(safeRunner.daysSinceLastRace)) && Number(safeRunner.daysSinceLastRace) >= 0) continue;
        if (key === 'daysSinceLastRace' && safeRunner.daysSinceLastRace !== undefined && safeRunner.daysSinceLastRace !== null
          && Number.isFinite(Number(safeRunner.daysSinceLastRace))) continue;
        safeRunner[key] = Number(value);
      }
      return safeRunner;
    });
    return analyzeRace(bulletinRace, {
      modelWeights: options.modelWeights || BASE_WEIGHTS,
      contextWeights: options.contextWeights || {},
      profileScore: () => null,
      sireProfileScore: options.sireProfileScore
    })
      .map((horse) => ({ ...horse, features: { ...horse.features, analystFit: null } }));
  }

  return { CORE_WEIGHT_CONFIG, BASE_WEIGHTS, BASE_WEIGHT_POINTS, restFitScore, FEATURE_LABELS, PROBABILITY_SHRINK, MARKET_AGF_WEIGHT, MARKET_ODDS_WEIGHT, FOREIGN_MARKET_AGF_WEIGHT, FOREIGN_MARKET_ODDS_WEIGHT, isForeignMarket, marketWeightsFor, calibrateProbabilities, distanceBand, raceContextKeys, theoreticalWinProbabilities, raceWinProbabilities, weightedFeatureScore, weightedFeatureScoreGradient, softmaxScores, horseNumber, projectWeights, brierScore, rankForWeights, sortByMarketRank, leaderConfidence, analyzeRace, analyzeBulletinRace };

});
