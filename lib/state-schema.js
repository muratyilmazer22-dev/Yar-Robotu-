// ============================================================================
// DO NOT MODIFY WITHOUT REGRESSION TEST
// Şema sürümü ve bozuk önbellek onarımı (lib/state-schema.js)
// verify-engine.test.js + lib/state-schema.test.js yeşil olmadan değiştirilmez.
// ============================================================================
//
// Uygulama açılışında IndexedDB/localStorage'dan gelen kayıt bu modülden geçer:
//   * Bilinmeyen/ileri şema sürümü, bozuk JSON veya dizi olmayan koleksiyon → GÜVENLİ varsayılan.
//   * Tek tek bozuk kayıtlar (null, nesne olmayan, sonsuz sayı) atılır; kalan veri korunur.
//   * Hiçbir durumda uygulama kilitlenmez: onarım her zaman bir durum döndürür.
// Bu modül ağ/DB erişimi yapmaz ve puanlama/kupon kararı vermez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceStateSchema = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const STATE_SCHEMA_VERSION = 4;
  const COLLECTION_LIMITS = Object.freeze({
    predictions: 4000,
    outcomes: 2500,
    coupons: 1000,
    bulletins: 400,
    memoryNotes: 2000,
    modelWeightVersions: 20
  });

  function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function clone(value) {
    if (Array.isArray(value)) return value.map(clone);
    if (isPlainObject(value)) {
      const copy = {};
      for (const [key, item] of Object.entries(value)) copy[key] = clone(item);
      return copy;
    }
    return value;
  }

  function finiteOr(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function repairCollection(raw, key, reasons) {
    const value = raw[key];
    if (value === undefined) return undefined;
    if (!Array.isArray(value)) {
      reasons.push(`${key}_not_array`);
      return [];
    }
    const clean = value.filter((entry) => isPlainObject(entry));
    if (clean.length !== value.length) reasons.push(`${key}_dropped_${value.length - clean.length}`);
    const limit = COLLECTION_LIMITS[key];
    if (limit && clean.length > limit) {
      reasons.push(`${key}_trimmed`);
      return clean.slice(-limit);
    }
    return clean;
  }

  function repairWeights(raw, key, defaults, reasons) {
    const fallback = isPlainObject(defaults) ? defaults : {};
    const value = raw[key];
    if (value === undefined) return { ...fallback };
    if (!isPlainObject(value)) {
      reasons.push(`${key}_not_object`);
      return { ...fallback };
    }
    const merged = { ...fallback };
    let repaired = false;
    for (const [feature, weight] of Object.entries(value)) {
      if (!Object.prototype.hasOwnProperty.call(fallback, feature)) continue;
      const number = Number(weight);
      if (!Number.isFinite(number) || number < 0 || number > 1000) {
        repaired = true;
        continue;
      }
      merged[feature] = number;
    }
    if (repaired) reasons.push(`${key}_weights_repaired`);
    return merged;
  }

  // Ana giriş: her koşulda güvenli bir durum döndürür.
  function repairState(raw, defaults) {
    const base = isPlainObject(defaults) ? clone(defaults) : {};
    const reasons = [];
    if (!isPlainObject(raw)) {
      return { state: { ...base, version: STATE_SCHEMA_VERSION }, repaired: Boolean(raw !== undefined && raw !== null), reset: true, reasons: ['state_not_object'] };
    }
    const rawVersion = Number(raw.version);
    if (Number.isFinite(rawVersion) && rawVersion > STATE_SCHEMA_VERSION) {
      return { state: { ...base, version: STATE_SCHEMA_VERSION }, repaired: true, reset: true, reasons: [`future_schema_${rawVersion}`] };
    }
    const state = { ...base };
    const { profiles: _legacyProfiles, shadowComparisons: _legacyShadow, ...rest } = raw;
    for (const [key, value] of Object.entries(rest)) {
      if (['version', 'modelWeights', 'lastGoodModelWeights', 'modelWeightVersions', 'contextWeights', 'trainingReport'].includes(key)) continue;
      if (COLLECTION_LIMITS[key] !== undefined || Array.isArray(value)) {
        const repairedCollection = repairCollection(rest, key, reasons);
        if (repairedCollection !== undefined) state[key] = repairedCollection;
        continue;
      }
      if (isPlainObject(value) || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null) {
        state[key] = value;
      }
    }
    for (const key of Object.keys(COLLECTION_LIMITS)) {
      if (state[key] === undefined) state[key] = [];
    }
    state.modelWeights = repairWeights(rest, 'modelWeights', base.modelWeights, reasons);
    state.lastGoodModelWeights = repairWeights(rest, 'lastGoodModelWeights', base.lastGoodModelWeights || base.modelWeights, reasons);
    state.modelWeightVersions = Array.isArray(rest.modelWeightVersions)
      ? rest.modelWeightVersions.filter(isPlainObject).slice(-COLLECTION_LIMITS.modelWeightVersions)
      : [];
    if (rest.modelWeightVersions !== undefined && !Array.isArray(rest.modelWeightVersions)) reasons.push('modelWeightVersions_not_array');
    state.contextWeights = isPlainObject(rest.contextWeights)
      ? Object.fromEntries(Object.entries(rest.contextWeights).filter(([, value]) => Number.isFinite(Number(value))))
      : {};
    state.trainingReport = isPlainObject(rest.trainingReport) ? rest.trainingReport : null;
    state.version = STATE_SCHEMA_VERSION;
    const repaired = reasons.length > 0;
    return { state, repaired, reset: false, reasons };
  }

  // Okunan ham değerin sağlıklı olup olmadığını uygulamaya kilitlemadan söyler.
  function describe(raw) {
    const result = repairState(raw, {});
    return { version: STATE_SCHEMA_VERSION, reset: result.reset, repaired: result.repaired, reasons: result.reasons };
  }

  return { STATE_SCHEMA_VERSION, COLLECTION_LIMITS, repairState, describe, isPlainObject, finiteOr };
});
