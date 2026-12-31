(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RaceContextPerformance = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  function trustedHistoricalSource(row) {
    return row?.personalArchive === true || trustedTjkSource(row?.sourceUrls) || isCompleteForeignRow(row);
  }

  function trustedTjkSource(sourceUrls) {
    const candidates = sourceUrls && typeof sourceUrls === 'object' && !Array.isArray(sourceUrls) ? Object.values(sourceUrls) : [];
    return candidates.some((value) => {
      if (typeof value !== 'string' || value.length > 2048) return false;
      try {
        const url = new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password && (url.hostname === 'tjk.org' || url.hostname.endsWith('.tjk.org'));
      } catch { return false; }
    });
  }
  // Arşiv indeksi aynı adları on binlerce kez sorar; dönüşüm saf olduğu için kısa metnin sonucu saklanır (çıktı aynıdır).
  const normalized = new Map();
  function normalize(value) {
    const source = String(value || '');
    const known = normalized.get(source);
    if (known !== undefined) return known;
    const result = source.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, ' ').trim();
    if (source.length <= 64) {
      if (normalized.size >= 30000) normalized.clear();
      normalized.set(source, result);
    }
    return result;
  }

  // Program ve TJK sayfası çırağı "E.AKPINAR AP" yazar, resmî sonuç arşivi "E.AKPINAR". Ek adın parçası
  // değil, biniş durumudur: jokey geçmişi iki yazımda da aynı anahtarla aranır.
  function jockeyKey(value) {
    return normalize(value).replace(/(\S)(?: (?:ap|apr|apranti|apapranti))+$/, '$1');
  }

  function normalizeCountry(value) {
    const country = normalize(value);
    const aliases = {
      turkey: 'tr', turkiye: 'tr', 'turkiye cumhuriyeti': 'tr',
      germany: 'de', deutschland: 'de', almanya: 'de',
      'united kingdom': 'gb', 'great britain': 'gb', uk: 'gb', england: 'gb', scotland: 'gb', wales: 'gb',
      ireland: 'ie', irlanda: 'ie', france: 'fr', fransa: 'fr', 'united states': 'us', usa: 'us', abd: 'us',
      'hong kong': 'hk', 'united arab emirates': 'ae', uae: 'ae', 'south africa': 'za', 'guney afrika': 'za',
      australia: 'au', avustralya: 'au', japan: 'jp', japonya: 'jp', singapore: 'sg', singapur: 'sg',
      malaysia: 'my', malezya: 'my', canada: 'ca', kanada: 'ca', italy: 'it', italya: 'it',
      spain: 'es', ispanya: 'es', netherlands: 'nl', hollanda: 'nl', 'new zealand': 'nz', 'yeni zelanda': 'nz'
    };
    return aliases[country] || country;
  }

  const TURKISH_COURSES = new Set(['adana', 'ankara', 'antalya', 'bursa', 'diyarbakir', 'elazig', 'istanbul', 'izmir', 'kocaeli', 'sanliurfa']);

  function isDomesticArchiveRow(row) {
    const program = row?.program && typeof row.program === 'object' ? row.program : {};
    const raw = row?.countryCode || program.countryCode || row?.country || program.country || '';
    const code = normalizeCountry(raw);
    if (code) return code === 'tr';
    return TURKISH_COURSES.has(normalize(row?.city));
  }

  // A foreign racecard has no tjk.org source URL, so it is trusted only when the stored card is
  // internally complete: numbered runners, no duplicate numbers, one winner from the program.
  function isCompleteForeignRow(row) {
    if (isDomesticArchiveRow(row)) return false;
    if (!String(row?.city || '').trim()) return false;
    const program = Array.isArray(row?.program?.runners) ? row.program.runners : [];
    const results = Array.isArray(row?.results?.runners) ? row.results.runners : [];
    if (program.length < 2 || results.length < 2) return false;
    const numbers = program.map((runner) => Number(runner?.horseNumber ?? runner?.no));
    if (numbers.some((number) => !Number.isSafeInteger(number) || number < 1)) return false;
    if (new Set(numbers).size !== numbers.length) return false;
    const resultNumbers = results.map((runner) => Number(runner?.horseNumber ?? runner?.no));
    if (resultNumbers.some((number) => !numbers.includes(number))) return false;
    if (new Set(resultNumbers).size !== resultNumbers.length) return false;
    return results.filter((runner) => Number(runner?.finishPosition) === 1).length === 1;
  }

  function parseRaceTime(value) {
    const parts = String(value || '').trim().replace(/,/g, '.').split(/[.:]/);
    if (parts.length === 3 && parts.every((part) => /^\d{1,2}$/.test(part))) {
      const [minutes, seconds, fractionalSeconds] = parts;
      const fraction = Number(`0.${fractionalSeconds}`);
      if (Number(seconds) >= 60 || Number(fractionalSeconds) >= 100 || !Number.isFinite(fraction)) return null;
      return Number(minutes) * 60 + Number(seconds) + fraction;
    }
    if (parts.length === 2 && parts.every((part) => /^\d{1,2}$/.test(part))) {
      const [first, second] = parts.map(Number);
      if (first <= 5 && second < 60) return first * 60 + second;
      return first + second / (parts[1].length === 1 ? 10 : 100);
    }
    return null;
  }

  function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    if (!sorted.length) return null;
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function createIndex(archive) {
    const index = new Map();
    const jockeyIndex = new Map();
    const trainerIndex = new Map();
    for (const row of Array.isArray(archive) ? archive : []) {
      if (!trustedHistoricalSource(row)) continue;
      const date = String(row?.race_date || row?.raceDate || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const results = new Map((Array.isArray(row.results?.runners) ? row.results.runners : []).map((runner) => [Number(runner.horseNumber ?? runner.no), runner]));
      const program = row.program || {};
      const rawCountry = row.countryCode || program.countryCode || row.country || program.country || '';
      const country = normalizeCountry(rawCountry) || (TURKISH_COURSES.has(normalize(row.city)) ? 'tr' : '');
      const distance = Number(program.distance) || null;
      const field = (Array.isArray(program.runners) ? program.runners : []).map((runner) => {
        const result = results.get(Number(runner?.horseNumber ?? runner?.no));
        const place = Number(result?.finishPosition);
        return runner?.name && Number.isInteger(place) && place > 0 && place <= 20
          ? { name: String(runner.name), place }
          : null;
      }).filter(Boolean);
      for (const runner of Array.isArray(program.runners) ? program.runners : []) {
        const number = Number(runner?.horseNumber ?? runner?.no);
        const result = results.get(number);
        const place = Number(result?.finishPosition);
        if (!runner?.name || runner.scratched || !Number.isFinite(place) || place < 1 || place > 20) continue;
        const name = normalize(runner.name);
        if (!name) continue;
        const timeSeconds = parseRaceTime(result.time);
        const starts = index.get(name) || [];
        const start = {
          date,
          raceNo: Number(row.race_no ?? row.raceNo) || null,
          place,
          city: normalize(row.city),
          cityName: String(row.city || ''),
          country,
          jockeyName: String(runner.jockey || ''),
          trainerName: String(runner.trainer || ''),
          sire: String(runner.sire || ''),
          dam: String(runner.dam || ''),
          damSire: String(runner.damSire || ''),
          origin: String(runner.origin || ''),
          finishTime: String(result.time || ''),
          field,
          weather: normalize(program.weather),
          surface: normalize(program.surface),
          trackCondition: normalize(program.trackCondition),
          surfaceChange: normalize(program.surfaceChange),
          distance,
          timePace: timeSeconds && distance ? timeSeconds * 1000 / distance : null,
          jockey: jockeyKey(runner.jockey),
          trainer: normalize(runner.trainer),
          weight: Number(runner.weight) || null,
          tack: [...new Set((Array.isArray(runner.tack) ? runner.tack : String(runner.tack || '').split(/[|,\s]+/)).map(normalize).filter(Boolean))].sort().join('|'),
          marginLengths: result?.marginLengths !== null && result?.marginLengths !== undefined && result?.marginLengths !== '' && Number.isFinite(Number(result.marginLengths)) ? Number(result.marginLengths) : null
        };
        starts.push(start);
        index.set(name, starts);
        if (start.jockey) {
          const jockeyStarts = jockeyIndex.get(start.jockey) || [];
          jockeyStarts.push(start);
          jockeyIndex.set(start.jockey, jockeyStarts);
        }
        if (start.trainer) {
          const trainerStarts = trainerIndex.get(start.trainer) || [];
          trainerStarts.push(start);
          trainerIndex.set(start.trainer, trainerStarts);
        }
      }
    }
    index.jockeyIndex = jockeyIndex;
    index.trainerIndex = trainerIndex;
    return index;
  }

  function contextualScore(starts) {
    if (!starts.length) return null;
    const average = starts.reduce((sum, start) => sum + Math.max(0, 100 - (start.place - 1) * 12), 0) / starts.length;
    const confidence = starts.length / (starts.length + 4);
    return Math.round((50 + (average - 50) * confidence) * 10) / 10;
  }

  function scoreForHorse(index, horseName, context = {}, beforeDate = '') {
    const name = normalize(horseName);
    const cutoff = String(beforeDate || context.date || '').slice(0, 10);
    const prior = (index instanceof Map ? index.get(name) || [] : []).filter((start) => !cutoff || start.date < cutoff);
    const matching = (predicate) => prior.filter(predicate);
    const city = normalize(context.city);
    const country = normalizeCountry(context.countryCode || context.country);
    const weather = normalize(context.weather);
    const surface = normalize(context.surface);
    const trackCondition = normalize(context.trackCondition);
    const surfaceChange = normalize(context.surfaceChange);
    const venue = city ? contextualScore(matching((start) => start.city === city && (!country || start.country === country))) : null;
    const weatherFit = weather ? contextualScore(matching((start) => start.weather === weather)) : null;
    const trackFit = surface || trackCondition || surfaceChange
      ? contextualScore(matching((start) => (!surface || start.surface === surface)
        // Resmî günlük dosyalar pist durumunu yazmaz: bilinmeyen durum uyuşmazlık sayılmaz.
        && (!trackCondition || !start.trackCondition || start.trackCondition === trackCondition)
        && (!surfaceChange || start.surfaceChange === surfaceChange)))
      : null;
    const requestedJockey = jockeyKey(context.jockey);
    const requestedTrainer = normalize(context.trainer);
    const distance = Number(context.distance);
    const comparableStart = (start) => (!surface || start.surface === surface)
      && (!Number.isFinite(distance) || distance <= 0 || (Number.isFinite(start.distance) && Math.abs(start.distance - distance) <= 200));
    const sameHorseJockeyStarts = requestedJockey
      ? matching((start) => start.jockey === requestedJockey && comparableStart(start))
      : [];
    const allJockeyStarts = requestedJockey && index.jockeyIndex instanceof Map
      ? (index.jockeyIndex.get(requestedJockey) || []).filter((start) => (!cutoff || start.date < cutoff) && comparableStart(start))
      : [];
    const venueJockeyStarts = city ? allJockeyStarts.filter((start) => start.city === city && (!country || start.country === country)) : [];
    const jockeyStarts = venueJockeyStarts.length >= 3 ? venueJockeyStarts : allJockeyStarts;
    const jockeyVenueWins = venueJockeyStarts.filter((start) => start.place === 1).length;
    const jockeyVenueTopThree = venueJockeyStarts.filter((start) => start.place <= 3).length;
    const jockeyVenueWinRate = venueJockeyStarts.length ? jockeyVenueWins / venueJockeyStarts.length : null;
    const jockeyVenueTopThreeRate = venueJockeyStarts.length ? jockeyVenueTopThree / venueJockeyStarts.length : null;
    const venueResidualStarts = venueJockeyStarts.filter((start) => Array.isArray(start.field) && start.field.length >= 2);
    const jockeyVenueResidual = venueResidualStarts.length
      ? venueResidualStarts.reduce((sum, start) => sum + ((start.field.length + 1) / 2 - start.place), 0) / venueResidualStarts.length
      : null;
    const jockeyVenueFit = jockeyVenueResidual === null
      ? null
      : Math.round(Math.max(0, Math.min(100, 50 + jockeyVenueResidual * 8 * (venueResidualStarts.length / (venueResidualStarts.length + 4)))));
    const riderFit = contextualScore(jockeyStarts);
    const samePairFit = contextualScore(sameHorseJockeyStarts);
    const pairConfidence = sameHorseJockeyStarts.length / (sameHorseJockeyStarts.length + 4);
    const riderCombinedFit = riderFit === null
      ? samePairFit
      : samePairFit === null
        ? riderFit
        : Math.round((riderFit * (1 - pairConfidence * 0.5) + samePairFit * pairConfidence * 0.5) * 10) / 10;
    const allTrainerStarts = requestedTrainer && index.trainerIndex instanceof Map
      ? (index.trainerIndex.get(requestedTrainer) || []).filter((start) => (!cutoff || start.date < cutoff) && comparableStart(start))
      : [];
    const venueTrainerStarts = city ? allTrainerStarts.filter((start) => start.city === city && (!country || start.country === country)) : [];
    const trainerStarts = venueTrainerStarts.length >= 3 ? venueTrainerStarts : allTrainerStarts;
    const trainerFit = contextualScore(trainerStarts);
    const jockeyFit = riderCombinedFit !== null && trainerFit !== null
      ? Math.round((riderCombinedFit * 0.7 + trainerFit * 0.3) * 10) / 10
      : riderCombinedFit ?? trainerFit;
    const distanceFit = Number.isFinite(distance) && distance > 0
      ? contextualScore(matching((start) => Number.isFinite(start.distance) && Math.abs(start.distance - distance) <= 200 && (!surface || start.surface === surface)))
      : null;
    // v346 KGS DÜZELTMESİ: arşiv dizisi tarih sırasına göre gelmez (arşiv satırları yeniden
    // eskiye sıralıdır ve index'e ekleme sırasıyla girer). `prior.at(-1)` bu yüzden EN ESKİ
    // koşuyu "son koşu" sayıp KGS'yi yüzlerce gün şişiriyordu. Son koşu EN BÜYÜK TARİHE göre
    // bulunur; eşitlikte dizi indeksi korunur (deterministik).
    const lastStart = prior.reduce((best, start) => {
      if (!start || !start.date) return best;
      if (!best) return start;
      return String(start.date) > String(best.date) ? start : best;
    }, null);
    const restDays = lastStart && cutoff ? Math.round((Date.parse(`${cutoff}T12:00:00Z`) - Date.parse(`${lastStart.date}T12:00:00Z`)) / 86400000) : null;
    const weights = prior.filter((start) => start.weight && context.weight && Math.abs(start.weight - Number(context.weight)) <= 5 && comparableStart(start));
    const weightFit = weights.length ? contextualScore(weights) : null;
    const requestedTack = Array.isArray(context.tack) ? [...new Set(context.tack.map(normalize).filter(Boolean))].sort().join('|') : '';
    const tackStarts = requestedTack
      ? matching((start) => start.tack === requestedTack && comparableStart(start))
      : [];
    const tackFit = tackStarts.length ? contextualScore(tackStarts) : null;
    const timedStarts = Number.isFinite(distance) && distance > 0
      ? prior.filter((start) => Number.isFinite(start.timePace)
        && Number.isFinite(start.distance)
        && Math.abs(start.distance - distance) <= 200
        && (!surface || start.surface === surface))
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 3)
      : [];
    const timePace = median(timedStarts.map((start) => start.timePace));
    return {
      venueFit: venue,
      weatherFit,
      trackFit,
      jockeyFit,
      jockeyStarts: jockeyStarts.length,
      jockeyWins: jockeyStarts.filter((start) => start.place === 1).length,
      jockeyTopThree: jockeyStarts.filter((start) => start.place <= 3).length,
      jockeyVenueFit,
      jockeyVenueResidual,
      jockeyVenueStarts: venueJockeyStarts.length,
      jockeyVenueWins,
      jockeyVenueTop3: jockeyVenueTopThree,
      jockeyVenueWinRate,
      jockeyVenueTop3Rate: jockeyVenueTopThreeRate,
      jockeyVenueStatus: venueJockeyStarts.length >= 3 ? 'venue-specific' : venueJockeyStarts.length ? 'low-sample' : 'no-venue-sample',
      jockeyHorsePairStarts: sameHorseJockeyStarts.length,
      trainerFit,
      trainerStarts: trainerStarts.length,
      trainerWins: trainerStarts.filter((start) => start.place === 1).length,
      trainerTopThree: trainerStarts.filter((start) => start.place <= 3).length,
      distanceFit,
      distanceStarts: matching((start) => Number.isFinite(distance) && distance > 0 && Number.isFinite(start.distance) && Math.abs(start.distance - distance) <= 200 && (!surface || start.surface === surface)).length,
      weightFit,
      weightStarts: weights.length,
      tackFit,
      tackStarts: tackStarts.length,
      historicalStarts: prior.length,
      historyStatus: prior.length ? 'verified-history-available' : 'no-verified-history',
      restDays,
      timePace,
      timedStarts: timedStarts.length,
      recentTime: timedStarts[0] ? {
        finishTime: timedStarts[0].finishTime,
        distance: timedStarts[0].distance,
        date: timedStarts[0].date,
        surface: timedStarts[0].surface
      } : null
    };
  }

  function findHorseStarts(index, horseName, beforeDate = '') {
    const name = normalize(horseName);
    const cutoff = String(beforeDate || '').slice(0, 10);
    return (index instanceof Map ? index.get(name) || [] : [])
      .filter((start) => !cutoff || start.date < cutoff)
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date));
  }

  return { normalize, jockeyKey, parseRaceTime, trustedHistoricalSource, isDomesticArchiveRow, isCompleteForeignRow, createIndex, scoreForHorse, findHorseStarts };
});
