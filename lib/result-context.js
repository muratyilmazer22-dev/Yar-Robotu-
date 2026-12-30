(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ResultContext = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  function normalize(value) {
    return String(value || "").toLocaleUpperCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "I").replace(/[^A-Z0-9]/g, "");
  }

  function contextKey(date, city) {
    return `${date}|${normalize(city || "")}`;
  }

  function inferPredictionContext(predictions, races, options = {}) {
    const normalizeFn = typeof options.normalize === "function" ? options.normalize : normalize;
    const keyFn = typeof options.resultsContextKey === "function" ? options.resultsContextKey : contextKey;
    const raceList = Array.isArray(races) ? races : [];
    const resultCities = new Set();
    const resultCountries = new Set();
    for (const race of raceList) {
      const city = normalizeFn(race?.city || "");
      if (city) resultCities.add(city);
      const country = normalizeFn(race?.countryCode || race?.country || "");
      if (country) resultCountries.add(country);
    }

    const contexts = new Map();
    for (const prediction of Array.isArray(predictions) ? predictions : []) {
      if (!prediction?.date || !Array.isArray(prediction.horses)) continue;
      const key = keyFn(prediction.date, prediction.city || "");
      const context = contexts.get(key) || {
        date: prediction.date,
        city: prediction.city || "",
        country: prediction.country || "",
        countryCode: prediction.countryCode || "",
        predictions: [],
        nameMatches: 0,
        numberMatches: 0,
        latestAt: ""
      };
      context.predictions.push(prediction);
      if (String(prediction.predictionCreatedAt || "") > context.latestAt) context.latestAt = String(prediction.predictionCreatedAt || "");
      contexts.set(key, context);
    }

    for (const context of contexts.values()) {
      const contextCity = normalizeFn(context.city);
      const contextCountry = normalizeFn(context.countryCode || context.country);
      if (resultCities.size && contextCity && !resultCities.has(contextCity)) continue;
      if (resultCountries.size && contextCountry && !resultCountries.has(contextCountry)) continue;
      for (const race of raceList) {
        const winners = (Array.isArray(race?.horses) ? race.horses : []).filter((horse) => Number(horse.place) === 1);
        if (winners.length < 1 || winners.length > 2) continue;
        const [winner] = winners;
        const runs = context.predictions.filter((prediction) => Number(prediction.no) === Number(race.no));
        const matchingHorse = runs.flatMap((prediction) => prediction.horses || []).find((horse) => Number(horse.number) === Number(winner.number));
        if (!matchingHorse) continue;
        context.numberMatches += 1;
        if (winner.name && normalizeFn(matchingHorse.name || "") === normalizeFn(winner.name)) context.nameMatches += 1;
      }
    }

    // A shared horse number is not venue evidence. Without at least one matching
    // horse name the result could belong to any track, so no context is guessed.
    const candidates = [...contexts.values()].filter((context) => context.nameMatches > 0)
      .sort((a, b) => b.nameMatches - a.nameMatches || b.numberMatches - a.numberMatches || b.latestAt.localeCompare(a.latestAt));
    if (candidates.length > 1 && candidates[0].nameMatches === candidates[1].nameMatches && candidates[0].numberMatches === candidates[1].numberMatches) return null;
    return candidates[0] || null;
  }

  return { normalize, contextKey, inferPredictionContext };
});
