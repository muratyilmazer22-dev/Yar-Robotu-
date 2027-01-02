(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceFeatureFlags = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  const STORAGE_KEY = "yaris-robotu:feature-flags";
  const DEFAULTS = Object.freeze({
    liveDosageMerge: true,
    tempoProxy: true,
    pedigreeChef: true,
    workoutLive: true,
    marketMovement: false,
    experimentalPace: false,
    maidenProtection: true,
    raceEdgeProtection: true,
    workoutBoost: true,
    // v350 — son puanın piyasa (AGF) çapası, yalnız yerli kart (lib/live-chain.js).
    marketAnchor: true,
    marketSingle: true,
    // v364 — kalibre kazanma olasılığı (LightGBM); kapalıysa sıra eski puan zincirinden gelir.
    winEngine: true,
    // v366 — beş yıllık arşivle eğitilmiş yerli olasılık (lib/long-history.js); kapalıysa v364 olasılığı geçerlidir.
    longHistory: true,
    // v381 — beş yıllık yabancı arşivle eğitilmiş yabancı olasılık (lib/foreign-history.js); kapalıysa v364 olasılığı geçerlidir.
    foreignHistory: true,
    // v367 — 300 TL'nin altında serbest tek (lib/free-single.js); kapalıysa v366 dağıtımı (150 TL'ye kadar iki zorunlu tek) geçerlidir.
    freeSingle: true,
    // v369 — "Ganyanda değerli at" listesi (lib/ganyan-value.js), yalnız yerli ve yalnız ekran; puanı ve kuponu değiştirmez.
    ganyanValue: true,
    // v372 — kart kilidi (lib/card-lock.js): kart, gün içinde onu ilk puanlayan sürümün hesabıyla kalır; ilk analizi değiştirmez.
    cardLock: true,
    // v374 — parçalı kupon kartı (lib/split-coupon.js): tek kuponun yanında iki küçük kupon, yerlide tutarı sistem seçer (v375); tek kuponu değiştirmez.
    splitCoupon: true,
    // v346.2 — form yönü ±3 düzeltmesi: isabete katkısı ölçülemediği için kapalı (scoring.js).
    formTrendBonus: false,
    // v353 — yalnız denetim ve bilgi üreten mikro-robotlar; puanı ve kupon matematiğini değiştirmezler.
    dataSanity: true,
    // v365 — çekirdek parser'dan önceki ayrıştırıcı robot (lib/bulletin-normalizer.js).
    bulletinNormalizer: true,
    transitionForm: true,
    learningAudit: true,
    // v356 — kayıtlı kurguların kayıp karnesi; yalnız sayar.
    lossScorecard: true
  });

  function readOverrides() {
    try {
      const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function resolve(overrides = {}) {
    const safe = overrides && typeof overrides === "object" && !Array.isArray(overrides) ? overrides : {};
    return { ...DEFAULTS, ...readOverrides(), ...safe };
  }

  function isEnabled(name, overrides = {}) {
    return resolve(overrides)[name] !== false;
  }

  function setFlag(name, value) {
    try {
      const next = { ...readOverrides(), [name]: Boolean(value) };
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(next));
      return resolve();
    } catch {
      return resolve({ [name]: Boolean(value) });
    }
  }

  return { STORAGE_KEY, DEFAULTS, resolve, isEnabled, setFlag };
});
