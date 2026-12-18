// v319 — 18 mikro-robot için devre kesici, iz ve güvenli çekirdek.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceMeshKernel = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'v319';
  const breakers = new Map();

  function breaker(name) {
    if (!breakers.has(name)) breakers.set(name, { failures: 0, open: false, lastError: null });
    return breakers.get(name);
  }

  function guard(name, fn, fallback) {
    const state = breaker(name);
    if (state.open) return typeof fallback === 'function' ? fallback() : fallback;
    try {
      const value = fn();
      state.failures = 0;
      return value;
    } catch (error) {
      state.failures += 1;
      state.lastError = error?.message || String(error);
      if (state.failures >= 3) state.open = true;
      return typeof fallback === 'function' ? fallback() : fallback;
    }
  }

  function reset(name) {
    if (name) breakers.delete(name);
    else breakers.clear();
  }

  function health() {
    const rows = [...breakers.entries()].map(([name, state]) => ({
      name, failures: state.failures, open: state.open, lastError: state.lastError
    }));
    return { ok: rows.every((row) => !row.open), rows };
  }

  function trace(stage, botId) {
    return { stage, botId };
  }

  return { VERSION, guard, reset, health, breaker, trace };
});
