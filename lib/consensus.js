(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceConsensus = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  function identity(unit) {
    const number = Number(unit?.number);
    if (Number.isSafeInteger(number) && number > 0) return `n:${number}`;
    return `name:${String(unit?.name || "").trim().toLocaleUpperCase("tr-TR")}`;
  }

  function rankByFeature(units, key) {
    const entries = (Array.isArray(units) ? units : [])
      .map((unit, index) => ({ unit, index, value: Number(unit?.features?.[key]) }))
      .filter((entry) => Number.isFinite(entry.value));
    entries.sort((a, b) => b.value - a.value
      || (Number(a.unit.number) || Number.MAX_SAFE_INTEGER) - (Number(b.unit.number) || Number.MAX_SAFE_INTEGER)
      || a.index - b.index);
    const ranks = new Map();
    entries.forEach((entry, index) => ranks.set(identity(entry.unit), index + 1));
    return ranks;
  }

  function consensusRanks(units) {
    const list = Array.isArray(units) ? units : [];
    const formRanks = rankByFeature(list, "form");
    const classRanks = rankByFeature(list, "classHistory");
    return list.map((unit, index) => {
      const key = identity(unit);
      const modelRank = Number(unit?.reasoning?.withoutMarketRank) || Number(unit?.reasoning?.baseRank) || null;
      const marketRank = Number(unit?.marketRank) || null;
      const formRank = formRanks.get(key) || null;
      const classRank = classRanks.get(key) || null;
      const ranks = [modelRank, marketRank, formRank, classRank]
        .filter((rank) => Number.isFinite(rank) && rank > 0);
      const consensus = ranks.length >= 2 ? ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length : null;
      const agf = Number(unit?.agf);
      const surpriseCandidate = Number.isFinite(modelRank) && modelRank <= 3
        && Number.isFinite(marketRank) && marketRank >= 4
        && Number.isFinite(agf) && agf <= 10;
      const marketOnly = Number.isFinite(marketRank) && marketRank <= 3
        && Number.isFinite(modelRank) && modelRank >= 6;
      return {
        unit,
        key,
        modelRank,
        marketRank,
        formRank,
        classRank,
        consensus,
        modelProbability: Number(unit?.theoreticalProbability),
        surpriseCandidate,
        marketOnly,
        index
      };
    }).sort((a, b) => {
      if (a.consensus !== null && b.consensus !== null && Math.abs(a.consensus - b.consensus) > 1e-9) return a.consensus - b.consensus;
      if (a.consensus === null && b.consensus !== null) return 1;
      if (a.consensus !== null && b.consensus === null) return -1;
      return (a.modelRank || Number.MAX_SAFE_INTEGER) - (b.modelRank || Number.MAX_SAFE_INTEGER) || a.index - b.index;
    });
  }

  return { identity, rankByFeature, consensusRanks };
});
