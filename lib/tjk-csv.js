(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TjkCsv = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  const EQUIPMENT_CODES = new Set(["KG", "K", "DB", "SK", "SKG", "GKR", "DS", "KB", "BB", "GÖ", "G", "ÖG", "SGKR", "YP", "YPK", "SG", "SGK"]);
  const TRACK_SURFACES = new Set(["Kum", "Çim", "Sentetik"]);

  function decodeEntities(value) {
    return String(value || "")
      .replace(/&nbsp;|&#160;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&#(\d+);/g, (_, number) => String.fromCodePoint(Number(number)))
      .replace(/&#x([\da-f]+);/gi, (_, number) => String.fromCodePoint(parseInt(number, 16)));
  }

  function textFromHtml(value) {
    return decodeEntities(String(value || "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, " "))
      .replace(/[\u00a0\s]+/g, " ")
      .trim();
  }

  function parseNumber(value) {
    const match = String(value || "").replace(/\s/g, "").replace(",", ".").match(/-?\d+(?:\.\d+)?/);
    return match ? Number(match[0]) : null;
  }

  function parseAge(value) {
    const match = String(value || "").match(/(\d{1,2})\s*y/i);
    return match ? Number(match[1]) : null;
  }

  function parseStartStall(value) {
    const match = String(value || "").match(/(\d{1,2})/);
    return match ? Number(match[1]) : null;
  }

  function parseAgf(value) {
    const match = String(value || "").match(/%\s*(\d+(?:[.,]\d+)?)\s*(?:\((\d+)\))?/);
    if (!match) return { agf: null, agfRank: null };
    return {
      agf: Number(match[1].replace(",", ".")),
      agfRank: match[2] ? Number(match[2]) : null
    };
  }

  function parseJockey(value) {
    return String(value || "").replace(/\s+AP\b/gi, "").replace(/\s+/g, " ").trim();
  }

  function parseTack(rawName) {
    const tokens = String(rawName || "").replace(/\(Koşmaz\)/gi, "").toUpperCase().split(/\s+/).filter(Boolean);
    const tack = [];
    for (let index = tokens.length - 1; index >= 0; index -= 1) {
      const token = tokens[index].replace(/[^A-ZÇĞİÖŞÜ]/g, "");
      if (!EQUIPMENT_CODES.has(token)) break;
      tack.unshift(token);
    }
    return [...new Set(tack)];
  }

  function cleanHorseName(rawName) {
    let value = String(rawName || "").replace(/\(Koşmaz\)/gi, "").trim();
    const tokens = value.split(/\s+/).filter(Boolean);
    while (tokens.length > 1) {
      const token = tokens.at(-1).toUpperCase().replace(/[^A-ZÇĞİÖŞÜ]/g, "");
      if (!EQUIPMENT_CODES.has(token)) break;
      tokens.pop();
    }
    value = tokens.join(" ").trim();
    return value;
  }

  function normalizeName(value) {
    return String(value || "")
      .toLocaleLowerCase("tr-TR")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/ı/g, "i")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function parseMargin(value) {
    const text = String(value || "").trim().toLocaleLowerCase("tr-TR");
    if (!text) return null;
    if (/burun/.test(text)) return 0.1;
    if (/boyun/.test(text)) return 0.2;
    if (/baş|bas/.test(text)) return 0.2;
    if (/yarım|yarim/.test(text)) return 0.5;
    const lengths = parseNumber(text);
    if (lengths !== null) return lengths;
    if (/uzak/.test(text)) return 20;
    return null;
  }

  function parseTjkDate(value) {
    const match = String(value || "").match(/(\d{2})\/(\d{2})\/(\d{4})/);
    return match ? `${match[3]}-${match[2]}-${match[1]}` : "";
  }

  function normalizePostTime(value) {
    const match = String(value || "").match(/(\d{1,2})[.:](\d{2})/);
    return match ? `${match[1].padStart(2, "0")}:${match[2]}` : "";
  }

  function raceHeader(line) {
    const match = String(line || "").match(/^\s*(\d{1,2})\.\s*Ko[sş]u\s*:\s*([\d.:]+)\s*;(.*)$/i);
    if (!match) return null;
    const details = match[3].split(";").map((part) => part.trim());
    const distanceText = details.find((part) => /\d{3,4}\s*m/i.test(part)) || "";
    const surface = details.find((part) => TRACK_SURFACES.has(part)) || "";
    const recordText = details.find((part) => /Rekor Derece/i.test(part)) || "";
    return {
      raceNo: Number(match[1]),
      postTime: normalizePostTime(match[2]),
      raceType: details[0] || "",
      ageGroup: details[1] || "",
      weightConditions: details[2] || "",
      distance: parseNumber(distanceText.match(/(\d{3,4})\s*m/i)?.[1]) || null,
      surface,
      recordTime: recordText.replace(/^.*?:\s*/, "").trim() || ""
    };
  }

  runnerRow.shapeSkipped = 0;
  function runnerRow(line, finishPosition) {
    const cells = String(line || "").split(";");
    if (cells.length < 12) return null;
    // v330 — SESSİZ SÜTUN KAYMASI YASAK. Eksik/fazla hücreli satırda kilo, HP, St, oran
    // komşu sütuna düşer ve at yanlış veriyle arşive yazılır. Aralık dışı değer görülen satır
    // veri üretmez; `shapeSkipped` sayacıyla raporlanır (fail-closed).
    const shapeBroken = (() => {
      const weightValue = parseNumber(cells[5]);
      const hpValue = parseNumber(cells[11]);
      const stallValue = parseStartStall(cells[9]);
      const oddsValue = parseNumber(cells[13]);
      const stallNumber = Number(stallValue);
      return (Number.isFinite(weightValue) && (weightValue < 20 || weightValue > 90))
        || (Number.isFinite(hpValue) && (hpValue < 0 || hpValue > 150))
        || (Number.isFinite(stallNumber) && (stallNumber < 0 || stallNumber > 40))
        || (Number.isFinite(oddsValue) && oddsValue > 2000);
    })();
    if (shapeBroken) {
      runnerRow.shapeSkipped += 1;
      return null;
    }
    const horseNumber = parseNumber(cells[0]);
    if (!Number.isSafeInteger(horseNumber) || horseNumber < 1) return null;
    const rawName = cells[1] || "";
    const scratched = /\(Koşmaz\)/i.test(rawName) || /koşmaz/i.test(cells[12] || "");
    const agf = parseAgf(cells[10]);
    const runner = {
      horseNumber,
      no: horseNumber,
      name: cleanHorseName(rawName),
      age: parseAge(cells[2]),
      origin: `${cells[3] || ""} - ${cells[4] || ""}`.trim(),
      sire: String(cells[3] || "").trim(),
      dam: String(cells[4] || "").trim(),
      damSire: "",
      weight: parseNumber(cells[5]),
      jockey: parseJockey(cells[6]),
      owner: String(cells[7] || "").trim(),
      trainer: String(cells[8] || "").trim(),
      startStall: parseStartStall(cells[9]),
      agf: agf.agf,
      agfRank: agf.agfRank,
      handicapPoints: parseNumber(cells[11]),
      time: String(cells[12] || "").trim(),
      odds: parseNumber(cells[13]),
      margin: String(cells[14] || "").trim(),
      marginLengths: parseMargin(cells[14]),
      tack: parseTack(rawName),
      scratched
    };
    return runner;
  }

  function finalizeRace(current, options) {
    if (!current || !current.runners.length) return null;
    const surface = current.surface || "";
    const trackCondition = options.trackConditions?.[surface] || options.trackCondition || "";
    const results = current.runners
      .filter((runner) => !runner.scratched && Number.isSafeInteger(runner.finishPosition) && runner.finishPosition > 0)
      .map((runner) => ({
        horseNumber: runner.horseNumber,
        no: runner.horseNumber,
        name: runner.name,
        jockey: runner.jockey,
        trainer: runner.trainer,
        finishPosition: runner.finishPosition,
        time: runner.time,
        odds: runner.odds,
        marginLengths: runner.marginLengths,
        agf: runner.agf,
        agfRank: runner.agfRank,
        handicapPoints: runner.handicapPoints
      }))
      .sort((a, b) => a.finishPosition - b.finishPosition);
    if (!results.some((runner) => runner.finishPosition === 1)) return null;
    current.program = {
      title: current.raceType,
      raceType: current.raceType,
      raceCategory: current.raceType,
      ageGroup: current.ageGroup,
      weightConditions: current.weightConditions,
      postTime: current.postTime,
      recordTime: current.recordTime,
      distance: current.distance,
      surface,
      country: "tr",
      countryCode: "TR",
      weather: options.weather || "",
      trackCondition,
      surfaceChange: options.surfaceChange || "",
      runners: [...current.runners]
        .sort((a, b) => (a.horseNumber ?? 999) - (b.horseNumber ?? 999))
        .map(({ finishPosition, ...runner }) => runner)
    };
    current.results = { runners: results };
    current.sourceUrls = {
      tjk: options.sourceUrl || "",
      csv: options.csvUrl || options.sourceUrl || ""
    };
    delete current.runners;
    delete current.raceType;
    delete current.ageGroup;
    delete current.weightConditions;
    delete current.postTime;
    delete current.recordTime;
    delete current.distance;
    delete current.surface;
    return current;
  }

  // The result CSV carries only the finish data; form, KGS, s20, best time and the extra kilos
  // live in the program CSV, which the importer now fetches separately. Matching is by program
  // number first (both files number the horse the same way) and by name as a fallback.
  function mergeProgramRunners(runners, programHorses) {
    const list = Array.isArray(runners) ? runners : [];
    const horses = Array.isArray(programHorses) ? programHorses : [];
    if (!list.length || !horses.length) return 0;
    const byNumber = new Map();
    const byName = new Map();
    for (const horse of horses) {
      const number = Number(horse?.no ?? horse?.horseNumber);
      if (Number.isSafeInteger(number) && number > 0 && !byNumber.has(number)) byNumber.set(number, horse);
      const name = normalizeName(horse?.name);
      if (name && !byName.has(name)) byName.set(name, horse);
    }
    let matched = 0;
    for (const runner of list) {
      const number = Number(runner?.horseNumber ?? runner?.no);
      const source = (Number.isSafeInteger(number) ? byNumber.get(number) : null) || byName.get(normalizeName(runner?.name));
      if (!source) continue;
      matched += 1;
      if (source.form && !runner.form) runner.form = source.form;
      if (Number.isFinite(source.daysSinceLastRace)) runner.daysSinceLastRace = source.daysSinceLastRace;
      if (Number.isFinite(source.s20)) runner.s20 = source.s20;
      if (source.bestTime && !runner.bestTime) runner.bestTime = source.bestTime;
      if (Number.isFinite(source.weightExtra)) runner.weightExtra = source.weightExtra;
      if (Array.isArray(source.tack) && source.tack.length) {
        runner.tack = [...new Set([...(Array.isArray(runner.tack) ? runner.tack : []), ...source.tack])];
      }
      if (!Number.isFinite(runner.startStall) && Number.isFinite(source.programStartNumber)) {
        runner.startStall = source.programStartNumber;
      }
    }
    return matched;
  }

  function mergeProgramData(races, programRaces) {
    const list = Array.isArray(races) ? races : [];
    const byRaceNo = new Map();
    for (const race of Array.isArray(programRaces) ? programRaces : []) {
      const no = Number(race?.no ?? race?.raceNo);
      if (Number.isSafeInteger(no) && no > 0 && !byRaceNo.has(no)) byRaceNo.set(no, race);
    }
    let matched = 0;
    let racesTouched = 0;
    for (const race of list) {
      const source = byRaceNo.get(Number(race?.raceNo ?? race?.no));
      if (!source) continue;
      const count = mergeProgramRunners(race?.program?.runners, source.horses);
      if (count) { matched += count; racesTouched += 1; }
    }
    return { matched, racesTouched };
  }

  function parseTjkCsv(csvText, options = {}) {
    runnerRow.shapeSkipped = 0;
    const lines = String(csvText || "").replace(/^\uFEFF/, "").split(/\r?\n/);
    const races = [];
    let current = null;
    let headerSeen = false;
    let finishPosition = 0;
    let city = options.city || "";
    let raceDate = options.raceDate || "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      const header = raceHeader(trimmed);
      if (header) {
        const finalized = finalizeRace(current, options);
        if (finalized) races.push(finalized);
        current = { ...header, runners: [] };
        headerSeen = false;
        finishPosition = 0;
        continue;
      }

      if (/^At No\s*;/i.test(trimmed)) {
        headerSeen = true;
        continue;
      }

      if (!current || !headerSeen) {
        if (!city || !raceDate) {
          const firstCells = trimmed.split(";");
          city ||= firstCells[0] || "";
          raceDate ||= parseTjkDate(firstCells[2] || "");
        }
        continue;
      }

      if (!/^\d{1,2}\s*;/.test(trimmed)) continue;
      const runner = runnerRow(trimmed, finishPosition);
      if (!runner) continue;
      const numberMap = options.horseNumbers?.[current.raceNo];
      if (numberMap) {
        const mapped = numberMap.byName?.[normalizeName(runner.name)]
          ?? numberMap.byFinish?.[finishPosition]
          ?? null;
        if (Number.isSafeInteger(mapped) && mapped > 0) {
          runner.horseNumber = mapped;
          runner.no = mapped;
        }
      }
      if (!runner.scratched && runner.time && !/koşmaz/i.test(runner.time)) {
        finishPosition += 1;
        runner.finishPosition = finishPosition;
      } else {
        runner.scratched = true;
        runner.finishPosition = null;
      }
      current.runners.push(runner);
    }

    const finalized = finalizeRace(current, options);
    if (finalized) races.push(finalized);
    const out = races
      .filter((race) => race.program?.runners?.length >= 2)
      .map((race) => ({
        city,
        raceDate,
        raceNo: race.raceNo,
        program: race.program,
        results: race.results,
        sourceUrls: race.sourceUrls
      }));
    // Çağıran, kaç at satırının sütun kayması nedeniyle reddedildiğini görebilsin (sessiz kayıp yok).
    if (out.length) Object.defineProperty(out, 'shapeSkipped', { value: runnerRow.shapeSkipped, enumerable: false });
    return out;
  }

  function parseCsvLink(html) {
    const match = String(html || "").match(/href=["']([^"']*\.csv(?:\?[^"']*)?)["']/i);
    if (!match) return "";
    const href = decodeEntities(match[1]);
    try {
      return new URL(href, "https://www.tjk.org").href;
    } catch {
      return href;
    }
  }

  function parseMeetingConditions(html) {
    const text = textFromHtml(html);
    const tracks = {};
    for (const match of text.matchAll(/(Kum|Çim|Sentetik)\s*:\s*([A-Za-zÇĞİÖŞÜçğıöşü]+)/g)) {
      tracks[match[1]] = match[2];
    }
    const weather = text.match(/Hava\s*:\s*(?:Hava\s+)?([A-Za-zÇĞİÖŞÜçğıöşü]+)/i)?.[1] || "";
    return { weather, tracks };
  }

  return {
    decodeEntities,
    textFromHtml,
    parseNumber,
    parseAge,
    parseStartStall,
    parseAgf,
    parseJockey,
    parseTack,
    cleanHorseName,
    normalizeName,
    parseMargin,
    parseTjkDate,
    parseTjkCsv,
    mergeProgramRunners,
    mergeProgramData,
    parseCsvLink,
    parseMeetingConditions
  };
});
