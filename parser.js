(function (root, factory) {
  const parser = factory();
  if (typeof module === 'object' && module.exports) module.exports = parser;
  else root.RaceParser = parser;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  function fold(value) {
    return String(value || '').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/\s+/g, ' ').trim();
  }

  function parseNumber(value) {
    const match = String(value || '').replace(/\s/g, '').replace(',', '.').match(/-?\d+(?:\.\d+)?/);
    return match ? Number(match[0]) : null;
  }

  function parseAgfValues(value) {
    const matches = [...String(value || '').matchAll(/%\s*(\d+(?:[.,]\d+)?)/g)]
      .map((match) => Number(match[1].replace(',', '.')))
      .filter((number) => Number.isFinite(number) && number >= 0 && number <= 100);
    if (matches.length) return matches;
    const fallback = parseNumber(value);
    return fallback !== null && fallback >= 0 && fallback <= 100 ? [fallback] : [];
  }

  function isUsableHorseName(value) {
    const name = String(value || '').trim();
    return Boolean(name) && !/^(?:%?\s*\d+(?:[.,]\d+)?\s*%?|[-–—]+)$/.test(name);
  }

  function splitCells(line) {
    if (line.includes('\t')) return line.split('\t').map((cell) => cell.trim());
    if (line.includes('|')) return line.split('|').map((cell) => cell.trim());
    return null;
  }

  function normalizeHeader(value) {
    return fold(value).replace(/[.#°º]/g, '').replace(/\s+/g, ' ').trim();
  }

  function isHorseNameHeader(header) {
    return header.includes('at ismi') || header === 'at adi' || header === 'at' || header.includes('horse name') || header === 'horse' || header === 'runner';
  }

  function isHorseNumberHeader(header) {
    return header === 'n' || header === 'no' || header.includes('at no') || header.includes('at numarasi') || header === 'numara' || header.includes('horse no') || header.includes('horse number') || header.includes('runner no') || header.includes('program no') || header.includes('program numarasi');
  }

  function parseOrigin(origin) {
    const parts = String(origin || '').split(/\s*[-–—]\s*/);
    const sire = (parts[0] || '').trim();
    const damLine = parts.slice(1).join(' - ');
    const damParts = damLine.split(/\s*\/\s*/);
    const dam = (damParts[0] || '').trim();
    const damSire = (damParts.slice(1).join(' / ') || '').trim();
    return { sire, dam, damSire };
  }

  const TACK_CODES = new Set(['K', 'KG', 'DB', 'SK', 'SKG', 'G', 'YP', 'YPK', 'SG', 'SGK']);

  function parseTack(value) {
    return [...new Set(String(value || '').toLocaleUpperCase('tr-TR').match(/[A-ZÇĞİÖŞÜ]+/g) || [])]
      .filter((code) => TACK_CODES.has(code));
  }

  function splitNameAndTack(value) {
    const words = String(value || '').trim().split(/\s+/);
    const tack = [];
    while (words.length && TACK_CODES.has(words.at(-1).toLocaleUpperCase('tr-TR'))) {
      tack.unshift(words.pop().toLocaleUpperCase('tr-TR'));
    }
    return { name: words.join(' ').trim(), tack: [...new Set(tack)] };
  }

  function parseMargin(value) {
    const text = String(value || '').trim().replace(/,/g, '.');
    const fraction = text.match(/^(\d+)?\s*(\d+)\s*\/\s*(\d+)/);
    if (fraction) {
      const whole = Number(fraction[1] || 0);
      const numerator = Number(fraction[2]);
      const denominator = Number(fraction[3]);
      return denominator > 0 ? whole + numerator / denominator : null;
    }
    const number = text.match(/^\s*(\d+(?:\.\d+)?)/);
    return number ? Number(number[1]) : null;
  }

  function raceStatusFromText(value) {
    const text = fold(value);
    if (/\b(?:sonuc(?:lari|lu|landi)?|kosuldu|tamamlandi|bitti|finished|results?)\b/.test(text)) return 'finished';
    if (/\b(?:canli|devam(?: ediyor| eden)?|kosuyor|running|in progress)\b/.test(text)) return 'in-progress';
    return 'scheduled';
  }

  const RACECOURSES = ['Adana', 'Ankara', 'Antalya', 'Bursa', 'Diyarbakır', 'Elazığ', 'İstanbul', 'İzmir', 'Kocaeli', 'Şanlıurfa'];
  const TURKISH_MONTHS = new Map([
    ['ocak', 1], ['subat', 2], ['mart', 3], ['nisan', 4], ['mayis', 5], ['haziran', 6],
    ['temmuz', 7], ['agustos', 8], ['eylul', 9], ['ekim', 10], ['kasim', 11], ['aralik', 12]
  ]);

  function makeIsoDate(year, month, day) {
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function parseDateFromLine(value) {
    const line = fold(value);
    const iso = line.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
    if (iso) return makeIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    const numeric = line.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/);
    if (numeric) {
      const year = Number(numeric[3]) < 100 ? 2000 + Number(numeric[3]) : Number(numeric[3]);
      return makeIsoDate(year, Number(numeric[2]), Number(numeric[1]));
    }
    const monthPattern = [...TURKISH_MONTHS.keys()].join('|');
    const dayFirst = line.match(new RegExp(`\\b(\\d{1,2})\\s+(${monthPattern})\\s+(\\d{4})\\b`));
    if (dayFirst) return makeIsoDate(Number(dayFirst[3]), TURKISH_MONTHS.get(dayFirst[2]), Number(dayFirst[1]));
    const monthFirst = line.match(new RegExp(`\\b(${monthPattern})\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`));
    if (monthFirst) return makeIsoDate(Number(monthFirst[3]), TURKISH_MONTHS.get(monthFirst[1]), Number(monthFirst[2]));
    return null;
  }

  function parseBulletinMetadata(text) {
    const lines = String(text || '').replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, '').split(/\r?\n/);
    const firstRaceIndex = lines.findIndex((line) => /^\s*\d{1,2}\.\s*(?:Koşu|Race)\b/i.test(line));
    const headerLines = lines.slice(0, firstRaceIndex < 0 ? 30 : firstRaceIndex).slice(0, 30);
    let date = null;
    for (const line of headerLines) {
      date = parseDateFromLine(line);
      if (date) break;
    }
    const normalizedCourses = RACECOURSES.map((name) => ({ name, normalized: fold(name) }));
    const isRaceDayHeader = (line) => /hipodrom|yarış programı|racecourse|race program/i.test(line) || Boolean(parseDateFromLine(line));
    const exactCityLine = headerLines.map((line) => line.trim()).find((line) => normalizedCourses.some((course) => fold(line) === course.normalized));
    const city = exactCityLine
      ? normalizedCourses.find((course) => course.normalized === fold(exactCityLine))?.name || ''
      : normalizedCourses.find((course) => headerLines.some((line) => isRaceDayHeader(line) && new RegExp(`(^|[^a-z])${course.normalized}([^a-z]|$)`).test(fold(line))))?.name || '';
    return { date, city };
  }

  function parseRaceConditions(text) {
    const lines = String(text || '').replace(/\u00a0/g, ' ').split(/\r?\n/).map(fold);
    const weatherMatch = lines.map((line) => line.match(/(?:hava durumu|hava)\s*[:：-]\s*(parcali bulutlu|az bulutlu|gunesli|acik|bulutlu|kapali|yagmurlu|saganak|sisli|ruzgarli|karli|kar yagisli)/)).find(Boolean);
    const trackMatch = lines.map((line) => line.match(/(?:pist durumu|pist zemini|hava\s*[/]\s*pist)\s*[:：-]?\s*(normal|islak|sulu|nemli|agir|hizli|yavas|cok agir)/)).find(Boolean);
    const changeMatch = lines.map((line) => line.match(/(?:pist|zemin|yaris)\s+degisikligi\s*[:：-]\s*([^.!?]{2,120})/)).find(Boolean);
    return { weather: weatherMatch?.[1] || '', trackCondition: trackMatch?.[1] || '', surfaceChange: changeMatch?.[1]?.trim() || '' };
  }

  function parseRaces(text, options = {}) {
    const races = [];
    const conditions = parseRaceConditions(text);
    let current = null;
    let headers = null;

    const normalizedText = String(text || '').replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, '').replace(/(?<!\d)(?=\d+\.\s*(?:Koşu|Race)\s+\d{1,2}[.:]\d{2})/gi, '\n');
    for (const raw of normalizedText.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      const raceHeader = line.match(/^(\d+)\.\s*(?:Koşu|Race)\s+(?:(\d{1,2}[.:]\d{2})\s*)?(.*)$/i);
      if (raceHeader) {
        if (current) races.push(current);
        const detail = raceHeader[3] || '';
        const distanceMatch = detail.match(/(\d{3,4})\s*(Kum|Çim|Sentetik)?/i);
        current = {
          no: Number(raceHeader[1]),
          time: raceHeader[2] || '',
          status: raceStatusFromText(detail) !== 'scheduled' ? raceStatusFromText(detail) : options.resultContext ? 'finished' : 'scheduled',
          title: detail.split(',')[0].trim() || 'Koşu',
          raceType: detail.split(',')[0].trim() || '',
          distance: distanceMatch ? Number(distanceMatch[1]) : null,
          surface: distanceMatch?.[2] || 'Belirtilmedi',
          weather: conditions.weather,
          trackCondition: conditions.trackCondition,
          surfaceChange: conditions.surfaceChange,
          horses: []
        };
        headers = null;
        continue;
      }
      if (!current) continue;
      const explicitStatus = raceStatusFromText(line);
      if (explicitStatus !== 'scheduled') {
        current.status = explicitStatus;
        continue;
      }

      const cells = splitCells(raw);
      if (!cells) {
        const plainHorseMatch = line.match(/^(\d{1,2})[.)]?\s+(.+?)\s+(\d{1,2}y\s+[a-z]\s+[a-z])(?:\s+(.*))?$/i);
        if (plainHorseMatch) {
          const horseNumber = Number(plainHorseMatch[1]);
          const parsedHorse = splitNameAndTack(plainHorseMatch[2]);
          const name = parsedHorse.name;
          const trailingText = plainHorseMatch[4] || '';
          const pedigreeMatch = trailingText.match(/^(.+?\s*-\s*.+?\s*\/\s*.+?)\s+(\d{2}(?:[.,]\d)?)(?:\s+(.+))?$/);
          const origin = pedigreeMatch?.[1]?.trim() || '';
          const pedigree = parseOrigin(origin);
          const weight = pedigreeMatch ? parseNumber(pedigreeMatch[2]) : null;
          const jockeyText = pedigreeMatch?.[3]?.trim() || '';
          const compactStats = jockeyText.match(/(?:^|\s)(\d{1,2})(?:DS)?\s+(\d{1,3})\s+([0-9-]{3,6})\s+(\d{1,3})\s+(\d{1,2})\s+(\d{1,2}[.:]\d{2}[.:]\d{2})(?:\s+(-|\d+(?:[.,]\d+)?))?(?:\s+(%?\d+(?:[.,]\d+)?(?:\(\d+\))?(?:\s+%?\d+(?:[.,]\d+)?(?:\(\d+\))?)?))?\s*$/);
          const peopleText = compactStats ? jockeyText.slice(0, compactStats.index).trim() : jockeyText;
          const jockey = peopleText.match(/^([A-ZÇĞİÖŞÜ.]+(?:\s+AP)?)/i)?.[1] || '';
          const agfValues = compactStats ? parseAgfValues(compactStats[8] || '') : [];
          if (isUsableHorseName(name)) {
            current.horses.push({
              no: horseNumber,
              horseNumber,
              name,
              sire: pedigree.sire,
              dam: pedigree.dam,
              damSire: pedigree.damSire,
              origin,
              age: plainHorseMatch[3],
              weight,
              handicapPoints: compactStats ? parseNumber(compactStats[2]) : null,
              programStartNumber: compactStats ? parseNumber(compactStats[1]) : null,
              daysSinceLastRace: compactStats ? parseNumber(compactStats[4]) : null,
              jockey,
              form: compactStats?.[3] || '',
              bestTime: compactStats?.[6] || '',
              tack: parsedHorse.tack,
              agf: agfValues.at(-1) ?? null,
              agfPrevious: agfValues.length > 1 ? agfValues[0] : null,
              agfValues,
              odds: compactStats ? parseNumber(compactStats[7]) : null,
              couplingGroup: '',
              scratched: /koşmaz|scratched/i.test(name),
              rank: 0
            });
          }
        }
        continue;
      }
      const normalizedHeaders = cells.map(normalizeHeader);
      const nameIndex = normalizedHeaders.findIndex(isHorseNameHeader);
      if (nameIndex >= 0) {
        headers = normalizedHeaders;
        continue;
      }
      if (cells.every((cell) => /^[-\s:]+$/.test(cell))) continue;

      let rowName = '';
      let horseNumber = null;
      let assumedRank = null;
      let legacyNo = null;
      if (headers) {
        const indexOf = (fragment) => headers.findIndex((header) => header === fragment || header.includes(fragment));
        const horseCellIndex = headers.findIndex(isHorseNameHeader);
        rowName = cells[horseCellIndex] || '';
        const horseMatch = rowName.match(/\((\d{1,2})\)/) || rowName.match(/^\s*(\d{1,2})\s*[-–.)]\s*/);
        const hashNumberMatch = rowName.match(/^\s*#\s*(\d{1,2})\s+(.+)$/);
        const column = (fragment) => {
          const index = indexOf(fragment);
          return index >= 0 ? cells[index] || '' : '';
        };
        const numberIndex = headers.findIndex(isHorseNumberHeader);
        const compactIndexIsRowOrdinal = current.status === 'finished' && numberIndex >= 0 && headers[numberIndex] === 'n';
        const parenthesesAreResultPlaces = current.status === 'finished' && numberIndex < 0;
        const combinedNumberMatch = horseCellIndex === 0 && /^(?:n|no|at no|at numarasi|horse no|horse number|runner no|program no|program numarasi)\s+at (?:ismi|adi|name)\b/.test(headers[0])
          ? rowName.match(/^\s*(\d{1,2})\s+(.+)$/)
          : null;
        horseNumber = compactIndexIsRowOrdinal || parenthesesAreResultPlaces
          ? null
          : (numberIndex >= 0 ? parseNumber(cells[numberIndex]) : null) ?? (horseMatch ? Number(horseMatch[1]) : null) ?? (combinedNumberMatch ? Number(combinedNumberMatch[1]) : null) ?? (hashNumberMatch ? Number(hashNumberMatch[1]) : null);
        if (numberIndex >= 0 && !compactIndexIsRowOrdinal && (!Number.isSafeInteger(horseNumber) || horseNumber < 1)) continue;
        const explicitRankIndex = headers.findIndex((header) => header.includes('sira') || header.includes('sonuc') || header.includes('result') || header.includes('rank') || header.includes('placing') || header.includes('position'));
        const shortRankIndex = headers.indexOf('s');
        const hasResultTimeColumn = headers.some((header) => ['derece', 'time', 'zaman', 'finish time'].includes(header));
        const rankIndex = explicitRankIndex >= 0 ? explicitRankIndex : hasResultTimeColumn ? shortRankIndex : -1;
        assumedRank = rankIndex >= 0 ? parseNumber(cells[rankIndex]) : current.status === 'finished' && horseMatch ? Number(horseMatch[1]) : null;
        const marginIndex = headers.findIndex((header) => /boy fark|fark|margin|beaten distance/.test(header));
        const margin = marginIndex >= 0 ? String(cells[marginIndex] || '').trim() : '';
        const origin = column('orijin');
        const pedigree = parseOrigin(origin);
        const weightText = column('siklet');
        const agfText = column('agf');
        const agfValues = parseAgfValues(agfText);
        const agf = agfValues.at(-1) ?? null;
        const form = column('form');
        const age = column('yas');
        const jockey = column('jokey');
        const handicapPoints = parseNumber(column('hp'));
        const programStartNumber = parseNumber(column('st'));
        const daysSinceLastRace = parseNumber(column('kgs'));
        const odds = parseNumber(column('gny'));
        const couplingGroup = column('ekuri') || column('ekuri grubu') || column('ekuri no');
        const weight = parseNumber(weightText);
        const tackText = column('takı') || column('taki') || column('aksesuar') || column('equipment');
        const rawName = (combinedNumberMatch ? combinedNumberMatch[2] : hashNumberMatch ? hashNumberMatch[2] : rowName).replace(/\s*\(\d{1,2}\).*$/, '').replace(/^\s*\d{1,2}\s*[-–.)]\s*/, '').trim();
        const parsedHorse = splitNameAndTack(rawName);
        const name = parsedHorse.name;
        if (!isUsableHorseName(name)) continue;
        current.horses.push({
          no: horseNumber,
          horseNumber,
          bulletinRowNumber: numberIndex >= 0 ? parseNumber(cells[numberIndex]) : null,
          parentheticalHorseNumber: horseMatch ? Number(horseMatch[1]) : null,
          name,
          sire: pedigree.sire,
          dam: pedigree.dam,
          damSire: pedigree.damSire,
          origin,
          age,
          weight,
          handicapPoints,
          programStartNumber,
          daysSinceLastRace,
          jockey,
          form,
          agf,
          agfPrevious: agfValues.length > 1 ? agfValues[0] : null,
          agfValues,
          odds,
          couplingGroup: couplingGroup.trim(),
          tack: [...new Set([...parsedHorse.tack, ...parseTack(tackText)])],
          margin,
          marginLengths: parseMargin(margin),
          scratched: /koşmaz|scratched/i.test(rowName),
          rank: Number.isFinite(assumedRank) ? assumedRank : 0
        });
        continue;
      }

      if (cells.length >= 3 && !cells[0] && /^\d{1,2}$/.test(cells[1] || '') && cells[2]) {
        assumedRank = Number(cells[1]);
        rowName = cells[2];
      } else if (/^\d{1,2}$/.test(cells[0] || '') && cells[1]) {
        legacyNo = Number(cells[0]);
        rowName = cells[1];
      } else {
        continue;
      }

      const horseMatch = rowName.match(/\((\d{1,2})\)/);
      horseNumber = current.status === 'finished' ? null : horseMatch ? Number(horseMatch[1]) : legacyNo;
      if (current.status === 'finished' && horseMatch && !Number.isFinite(assumedRank)) assumedRank = Number(horseMatch[1]);
      if (current.status !== 'finished') assumedRank = null;
      const rawName = rowName.replace(/\s*\(\d{1,2}\).*$/, '').trim();
      const parsedHorse = splitNameAndTack(rawName);
      const name = parsedHorse.name;
      if (!name) continue;
      const origin = cells.find((cell, index) => index > 1 && /[-–—].*\//.test(cell)) || '';
      const pedigree = parseOrigin(origin);
      const weight = parseNumber(cells.find((cell) => /^\d{2}(?:[.,]\d)?(?:\s*\+\s*\d+(?:[.,]\d+)?)?/.test(cell)));
      const agfText = cells.find((cell) => /%\s*\d/.test(cell)) || '';
      const agfMatch = agfText.match(/%\s*(\d+(?:[.,]\d+)?)/);
      const age = cells.find((cell) => /^\d+y\s+[a-z]\s+[a-z]$/i.test(cell)) || '';
      const form = cells.find((cell) => /^\d{3,6}$/.test(cell)) || '';
      const jockey = '';
      current.horses.push({
        no: horseNumber,
        horseNumber,
        name,
        sire: pedigree.sire,
        dam: pedigree.dam,
        damSire: pedigree.damSire,
        origin,
        age,
        weight,
        handicapPoints: null,
        programStartNumber: null,
        jockey,
        form,
        tack: parsedHorse.tack,
        agf: agfMatch ? Number(agfMatch[1].replace(',', '.')) : null,
        odds: null,
        scratched: /koşmaz|scratched/i.test(rowName),
        rank: Number.isFinite(assumedRank) ? assumedRank : 0
      });
    }

    if (current) races.push(current);
    for (const race of races) {
      const activeHorses = race.horses.filter((horse) => !horse.scratched);
      const rowNumbersAreSequential = race.horses.every((horse, index) => horse.bulletinRowNumber === index + 1);
      const printedNumbers = activeHorses.map((horse) => horse.parentheticalHorseNumber);
      const printedNumbersAreComplete = printedNumbers.length > 0
        && printedNumbers.every((number) => Number.isSafeInteger(number) && number > 0)
        && new Set(printedNumbers).size === activeHorses.length
        && printedNumbers.every((number) => number <= activeHorses.length);
      if (race.status !== 'finished' && rowNumbersAreSequential && printedNumbersAreComplete) {
        for (const horse of activeHorses) {
          horse.horseNumber = horse.parentheticalHorseNumber;
          horse.no = horse.parentheticalHorseNumber;
        }
      }
    }
    const metadata = parseBulletinMetadata(text);
    for (const race of races) {
      race.date = metadata.date;
      race.city = metadata.city;
    }
    return races.filter((race) => race.horses.length > 0);
  }

  return { parseRaces, parseRaceConditions, parseBulletinMetadata, parseTack, parseMargin };
});
