(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceErrorBoundary = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  function guard(name, fn, fallback = null) {
    try {
      const value = typeof fn === "function" ? fn() : fallback;
      return value === undefined ? fallback : value;
    } catch (error) {
      try {
        globalThis.console?.warn?.(`[feature:${name}] devre dışı bırakıldı: ${error?.message || error}`);
      } catch {}
      return fallback;
    }
  }

  async function guardAsync(name, fn, fallback = null) {
    try {
      const value = await (typeof fn === "function" ? fn() : fallback);
      return value === undefined ? fallback : value;
    } catch (error) {
      try {
        globalThis.console?.warn?.(`[feature:${name}] devre dışı bırakıldı: ${error?.message || error}`);
      } catch {}
      return fallback;
    }
  }

  return { guard, guardAsync };
});
