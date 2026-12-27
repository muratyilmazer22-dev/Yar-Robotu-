(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceIntelSupport = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const COUNTRY_SUFFIX = /\s*\([A-Z]{2,4}\)\s*$/;
  const APOSTROPHES = /[\u2019']/g;

  function normalize(value) {
    return String(value == null ? '' : value)
      .replace(APOSTROPHES, '')
      .toLocaleUpperCase('tr-TR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim();
  }

  function stripCountry(value) {
    return String(value == null ? '' : value).replace(COUNTRY_SUFFIX, '').trim();
  }

  function ancestorName(value) {
    return normalize(stripCountry(value));
  }

  // "E.AKPINAR AP" ile "E.AKPINAR" aynı jokeydir; çırak eki arama anahtarına girmez.
  function jockeyKey(person) {
    return normalize(person).replace(/(\S)(?: (?:AP|APR|APRANTI|APAPRANTI))+$/, '$1');
  }

  function surname(person) {
    const tokens = normalize(person)
      .replace(/\bAPAPRANTI\b/g, ' ')
      .replace(/\bAPRANTI\b/g, ' ')
      .replace(/\bAP\b/g, ' ')
      .split(' ')
      .filter(Boolean);
    if (!tokens.length) return null;
    const last = tokens[tokens.length - 1];
    return last.length >= 3 ? last : null;
  }

  // Ekranda yazıldığı gibi soyadı (Türkçe harfler korunur); eşleştirme normalize edilmiş hâliyle yapılır.
  function surnameDisplay(person) {
    const tokens = String(person == null ? '' : person)
      .replace(/\s*\([^)]*\)\s*/g, ' ')
      .split(/[.\s]+/)
      .map((token) => token.trim())
      .filter(Boolean)
      .filter((token) => !/^AP(?:APRANTI|RANTI)?$/i.test(token));
    const last = tokens[tokens.length - 1];
    return last && last.length >= 3 ? last : null;
  }

  function sameSurname(a, b) {
    const left = surname(a);
    const right = surname(b);
    return Boolean(left && right && left === right);
  }

  function samePerson(a, b) {
    const left = normalize(a);
    const right = normalize(b);
    return Boolean(left && right && left === right);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function round1(value) {
    return Math.round(Number(value) * 10) / 10;
  }

  // Number(null) is 0, so a missing value must stay missing instead of becoming a real zero.
  function numeric(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function numbers(values) {
    return (Array.isArray(values) ? values : []).map(numeric).filter((value) => value !== null);
  }

  function median(values) {
    const list = numbers(values).sort((a, b) => a - b);
    if (!list.length) return null;
    const middle = Math.floor(list.length / 2);
    return list.length % 2 ? list[middle] : (list[middle - 1] + list[middle]) / 2;
  }

  function percentile(values, fraction) {
    const list = numbers(values).sort((a, b) => a - b);
    if (!list.length) return null;
    const index = clamp((list.length - 1) * Number(fraction || 0), 0, list.length - 1);
    const low = Math.floor(index);
    const high = Math.ceil(index);
    return low === high ? list[low] : list[low] + (list[high] - list[low]) * (index - low);
  }

  function safe(fn, fallback) {
    try {
      const value = fn();
      return value === undefined ? fallback : value;
    } catch (error) {
      return fallback;
    }
  }

  function rowDate(row) {
    return String(row?.race_date || row?.raceDate || '').slice(0, 10);
  }

  function programRunners(row) {
    return Array.isArray(row?.program?.runners) ? row.program.runners : [];
  }

  function resultPlaces(row) {
    const map = new Map();
    for (const runner of Array.isArray(row?.results?.runners) ? row.results.runners : []) {
      const number = Number(runner?.horseNumber ?? runner?.no);
      const place = Number(runner?.finishPosition);
      if (Number.isInteger(number) && Number.isInteger(place) && place > 0) map.set(number, place);
    }
    return map;
  }

  function tackCodes(value) {
    if (Array.isArray(value)) return value.map((code) => normalize(code)).filter(Boolean);
    return String(value == null ? '' : value).split(/[^A-Za-zÇĞİÖŞÜçğıöşü]+/).map((code) => normalize(code)).filter(Boolean);
  }

  function archiveSignature(archive) {
    if (!Array.isArray(archive) || !archive.length) return '0';
    return `${archive.length}|${rowDate(archive[0])}|${rowDate(archive[archive.length - 1])}`;
  }

  const statsCache = new WeakMap();

  function emptyStats() {
    return { starts: 0, wins: 0, top3: 0 };
  }

  function addStart(stats, place) {
    stats.starts += 1;
    if (place === 1) stats.wins += 1;
    if (place <= 3) stats.top3 += 1;
  }

  // Real archive only: a row contributes when its result carries a finish position for the runner.
  // Missing values stay missing; nothing is imputed.
  function createArchiveStats(archive) {
    if (!Array.isArray(archive) || !archive.length) return { rows: 0, horseStarts: new Map(), jockeyStats: new Map(), trainerStats: new Map(), ownerStats: new Map() };
    const signature = archiveSignature(archive);
    const cached = statsCache.get(archive);
    if (cached && cached.signature === signature) return cached.value;
    const horseStarts = new Map();
    const jockeyStats = new Map();
    const trainerStats = new Map();
    const ownerStats = new Map();
    let rows = 0;
    for (const row of archive) {
      const date = rowDate(row);
      const runners = programRunners(row);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !runners.length) continue;
      const places = resultPlaces(row);
      const fieldSize = runners.filter((runner) => places.has(Number(runner?.horseNumber ?? runner?.no))).length;
      if (fieldSize < 2) continue;
      rows += 1;
      const distance = Number(row?.program?.distance);
      const surface = String(row?.program?.surface || '');
      for (const runner of runners) {
        if (runner?.scratched) continue;
        const place = places.get(Number(runner?.horseNumber ?? runner?.no));
        if (!place) continue;
        const horseKey = normalize(runner?.name);
        if (horseKey) {
          const starts = horseStarts.get(horseKey) || [];
          starts.push({
            date,
            place,
            fieldSize,
            distance: Number.isFinite(distance) ? distance : null,
            surface,
            agf: numeric(runner?.agf),
            tack: tackCodes(runner?.tack),
            jockey: jockeyKey(runner?.jockey),
            trainer: normalize(runner?.trainer),
            owner: normalize(runner?.owner)
          });
          horseStarts.set(horseKey, starts);
        }
        const rider = jockeyKey(runner?.jockey);
        if (rider) {
          const stats = jockeyStats.get(rider) || emptyStats();
          addStart(stats, place);
          jockeyStats.set(rider, stats);
        }
        const trainerKey = normalize(runner?.trainer);
        if (trainerKey) {
          const stats = trainerStats.get(trainerKey) || emptyStats();
          addStart(stats, place);
          trainerStats.set(trainerKey, stats);
        }
        const ownerKey = normalize(runner?.owner);
        if (ownerKey) {
          const stats = ownerStats.get(ownerKey) || emptyStats();
          addStart(stats, place);
          ownerStats.set(ownerKey, stats);
        }
      }
    }
    for (const starts of horseStarts.values()) starts.sort((a, b) => b.date.localeCompare(a.date));
    const value = { rows, horseStarts, jockeyStats, trainerStats, ownerStats };
    statsCache.set(archive, { signature, value });
    return value;
  }

  // A 0-100 quality figure from real win/top-3 rates, shrunk for small samples. Fewer than three
  // starts is not enough evidence, so the caller receives null and the component is dropped.
  function qualityScore(stats) {
    if (!stats || !(stats.starts >= 3)) return null;
    const confidence = stats.starts / (stats.starts + 8);
    const winRate = stats.wins / stats.starts;
    const top3Rate = stats.top3 / stats.starts;
    return round1(clamp(50 + ((winRate - 0.10) * 250 + (top3Rate - 0.30) * 80) * confidence, 0, 100));
  }

  function startsFor(stats, name, beforeDate) {
    if (!stats || !(stats.horseStarts instanceof Map)) return [];
    const key = normalize(name);
    if (!key) return [];
    const cutoff = String(beforeDate || '').slice(0, 10);
    return (stats.horseStarts.get(key) || []).filter((start) => !cutoff || start.date < cutoff);
  }

  function latestTack(stats, name, beforeDate) {
    const starts = startsFor(stats, name, beforeDate);
    const latest = starts.find((start) => Array.isArray(start.tack) && start.tack.length);
    return latest ? latest.tack : null;
  }

  function fieldValueStats(horses, key) {
    const values = (Array.isArray(horses) ? horses : []).map((horse) => numeric(horse?.[key])).filter((value) => value !== null);
    return {
      count: values.length,
      median: median(values),
      upper: percentile(values, 0.75),
      lower: percentile(values, 0.25)
    };
  }

  return {
    normalize,
    stripCountry,
    ancestorName,
    jockeyKey,
    surname,
    surnameDisplay,
    sameSurname,
    samePerson,
    clamp,
    round1,
    numeric,
    median,
    percentile,
    safe,
    rowDate,
    tackCodes,
    createArchiveStats,
    qualityScore,
    startsFor,
    latestTack,
    fieldValueStats
  };
});
