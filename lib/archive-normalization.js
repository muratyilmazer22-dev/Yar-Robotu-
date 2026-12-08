const { COUNTRIES } = require('../parser');

const TURKISH_COURSE_NAMES = [
  'Adana', 'Ankara', 'Antalya', 'Bursa', 'Diyarbakır', 'Elazığ', 'İstanbul', 'İzmir', 'Kocaeli', 'Şanlıurfa'
];

const TURKISH_COURSES = new Set([
  'adana', 'ankara', 'antalya', 'bursa', 'diyarbakir', 'elazig', 'istanbul', 'izmir', 'kocaeli', 'sanliurfa'
]);

function normalizeKey(value) {
  return String(value || '')
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, '');
}

function normalizeSurface(value) {
  const raw = String(value || '').trim();
  if (!raw) return raw;
  const key = normalizeKey(raw);
  if (key === 'kum') return 'Kum';
  if (key === 'sentetik') return 'Sentetik';
  if (key === 'cim') return 'Çim';
  if (key === 'toprak') return 'Toprak';
  return raw;
}

const COUNTRY_ALIASES = {
  TR: new Set(['tr', 'turkiye', 'türkiye', 'turkey', 'turkıye'])
};

function canonicalCountry(rawCountry, countryCode) {
  const raw = String(rawCountry || '').trim();
  const code = String(countryCode || '').toUpperCase();
  if (!raw || raw === '?') return code === 'TR' ? 'Türkiye' : '';
  if (COUNTRY_ALIASES[code]?.has(normalizeKey(raw))) return code === 'TR' ? 'Türkiye' : raw;
  return raw;
}

function normalizeArchiveRow(row) {
  if (!row || typeof row !== 'object') return row;
  const program = row.program && typeof row.program === 'object' ? row.program : null;
  if (!program) return row;
  const city = String(row.city || '').trim();
  const cityKey = normalizeKey(city);
  const isTurkish = TURKISH_COURSES.has(cityKey);
  const rawCode = String(program.countryCode || '').trim();
  const rawCountry = String(program.country || '').trim();
  const countryCode = rawCode && rawCode !== '?'
    ? rawCode.toLocaleUpperCase('tr-TR')
    : isTurkish ? 'TR' : rawCode === '?' ? '?' : '';
  // 17 archive rows stored the country as its own code ("tr") while the rest stored
  // "Türkiye". A country that is just its code is not a separate country.
  const country = canonicalCountry(rawCountry, countryCode);
  return {
    ...row,
    city,
    program: {
      ...program,
      countryCode,
      country,
      surface: normalizeSurface(program.surface)
    }
  };
}

function normalizeArchiveRows(rows) {
  return (Array.isArray(rows) ? rows : []).map(normalizeArchiveRow);
}

// A race is domestic when it carries the Turkish country or, without any country data, when its
// venue is one of the ten TJK racecourses. Everything else is a foreign archive row.
function archiveCountry(row) {
  const program = row?.program && typeof row.program === 'object' ? row.program : {};
  const code = String(row?.countryCode || program.countryCode || '').trim().toUpperCase();
  const name = String(row?.country || program.country || '').trim();
  const turkish = code === 'TR' || COUNTRY_ALIASES.TR.has(normalizeKey(name));
  if (turkish) return { code: 'TR', name: 'Türkiye' };
  return { code, name };
}

function archiveScopeOf(row) {
  const country = archiveCountry(row);
  if (country.code === 'TR') return 'domestic';
  if (country.code || country.name) return 'foreign';
  const city = String(row?.city || '').trim();
  if (!city) return 'domestic';
  return TURKISH_COURSES.has(normalizeKey(city)) ? 'domestic' : 'foreign';
}

// `?country=` accepts a code (TR, GB), a country name (Türkiye, Birleşik Krallık) or an alias
// (Turkey, UK). Names come from the same catalogue the bulletin parser uses.
function resolveCountryFilter(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const key = normalizeKey(raw);
  const match = COUNTRIES.find((entry) => entry.code.toLowerCase() === key
    || normalizeKey(entry.name) === key
    || entry.aliases.some((alias) => normalizeKey(alias) === key));
  const code = match?.code || (/^[A-Za-z]{2}$/.test(raw) ? raw.toUpperCase() : '');
  const names = new Set();
  const add = (entry) => {
    if (!entry) return;
    names.add(entry.name.toLocaleLowerCase('tr-TR'));
    entry.aliases.forEach((alias) => names.add(String(alias).toLocaleLowerCase('tr-TR')));
  };
  add(match);
  if (!match) names.add(raw.toLocaleLowerCase('tr-TR'));
  if (code === 'TR') {
    names.add('türkiye');
    names.add('turkiye');
    names.add('turkey');
    names.add('tr');
  }
  return { code, names: [...names] };
}

module.exports = {
  TURKISH_COURSES,
  TURKISH_COURSE_NAMES,
  archiveCountry,
  archiveScopeOf,
  normalizeKey,
  normalizeSurface,
  normalizeArchiveRow,
  normalizeArchiveRows,
  resolveCountryFilter
};
