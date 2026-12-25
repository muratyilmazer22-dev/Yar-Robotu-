// Field tempo proxy from the only pace-related data the bulletin/archive actually
// carries: the spread of past timePace (sec/km) inside the race. Style, early
// position and sectional splits are not published, so this is a proxy label only:
// it never changes a score, a weight or a coupon.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RaceTempoProxy = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  // Archive distribution of (max-min)/median timePace: p25 0.031, median 0.058,
  // p75 0.105. High-spread races hit the model top-3 55.1% vs 62.1% for low spread,
  // so the label is a difficulty hint, not a pace-scenario claim.
  const DIFFUSE = 0.10;
  const EVEN = 0.03;
  const MIN_RUNNERS = 3;

  function tempoProxy(horses) {
    const field = Array.isArray(horses) ? horses : [];
    const paces = field
      .map((horse) => Number(horse?.timePace))
      .filter((value) => Number.isFinite(value) && value > 0)
      .sort((a, b) => a - b);
    if (paces.length < MIN_RUNNERS) return null;
    const median = paces[Math.floor(paces.length / 2)];
    if (!(median > 0)) return null;
    const dispersion = (paces[paces.length - 1] - paces[0]) / median;
    return {
      dispersion: Math.round(dispersion * 1000) / 1000,
      label: dispersion >= DIFFUSE ? 'dağınık' : dispersion <= EVEN ? 'tek düze' : 'normal',
      runners: paces.length,
      // v346 — Viraj/erken pozisyon verisi yok; stil geçmiş derece dağılımından TÜRETİLİR.
      // Etiket bunu açıkça "Tahmini Stil" olarak yazar (gerçek ölçüm gibi sunulmaz).
      styleLabel: 'Tahmini Stil',
      estimatedStyle: true
    };
  }

  return { tempoProxy, DIFFUSE, EVEN, MIN_RUNNERS };
});
