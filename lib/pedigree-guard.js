// Pedigree guards that keep young sires and proven dam lines from being mis-scored.
// Isolated from the frozen core: it only reshapes the pedigree input, never the weights.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RacePedigreeGuard = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const MIN_SIRE_PROGENY = 15;
  const DAM_HP_THRESHOLD = 65;
  const DAM_LINE_BONUS = 5;
  const DAM_LINE_WEIGHTS = { dam: 0.55, damSire: 0.45 };
  const LINE_WEIGHTS = { sire: 0.45, dam: 0.3, damSire: 0.25 };

  function normalize(value) {
    return String(value || '')
      .toLocaleUpperCase('tr-TR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ı/g, 'I')
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim();
  }

  function numeric(value) {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(String(value).replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : null;
  }

  function round(value, digits = 1) {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
  }

  function damOf(horse) {
    const direct = String(horse?.dam || '').trim();
    if (direct) return direct;
    const parts = String(horse?.origin || '').split(/\s*[-–—]\s*/);
    const damParts = (parts.slice(1).join(' - ').split(/\s*\/\s*/) || []);
    return String(damParts[0] || '').trim();
  }

  function isGroupRace(value) {
    const text = normalize(value);
    return /\bGRUP\b|\bG[123]\b|\bLISTED\b|\bKV\s*[- ]?[6-9]\b/.test(text);
  }

  // A dam-line sibling is proven when it already ran to HP >= 65 or placed in a black-type
  // race. Only printed archive fields are used; missing data never counts as proof.
  function createDamLineIndex(archive) {
    const index = new Map();
    for (const row of Array.isArray(archive) ? archive : []) {
      const date = String(row?.race_date || row?.raceDate || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const raceType = row?.program?.raceType || row?.program?.raceCategory || row?.program?.title || '';
      const results = new Map((Array.isArray(row?.results?.runners) ? row.results.runners : [])
        .map((result) => [Number(result.horseNumber ?? result.no), Number(result.finishPosition)]));
      for (const runner of Array.isArray(row?.program?.runners) ? row.program.runners : []) {
        if (!runner || runner.scratched) continue;
        const dam = normalize(damOf(runner));
        const name = normalize(runner.name);
        if (!dam || !name) continue;
        const list = index.get(dam) || [];
        list.push({
          horse: name,
          name: String(runner.name || ''),
          hp: numeric(runner.handicapPoints ?? runner.hp),
          date,
          raceType,
          finish: results.get(Number(runner.horseNumber ?? runner.no)) || null
        });
        index.set(dam, list);
      }
    }
    return index;
  }

  function damLineProven(index, horse, cutoff = '', options = {}) {
    if (!(index instanceof Map)) return { proven: false, sibling: null };
    const dam = normalize(damOf(horse));
    const self = normalize(horse?.name);
    if (!dam) return { proven: false, sibling: null };
    const threshold = Number.isFinite(Number(options.hpThreshold)) ? Number(options.hpThreshold) : DAM_HP_THRESHOLD;
    const entries = (index.get(dam) || []).filter((entry) => (!cutoff || entry.date < cutoff) && entry.horse !== self);
    const proven = entries.find((entry) => (entry.hp !== null && entry.hp >= threshold)
      || (isGroupRace(entry.raceType) && entry.finish !== null && entry.finish <= 3));
    return proven
      ? { proven: true, sibling: { name: proven.name, hp: proven.hp, raceType: proven.raceType, finish: proven.finish } }
      : { proven: false, sibling: null };
  }

  // A sire with fewer than 15 archived progeny is too young to judge: its line is dropped and the
  // dam/dam-sire line (or the dosage score downstream) carries the pedigree input.
  // v349: progeny are counted over the whole archive. Counting them inside one surface + distance
  // band treated established sires as "young" and threw away their real record; the band score
  // itself still needs 3 progeny and is shrunk toward 50 for small samples (pedigree-history).
  function youngSireScore(pedigreeHistory, index, horse, context = {}, cutoff = '', options = {}) {
    if (!pedigreeHistory || typeof pedigreeHistory.scoreLinesForHorse !== 'function') return null;
    const lines = pedigreeHistory.scoreLinesForHorse(index, horse, context, cutoff);
    if (!lines) return { score: null, sireSkipped: false, sireProgeny: null, source: 'none' };
    const minProgeny = Number.isFinite(Number(options.minProgeny)) ? Number(options.minProgeny) : MIN_SIRE_PROGENY;
    const bandProgeny = lines.sire?.horses ?? 0;
    const sireName = String(horse?.sire || String(horse?.origin || '').split(/\s*[-–—]\s*/)[0] || '');
    const sireProgeny = Math.max(bandProgeny, pedigreeHistory.progenyCount?.(index, 'sire', sireName, cutoff) ?? 0);
    const sireSkipped = bandProgeny > 0 && sireProgeny < minProgeny;
    const parts = [];
    if (!sireSkipped && lines.sire?.score !== null && lines.sire?.score !== undefined) {
      parts.push([Number(lines.sire.score), LINE_WEIGHTS.sire]);
    }
    if (lines.dam?.score !== null && lines.dam?.score !== undefined) {
      parts.push([Number(lines.dam.score), sireSkipped ? DAM_LINE_WEIGHTS.dam : LINE_WEIGHTS.dam]);
    }
    if (lines.damSire?.score !== null && lines.damSire?.score !== undefined) {
      parts.push([Number(lines.damSire.score), sireSkipped ? DAM_LINE_WEIGHTS.damSire : LINE_WEIGHTS.damSire]);
    }
    if (!parts.length) return { score: null, sireSkipped, sireProgeny, source: sireSkipped ? 'young-sire-no-dam' : 'none' };
    const totalWeight = parts.reduce((sum, [, weight]) => sum + weight, 0);
    return {
      score: round(parts.reduce((sum, [value, weight]) => sum + value * weight, 0) / totalWeight),
      sireSkipped,
      sireProgeny,
      source: sireSkipped ? 'dam-line' : 'line'
    };
  }

  return {
    MIN_SIRE_PROGENY,
    DAM_HP_THRESHOLD,
    DAM_LINE_BONUS,
    normalize,
    damOf,
    isGroupRace,
    createDamLineIndex,
    damLineProven,
    youngSireScore
  };
});
