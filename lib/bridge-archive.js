// Turns the foreign result bulletins served by the AI Studio bridge into the same
// race_history-shaped rows the Neon archive returns, so /api/race-history and the read layer do
// not care where a foreign race came from.
const { COUNTRIES } = require('../parser');
const { bulletinToArchiveRaces } = require('./foreign-bulletins');
const { archiveCountry, archiveScopeOf, normalizeArchiveRows, normalizeKey, resolveCountryFilter } = require('./archive-normalization');
const defaultClient = require('./bridge-client');

const DEFAULT_MAX_BULLETINS = 200;
const MAX_MAX_BULLETINS = 2000;
const CACHE_TTL_MS = 60 * 1000;
const cache = new Map();

function bridgeMaxBulletins(env = process.env) {
  const value = Number.parseInt(env.OPENHANDS_BRIDGE_MAX_BULLETINS, 10);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_MAX_BULLETINS;
  return Math.min(MAX_MAX_BULLETINS, value);
}

function bulletinRecordInput(bulletin) {
  return {
    hipodrom: bulletin.hipodrom || bulletin.venue || '',
    race_date: bulletin.raceDate || bulletin.race_date || '',
    canonical_text: bulletin.canonicalText || bulletin.canonical_text || bulletin.sourceText || bulletin.source_text || '',
    raw_csv: bulletin.rawCsv || bulletin.raw_csv || '',
    source_url: bulletin.sourceUrl || bulletin.source_url || '',
    csv_url: bulletin.csvUrl || bulletin.csv_url || ''
  };
}

// The import script reads the same columns from the stored bulletin table and from the bridge.
function bridgeBulletinColumns(bulletin) {
  return { bulletin_key: bulletin.bulletinKey, ...bulletinRecordInput(bulletin) };
}

// Only foreign rows are ever produced here: a bridge bulletin that somehow resolves to a
// domestic venue is dropped instead of being mixed into the Turkish archive.
function bulletinsToRecords(bulletins) {
  const records = [];
  const errors = {};
  for (const bulletin of Array.isArray(bulletins) ? bulletins : []) {
    let parsed;
    try {
      parsed = bulletinToArchiveRaces(bulletinRecordInput(bulletin));
    } catch {
      errors.parse_failed = (errors.parse_failed || 0) + 1;
      continue;
    }
    if (parsed?.error) {
      errors[parsed.error] = (errors[parsed.error] || 0) + 1;
      continue;
    }
    for (const record of parsed.races || []) {
      if (archiveScopeOf(record) !== 'foreign') {
        errors.domestic_skipped = (errors.domestic_skipped || 0) + 1;
        continue;
      }
      records.push(record);
    }
  }
  return { records: normalizeArchiveRows(records), errors };
}

function bareCity(value) {
  return String(value || '').replace(/\s*\([A-Za-z]{2,4}\)\s*$/, '').trim();
}

function cityMatches(stored, wanted) {
  if (!wanted) return true;
  const target = normalizeKey(wanted);
  if (!target) return true;
  return normalizeKey(stored) === target || normalizeKey(bareCity(stored)) === target;
}

function countryMatches(row, country) {
  if (!country) return true;
  const actual = archiveCountry(row);
  if (country.code && actual.code === country.code) return true;
  const names = new Set((country.names || []).map((name) => String(name).toLocaleLowerCase('tr-TR')));
  return names.has(String(actual.name || '').toLocaleLowerCase('tr-TR'))
    || names.has(String(actual.code || '').toLocaleLowerCase('tr-TR'));
}

function raceKeyOf(row) {
  return `${String(row.raceDate || row.race_date || '').slice(0, 10)}|${String(row.city || '')}|${Number(row.raceNo ?? row.race_no)}`;
}

function sortRows(rows) {
  return rows.sort((a, b) => String(b.raceDate || b.race_date || '').localeCompare(String(a.raceDate || a.race_date || ''))
    || String(a.city || '').localeCompare(String(b.city || ''), 'tr')
    || Number(a.raceNo ?? a.race_no ?? 0) - Number(b.raceNo ?? b.race_no ?? 0));
}

function matchesFilters(row, { date, city, country, scope }) {
  if (scope === 'domestic') return false;
  const raceDate = String(row.raceDate || row.race_date || '').slice(0, 10);
  if (date && raceDate !== date) return false;
  if (!cityMatches(row.city, city)) return false;
  if (!countryMatches(row, country)) return false;
  return true;
}

function countryDisplayName(actual) {
  const resolved = resolveCountryFilter(actual.code || actual.name);
  const code = resolved?.code || actual.code || '';
  return {
    code,
    name: COUNTRIES.find((country) => country.code === code)?.name || actual.name || code || ''
  };
}

function summarizeBridgeRows(rows) {
  const countries = new Map();
  const venues = new Map();
  let firstDate = null;
  let lastDate = null;
  for (const row of Array.isArray(rows) ? rows : []) {
    const raceDate = String(row.raceDate || row.race_date || '').slice(0, 10);
    if (raceDate) {
      if (!firstDate || raceDate < firstDate) firstDate = raceDate;
      if (!lastDate || raceDate > lastDate) lastDate = raceDate;
    }
    const actual = countryDisplayName(archiveCountry(row));
    const groupKey = actual.code || actual.name.toLocaleLowerCase('tr-TR');
    const country = countries.get(groupKey) || { code: actual.code, name: actual.name, races: 0 };
    country.races += 1;
    countries.set(groupKey, country);
    const city = String(row.city || '');
    if (city) venues.set(city, (venues.get(city) || 0) + 1);
  }
  return {
    total: Array.isArray(rows) ? rows.length : 0,
    firstDate,
    lastDate,
    countries: [...countries.values()].sort((a, b) => b.races - a.races),
    venues: [...venues.entries()].map(([city, races]) => ({ city, races })).sort((a, b) => b.races - a.races)
  };
}

async function loadBridgeRaces({
  date = '',
  city = '',
  country = null,
  scope = 'all',
  maxBulletins = bridgeMaxBulletins(),
  client = defaultClient,
  useCache = true
} = {}) {
  if (scope === 'domestic') {
    return { rows: [], bulletinsRead: 0, total: 0, truncated: false, errors: {} };
  }
  const cap = Math.max(1, Math.min(MAX_MAX_BULLETINS, Number(maxBulletins) || DEFAULT_MAX_BULLETINS));
  const cacheKey = JSON.stringify({ date, city, code: country?.code || '', maxBulletins: cap });
  if (useCache) {
    const cached = cache.get(cacheKey);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return { ...cached.value, cached: true };
  }

  const pageSize = Math.min(100, cap);
  const bulletins = [];
  let total = null;
  for (let offset = 0; bulletins.length < cap; offset += pageSize) {
    const page = await client.listBulletins({
      isDomestic: false,
      from: date || undefined,
      to: date || undefined,
      limit: pageSize,
      offset
    });
    const list = Array.isArray(page?.bulletins) ? page.bulletins : [];
    if (total === null) total = Number(page?.total || 0) || list.length;
    bulletins.push(...list);
    if (list.length < pageSize) break;
  }

  const read = bulletins.slice(0, cap);
  // A list endpoint often returns the bulletin summary only; fetch the printed text by key
  // before giving up on it.
  const detailed = [];
  for (const bulletin of read) {
    if (!bulletin.canonicalText && !bulletin.canonical_text && bulletin.bulletinKey && typeof client.getBulletin === 'function') {
      try {
        detailed.push((await client.getBulletin(bulletin.bulletinKey)) || bulletin);
      } catch {
        detailed.push(bulletin);
      }
    } else {
      detailed.push(bulletin);
    }
  }
  const { records, errors } = bulletinsToRecords(detailed);
  const rows = sortRows(records.filter((row) => matchesFilters(row, { date, city, country, scope })));
  const value = {
    rows,
    bulletinsRead: read.length,
    total: total === null ? read.length : total,
    truncated: total !== null && total > read.length,
    errors
  };
  if (useCache) cache.set(cacheKey, { at: Date.now(), value });
  return value;
}

function clearBridgeCache() {
  cache.clear();
}

module.exports = {
  DEFAULT_MAX_BULLETINS,
  MAX_MAX_BULLETINS,
  bridgeMaxBulletins,
  bulletinRecordInput,
  bridgeBulletinColumns,
  bulletinsToRecords,
  cityMatches,
  countryMatches,
  raceKeyOf,
  sortRows,
  matchesFilters,
  summarizeBridgeRows,
  loadBridgeRaces,
  clearBridgeCache
};
