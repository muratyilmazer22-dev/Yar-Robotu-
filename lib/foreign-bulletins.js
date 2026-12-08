// Foreign meetings arrive as TJK "SONUÇLU BÜLTEN" text: one printed result bulletin per
// meeting, where the leading number is the program number and the parenthetical after the
// origin is the finish position. The shared parser reads this shape as a domestic program
// bulletin (parenthetical = gate, leading number = row order), so the foreign import needs
// its own reader instead of a parser mode that would silently swap the two numbers.
const { COUNTRIES, parseTack, parseRaceDistanceSurface } = require('../parser');

// TJK prints the venue suffix without Turkish diacritics ("BIRLESIK KRALLIK") while the
// catalogue stores them ("Birleşik Krallık"), so both sides are compared ASCII-folded.
const foldKey = (value) => String(value || '')
  .toLocaleLowerCase('tr-TR')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/ı/g, 'i')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const COUNTRY_BY_SUFFIX = new Map();
for (const country of COUNTRIES) {
  COUNTRY_BY_SUFFIX.set(foldKey(country.name), country);
  for (const alias of country.aliases) COUNTRY_BY_SUFFIX.set(foldKey(alias), country);
}
const EXTRA_VENUE_COUNTRIES = {
  dubai: { code: 'AE', name: 'Birleşik Arap Emirlikleri' },
  sharjah: { code: 'AE', name: 'Birleşik Arap Emirlikleri' },
  'jebel ali': { code: 'AE', name: 'Birleşik Arap Emirlikleri' },
  selangor: { code: 'MY', name: 'Malezya' },
  perak: { code: 'MY', name: 'Malezya' },
  penang: { code: 'MY', name: 'Malezya' },
  scottsville: { code: 'ZA', name: 'Güney Afrika' },
  kenilworth: { code: 'ZA', name: 'Güney Afrika' },
  greyville: { code: 'ZA', name: 'Güney Afrika' },
  turffontein: { code: 'ZA', name: 'Güney Afrika' },
  mauritius: { code: 'MU', name: 'Mauritius' },
  'santiago': { code: 'CL', name: 'Şili' }
};
for (const [key, country] of Object.entries(EXTRA_VENUE_COUNTRIES)) {
  if (!COUNTRY_BY_SUFFIX.has(key)) COUNTRY_BY_SUFFIX.set(key, country);
}

const VENUE_HEADER = /^\s*(?<venue>.+?)\s+SONU[ÇC]LU\s+B[ÜU]LTEN\s*[-–]\s*(?<date>\d{1,2})[./](\d{1,2})[./](\d{4})\s*$/i;
const RACE_HEADER = /^\s*(?<no>\d{1,2})\.\s*Ko[şs]u\b\s*(?<rest>.*)$/i;
const HORSE_ROW = /^\s*(?<no>\d{1,2})\.\s+(?<body>.+)$/;
const TRAILING_FINISH = /\((?<finish>\d{1,2}|Ko[şs]maz)\)\s*$/i;
const TRAILING_ORIGIN = /\s*\((?<origin>[A-Z]{2,4})\)$/;

function numberFrom(value) {
  const match = String(value || '').replace(/\s/g, '').replace(/\./g, '').replace(',', '.').match(/-?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : null;
}

function splitVenueCountry(hipodrom) {
  const text = String(hipodrom || '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const words = text.split(' ');
  for (let size = Math.min(4, words.length - 1); size >= 1; size -= 1) {
    const country = COUNTRY_BY_SUFFIX.get(foldKey(words.slice(-size).join(' ')));
    if (country) {
      return {
        city: words.slice(0, -size).join(' ').trim(),
        countryCode: country.code,
        country: country.name
      };
    }
  }
  return null;
}

function parseHorseRow(body) {
  const cells = body.split('|').map((cell) => cell.trim()).filter((cell) => cell !== '');
  let head = String(cells.shift() || '').replace(/^\d{1,2}\.\s*/, '').trim();
  if (!head) return null;

  // The finish position is the last parenthetical of the name cell; anything printed after it
  // is the equipment code ("... (1) DB", "... (6) KG"), which some meetings also paste inside
  // the same cell. The tack is peeled off before the name is read.
  const finishMatches = [...head.matchAll(/\((\d{1,2}|Ko[şs]maz)\)/gi)];
  const lastFinish = finishMatches.at(-1);
  let tack = [];
  let finish = null;
  if (lastFinish) {
    const tail = head.slice(lastFinish.index + lastFinish[0].length).trim();
    if (tail) tack = parseTack(tail);
    head = head.slice(0, lastFinish.index).trim();
    finish = /^ko[şs]maz$/i.test(lastFinish[1]) ? null : Number(lastFinish[1]);
  }

  const originMatch = head.match(TRAILING_ORIGIN);
  const originCode = originMatch ? originMatch.groups.origin : '';
  const name = (originMatch ? head.slice(0, originMatch.index) : head).replace(/\s+/g, ' ').trim();
  if (!name) return null;

  const row = {
    name,
    originCode,
    finishPosition: finish,
    scratched: finish === null,
    weight: null,
    jockey: '',
    trainer: '',
    sire: '',
    dam: '',
    odds: null,
    agf: null,
    agfRank: null,
    tack
  };

  let originCell = '';
  for (const cell of cells) {
    const weight = cell.match(/^(?<weight>[\d.,]+)\s*kg$/i);
    if (weight) { row.weight = numberFrom(weight.groups.weight); continue; }
    const odds = cell.match(/^Gny\s*:?\s*(?<odds>[\d.,]+)/i);
    if (odds) { row.odds = numberFrom(odds.groups.odds); continue; }
    const agf = cell.match(/^AGF\s*:?\s*%(?<value>[\d.]+)(?:\s*\((?<rank>\d+)\))?/i);
    if (agf) {
      const value = Number(agf.groups.value);
      // A printed "%0" is the placeholder TJK writes when a meeting has no second AGF column.
      if (value > 0) {
        row.agf = value;
        row.agfRank = agf.groups.rank ? Number(agf.groups.rank) : null;
      }
      continue;
    }
    if (!originCell && /\s[-–]\s/.test(cell) && !/\d/.test(cell)) { originCell = cell; continue; }
    const codes = parseTack(cell);
    if (codes.length) { row.tack = [...row.tack, ...codes]; continue; }
    if (!row.jockey) { row.jockey = cell; continue; }
  }

  if (originCell) {
    const [sire, ...dam] = originCell.split(/\s[-–]\s/);
    row.sire = sire.trim();
    row.dam = dam.join(' - ').trim();
  }
  return row;
}

function parseRaceHeading(rest) {
  const text = String(rest || '').trim();
  const timeMatch = text.match(/^(?<time>\d{1,2}[.:]\d{2})\s*(?<detail>.*)$/);
  const postTime = timeMatch ? timeMatch.groups.time.replace('.', ':') : '';
  const detail = (timeMatch ? timeMatch.groups.detail : text).trim();
  return { postTime, detail };
}

// Prints the domestic scoring pipeline a race_history-shaped record: `program` holds the
// runners in program-number order, `results` the finish order, and the venue city carries the
// country code so two tracks with the same name can never share a primary key.
function parseForeignBulletin(text, meta = {}) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  let venue = meta.hipodrom ? splitVenueCountry(meta.hipodrom) : null;
  let raceDate = String(meta.raceDate || '').slice(0, 10) || '';
  const races = [];
  let current = null;
  let lastRaceNo = 0;

  const finishRace = () => {
    if (!current) return;
    const runners = [...current.runners].sort((a, b) => a.horseNumber - b.horseNumber);
    if (runners.length >= 2) {
      const results = current.runners
        .filter((runner) => Number.isSafeInteger(runner.finishPosition))
        .sort((a, b) => a.finishPosition - b.finishPosition)
        .map((runner) => ({ horseNumber: runner.horseNumber, name: runner.name, finishPosition: runner.finishPosition }));
      races.push({
        raceNo: current.raceNo,
        postTime: current.postTime,
        title: current.title,
        distance: current.distance,
        surface: current.surface,
        runners,
        results
      });
      lastRaceNo = current.raceNo;
    }
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (!venue) {
      const header = line.match(VENUE_HEADER);
      if (header) {
        venue = splitVenueCountry(header.groups.venue);
        if (!raceDate) raceDate = `${header.groups[3]}-${header.groups[2].padStart(2, '0')}-${header.groups[1].padStart(2, '0')}`;
        continue;
      }
    }

    const raceHeader = line.match(RACE_HEADER);
    if (raceHeader) {
      finishRace();
      const { postTime, detail } = parseRaceHeading(raceHeader.groups.rest);
      const { distance, surface } = parseRaceDistanceSurface(detail);
      current = {
        raceNo: Number(raceHeader.groups.no),
        postTime,
        title: detail,
        distance,
        surface,
        runners: []
      };
      continue;
    }

    if (/^(GANYAN|İKİLİ|SIRALI|ÇİFTE|ÜÇLÜ|DÖRTLÜ)/i.test(line)) continue;

    const horse = line.match(HORSE_ROW);
    if (!horse) continue;
    const parsed = parseHorseRow(horse.groups.body);
    if (!parsed) continue;

    // Some meetings print no "N. Koşu" heading at all: the block simply restarts with the
    // winner of the next race. A finish position of 1 after a complete race therefore opens
    // the next race; an adjacent pair of 1s stays a dead heat inside the same race.
    if (current && parsed.finishPosition === 1
      && current.runners.some((runner) => runner.finishPosition === 1)
      && current.lastFinish !== 1
      && current.runners.length >= 3) {
      finishRace();
      current = { raceNo: (lastRaceNo || 0) + 1, postTime: '', title: '', distance: null, surface: null, runners: [] };
    }
    if (!current) current = { raceNo: (lastRaceNo || 0) + 1, postTime: '', title: '', distance: null, surface: null, runners: [] };
    current.runners.push({ ...parsed, horseNumber: Number(horse.groups.no), no: Number(horse.groups.no) });
    current.lastFinish = parsed.finishPosition;
    lastRaceNo = current.raceNo;
  }
  finishRace();

  if (!venue) return { error: 'venue_unresolved', races: [] };
  return { venue, raceDate, races };
}

// The printed bulletin sometimes omits the race conditions, while the TJK CSV header line of
// the same meeting always carries them. Both are ordered by race number.
function parseCsvRaceMeta(csvText) {
  const meta = new Map();
  for (const line of String(csvText || '').replace(/\r/g, '').split('\n')) {
    const trimmed = line.trim();
    const header = trimmed.match(/^(?<no>\d{1,2})\.\s*Kosu\b\s*:?\s*(?<rest>.+)$/i);
    if (!header) continue;
    const cells = header.groups.rest.split(';').map((cell) => cell.trim());
    let title = cells.shift() || '';
    let postTime = '';
    const timeOnly = title.match(/^(?<time>\d{1,2}[.:]\d{2})$/);
    if (timeOnly) {
      postTime = timeOnly.groups.time.replace('.', ':');
      title = cells.shift() || '';
    }
    const distanceCell = cells.find((cell) => /^\d{3,4}\s*m$/i.test(cell));
    const surfaceCell = cells.find((cell) => /^(kum|çim|cim|sentetik|kum \(sentetik\))$/i.test(cell));
    const { distance, surface } = parseRaceDistanceSurface(`${distanceCell || ''} ${surfaceCell || ''}`);
    meta.set(Number(header.groups.no), {
      title,
      postTime,
      distance,
      surface: surface || (surfaceCell ? surfaceCell : null)
    });
  }
  return meta;
}

function bulletinToArchiveRaces(row) {
  const parsed = parseForeignBulletin(row?.canonical_text || row?.source_text || '', {
    hipodrom: row?.hipodrom,
    raceDate: row?.race_date
  });
  if (parsed.error) return { error: parsed.error, races: [] };
  const { venue, raceDate } = parsed;
  if (!venue || !/^\d{4}-\d{2}-\d{2}$/.test(raceDate)) return { error: 'metadata_missing', races: [] };

  const city = `${venue.city} (${venue.countryCode})`;
  const sourceUrls = {};
  if (row?.source_url) sourceUrls.tjk = row.source_url;
  if (row?.csv_url) sourceUrls.csv = row.csv_url;

  const csvMeta = parseCsvRaceMeta(row?.raw_csv);
  const races = parsed.races.map((race) => {
    const meta = csvMeta.get(race.raceNo) || {};
    const title = race.title || meta.title || '';
    const distance = race.distance ?? meta.distance ?? null;
    const surface = race.surface || meta.surface || '';
    const postTime = race.postTime || meta.postTime || '';
    return ({
    city,
    raceDate,
    raceNo: race.raceNo,
    program: {
      title,
      raceType: title,
      distance,
      surface,
      country: venue.country,
      countryCode: venue.countryCode,
      postTime,
      runners: race.runners.map((runner) => ({
        no: runner.horseNumber,
        horseNumber: runner.horseNumber,
        name: runner.name,
        origin: [runner.sire, runner.dam].filter(Boolean).join(' - '),
        sire: runner.sire,
        dam: runner.dam,
        damSire: '',
        originCountry: runner.originCode,
        age: '',
        weight: runner.weight,
        handicapPoints: null,
        programStartNumber: null,
        daysSinceLastRace: null,
        jockey: runner.jockey,
        trainer: runner.trainer,
        form: '',
        agf: runner.agf,
        agfRank: runner.agfRank,
        odds: runner.odds,
        couplingGroup: '',
        tack: runner.tack,
        margin: '',
        marginLengths: null,
        scratched: runner.scratched
      }))
    },
    results: { runners: race.results },
    sourceUrls
    });
  });

  return { venue, raceDate, city, races };
}

module.exports = {
  splitVenueCountry,
  parseForeignBulletin,
  parseHorseRow,
  parseCsvRaceMeta,
  bulletinToArchiveRaces
};
