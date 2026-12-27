(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./race-context"));
  else root.RaceRelations = factory(root.RaceContextPerformance);
})(typeof globalThis === "undefined" ? this : globalThis, function ({ jockeyKey: jockeyKeyOf }) {
  const normalizedNameCache = new Map();

  function normalizeName(value) {
    const raw = String(value || "");
    if (normalizedNameCache.has(raw)) return normalizedNameCache.get(raw);
    const normalized = raw.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, " ").trim();
    normalizedNameCache.set(raw, normalized);
    return normalized;
  }

  function createIndex(archive) {
    const index = new Map();
    for (const row of Array.isArray(archive) ? archive : []) {
      const date = String(row?.race_date || row?.raceDate || "").slice(0, 10);
      const raceType = String(row?.program?.raceType || row?.program?.raceCategory || row?.program?.title || "");
      const runners = Array.isArray(row?.program?.runners) ? row.program.runners : [];
      const results = new Map((Array.isArray(row?.results?.runners) ? row.results.runners : []).map((runner) => [Number(runner.horseNumber ?? runner.no), runner]));
      const raceRunners = runners.map((runner) => {
        const result = results.get(Number(runner?.horseNumber ?? runner?.no)) || {};
        return {
          name: String(runner?.name || ""),
          key: normalizeName(runner?.name),
          place: Number(result.finishPosition),
          marginLengths: result.marginLengths !== null && result.marginLengths !== undefined && result.marginLengths !== '' && Number.isFinite(Number(result.marginLengths)) ? Number(result.marginLengths) : null,
          tack: [...new Set((Array.isArray(runner?.tack) ? runner.tack : String(runner?.tack || '').split(/[|,\s]+/)).map(normalizeName).filter(Boolean))].sort().join('|')
        };
      }).filter((runner) => runner.key && Number.isInteger(runner.place) && runner.place > 0 && runner.place <= 20);
      for (const runner of raceRunners) {
        const starts = index.get(runner.key) || [];
        starts.push({ date, position: runner.place, jockey: String(runners.find((item) => normalizeName(item?.name) === runner.key)?.jockey || ""), tack: runner.tack, fieldSize: raceRunners.length, raceType, field: raceRunners });
        index.set(runner.key, starts);
      }
    }
    return index;
  }

  function canonicalRaceClass(value) {
    const text = normalizeName(value);
    const number = (text.match(/(?:handikap|handicap|kv|kisa vade|sartli|acik|open|grup|g)\s*[- ]?(\d{1,2})(?!\d)/) || [])[1];
    const level = Number(number);
    if (text.includes("maiden")) return "maiden";
    if (text.includes("satis") || text.includes("selling")) return "satis";
    if (text.includes("handikap") || text.includes("handicap")) return level >= 21 ? "handikap-21-24" : level >= 16 ? "handikap-16-17" : level >= 13 ? "handikap-13-15" : `handikap-${level || ""}`;
    if (text.includes("sartli") || text.includes("conditions")) return level >= 4 ? "sartli-4-5" : level >= 2 ? "sartli-2-3" : "sartli-1";
    if (text.includes("kv") || text.includes("kisa vade") || text.includes("short term")) return `kv-${level || ""}`;
    if (text.includes("acik") || text.includes("open") || /\bg\s*\d/.test(text)) return `acik-${level || ""}`;
    return text;
  }

  function scoreHorseJockeyPair(archive, horse, raceType, beforeDate) {
    const horseKey = normalizeName(horse?.name);
    const jockeyKey = jockeyKeyOf(horse?.jockey);
    const targetClass = canonicalRaceClass(raceType);
    const cutoff = String(beforeDate || "").slice(0, 10);
    if (!horseKey || !jockeyKey || !targetClass) return null;
    const index = archive instanceof Map ? archive : createIndex(archive);
    const starts = (index.get(horseKey) || []).filter((start) =>
      start.date < cutoff && jockeyKeyOf(start.jockey) === jockeyKey && canonicalRaceClass(start.raceType) === targetClass
    );
    if (!starts.length) return null;
    const places = starts.map((start) => start.fieldSize > 1
      ? Math.max(0, Math.min(100, (start.fieldSize - start.position) / (start.fieldSize - 1) * 100))
      : start.position === 1 ? 100 : 0);
    const average = places.reduce((sum, place) => sum + place, 0) / places.length;
    const confidence = starts.length / (starts.length + 3);
    return {
      score: Math.round((50 + (average - 50) * confidence) * 10) / 10,
      starts: starts.length,
      wins: starts.filter((start) => start.position === 1).length,
      topThree: starts.filter((start) => start.position <= 3).length
    };
  }

  function horseInsights(race, horse, archive, beforeDate) {
    const horseKey = normalizeName(horse?.name);
    const jockeyKey = jockeyKeyOf(horse?.jockey);
    const cutoff = String(beforeDate || race?.date || "").slice(0, 10);
    const index = archive instanceof Map ? archive : createIndex(archive);
    const opponents = new Set((Array.isArray(race?.horses) ? race.horses : []).map((item) => normalizeName(item?.name)).filter((key) => key && key !== horseKey));
    const jockeyPlaces = [];
    const meetings = new Map();
    const tackHistory = [];

    for (const start of index.get(horseKey) || []) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start.date) || (cutoff && start.date >= cutoff)) continue;
      if (jockeyKey && jockeyKeyOf(start.jockey) === jockeyKey) jockeyPlaces.push(start.position);
      if (start.tack) tackHistory.push({ date: start.date, tack: start.tack });
      const self = start.field.find((runner) => runner.key === horseKey);
      for (const rival of start.field) {
        if (!opponents.has(rival.key)) continue;
        const stats = meetings.get(rival.key) || { name: rival.name, meetings: 0, ahead: 0 };
        stats.meetings += 1;
        if (start.position < rival.place) stats.ahead += 1;
        if (self && Number.isFinite(self.marginLengths) && Number.isFinite(rival.marginLengths)) {
          stats.marginAdvantageTotal = (stats.marginAdvantageTotal || 0) + rival.marginLengths - self.marginLengths;
          stats.marginComparisons = (stats.marginComparisons || 0) + 1;
        }
        meetings.set(rival.key, stats);
      }
    }

    const headToHead = [...meetings.values()].sort((a, b) => b.meetings - a.meetings || b.ahead - a.ahead)[0] || null;
    if (headToHead?.marginComparisons) {
      headToHead.averageMarginAdvantage = Math.round(headToHead.marginAdvantageTotal / headToHead.marginComparisons * 100) / 100;
      delete headToHead.marginAdvantageTotal;
    }
    const result = {
      jockey: { available: Boolean(jockeyKey), starts: jockeyPlaces.length, wins: jockeyPlaces.filter((place) => place === 1).length, topThree: jockeyPlaces.filter((place) => place <= 3).length },
      headToHead
    };
    const requestedTack = Array.isArray(horse?.tack) ? [...new Set(horse.tack.map(normalizeName).filter(Boolean))].sort().join('|') : '';
    tackHistory.sort((a, b) => b.date.localeCompare(a.date));
    if (requestedTack || tackHistory.length) {
      const latestTack = tackHistory[0]?.tack || '';
      result.tack = {
        current: requestedTack,
        lastRecorded: latestTack,
        changesSinceLastStart: Boolean(requestedTack && latestTack && requestedTack !== latestTack),
        recordedStarts: tackHistory.length
      };
    }
    return result;
  }

  function headToHeadAgainstField(race, horse, archive, beforeDate) {
    const horseKey = normalizeName(horse?.name);
    if (!horseKey) return [];
    const cutoff = String(beforeDate || race?.date || '').slice(0, 10);
    const index = archive instanceof Map ? archive : createIndex(archive);
    const opponents = new Set((Array.isArray(race?.horses) ? race.horses : [])
      .map((item) => normalizeName(item?.name))
      .filter((key) => key && key !== horseKey));
    if (!opponents.size) return [];
    const meetings = new Map();
    for (const start of index.get(horseKey) || []) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start.date) || (cutoff && start.date >= cutoff)) continue;
      const self = start.field.find((runner) => runner.key === horseKey);
      if (!self) continue;
      for (const rival of start.field) {
        if (!opponents.has(rival.key) || !Number.isInteger(rival.place) || rival.place < 1) continue;
        const stats = meetings.get(rival.key) || {
          name: rival.name,
          meetings: 0,
          ahead: 0,
          behind: 0,
          tied: 0,
          marginAdvantageTotal: 0,
          marginComparisons: 0,
          lastMeeting: null
        };
        stats.meetings += 1;
        if (start.position < rival.place) stats.ahead += 1;
        else if (start.position > rival.place) stats.behind += 1;
        else stats.tied += 1;
        if (Number.isFinite(self.marginLengths) && Number.isFinite(rival.marginLengths)) {
          stats.marginAdvantageTotal += rival.marginLengths - self.marginLengths;
          stats.marginComparisons += 1;
        }
        const meeting = {
          date: start.date,
          selfPlace: start.position,
          rivalPlace: rival.place,
          selfMargin: Number.isFinite(self.marginLengths) ? self.marginLengths : null,
          rivalMargin: Number.isFinite(rival.marginLengths) ? rival.marginLengths : null
        };
        if (!stats.lastMeeting || meeting.date > stats.lastMeeting.date) stats.lastMeeting = meeting;
        meetings.set(rival.key, stats);
      }
    }
    return [...meetings.values()].map(({ marginAdvantageTotal, marginComparisons, ...stats }) => ({
      ...stats,
      averageMarginAdvantage: marginComparisons ? Math.round(marginAdvantageTotal / marginComparisons * 100) / 100 : null,
      rematch: true
    })).sort((a, b) => b.meetings - a.meetings || b.ahead - a.ahead || a.name.localeCompare(b.name, 'tr'));
  }

  function scoreAgainstField(race, horse, archive, beforeDate) {
    const horseKey = normalizeName(horse?.name);
    if (!horseKey) return null;
    const cutoff = String(beforeDate || race?.date || '').slice(0, 10);
    const index = archive instanceof Map ? archive : createIndex(archive);
    const opponents = new Set((Array.isArray(race?.horses) ? race.horses : [])
      .map((item) => normalizeName(item?.name))
      .filter((key) => key && key !== horseKey));
    if (!opponents.size) return null;

    let ahead = 0;
    let tied = 0;
    let meetings = 0;
    let marginAdvantageTotal = 0;
    let marginComparisons = 0;
    for (const start of index.get(horseKey) || []) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start.date) || (cutoff && start.date >= cutoff)) continue;
      for (const rival of start.field) {
        if (!opponents.has(rival.key) || !Number.isInteger(rival.place) || rival.place < 1) continue;
        meetings += 1;
        if (start.position < rival.place) ahead += 1;
        else if (start.position === rival.place) tied += 1;
        const self = start.field.find((runner) => runner.key === horseKey);
        if (self && Number.isFinite(self.marginLengths) && Number.isFinite(rival.marginLengths)) {
          marginAdvantageTotal += rival.marginLengths - self.marginLengths;
          marginComparisons += 1;
        }
      }
    }
    if (!meetings) return null;
    const headToHeadScore = (ahead + tied * 0.5) / meetings * 100;
    const marginScore = marginComparisons
      ? 50 + 50 * Math.tanh((marginAdvantageTotal / marginComparisons) / 4)
      : null;
    const observed = marginScore === null ? headToHeadScore : headToHeadScore * 0.75 + marginScore * 0.25;
    const confidence = meetings / (meetings + 4);
    return Math.round((50 + (observed - 50) * confidence) * 10) / 10;
  }

  function repeatedJockeysAcrossLegs(races) {
    const legsByJockey = new Map();
    for (const race of Array.isArray(races) ? races : []) {
      for (const horse of Array.isArray(race?.horses) ? race.horses : []) {
        const key = jockeyKeyOf(horse?.jockey);
        if (!key) continue;
        const legs = legsByJockey.get(key) || new Set();
        legs.add(String(race.no ?? ""));
        legsByJockey.set(key, legs);
      }
    }
    return [...legsByJockey.values()].filter((legs) => legs.size > 1).length;
  }

  return { normalizeName, canonicalRaceClass, createIndex, horseInsights, headToHeadAgainstField, scoreHorseJockeyPair, scoreAgainstField, repeatedJockeysAcrossLegs };
});
