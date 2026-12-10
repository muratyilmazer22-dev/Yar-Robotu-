(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceSecondOpinion = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  const PUAN_STEP = 5;
  const DIVERGENCE_THRESHOLD = 3;

  function identity(unit) {
    const number = Number(unit?.number ?? unit?.horseNumber);
    if (Number.isSafeInteger(number) && number > 0) return `n:${number}`;
    return `name:${String(unit?.name || "").trim().toLocaleUpperCase("tr-TR")}`;
  }

  // Puanlı Bülten ölçeği: koşu içinde 100, 95, 90… diye 5'er iner.
  function puanForRank(rank) {
    if (!Number.isFinite(rank) || rank < 1) return null;
    return Math.max(0, 100 - (rank - 1) * PUAN_STEP);
  }

  function build(ranked) {
    const units = (Array.isArray(ranked) ? ranked : []).filter(Boolean);
    const rows = units.map((unit, index) => ({
      unit,
      index,
      finalRank: index + 1,
      marketFreeRank: Number(unit?.reasoning?.withoutMarketRank) || null,
      marketRank: Number(unit?.marketRank) || null
    })).filter((row) => Number.isFinite(row.marketFreeRank));

    rows.sort((a, b) => a.marketFreeRank - b.marketFreeRank || a.finalRank - b.finalRank);

    const horses = rows.map((row) => ({
      identity: identity(row.unit),
      number: Number(row.unit?.number ?? row.unit?.horseNumber) || null,
      name: String(row.unit?.name || ""),
      puan: puanForRank(row.marketFreeRank),
      marketFreeRank: row.marketFreeRank,
      finalRank: row.finalRank,
      marketRank: row.marketRank,
      shift: row.finalRank - row.marketFreeRank
    }));

    const lifted = horses.filter((horse) => horse.shift <= -DIVERGENCE_THRESHOLD);
    const sunk = horses.filter((horse) => horse.shift >= DIVERGENCE_THRESHOLD);
    return {
      horses,
      divergenceThreshold: DIVERGENCE_THRESHOLD,
      liftedByMarket: lifted,
      sunkByMarket: sunk,
      hasDivergence: lifted.length > 0 || sunk.length > 0
    };
  }

  // Mesafe bandı hız puanı: atın aynı pistte, koşu mesafesine yakın (±band)
  // koşularındaki en iyi iki derecesi. Piyasadan bağımsızdır.
  const BAND_METERS = 300;
  const MIN_STARTS = 1;

  function paceOf(start) {
    const pace = Number(start?.timePace);
    return Number.isFinite(pace) && pace > 0 ? pace : null;
  }

  function bestBandPace(starts, distance, surface, band = BAND_METERS) {
    const list = (Array.isArray(starts) ? starts : []).filter((start) => paceOf(start) !== null);
    if (!list.length || !Number.isFinite(distance) || distance <= 0) return { pace: null, band: 0 };
    const sameSurface = surface ? list.filter((start) => String(start.surface || "") === String(surface)) : [];
    const pool = sameSurface.length ? sameSurface : list;
    const inBand = pool.filter((start) => {
      const d = Number(start.distance);
      return Number.isFinite(d) && Math.abs(d - distance) <= band;
    });
    if (inBand.length < MIN_STARTS) return { pace: null, band: 0 };
    const paces = inBand.map(paceOf).sort((a, b) => a - b);
    const best = paces[0];
    const second = paces[1] ?? best;
    return { pace: (best * 2 + second) / 3, band: inBand.length };
  }

  function speedRanking(ranked, options = {}) {
    const units = (Array.isArray(ranked) ? ranked : []).filter(Boolean);
    const distance = Number(options.distance);
    const surface = options.surface ? String(options.surface) : "";
    const startsFor = typeof options.startsFor === "function" ? options.startsFor : () => [];
    const band = Number.isFinite(Number(options.band)) ? Number(options.band) : BAND_METERS;

    const scored = [];
    const missing = [];
    units.forEach((unit, index) => {
      const number = Number(unit?.number ?? unit?.horseNumber) || null;
      const name = String(unit?.name || "");
      const result = bestBandPace(startsFor(name), distance, surface, band);
      if (result.pace === null) {
        missing.push({ number, name, modelRank: index + 1 });
        return;
      }
      scored.push({ number, name, pace: result.pace, band: result.band, modelRank: index + 1 });
    });

    scored.sort((a, b) => a.pace - b.pace
      || (a.number ?? Number.MAX_SAFE_INTEGER) - (b.number ?? Number.MAX_SAFE_INTEGER));

    const horses = scored.map((horse, index) => ({
      ...horse,
      speedRank: index + 1,
      puan: puanForRank(index + 1),
      shift: horse.modelRank - (index + 1)
    }));

    return {
      horses,
      missing,
      covered: horses.length,
      total: units.length,
      band
    };
  }

  return { build, speedRanking, bestBandPace, puanForRank, identity, PUAN_STEP, DIVERGENCE_THRESHOLD, BAND_METERS };
});
