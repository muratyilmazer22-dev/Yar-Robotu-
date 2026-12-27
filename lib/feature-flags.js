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
    missingTimeEstimate: true,
    // v350 — son puanın piyasa (AGF) çapası, yalnız yerli kart (lib/live-chain.js).
    marketAnchor: true,
    marketSingle: true,
    // v346.2 — form yönü ±3 düzeltmesi: isabete katkısı ölçülemediği için kapalı (scoring.js).
    formTrendBonus: false,
    // v353 — yalnız denetim ve bilgi üreten mikro-robotlar; puanı ve kupon matematiğini değiştirmezler.
    dataSanity: true,
    transitionForm: true,
    learningAudit: true,
    // v356 — kayıtlı kurguların kayıp karnesi; yalnız sayar.
    lossScorecard: true,
    // v357 — Dedektif Robot: gölgede sinyal toplar; puanı ve kuponu değiştirmez.
    detectiveBot: true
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
