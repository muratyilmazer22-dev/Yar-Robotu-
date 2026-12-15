// Tek kaos/sürpriz ayak kaynağı (v262).
//
// Önce iki ayrı tanım vardı: `coupon-protection.chaosFlagsFor` piyasanın en dağınık iki
// ayağını işaretliyor, `coupon-optimizer.classifyRaceDifficulty` ise model kütlesine göre
// neredeyse her ayağı "chaos" ilan ediyordu. Kart etiketi ile kupon kuralı bu yüzden
// çelişebiliyordu. Artık tek yetkili tanım burada:
//   1) Piyasa verisi varsa: ilk-2 AGF payı en düşük CHAOS_LEG_COUNT ayak.
//   2) Piyasa verisi hiç yoksa: model kütlesi şekli (leaderShare <= 0.22 veya eski 'chaos'
//      etiketi) — yine en fazla CHAOS_LEG_COUNT ayak.
// `classifyRaceDifficulty` artık yalnızca ŞEKİL sınıflandırır; kaos kararı vermez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RaceChaosLegs = factory();
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const CHAOS_LEG_COUNT = 2;
  const MINIMUM_AGF_MASS = 50;

  function finiteOr(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  // İlk-2 AGF payı. Piyasa yoksa/eksikse null: o ayak "en dağınık" adayıdır.
  function topTwoAgfCoverage(pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    const values = ranked.map((unit) => Math.max(0, Number(unit.agf) || 0));
    const mass = values.reduce((sum, value) => sum + value, 0);
    if (!(mass >= MINIMUM_AGF_MASS)) return null;
    return (values[0] + (values[1] || 0)) / mass;
  }

  // Piyasa verisi yokken kullanılan şekil ölçütü: lider payı çok düşükse ayak kaotiktir.
  function shapeChaos(pick) {
    return pick?.difficulty?.key === 'chaos' || finiteOr(pick?.difficulty?.leaderShare, 1) <= 0.22;
  }

  function chaosFlagsFor(picks) {
    const legs = Array.isArray(picks) ? picks : [];
    const coverage = legs.map((pick) => topTwoAgfCoverage(pick));
    const flags = new Array(legs.length).fill(false);
    const order = legs.map((_, index) => index);
    const hasMarket = coverage.some((value) => value !== null);
    if (hasMarket) {
      order.sort((a, b) => {
        const left = coverage[a] === null ? -1 : coverage[a];
        const right = coverage[b] === null ? -1 : coverage[b];
        return left - right || a - b;
      });
    } else {
      // Piyasa yok: yalnızca şekli kaotik ayaklar adaydır, yine en fazla CHAOS_LEG_COUNT.
      const chaotic = order.filter((index) => shapeChaos(legs[index]));
      order.length = 0;
      order.push(...chaotic);
    }
    order.slice(0, Math.min(CHAOS_LEG_COUNT, legs.length)).forEach((index) => { flags[index] = true; });
    // Maiden satış / overbet / kapsanması zorunlu erken favori ayağı her zaman kaos ayağıdır.
    legs.forEach((pick, index) => { if (pick?.noSingle) flags[index] = true; });
    return { flags, coverage };
  }

  function isChaosLeg(flags, index) {
    return Boolean(Array.isArray(flags) ? flags[index] : flags);
  }

  return { CHAOS_LEG_COUNT, MINIMUM_AGF_MASS, topTwoAgfCoverage, shapeChaos, chaosFlagsFor, isChaosLeg };
});
