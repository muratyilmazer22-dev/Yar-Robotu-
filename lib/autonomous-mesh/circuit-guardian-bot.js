// v319 — Kendi kendini onaran gardiyan robotu.
//
// Tüm zinciri try/catch devre kesiciyle sarar. Bir robot hata verirse yalnız o adım atlanır;
// sistem çökmeden güvenli çekirdeğe devreder.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceMeshCircuitGuardian = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const ID = 'circuit-guardian';
  const VERSION = 'v319.1';
  // KALİBRASYON TABAN KİLİDİ: hiçbir uzman robotun katsayısı 0.60'ın altına inemez.
  // Kör test arşivi azalsa bile maiden / KGS / pist sinyalleri tamamen kapanmaz.
  const MIN_SOFTEN = 0.6;

  function floorFactor(value, floor = MIN_SOFTEN) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 1;
    return Math.min(1, Math.max(floor, number));
  }

  function floorSoften(soften, floor = MIN_SOFTEN) {
    const out = {};
    for (const [botId, value] of Object.entries(soften || {})) out[botId] = floorFactor(value, floor);
    return out;
  }

  function guard(fn, fallback, onError) {
    try {
      return fn();
    } catch (error) {
      if (typeof onError === 'function') {
        try { onError(error); } catch { /* ignore */ }
      }
      return fallback;
    }
  }

  function createBreaker(limit = 3) {
    const state = new Map();
    return {
      run(key, fn, fallback) {
        const entry = state.get(key) || { failures: 0, open: false };
        if (entry.open) return fallback;
        try {
          const value = fn();
          entry.failures = 0;
          state.set(key, entry);
          return value;
        } catch (error) {
          entry.failures += 1;
          entry.open = entry.failures >= limit;
          state.set(key, entry);
          return fallback;
        }
      },
      state
    };
  }

  return { id: ID, version: VERSION, MIN_SOFTEN, floorFactor, floorSoften, guard, createBreaker };
});
