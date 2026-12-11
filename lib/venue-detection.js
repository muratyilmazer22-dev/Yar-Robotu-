// TJK prints every meeting of the day as a navigation tab, so a Ctrl+A copy of the program page
// lists the same venues in the same order whichever tab is open: the first entry is not the card.
// The venue is therefore resolved from the card content, by matching its horse names against the
// workout list TJK publishes per venue for the same date.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceVenueDetection = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DOMESTIC_TAB = /^(.{2,60}?)\s*\(\s*\d+\.\s*Y\.?\s*G\.?\s*\)$/i;
  const FOREIGN_TAB = /^(.{2,60}?)\s*\(\s*YD\s*\d+\s*\)$/i;
  const DOMESTIC_CODES = new Set(['TR']);

  function fold(value) {
    return String(value || '')
      .toLocaleUpperCase('tr-TR')
      .replace(/İ/g, 'I')
      .replace(/Ş/g, 'S')
      .replace(/Ğ/g, 'G')
      .replace(/Ü/g, 'U')
      .replace(/Ö/g, 'O')
      .replace(/Ç/g, 'C')
      .replace(/[^A-Z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeHorseName(value) {
    return fold(value).replace(/\b(?:KG|DB|SK|K|AP|BB|SKG|DS)\b/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // Venue tabs printed on a copied TJK program page. A card header such as
  // "Bursa;(6. Yarış Günü);11/12/2026" does not match: it needs the "(6. Y.G.)" / "(YD 9)" form.
  function venueMenu(text) {
    const entries = [];
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.replace(/\s+/g, ' ').trim();
      if (!line) continue;
      const domestic = line.match(DOMESTIC_TAB);
      const foreign = domestic ? null : line.match(FOREIGN_TAB);
      const match = domestic || foreign;
      if (!match) continue;
      const name = match[1].trim();
      if (!name) continue;
      const key = fold(name);
      if (entries.some((entry) => entry.key === key)) continue;
      entries.push({ name, key, foreign: Boolean(foreign) });
    }
    return entries;
  }

  function domesticCandidates(text) {
    return venueMenu(text).filter((entry) => !entry.foreign).map((entry) => entry.name);
  }

  function nameSet(values) {
    const set = new Set();
    for (const value of values || []) {
      const key = normalizeHorseName(value);
      if (key) set.add(key);
    }
    return set;
  }

  function overlapCount(cardNames, rows) {
    let hits = 0;
    const seen = new Set();
    for (const row of rows || []) {
      const key = normalizeHorseName(row?.name ?? row);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      if (cardNames.has(key)) hits += 1;
    }
    return hits;
  }

  // workoutsByCity: { [city]: rows[] }. Returns null unless one venue clearly owns the card:
  // at least `minHits` matches and at least twice the runner-up, so a shared horse name cannot
  // pick a venue on its own.
  function pickVenueByWorkouts({ horseNames, candidates, workoutsByCity, minHits = 2 } = {}) {
    const cardNames = nameSet(horseNames);
    const list = (candidates || []).filter(Boolean);
    if (!cardNames.size || list.length < 2) return null;
    const scored = list
      .map((city) => ({ city, hits: overlapCount(cardNames, workoutsByCity?.[city]) }))
      .sort((a, b) => b.hits - a.hits || String(a.city).localeCompare(String(b.city), 'tr'));
    const best = scored[0];
    const runnerUp = scored[1] || { city: '', hits: 0 };
    if (!best || best.hits < minHits) return null;
    if (best.hits <= runnerUp.hits) return null;
    if (best.hits < runnerUp.hits * 2) return null;
    return { city: best.city, hits: best.hits, total: cardNames.size, runnerUp };
  }

  return { venueMenu, domesticCandidates, pickVenueByWorkouts, normalizeHorseName, DOMESTIC_CODES };
});
