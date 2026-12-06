(function (root, factory) {
  const resultEvidence = factory();
  if (typeof module === "object" && module.exports) module.exports = resultEvidence;
  else root.ResultEvidence = resultEvidence;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  function normalizeHeader(value) {
    return String(value || "").toLocaleLowerCase("tr-TR").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").trim().replace(/\s+/g, " ");
  }

  function hasFinishOrder(text) {
    return String(text || "").split(/\r?\n/).some((line) => {
      const cells = line.split(/[\t|]/).map(normalizeHeader);
      const hasHorseColumn = cells.some((cell) => /^(?:n\s+)?at(?: no| adi| ismi)?$/.test(cell) || /^(?:horse(?: name| no| number)?|runner)$/.test(cell));
      const hasFinishColumn = cells.some((cell) => /^(?:sira(?: no)?|sonuc|result|rank|placing|position)$/.test(cell));
      return hasHorseColumn && hasFinishColumn;
    });
  }

  const FEATURE_LABELS = {
    rating: "HP", form: "Son form", market: "Piyasa", pedigree: "Pedigri", dosageDistanceFit: "Dosaj mesafe",
    groupFit: "Grup", classHistory: "Sınıf", timeFit: "Derece", rivalFit: "Rakip geçmişi", venueFit: "Hipodrom",
    weatherFit: "Hava", trackFit: "Pist", jockeyFit: "Jokey/antrenör", jockeyPairFit: "At-jokey uyumu",
    jockeyVenueFit: "Jokey × hipodrom (deneme)", distanceFit: "Mesafe", restFit: "Dinlenme", weightFit: "Sıklet",
    tackFit: "Takı", speed: "Hız", workoutFit: "İdman", marketMovementFit: "Piyasa hareketi", bestTimeFit: "En iyi derece"
  };

  function comparePredictionFeatures(topHorse, winnerHorse, options = {}) {
    const top = topHorse || {};
    const winner = winnerHorse || {};
    const topFeatures = top.features && typeof top.features === "object" ? top.features : top;
    const winnerFeatures = winner.features && typeof winner.features === "object" ? winner.features : winner;
    const labels = options.labels || FEATURE_LABELS;
    const minimumDelta = Number.isFinite(Number(options.minimumDelta)) ? Number(options.minimumDelta) : 2;
    const deltas = Object.keys(labels).flatMap((key) => {
      const topRaw = topFeatures?.[key];
      const winnerRaw = winnerFeatures?.[key];
      if (topRaw === null || topRaw === undefined || topRaw === "" || winnerRaw === null || winnerRaw === undefined || winnerRaw === "") return [];
      const topValue = Number(topRaw);
      const winnerValue = Number(winnerRaw);
      if (!Number.isFinite(topValue) || !Number.isFinite(winnerValue)) return [];
      const delta = Math.round((winnerValue - topValue) * 10) / 10;
      if (Math.abs(delta) < minimumDelta) return [];
      return [{ key, label: labels[key] || key, delta, top: topValue, winner: winnerValue }];
    }).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    const winnerAdvantages = deltas.filter((item) => item.delta > 0).slice(0, 3);
    const topAdvantages = deltas.filter((item) => item.delta < 0).slice(0, 3);
    const numericOrNaN = (value) => value === null || value === undefined || value === "" ? NaN : Number(value);
    const topAgf = numericOrNaN(top.agf);
    const winnerAgf = numericOrNaN(winner.agf);
    const topOdds = numericOrNaN(top.odds);
    const winnerOdds = numericOrNaN(winner.odds);
    const market = Number.isFinite(topAgf) && Number.isFinite(winnerAgf)
      ? { topAgf, winnerAgf, winnerHigher: winnerAgf > topAgf }
      : Number.isFinite(topOdds) && Number.isFinite(winnerOdds) && topOdds > 0 && winnerOdds > 0
        ? { topOdds, winnerOdds, winnerHigher: winnerOdds < topOdds }
        : null;
    const parts = [];
    if (winnerAdvantages.length) parts.push(`Kazananın öne çıktığı sinyaller: ${winnerAdvantages.map((item) => `${item.label} +${item.delta}`).join(", ")}`);
    if (topAdvantages.length) parts.push(`Model 1.'sinin öne çıktığı sinyaller: ${topAdvantages.map((item) => `${item.label} +${Math.abs(item.delta)}`).join(", ")}`);
    if (market?.winnerHigher) parts.push(`Piyasa kazananı destekliyordu (AGF %${market.winnerAgf} / %${market.topAgf})`);
    if (market && !market.winnerHigher) parts.push(`Piyasa model 1.'sini destekliyordu (AGF %${market.topAgf} / %${market.winnerAgf})`);
    return {
      winnerAdvantages,
      topAdvantages,
      market,
      summary: parts.length ? `${parts.join(". ")}.` : "Ortak özellik karşılaştırması için yeterli sinyal yok."
    };
  }

  return { hasFinishOrder, comparePredictionFeatures, FEATURE_LABELS };
});
