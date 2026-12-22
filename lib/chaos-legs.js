// Tek kaos/sürpriz ayak kaynağı (v262 · v330 etiket ayrımı).
//
// Önce iki ayrı tanım vardı: `coupon-protection.chaosFlagsFor` piyasanın en dağınık iki
// ayağını işaretliyor, `coupon-optimizer.classifyRaceDifficulty` ise model kütlesine göre
// neredeyse her ayağı "chaos" ilan ediyordu. Kart etiketi ile kupon kuralı bu yüzden
// çelişebiliyordu. Artık tek yetkili tanım burada:
//   1) Piyasa verisi varsa: ilk-2 AGF payı en düşük CHAOS_LEG_COUNT ayak.
//   2) Piyasa verisi hiç yoksa: model kütlesi şekli (leaderShare <= 0.22 veya eski 'chaos'
//      etiketi) — yine en fazla CHAOS_LEG_COUNT ayak.
// `classifyRaceDifficulty` artık yalnızca ŞEKİL sınıflandırır; kaos kararı vermez.
//
// v330 — "KAOS AYAK" ile "TEK AT YASAK" AYRILDI. Önce `noSingle` (Satış/Handikap/Maiden
// tek-at yasağı) olan HER ayak kaos sayılıyordu; 6 ayağın 4'ü Satış/Handikap/Maiden olan
// tipik bir TJK gününde kartın neredeyse tamamı "Kaos ayak" görünüyordu (ölçüm: 3/4 ayak).
// Artık:
//   - `flags`          → yalnız GERÇEK piyasa dağınıklığı (ilk-2 AGF payı en düşük ayaklar).
//   - `singleBanned`   → tek at yasaklı ayaklar (ayrı etiket: "Tek at yasak · geniş tarama").
//   - `effectiveFlags` → ikisinin birleşimi; TABAN/DOĞRULAMA matematiği bunu kullanır, böylece
//     kupon sayıları birebir korunur (KURAL B ve KURAL A değişmez).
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
    // v330: tek at yasağı ayrı bayrak. Kaos ETİKETİ yalnız piyasa dağınıklığından gelir; taban
    // ve doğrulama matematiği `effectiveFlags` ile eskisiyle birebir aynı kalır.
    const singleBanned = legs.map((pick) => pick?.noSingle === true);
    const effectiveFlags = flags.map((flag, index) => flag || singleBanned[index] === true);
    return { flags, coverage, singleBanned, effectiveFlags };
  }

  function isChaosLeg(flags, index) {
    return Boolean(Array.isArray(flags) ? flags[index] : flags);
  }

  return { CHAOS_LEG_COUNT, MINIMUM_AGF_MASS, topTwoAgfCoverage, shapeChaos, chaosFlagsFor, isChaosLeg };
});
