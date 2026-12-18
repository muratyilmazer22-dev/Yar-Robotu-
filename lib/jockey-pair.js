(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceJockeyPair = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  const normalizedCache = new Map();
  const TURKISH_ASCII = {
    "ı": "i", "İ": "i", "ş": "s", "Ş": "s", "ğ": "g", "Ğ": "g",
    "ç": "c", "Ç": "c", "ö": "o", "Ö": "o", "ü": "u", "Ü": "u"
  };
  // "AP" (apranti / çırak) is a jockey status marker printed after the name, not part of it.
  // TJK bazı bültenlerde "APApranti" ekini boşluksuz tek jeton olarak basar; "ap"/"apranti"
  // ayrı ayrı eşleşmez. Bu yüzden bitişik biçim de durum eki sayılır.
  const STATUS_SUFFIXES = new Set(["ap", "apr", "apranti", "apapranti", "cirak"]);

  // Field-average win rate and prior weight used to shrink a small pair sample toward neutral.
  const PRIOR_WIN_RATE = 0.12;
  const PRIOR_STARTS = 2;
  // A pair that has run together at least twice and wins >= 40% of those races earns the
  // "Jokey-At Uyum Bonusu" on top of the raw win-rate fit.
  const BONUS_MIN_STARTS = 2;
  const BONUS_MIN_WIN_RATE = 0.40;
  const BONUS_POINTS = 12;

  function normalizeName(value) {
    const raw = String(value == null ? "" : value);
    if (normalizedCache.has(raw)) return normalizedCache.get(raw);
    const ascii = raw.replace(/[ıİşŞğĞçÇöÖüÜ]/g, (char) => TURKISH_ASCII[char] || char);
    const normalized = ascii.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    normalizedCache.set(raw, normalized);
    return normalized;
  }

  function tokenize(value) {
    return normalizeName(value).split(" ").filter(Boolean);
  }

  function stripStatus(list) {
    const tokens = list.slice();
    while (tokens.length > 1 && STATUS_SUFFIXES.has(tokens[tokens.length - 1])) tokens.pop();
    return tokens;
  }

  // A token matches when it is equal, when one side is a single-letter initial, or when one
  // side is a written-out prefix of the other ("GÖKH" vs "GÖKHAN", "M" vs "MUSTAFA").
  function tokenMatches(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.length === 1 || b.length === 1) return a[0] === b[0];
    return a.startsWith(b) || b.startsWith(a);
  }

  // Jockey names are printed in many shapes ("M.ÇİÇEK", "MUSTAFA ÇİÇEK", "GÖKH.GÖKÇE",
  // "Ö.F.ÖZEN AP"). The surname is the anchor; given names may be initials or abbreviations.
  function jockeyNamesMatch(left, right) {
    const a = stripStatus(tokenize(left));
    const b = stripStatus(tokenize(right));
    if (!a.length || !b.length) return false;
    if (a.join(" ") === b.join(" ")) return true;
    if (!tokenMatches(a[a.length - 1], b[b.length - 1])) return false;
    const aGiven = a.slice(0, -1);
    const bGiven = b.slice(0, -1);
    if (aGiven.length === bGiven.length) {
      return aGiven.every((token, index) => tokenMatches(token, bGiven[index]));
    }
    const longer = aGiven.length > bGiven.length ? aGiven : bGiven;
    const shorter = aGiven.length > bGiven.length ? bGiven : aGiven;
    if (longer.length - shorter.length > 1) return false;
    return shorter.every((token, index) => tokenMatches(token, longer[index]));
  }

  function number(value) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }

  // Index every finished start by normalized horse name. The row shape matches the archive the
  // rest of the app uses: program.runners carry name + jockey, results.runners carry the finish.
  function createIndex(archive) {
    const index = new Map();
    for (const row of Array.isArray(archive) ? archive : []) {
      const date = String(row?.race_date || row?.raceDate || "").slice(0, 10);
      const runners = Array.isArray(row?.program?.runners) ? row.program.runners : [];
      const results = new Map((Array.isArray(row?.results?.runners) ? row.results.runners : [])
        .map((runner) => [Number(runner?.horseNumber ?? runner?.no), runner]));
      const finished = runners.map((runner) => {
        const result = results.get(Number(runner?.horseNumber ?? runner?.no)) || {};
        return {
          key: normalizeName(runner?.name),
          jockey: String(runner?.jockey || ""),
          place: number(result.finishPosition ?? result.rank ?? result.finish)
        };
      }).filter((entry) => entry.key);
      const fieldSize = finished.filter((entry) => entry.place !== null).length;
      for (const entry of finished) {
        if (entry.place === null) continue;
        const starts = index.get(entry.key) || [];
        starts.push({ date, jockey: entry.jockey, place: entry.place, fieldSize });
        index.set(entry.key, starts);
      }
    }
    return index;
  }

  function emptyRecord(jockey) {
    return {
      jockey: String(jockey || ""),
      starts: 0,
      wins: 0,
      seconds: 0,
      thirds: 0,
      topThree: 0,
      winRate: null,
      firstTime: true,
      label: "0/0",
      fitScore: null,
      bonus: 0,
      strength: "first-time"
    };
  }

  function pairBonus(record) {
    if (!record || record.starts < BONUS_MIN_STARTS || record.winRate === null) return 0;
    return record.winRate >= BONUS_MIN_WIN_RATE ? BONUS_POINTS : 0;
  }

  // Map the pair record onto the 0-100 jockeyPairFit feature the scoring core weights. A pair
  // with no shared start returns null so the feature is left out instead of being scored as bad.
  function fitScoreOf(starts, wins) {
    if (!starts) return null;
    const smoothed = (wins + PRIOR_WIN_RATE * PRIOR_STARTS) / (starts + PRIOR_STARTS);
    const confidence = starts / (starts + PRIOR_STARTS);
    return 50 + (smoothed - PRIOR_WIN_RATE) * 150 * confidence;
  }

  function strengthOf(winRate, starts) {
    if (!starts) return "first-time";
    if (winRate >= 0.5) return "strong";
    if (winRate >= BONUS_MIN_WIN_RATE) return "good";
    return "neutral";
  }

  // Count every start the given horse ran with the given jockey, regardless of race class.
  function record(index, horse, beforeDate) {
    const horseKey = normalizeName(horse?.name);
    const jockey = String(horse?.jockey || "");
    const cutoff = String(beforeDate || "").slice(0, 10);
    if (!horseKey || !jockey.trim() || !(index instanceof Map)) return emptyRecord(jockey);
    const starts = (index.get(horseKey) || []).filter((start) =>
      (!cutoff || start.date < cutoff) && jockeyNamesMatch(start.jockey, jockey)
    );
    if (!starts.length) return emptyRecord(jockey);
    const wins = starts.filter((start) => start.place === 1).length;
    const seconds = starts.filter((start) => start.place === 2).length;
    const thirds = starts.filter((start) => start.place === 3).length;
    const winRate = wins / starts.length;
    const base = fitScoreOf(starts.length, wins);
    const bonus = pairBonus({ starts: starts.length, winRate });
    return {
      jockey,
      starts: starts.length,
      wins,
      seconds,
      thirds,
      topThree: wins + seconds + thirds,
      winRate,
      firstTime: false,
      label: `${starts.length}/${wins}`,
      fitScore: Math.max(0, Math.min(100, Math.round((base + bonus) * 10) / 10)),
      bonus,
      strength: strengthOf(winRate, starts.length)
    };
  }

  function formatLabel(record) {
    if (!record || record.firstTime) return "0/0 · İlk kez";
    return `${record.starts}/${record.wins} · %${Math.round(record.winRate * 100)}`;
  }

  return {
    PRIOR_WIN_RATE,
    BONUS_MIN_STARTS,
    BONUS_MIN_WIN_RATE,
    BONUS_POINTS,
    normalizeName,
    jockeyNamesMatch,
    createIndex,
    record,
    pairBonus,
    formatLabel
  };
});
