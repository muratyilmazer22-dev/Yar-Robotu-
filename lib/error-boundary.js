(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceErrorBoundary = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  // Çöken katman ekranı durdurmaz ama GİZLENMEZ: her hata konsola yazılır ve burada sayılır.
  // `failures()` analiz sonunda kullanıcıya hangi katmanın çalışmadığını söylemek için okunur.
  const MAX_NAMES = 50;
  const counts = new Map();

  function report(name, error) {
    const entry = counts.get(name) || { name, count: 0, message: "" };
    entry.count += 1;
    entry.message = String(error?.message || error || "bilinmeyen hata");
    if (counts.has(name) || counts.size < MAX_NAMES) counts.set(name, entry);
    globalThis.console?.warn?.(`[feature:${name}] devre dışı bırakıldı: ${entry.message}`);
  }

  function guard(name, fn, fallback = null) {
    try {
      const value = typeof fn === "function" ? fn() : fallback;
      return value === undefined ? fallback : value;
    } catch (error) {
      report(name, error);
      return fallback;
    }
  }

  async function guardAsync(name, fn, fallback = null) {
    try {
      const value = await (typeof fn === "function" ? fn() : fallback);
      return value === undefined ? fallback : value;
    } catch (error) {
      report(name, error);
      return fallback;
    }
  }

  // `söz.catch(reported("ad", yedek))`: yedek değer döner, hata kayda geçer.
  const reported = (name, fallback = null) => (error) => {
    report(name, error);
    return fallback;
  };

  const failures = () => [...counts.values()].map((entry) => ({ ...entry }));
  const clearFailures = () => counts.clear();

  return { guard, guardAsync, report, reported, failures, clearFailures };
});
