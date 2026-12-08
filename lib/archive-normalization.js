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

module.exports = { TURKISH_COURSES, normalizeKey, normalizeSurface, normalizeArchiveRow, normalizeArchiveRows };
