const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const {
  normalizeArchiveRows,
  archiveScopeOf,
  archiveCountry,
  resolveCountryFilter
} = require("./archive-normalization");
const { COUNTRIES } = require("../parser");

const DEFAULT_FILE = path.join("data", "archive-domestic.json.gz");
const PAGE_LIMIT = 500;

let cache = null;

function candidatePaths(explicitPath) {
  return [
    explicitPath,
    process.env.ARCHIVE_FILE_PATH,
    path.join(process.cwd(), DEFAULT_FILE),
    path.join(__dirname, "..", DEFAULT_FILE)
  ].filter((value) => typeof value === "string" && value.trim());
}

function resolveArchiveFilePath(explicitPath) {
  for (const candidate of candidatePaths(explicitPath)) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch { /* try the next candidate */ }
  }
  return null;
}

function decodeArchiveFile(buffer) {
  const gzipped = buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;
  const text = gzipped ? zlib.gunzipSync(buffer) : buffer;
  const parsed = JSON.parse(text);
  const rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.rows) ? parsed.rows : [];
  const meta = Array.isArray(parsed) ? {} : parsed?.meta && typeof parsed.meta === "object" ? parsed.meta : {};
  return {
    rows: normalizeArchiveRows(rows).filter((row) => archiveScopeOf(row) === "domestic"),
    meta
  };
}

function loadArchiveData({ filePath } = {}) {
  const resolved = resolveArchiveFilePath(filePath);
  if (!resolved) return null;
  const stat = fs.statSync(resolved);
  const key = `${resolved}:${stat.mtimeMs}:${stat.size}`;
  if (cache && cache.key === key) return cache.data;
  const data = decodeArchiveFile(fs.readFileSync(resolved));
  cache = { key, data };
  return data;
}

function loadArchiveRows(options = {}) {
  return loadArchiveData(options)?.rows || null;
}

function resetArchiveFileCache() {
  cache = null;
}

function raceDate(row) {
  return String(row?.race_date || row?.raceDate || "").slice(0, 10);
}

function raceNumber(row) {
  return Number(row?.race_no ?? row?.raceNo ?? 0);
}

function cityMatches(city, wanted) {
  const left = String(city || "").trim().toLocaleLowerCase("tr-TR");
  const right = String(wanted || "").trim().toLocaleLowerCase("tr-TR");
  if (!right) return true;
  return left === right || left.startsWith(`${right} (`);
}

function countryMatches(row, filter) {
  if (!filter) return true;
  const resolved = typeof filter === "string" ? resolveCountryFilter(filter) : filter;
  if (!resolved) return true;
  const country = archiveCountry(row);
  if (resolved.code && country.code && country.code.toUpperCase() === resolved.code.toUpperCase()) return true;
  const name = String(country.name || "").toLocaleLowerCase("tr-TR");
  return Boolean(name) && (resolved.names || []).includes(name);
}

function sortArchiveRows(rows) {
  return rows.slice().sort((left, right) => raceDate(right).localeCompare(raceDate(left))
    || String(left.city || "").localeCompare(String(right.city || ""), "tr")
    || raceNumber(left) - raceNumber(right));
}

function filterArchiveRows(rows, parsed = {}) {
  let result = Array.isArray(rows) ? rows : [];
  if (parsed.date) result = result.filter((row) => raceDate(row) === parsed.date);
  if (parsed.from) result = result.filter((row) => raceDate(row) >= parsed.from);
  if (parsed.to) result = result.filter((row) => raceDate(row) <= parsed.to);
  if (parsed.city) result = result.filter((row) => cityMatches(row.city, parsed.city));
  if (parsed.scope === "domestic") result = result.filter((row) => archiveScopeOf(row) === "domestic");
  if (parsed.scope === "foreign") result = result.filter((row) => archiveScopeOf(row) === "foreign");
  if (parsed.country) result = result.filter((row) => countryMatches(row, parsed.country));
  return sortArchiveRows(result);
}

function summarizeArchiveRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const dates = list.map(raceDate).filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value)).sort();
  const countries = new Map();
  const venues = new Map();
  let domesticCount = 0;
  for (const row of list) {
    const country = archiveCountry(row);
    if (archiveScopeOf(row) === "domestic") domesticCount += 1;
    const code = country.code || "";
    const name = COUNTRIES.find((entry) => entry.code === code)?.name || country.name || code;
    const key = code || name.toLocaleLowerCase("tr-TR");
    if (key) {
      const current = countries.get(key) || { code, name, races: 0 };
      current.races += 1;
      countries.set(key, current);
    }
    const city = String(row.city || "").trim();
    if (city) venues.set(city, (venues.get(city) || 0) + 1);
  }
  return {
    total: list.length,
    firstDate: dates[0] || null,
    lastDate: dates[dates.length - 1] || null,
    domesticCount,
    foreignCount: list.length - domesticCount,
    countries: [...countries.values()].sort((left, right) => right.races - left.races),
    venues: [...venues.entries()].map(([city, races]) => ({ city, races })).sort((left, right) => right.races - left.races).slice(0, 60)
  };
}

function loadBacktestRows({ from, to, scope, limit, filePath } = {}) {
  const data = loadArchiveData({ filePath });
  // A partial snapshot (numbering-suspected rows) must not feed the backtest: it would score a
  // finish-order archive as if it were a program-number archive. Only a complete export qualifies.
  if (!data || data.meta?.complete !== true) return null;
  const filtered = filterArchiveRows(data.rows, { from, to, scope });
  const bounded = Number.isFinite(limit) && limit > 0 ? filtered.slice(0, limit) : filtered;
  return bounded.slice().reverse();
}

module.exports = {
  DEFAULT_FILE,
  PAGE_LIMIT,
  resolveArchiveFilePath,
  loadArchiveData,
  loadArchiveRows,
  filterArchiveRows,
  summarizeArchiveRows,
  loadBacktestRows,
  resetArchiveFileCache
};
