(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PersonalRaceArchive = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  function normalize(value) {
    return String(value || "").toLocaleUpperCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "I").replace(/[^A-Z0-9]/g, "");
  }

  function validDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
  }

  function raceNumber(race) {
    const value = Number(race?.no ?? race?.raceNo);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  function horseNumber(horse) {
    const value = Number(horse?.horseNumber ?? horse?.number ?? horse?.no);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  // Kayıt da verilir: program ile sonuç metni farklı okunur (çağıran `bulletin.kind`e bakar).
  function parseBulletin(bulletin, parseRaces) {
    const text = bulletin?.text;
    if (typeof parseRaces !== "function" || !String(text || "").trim()) return [];
    try {
      const parsed = parseRaces(text, bulletin);
      return Array.isArray(parsed) ? parsed : Array.isArray(parsed?.races) ? parsed.races : [];
    } catch {
      return [];
    }
  }

  // buildArchive reparses every saved bulletin on each call, and it runs after every save.
  // A month of results means dozens of 30 KB texts, which froze the tab; the parse result is
  // cached per bulletin revision instead.
  const PARSE_CACHE_LIMIT = 260;
  const bulletinParseCache = new Map();
  function bulletinCacheKey(bulletin) {
    const text = String(bulletin?.text || "");
    let textHash = 5381;
    for (let index = 0; index < text.length; index += 1) textHash = (textHash * 33 + text.charCodeAt(index)) | 0;
    return [bulletin?.id || "", bulletin?.savedAt || "", bulletin?.updatedAt || "", text.length, textHash].join("|");
  }
  function parseBulletinRecord(bulletin, parseRaces) {
    const key = bulletinCacheKey(bulletin);
    const cached = bulletinParseCache.get(key);
    if (cached) return cached;
    const races = parseBulletin(bulletin, parseRaces);
    if (bulletinParseCache.size >= PARSE_CACHE_LIMIT) bulletinParseCache.delete(bulletinParseCache.keys().next().value);
    bulletinParseCache.set(key, races);
    return races;
  }
  function clearBulletinParseCache() {
    bulletinParseCache.clear();
  }

  function isSavedBulletin(item, kind) {
    return item?.kind === kind && item.status === "saved" && typeof item.text === "string" && item.text.trim();
  }

  function isBeforeResult(programBulletin, resultBulletin) {
    const programTime = Date.parse(programBulletin.savedAt || programBulletin.updatedAt || "") || 0;
    const resultTime = Date.parse(resultBulletin.savedAt || resultBulletin.reviewedAt || resultBulletin.updatedAt || "") || 0;
    return !programTime || !resultTime || programTime <= resultTime;
  }

  // Newspaper and result pages shorten the same horse differently ("KADERİ" in the program,
  // "KADERİ GÜZEL" on the result page). Exact name equality dropped those races, so the
  // result was archived without its program and could not be learned. The horse number still
  // identifies the runner; a short name that is a prefix/suffix of the longer one is the same
  // horse. Whole different names stay incompatible, which keeps the wrong-venue guard.
  // v322.0 — 2-4 karakterlik gevşek ön-ek eşleşmesi KAPATILDI. Kısa ad, uzun adın
  // TAM kelime ön-eki veya son-eki olmalı ve en az 5 karakter taşımalı.
  function foldWords(value) {
    return String(value || "")
      .toLocaleUpperCase("tr-TR")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/ı/g, "I")
      .replace(/[^A-Z0-9]+/g, " ")
      .trim();
  }

  function tokenPrefixOrSuffix(shortWords, longWords) {
    if (!shortWords.length || shortWords.length > longWords.length) return false;
    const prefix = shortWords.every((token, index) => token === longWords[index]);
    const offset = longWords.length - shortWords.length;
    const suffix = shortWords.every((token, index) => token === longWords[offset + index]);
    return prefix || suffix;
  }

  function namesCompatible(left, right, { minLength = 5, numberVerified = false } = {}) {
    const a = foldWords(left);
    const b = foldWords(right);
    if (!a || !b) return false;
    if (a === b) return true;
    const aWords = a.split(" ").filter(Boolean);
    const bWords = b.split(" ").filter(Boolean);
    const shortWords = aWords.length <= bWords.length ? aWords : bWords;
    const longWords = aWords.length <= bWords.length ? bWords : aWords;
    const shortText = shortWords.join("");
    // Numara doğrulandıysa kısa ad kabul edilir (numara kimliği kanıtlar); numarasız yolda taban 5.
    if (shortText.length < (numberVerified ? 2 : Math.max(5, minLength))) return false;
    return tokenPrefixOrSuffix(shortWords, longWords);
  }

  function matchRace(resultRace, programRace, resultBulletin, programBulletin) {
    const no = raceNumber(resultRace);
    if (!no || no !== raceNumber(programRace)) return null;

    const listedRunners = (Array.isArray(programRace.horses) ? programRace.horses : [])
      .filter((horse) => !horse.scratched && horseNumber(horse) && normalize(horse.name));
    const resultRunners = (Array.isArray(resultRace.horses) ? resultRace.horses : [])
      .map((horse) => ({ horse, number: horseNumber(horse), place: Number(horse.rank ?? horse.place), name: normalize(horse.name), rawName: String(horse.name || '') }))
      .filter(({ place }) => Number.isSafeInteger(place) && place > 0);
    const winners = resultRunners.filter(({ place }) => place === 1);
    // A result table sometimes lists fewer runners than the program (a non-starter, a row
    // copied off the page). The numbers and names still identify the same race, so an
    // incomplete result must not throw away the whole race.
    // Başa baş biten koşunun iki kazananı olur; ikiden çok "1." yanlış okunmuş tablodur.
    if (listedRunners.length < 2 || winners.length < 1 || winners.length > 2) return null;
    if (resultRunners.length > listedRunners.length) return null;
    // At least half of the field: a two-row paste is not enough to prove that two large
    // tables are the same race, while a short field of two still needs only its two rows.
    if (resultRunners.length < Math.max(Math.min(3, listedRunners.length), Math.ceil(listedRunners.length * 0.5))) return null;

    const programByNumber = new Map();
    const programByName = new Map();
    for (const horse of listedRunners) {
      const number = horseNumber(horse);
      const name = normalize(horse.name);
      if (programByNumber.has(number) || programByName.has(name)) return null;
      programByNumber.set(number, horse);
      programByName.set(name, horse);
    }
    const resultNumbers = new Set(resultRunners.map(({ number }) => number).filter(Boolean));
    const allNumbered = resultRunners.every(({ number }) => Boolean(number)) && resultNumbers.size === resultRunners.length;
    if (allNumbered) {
      // Numbers are present: they must all exist in the program. A present but conflicting
      // number means a different race, so names cannot rescue it.
      if (resultRunners.some(({ number }) => !programByNumber.has(number))) return null;
      // The number is unique inside the race; the name check is the wrong-venue guard.
      const nameConflict = resultRunners.some(({ number, rawName }) => rawName && !namesCompatible(programByNumber.get(number).name, rawName, { minLength: 2, numberVerified: true }));
      if (nameConflict) return null;
    } else {
      // No usable numbers: fall back to a strict one-to-one name match.
      if (resultRunners.length !== listedRunners.length || resultRunners.some(({ name }) => !name)) return null;
      const used = new Set();
      const resolved = [];
      for (const entry of resultRunners) {
        let runner = programByName.get(entry.name);
        if (!runner) {
          const candidates = listedRunners.filter((horse) => !used.has(horseNumber(horse)) && namesCompatible(horse.name, entry.horse.name));
          if (candidates.length !== 1) return null;
          runner = candidates[0];
        }
        if (used.has(horseNumber(runner))) return null;
        used.add(horseNumber(runner));
        resolved.push({ ...entry, runner });
      }
      if (resolved.length !== listedRunners.length) return null;
      return buildMatchedRow(resolved.map(({ horse, place, runner }) => ({ horse, number: horseNumber(runner), place })), listedRunners, resultBulletin, programBulletin, programRace, resultRace, no);
    }
    return buildMatchedRow(resultRunners.map(({ horse, number, place }) => ({ horse, number, place })), listedRunners, resultBulletin, programBulletin, programRace, resultRace, no);
  }

  function buildMatchedRow(matchedResults, listedRunners, resultBulletin, programBulletin, programRace, resultRace, no) {
    const runners = listedRunners.map((runner) => ({
      horseNumber: horseNumber(runner),
      no: horseNumber(runner),
      name: String(runner.name || "").trim(),
      jockey: String(runner.jockey || "").trim(),
      trainer: String(runner.trainer || "").trim(),
      owner: String(runner.owner || "").trim(),
      weight: Number(runner.weight) || null,
      daysSinceLastRace: Number.isFinite(parseFloat(runner.daysSinceLastRace)) ? Number(runner.daysSinceLastRace) : null,
      handicapPoints: Number(runner.handicapPoints ?? runner.hp) || null,
      agf: Number(runner.agf) || null,
      agfPrevious: Number(runner.agfPrevious) || null,
      agfValues: Array.isArray(runner.agfValues) ? runner.agfValues.map(Number).filter(Number.isFinite) : [],
      odds: Number(runner.odds) || null,
      oddsPrevious: Number(runner.oddsPrevious) || null,
      form: String(runner.form || runner.last6 || ""),
      bestTime: String(runner.bestTime || ""),
      sire: String(runner.sire || ""),
      dam: String(runner.dam || ""),
      damSire: String(runner.damSire || ""),
      origin: String(runner.origin || ""),
      tack: Array.isArray(runner.tack) ? runner.tack.map(String) : [],
      scratched: false
    }));
    const programNameByNumber = new Map(listedRunners.map((runner) => [horseNumber(runner), String(runner.name || "").trim()]));
    const resultRows = matchedResults.map(({ horse, number, place }) => ({
      horseNumber: number,
      no: number,
      name: String(horse.name || programNameByNumber.get(number) || "").trim(),
      finishPosition: place,
      odds: Number(horse.odds) || null,
      time: String(horse.time || ""),
      margin: String(horse.margin || ""),
      marginLengths: horse.marginLengths !== null && horse.marginLengths !== undefined && horse.marginLengths !== '' && Number.isFinite(Number(horse.marginLengths)) ? Number(horse.marginLengths) : null
    }));

    const country = String(programBulletin.country || programRace.country || resultBulletin.country || resultRace.country || "").trim();
    const countryCode = String(programBulletin.countryCode || programRace.countryCode || resultBulletin.countryCode || resultRace.countryCode || "").trim();
    const venueConfig = String(programBulletin.venueConfig || programRace.venueConfig || resultBulletin.venueConfig || resultRace.venueConfig || "").trim();
    return {
      city: String(programBulletin.city || resultBulletin.city || "").trim(),
      country,
      countryCode,
      race_date: String(programBulletin.date || resultBulletin.date || "").slice(0, 10),
      race_no: no,
      program: {
        country,
        countryCode,
        venueConfig,
        distance: Number(programRace.distance) > 0 ? Number(programRace.distance) : null,
        surface: String(programRace.surface || ""),
        weather: String(programRace.weather || ""),
        trackCondition: String(programRace.trackCondition || ""),
        surfaceChange: String(programRace.surfaceChange || ""),
        raceType: String(programRace.raceType || programRace.type || programRace.title || ""),
        title: String(programRace.title || ""),
        runners
      },
      results: { runners: resultRows },
      personalArchive: true,
      resultBulletinId: resultBulletin.id || "",
      programBulletinId: programBulletin.id || ""
    };
  }

  function bulletinPrograms(bulletins, parseRaces) {
    return (Array.isArray(bulletins) ? bulletins : [])
      .filter((item) => isSavedBulletin(item, "program") && item.analysisStatus === "complete" && validDate(item.date) && normalize(item.city))
      .map((bulletin) => ({ bulletin, races: parseBulletinRecord(bulletin, parseRaces) }))
      .filter((entry) => entry.races.length)
      .sort((a, b) => String(b.bulletin.savedAt || b.bulletin.updatedAt || "").localeCompare(String(a.bulletin.savedAt || a.bulletin.updatedAt || "")));
  }

  function findProgramContextInArchive(resultRaces, programs, filters = {}) {
    const wantedDate = String(filters.date || "").slice(0, 10);
    const wantedCity = normalize(filters.city || "");
    const candidates = [];
    for (const { bulletin, races } of programs) {
      if (wantedDate && bulletin.date !== wantedDate) continue;
      if (wantedCity && normalize(bulletin.city) !== wantedCity) continue;
      if (filters.resultBulletin && !isBeforeResult(bulletin, filters.resultBulletin)) continue;
      const rows = [];
      const resultRaceList = Array.isArray(resultRaces) ? resultRaces : [];
      const resultRaceCounts = new Map();
      for (const race of resultRaceList) {
        const no = raceNumber(race);
        if (no) resultRaceCounts.set(no, (resultRaceCounts.get(no) || 0) + 1);
      }
      for (const resultRace of resultRaceList) {
        const no = raceNumber(resultRace);
        if (!no || resultRaceCounts.get(no) !== 1) continue;
        const raceMatches = races.filter((race) => raceNumber(race) === no);
        if (raceMatches.length !== 1) continue;
        const row = matchRace(resultRace, raceMatches[0], filters.resultBulletin || {}, bulletin);
        if (row) rows.push(row);
      }
      const horseCount = rows.reduce((sum, row) => sum + row.results.runners.length, 0);
      const minHorseMatches = Number(filters.minHorseMatches) || 0;
      if (rows.length && horseCount >= minHorseMatches) candidates.push({ bulletin, rows, horseCount });
    }
    if (!candidates.length) return null;
    candidates.sort((a, b) => b.rows.length - a.rows.length || b.horseCount - a.horseCount || String(b.bulletin.savedAt || "").localeCompare(String(a.bulletin.savedAt || "")));
    const best = candidates[0];
    const tiedContexts = candidates.filter((candidate) => candidate.rows.length === best.rows.length && candidate.horseCount === best.horseCount);
    const contextKeys = new Set(tiedContexts.map(({ bulletin }) => `${bulletin.date}|${normalize(bulletin.city)}`));
    if (contextKeys.size > 1) return null;
    return {
      date: best.bulletin.date,
      city: best.bulletin.city,
      bulletinId: best.bulletin.id || "",
      matchedRaceCount: best.rows.length,
      matchedHorseCount: best.horseCount,
      rows: best.rows
    };
  }

  function findProgramContext(resultRaces, bulletins, parseRaces, filters = {}) {
    return findProgramContextInArchive(resultRaces, bulletinPrograms(bulletins, parseRaces), filters);
  }

  function resultPlace(horse) {
    const place = Number(horse?.place);
    if (Number.isInteger(place) && place > 0) return place;
    const rank = Number(horse?.rank);
    return Number.isInteger(rank) && rank > 0 ? rank : 0;
  }

  function resultOnlyRecord(resultRace, resultBulletin) {
    const candidates = (Array.isArray(resultRace?.horses) ? resultRace.horses : [])
      .map((horse) => ({
        horse,
        name: String(horse?.name || "").trim(),
        place: resultPlace(horse),
        number: horseNumber(horse)
      }))
      .filter(({ horse, name, place }) => horse && !horse.scratched && name && Number.isInteger(place) && place > 0);
    if (candidates.length < 2) return null;
    const names = new Set();
    for (const { name } of candidates) {
      const key = normalize(name);
      if (!key || names.has(key)) return null;
      names.add(key);
    }
    if (!candidates.some(({ place }) => place === 1)) return null;

    // Sayfa at numarası yazmadıysa buradaki değer yalnız program ile sonuç satırını birbirine bağlayan iç
    // anahtardır. Kayıt `resultOnly` olduğu için ekrana, model eğitimine ve bilgi tabanına girmez.
    const usedNumbers = new Set();
    let nextNumber = 1;
    const numbered = candidates.map(({ horse, name, place, number }) => {
      let value = number;
      if (!value || usedNumbers.has(value)) {
        while (usedNumbers.has(nextNumber)) nextNumber += 1;
        value = nextNumber;
      }
      usedNumbers.add(value);
      return { horse, name, place, number: value };
    });

    const runners = numbered.map(({ horse, name, number }) => ({
      horseNumber: number,
      no: number,
      name,
      jockey: String(horse.jockey || "").trim(),
      trainer: String(horse.trainer || "").trim(),
      owner: String(horse.owner || "").trim(),
      weight: Number(horse.weight) || null,
      daysSinceLastRace: Number.isFinite(parseFloat(horse.daysSinceLastRace)) ? Number(horse.daysSinceLastRace) : null,
      handicapPoints: Number(horse.handicapPoints ?? horse.hp) || null,
      agf: Number(horse.agf) || null,
      agfPrevious: Number(horse.agfPrevious) || null,
      agfValues: Array.isArray(horse.agfValues) ? horse.agfValues.map(Number).filter(Number.isFinite) : [],
      odds: Number(horse.odds) || null,
      oddsPrevious: Number(horse.oddsPrevious) || null,
      form: String(horse.form || horse.last6 || ""),
      bestTime: String(horse.bestTime || ""),
      sire: String(horse.sire || ""),
      dam: String(horse.dam || ""),
      damSire: String(horse.damSire || ""),
      origin: String(horse.origin || ""),
      tack: Array.isArray(horse.tack) ? horse.tack.map(String) : [],
      scratched: false
    }));
    const resultRows = numbered.map(({ horse, name, place, number }) => ({
      horseNumber: number,
      no: number,
      name,
      finishPosition: place,
      odds: Number(horse.odds) || null,
      time: String(horse.time || ""),
      margin: String(horse.margin || ""),
      marginLengths: horse.marginLengths !== null && horse.marginLengths !== undefined && horse.marginLengths !== '' && Number.isFinite(Number(horse.marginLengths)) ? Number(horse.marginLengths) : null
    }));
    const country = String(resultBulletin.country || resultRace.country || "").trim();
    const countryCode = String(resultBulletin.countryCode || resultRace.countryCode || "").trim();
    const venueConfig = String(resultBulletin.venueConfig || resultRace.venueConfig || "").trim();
    return {
      city: String(resultBulletin.city || "").trim(),
      country,
      countryCode,
      race_date: String(resultBulletin.date || "").slice(0, 10),
      race_no: raceNumber(resultRace),
      program: {
        country,
        countryCode,
        venueConfig,
        distance: Number(resultRace.distance) > 0 ? Number(resultRace.distance) : null,
        surface: String(resultRace.surface || ""),
        weather: String(resultRace.weather || ""),
        trackCondition: String(resultRace.trackCondition || ""),
        surfaceChange: String(resultRace.surfaceChange || ""),
        raceType: String(resultRace.raceType || resultRace.type || resultRace.title || ""),
        title: String(resultRace.title || ""),
        runners
      },
      results: { runners: resultRows },
      personalArchive: true,
      resultOnly: true,
      resultBulletinId: resultBulletin.id || "",
      programBulletinId: ""
    };
  }

  function winnerKey(race) {
    const winner = (Array.isArray(race?.horses) ? race.horses : [])
      .find((horse) => Number(horse.rank ?? horse.place) === 1);
    return winner ? `${raceNumber(race)}|${normalize(winner.name)}` : "";
  }

  // A result saved before its program was analysed is stored with an empty city. Once the
  // program arrives the same race matches, but the result-only copy was keyed with the empty
  // city, so both rows survived and every start was counted twice in history. A matched race
  // now also suppresses the result-only copy of the same winner.
  function buildArchive(bulletins, parseRaces) {
    const records = new Map();
    const matchedKeys = new Set();
    const programs = bulletinPrograms(bulletins, parseRaces);
    // A pasted result often carries no venue line. Those rows are still worth keeping for
    // horse and jockey history; they are keyed with an empty city, so they never mix with a
    // real venue's statistics.
    const savedResults = (Array.isArray(bulletins) ? bulletins : [])
      .filter((item) => isSavedBulletin(item, "result") && validDate(item.date))
      .sort((a, b) => String(a.savedAt || "").localeCompare(String(b.savedAt || "")));
    for (const resultBulletin of savedResults) {
      const resultRaces = parseBulletinRecord(resultBulletin, parseRaces);
      if (!resultRaces.length) continue;
      const match = findProgramContextInArchive(resultRaces, programs, {
        date: resultBulletin.date,
        city: resultBulletin.city,
        resultBulletin
      });
      const matchedWinners = new Set();
      if (match) {
        for (const row of match.rows) {
          const key = `${row.race_date}|${normalize(row.city)}|${row.race_no}`;
          records.set(key, row);
          matchedKeys.add(key);
          const winner = (row.results?.runners || []).find((runner) => Number(runner.finishPosition) === 1);
          if (winner) matchedWinners.add(`${Number(row.race_no)}|${normalize(winner.name)}`);
        }
      }
      for (const resultRace of resultRaces) {
        const no = raceNumber(resultRace);
        if (!no) continue;
        const key = `${resultBulletin.date}|${normalize(resultBulletin.city)}|${no}`;
        if (matchedKeys.has(key) || records.has(key) || matchedWinners.has(winnerKey(resultRace))) continue;
        const row = resultOnlyRecord(resultRace, resultBulletin);
        if (row) records.set(key, row);
      }
    }
    return [...records.values()];
  }

  return { normalize, namesCompatible, matchRace, findProgramContext, buildArchive, parseBulletinCached: parseBulletinRecord, clearBulletinParseCache };
});
