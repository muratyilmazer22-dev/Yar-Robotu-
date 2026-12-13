const { Pool } = require("pg");
const { drizzle } = require("drizzle-orm/node-postgres");
const { getDatabaseUrl, secureDatabaseConnectionString } = require("../db/connection-string");
const { and, asc, desc, eq, sql } = require("drizzle-orm");
const { publiclyVerifiedSourceUrls } = require("../archive-quality");
const archiveNumbering = require("../archive-numbering");
const { normalizeArchiveRows, resolveCountryFilter, TURKISH_COURSE_NAMES } = require("../archive-normalization");
const { COUNTRIES } = require("../../parser");
const { raceHistory } = require("../db/schema");
const { todayInTurkey } = require("../race-dates");
const { bridgeEnabled } = require("../bridge-client");
const { summarizeBridgeRows, bridgeMaxBulletins } = require("../bridge-archive");
const { loadArchiveData, filterArchiveRows, summarizeArchiveRows, PAGE_LIMIT } = require("../archive-file");

const ARCHIVE_SCOPES = new Set(["all", "domestic", "foreign"]);
const SCOPE_ALIASES = new Map([
  ["hepsi", "all"], ["tumu", "all"], ["tümü", "all"],
  ["yerli", "domestic"], ["tr", "domestic"], ["turkiye", "domestic"], ["türkiye", "domestic"],
  ["yabanci", "foreign"], ["yabancı", "foreign"]
]);
const ARCHIVE_SOURCES = new Set(["auto", "neon", "bridge"]);

// Neon answers 53000 ("insufficient resources") when a project is over its plan allowance. Report
// that separately from a plain outage so the operator knows to raise the plan or wait for the
// quota to reset instead of looking for a code bug.
function classifyDatabaseError(error) {
  const code = String(error?.code || "");
  const message = String(error?.message || "");
  if (["53000", "53100", "53200", "53300"].includes(code)) return "neon_quota_exceeded";
  if (/quota|exceeded|insufficient resource|too many connections/i.test(message)) return "neon_quota_exceeded";
  return "neon_unavailable";
}

function isIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function resolveScope(value) {
  if (value === undefined || value === null || value === "") return "all";
  if (typeof value !== "string") return null;
  const lower = value.trim().toLocaleLowerCase("tr-TR");
  if (ARCHIVE_SCOPES.has(lower)) return lower;
  return SCOPE_ALIASES.get(lower) || null;
}

function parseArchiveQuery(query = {}, today = todayInTurkey()) {
  const date = query.date;
  if (date !== undefined && (!isIsoDate(date) || date > today)) {
    return { status: 400, error: "Choose a valid archived race date that is not in the future." };
  }
  const city = query.city;
  if (city !== undefined && (typeof city !== "string" || !city.trim() || city.length > 80)) {
    return { status: 400, error: "Filter by a racecourse name of at most 80 characters." };
  }
  const scope = resolveScope(query.scope);
  if (scope === null) {
    return { status: 400, error: "scope must be one of all, domestic or foreign." };
  }
  const countryValue = query.country;
  if (countryValue !== undefined && (typeof countryValue !== "string" || !countryValue.trim() || countryValue.length > 80)) {
    return { status: 400, error: "Filter by a country code or name of at most 80 characters." };
  }
  const summaryValue = query.summary;
  if (summaryValue !== undefined && !["1", "true", "0", "false"].includes(String(summaryValue))) {
    return { status: 400, error: "summary must be 1 or 0." };
  }
  const sourceValue = query.source;
  const source = sourceValue === undefined || sourceValue === "" ? "auto" : String(sourceValue).trim().toLowerCase();
  if (!ARCHIVE_SOURCES.has(source)) {
    return { status: 400, error: "source must be one of auto, neon or bridge." };
  }
  const compactValue = query.compact;
  if (compactValue !== undefined && !["1", "true", "0", "false"].includes(String(compactValue))) {
    return { status: 400, error: "compact must be 1 or 0." };
  }
  return {
    status: 200,
    summary: ["1", "true"].includes(String(summaryValue)),
    compact: ["1", "true"].includes(String(compactValue)),
    date: date || "",
    city: city ? city.trim() : "",
    scope,
    source,
    country: resolveCountryFilter(countryValue),
    limit: Math.min(5000, Math.max(1, Number.parseInt(query.limit, 10) || 5000)),
    offset: Math.max(0, Number.parseInt(query.offset, 10) || 0),
    maxBulletins: Math.min(2000, Math.max(1, Number.parseInt(query.maxBulletins, 10) || bridgeMaxBulletins()))
  };
}

const archiveCountryName = sql`lower(coalesce(${raceHistory.program}->>'country', ''))`;
const archiveCountryCode = sql`upper(coalesce(${raceHistory.program}->>'countryCode', ''))`;

// A bare array parameter inside drizzle's sql template spreads into one placeholder per item, so
// `= any((...))` would render an invalid row cast. Build an explicit IN list instead.
function sqlList(values) {
  return sql.join(values.map((value) => sql`${value}`), sql`, `);
}

// TJK rows carry countryCode TR; older rows only carry "Türkiye" or, for the ten domestic
// racecourses, no country at all. Foreign rows name their own country or track, so anything that
// is not provably domestic counts as foreign.
const domesticCondition = sql`(${archiveCountryCode} = 'TR' or ${archiveCountryName} in ('türkiye', 'turkiye', 'turkey', 'tr') or (${archiveCountryName} = '' and ${raceHistory.city} in (${sqlList(TURKISH_COURSE_NAMES)})))`;

function buildArchiveConditions(parsed) {
  const conditions = [];
  if (parsed.date) conditions.push(eq(raceHistory.raceDate, parsed.date));
  if (parsed.city) {
    // A foreign venue is stored as "<Venue> (<CC>)", so a lookup by the bare name still finds it.
    const bare = parsed.city.replace(/[%_\\]/g, " ").trim();
    conditions.push(sql`(lower(${raceHistory.city}) = lower(${parsed.city}) or lower(${raceHistory.city}) like lower(${bare}) || ' (%')`);
  }
  if (parsed.scope === "domestic") conditions.push(domesticCondition);
  if (parsed.scope === "foreign") conditions.push(sql`not ${domesticCondition}`);
  if (parsed.country) {
    const names = parsed.country.names;
    const code = parsed.country.code;
    conditions.push(code
      ? sql`(${archiveCountryCode} = ${code} or ${archiveCountryName} in (${sqlList(names)}))`
      : sql`${archiveCountryName} in (${sqlList(names)})`);
  }
  return conditions;
}

function numberOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function splitNeonCounts(summary, scope) {
  const total = numberOr(summary?.total, 0);
  if (summary?.domesticCount !== undefined && summary?.foreignCount !== undefined) {
    return { total, domestic: numberOr(summary.domesticCount, 0), foreign: numberOr(summary.foreignCount, 0) };
  }
  if (scope === "foreign") return { total, domestic: 0, foreign: total };
  if (scope === "domestic") return { total, domestic: total, foreign: 0 };
  return { total, domestic: total, foreign: 0 };
}

function mergeCountryLists(...lists) {
  const merged = new Map();
  for (const list of lists) {
    for (const country of Array.isArray(list) ? list : []) {
      const key = country.code || String(country.name || "").toLocaleLowerCase("tr-TR");
      if (!key) continue;
      const current = merged.get(key) || { code: country.code || "", name: country.name || "", races: 0 };
      current.races += numberOr(country.races, 0);
      merged.set(key, current);
    }
  }
  return [...merged.values()].sort((a, b) => b.races - a.races);
}

function mergeVenueLists(...lists) {
  const merged = new Map();
  for (const list of lists) {
    for (const venue of Array.isArray(list) ? list : []) {
      const city = String(venue.city || "");
      if (!city) continue;
      merged.set(city, (merged.get(city) || 0) + numberOr(venue.races, 0));
    }
  }
  return [...merged.entries()].map(([city, races]) => ({ city, races })).sort((a, b) => b.races - a.races);
}

function archiveRowKey(row) {
  return `${String(row.race_date || row.raceDate || "").slice(0, 10)}|${String(row.city || "")}|${Number(row.race_no ?? row.raceNo)}`;
}

// The browser rebuilds context indexes and outcome projections from these rows. The full
// program/results JSON also carries owner, prize, per-runner finish times, comments and other
// fields no client path reads; sending them costs ~9.7 MB per cold sync. compact=1 keeps only
// the fields lib/race-context, lib/class-history, lib/race-relations, lib/pedigree-history and
// script.js archiveRowToOutcome actually consume.
const COMPACT_PROGRAM_FIELDS = ["title", "country", "countryCode", "raceType", "raceCategory", "distance", "surface", "weather", "trackCondition", "surfaceChange"];
const COMPACT_RUNNER_FIELDS = ["no", "horseNumber", "name", "scratched", "jockey", "trainer", "sire", "dam", "damSire", "origin", "weight", "tack", "handicapPoints", "agf", "odds", "form", "couplingGroup", "bestTime", "daysSinceLastRace", "s20", "weightExtra", "startStall", "age"];
const COMPACT_RESULT_FIELDS = ["horseNumber", "no", "finishPosition", "time", "marginLengths"];

function pickFields(source, fields) {
  const target = {};
  for (const key of fields) {
    if (source && source[key] !== undefined) target[key] = source[key];
  }
  return target;
}

function compactArchiveRow(row) {
  const program = row?.program && typeof row.program === "object" ? row.program : {};
  const results = row?.results && typeof row.results === "object" ? row.results : {};
  return {
    city: row?.city,
    race_date: row?.race_date,
    race_no: row?.race_no,
    raceDate: row?.raceDate,
    raceNo: row?.raceNo,
    country: row?.country,
    countryCode: row?.countryCode,
    sourceUrls: row?.sourceUrls,
    program: {
      ...pickFields(program, COMPACT_PROGRAM_FIELDS),
      runners: (Array.isArray(program.runners) ? program.runners : []).map((runner) => pickFields(runner, COMPACT_RUNNER_FIELDS))
    },
    results: {
      runners: (Array.isArray(results.runners) ? results.runners : []).map((runner) => pickFields(runner, COMPACT_RESULT_FIELDS))
    }
  };
}

// Neon rows use snake_case and bridge rows use the archive record's camelCase. The endpoint
// answers with both spellings so every client (results loader, coupon, backtest) reads the
// same race number and date whatever the source was.
function apiArchiveRow(row) {
  const raceDate = String(row.race_date || row.raceDate || "").slice(0, 10);
  const raceNo = Number(row.race_no ?? row.raceNo);
  return { ...row, race_date: raceDate, race_no: raceNo, raceDate, raceNo };
}

function mergeArchiveRows(neonRows, bridgeRows) {
  const merged = new Map();
  for (const row of neonRows) {
    const mapped = apiArchiveRow(row);
    merged.set(archiveRowKey(mapped), mapped);
  }
  for (const row of bridgeRows) {
    const mapped = apiArchiveRow(row);
    const key = archiveRowKey(mapped);
    if (!merged.has(key)) merged.set(key, mapped);
  }
  return [...merged.values()].sort((a, b) => String(b.race_date || b.raceDate || "").localeCompare(String(a.race_date || a.raceDate || ""))
    || String(a.city || "").localeCompare(String(b.city || ""), "tr")
    || Number(a.race_no ?? a.raceNo ?? 0) - Number(b.race_no ?? b.raceNo ?? 0));
}

async function loadNeonRows(db, parsed, { limit, offset }) {
  const conditions = buildArchiveConditions(parsed);
  let query = db.select({
    city: raceHistory.city,
    race_date: raceHistory.raceDate,
    race_no: raceHistory.raceNo,
    program: raceHistory.program,
    results: raceHistory.results,
    sourceUrls: raceHistory.sourceUrls
  }).from(raceHistory);
  if (conditions.length) query = query.where(and(...conditions));
  return query
    .orderBy(desc(raceHistory.raceDate), asc(raceHistory.city), asc(raceHistory.raceNo))
    .limit(limit)
    .offset(offset);
}

async function loadNeonSummary(db, parsed) {
  const conditions = buildArchiveConditions(parsed);
  const where = conditions.length ? and(...conditions) : undefined;
  const counts = db.select({
    total: sql`count(*)::int`,
    firstDate: sql`min(${raceHistory.raceDate})::text`,
    lastDate: sql`max(${raceHistory.raceDate})::text`,
    domesticCount: sql`count(*) filter (where ${domesticCondition})::int`,
    foreignCount: sql`count(*) filter (where not ${domesticCondition})::int`
  }).from(raceHistory);
  const [totals] = await (where ? counts.where(where) : counts);
  // Some imported foreign rows carry only the printed country name ("ABD", "Birleşik
  // Krallık") without a countryCode. Group on the code when there is one and fall back to
  // the name; a row the archive scope already treats as domestic groups under TR, so a
  // country never shows up as an empty row.
  const countryKey = sql`case when ${domesticCondition} then 'TR' else coalesce(nullif(upper(coalesce(${raceHistory.program}->>'countryCode', '')), ''), ${raceHistory.program}->>'country', '') end`;
  const countryQuery = db.select({
    key: sql`${countryKey}`,
    races: sql`count(*)::int`
  }).from(raceHistory);
  const countryRows = await (where ? countryQuery.where(where) : countryQuery)
    .groupBy(sql`1`)
    .orderBy(sql`2 desc`);
  const venueQuery = db.select({
    city: raceHistory.city,
    races: sql`count(*)::int`
  }).from(raceHistory);
  const venueRows = await (where ? venueQuery.where(where) : venueQuery)
    .groupBy(raceHistory.city)
    .orderBy(sql`2 desc`)
    .limit(60);
  const groupedCountries = new Map();
  for (const row of countryRows) {
    const resolved = resolveCountryFilter(row.key);
    const code = resolved?.code || "";
    const name = COUNTRIES.find((country) => country.code === code)?.name || String(row.key || "");
    const groupKey = code || name.toLocaleLowerCase("tr-TR");
    const current = groupedCountries.get(groupKey) || { code, name, races: 0 };
    current.races += numberOr(row.races, 0);
    groupedCountries.set(groupKey, current);
  }
  return {
    total: numberOr(totals?.total, 0),
    firstDate: totals?.firstDate || null,
    lastDate: totals?.lastDate || null,
    domesticCount: totals?.domesticCount,
    foreignCount: totals?.foreignCount,
    countries: [...groupedCountries.values()].sort((a, b) => b.races - a.races),
    venues: venueRows.map((row) => ({ city: row.city, races: numberOr(row.races, 0) }))
  };
}

function createRaceHistoryHandler({ connect, bridgeArchive } = {}) {
  const openDatabase = connect || (async (databaseUrl) => {
    const pool = new Pool({ connectionString: secureDatabaseConnectionString(databaseUrl), max: 1, connectionTimeoutMillis: 5000, idleTimeoutMillis: 1000 });
    return { db: drizzle(pool), close: () => pool.end().catch(() => {}) };
  });
  const loadBridge = bridgeArchive || ((options) => require("../bridge-archive").loadBridgeRaces(options));

  return async function handler(request, response) {
    if (request.method !== "GET") {
      response.setHeader("Allow", "GET");
      return response.status(405).json({ error: "Method not allowed" });
    }
    const parsed = parseArchiveQuery(request.query || {});
    if (parsed.status !== 200) return response.status(parsed.status).json({ error: parsed.error });

    const wantsForeign = parsed.scope !== "domestic";
    const bridgeConfigured = Boolean(String(process.env.OPENHANDS_BRIDGE_URL || "").trim() || String(process.env.OPENHANDS_BRIDGE_TOKEN || "").trim() || bridgeArchive);
    const explicitBridge = bridgeConfigured;
    const databaseUrl = parsed.source === "bridge" ? null : getDatabaseUrl();

    let connection = null;
    const neon = { ok: false, rows: [], summary: null, error: null };
    const file = { ok: false, rows: [], summary: null, meta: null };
    let bridge = null;

    // The committed gzip snapshot is the outage fallback, never a silent replacement for an
    // explicit `source=neon` or `source=bridge` request. It carries domestic rows only.
    const useFileFallback = () => {
      if (parsed.source === "neon" || parsed.source === "bridge") return false;
      // A page wider than the snapshot's safe page would exceed the 4.5 MB response limit.
      // Refuse it instead of silently returning a partial archive.
      if (!parsed.summary && parsed.limit > PAGE_LIMIT) return false;
      const data = loadArchiveData();
      if (!data) return false;
      // The snapshot is domestic-only.
      if (parsed.scope === "foreign") return false;
      const country = parsed.country ? resolveCountryFilter(parsed.country) : null;
      if (country && country.code !== "TR") return false;
      // A date inside the snapshot's own range can be answered honestly; outside it, "no rows"
      // would be a lie, so those keep the honest 503.
      const first = String(data.meta?.firstDate || "").slice(0, 10);
      const last = String(data.meta?.lastDate || "").slice(0, 10);
      if (parsed.date && (!/^\d{4}-\d{2}-\d{2}$/.test(first) || parsed.date < first || parsed.date > last)) return false;
      file.ok = true;
      file.meta = data.meta || null;
      if (parsed.summary) file.summary = summarizeArchiveRows(filterArchiveRows(data.rows, parsed));
      else file.rows = filterArchiveRows(data.rows, parsed);
      return true;
    };

    // Without Neon the bridge may still answer a foreign-only request, but only when the
    // operator configured the bridge explicitly; the built-in URL is not a silent fallback.
    if (parsed.source !== "bridge" && !databaseUrl && !(parsed.source === "auto" && wantsForeign && explicitBridge)) {
      if (!useFileFallback()) return response.status(503).json({ error: "Historical archive is not configured" });
    }

    try {
      if (databaseUrl) {
        try {
          connection = await openDatabase(databaseUrl);
          if (parsed.summary) neon.summary = await loadNeonSummary(connection.db, parsed);
          else {
            const bridgePlanned = parsed.source !== "neon" && wantsForeign
              && (parsed.source === "bridge" || parsed.scope === "foreign" || parsed.date || parsed.city);
            neon.rows = await loadNeonRows(connection.db, parsed, bridgePlanned
              ? { limit: Math.min(5000, parsed.offset + parsed.limit), offset: 0 }
              : { limit: parsed.limit, offset: parsed.offset });
          }
          neon.ok = true;
        } catch (error) {
          neon.error = classifyDatabaseError(error);
          console.error("archive database error", error?.code || "no_code", String(error?.message || error).slice(0, 300));
          if (parsed.source === "neon") {
            return response.status(503).json({ error: "Historical archive is temporarily unavailable", code: neon.error });
          }
          useFileFallback();
        }
      }

      const bridgeWanted = parsed.source === "bridge"
        || (parsed.source === "auto" && wantsForeign && (parsed.summary || parsed.scope === "foreign" || parsed.date || parsed.city || !neon.ok || neon.rows.length === 0));
      if (bridgeWanted) {
        if (!bridgeConfigured) {
          bridge = { rows: [], bulletinsRead: 0, total: 0, truncated: false, errors: {}, error: "bridge_not_configured" };
        } else if (!bridgeEnabled()) {
          bridge = { rows: [], bulletinsRead: 0, total: 0, truncated: false, errors: {}, error: "bridge_disabled" };
        } else {
          try {
            bridge = await loadBridge({
              date: parsed.date,
              city: parsed.city,
              country: parsed.country,
              scope: parsed.scope,
              maxBulletins: parsed.maxBulletins
            });
          } catch (error) {
            bridge = { rows: [], bulletinsRead: 0, total: 0, truncated: false, errors: {}, error: error?.code || "bridge_unavailable" };
          }
        }
      }

      const bridgeFailed = Boolean(bridge?.error);
      if (parsed.source === "bridge" && bridgeFailed) {
        return response.status(503).json({ error: "The AI Studio bridge is temporarily unavailable", code: bridge.error });
      }
      if (!neon.ok && !file.ok && (!bridge || bridgeFailed)) {
        return response.status(503).json({ error: "Historical archive is temporarily unavailable", code: neon.error || "neon_unavailable" });
      }

      if (parsed.summary) {
        const countsSource = neon.ok ? neon.summary : file.summary;
        const neonCounts = splitNeonCounts(countsSource, parsed.scope);
        const bridgeSummary = summarizeBridgeRows(bridge?.rows || []);
        // The bridge is upstream of Neon: when Neon already holds foreign rows they are the
        // imported copy, so the Neon totals win and the bridge total is reported separately.
        const useBridgeForeign = parsed.scope !== "domestic" && neonCounts.foreign === 0 && bridgeSummary.total > 0;
        const foreignTotal = useBridgeForeign ? bridgeSummary.total : neonCounts.foreign;
        const total = parsed.scope === "foreign" ? foreignTotal
          : parsed.scope === "domestic" ? neonCounts.domestic
            : neonCounts.domestic + foreignTotal;
        const countries = useBridgeForeign
          ? mergeCountryLists(parsed.scope === "foreign" ? [] : countsSource?.countries, bridgeSummary.countries)
          : (countsSource?.countries || []);
        const venues = useBridgeForeign
          ? mergeVenueLists(parsed.scope === "foreign" ? [] : countsSource?.venues, bridgeSummary.venues).slice(0, 60)
          : (countsSource?.venues || []);
        const dates = [countsSource?.firstDate, countsSource?.lastDate, useBridgeForeign ? bridgeSummary.firstDate : null, useBridgeForeign ? bridgeSummary.lastDate : null]
          .filter((value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value));
        response.setHeader("Cache-Control", "public, max-age=300, s-maxage=300");
        return response.status(200).json({
          scope: parsed.scope,
          total,
          firstDate: dates.length ? dates.reduce((min, value) => (value < min ? value : min)) : null,
          lastDate: dates.length ? dates.reduce((max, value) => (value > max ? value : max)) : null,
          countries,
          venues,
          bridgeTotal: bridgeSummary.total,
          bridgeBulletins: numberOr(bridge?.bulletinsRead, 0),
          bridgeTruncated: Boolean(bridge?.truncated),
          sources: {
            neon: {
              ok: neon.ok,
              total: neonCounts.total,
              domestic: neonCounts.domestic,
              foreign: neonCounts.foreign,
              error: neon.error
            },
            file: {
              ok: file.ok,
              total: numberOr(file.summary?.total, 0),
              quality: file.meta?.complete ? "complete" : file.meta ? "partial" : null,
              eligible: Number.isFinite(Number(file.meta?.eligible)) ? Number(file.meta.eligible) : null,
              error: file.ok ? null : neon.error
            },
            bridge: {
              ok: Boolean(bridge && !bridgeFailed),
              configured: bridgeConfigured,
              total: bridgeSummary.total,
              bulletinsRead: numberOr(bridge?.bulletinsRead, 0),
              bulletinsTotal: numberOr(bridge?.total, 0),
              truncated: Boolean(bridge?.truncated),
              error: bridge?.error || null
            }
          }
        });
      }

      const bridgeRows = bridge?.rows || [];
      const merged = mergeArchiveRows([...(neon.ok ? neon.rows : []), ...(file.ok ? file.rows : [])], bridgeRows);
      // A committed snapshot is served in bounded pages: the full domestic archive is ~10 MB,
      // which is above the 4.5 MB Vercel response limit when sent in one piece.
      const effectiveLimit = file.ok && !neon.ok ? Math.min(parsed.limit, PAGE_LIMIT) : parsed.limit;
      const races = merged.slice(parsed.offset, parsed.offset + effectiveLimit);
      const sources = [neon.ok && neon.rows.length ? "neon" : null, file.ok ? "file" : null, bridgeRows.length ? "bridge" : null].filter(Boolean);
      response.setHeader("X-Archive-Source", sources.join("+") || "none");
      if (file.ok) response.setHeader("X-Archive-File-Quality", file.meta?.complete ? "complete" : "partial");
      if (bridgeFailed) response.setHeader("X-Archive-Bridge-Error", bridge.error);
      response.setHeader("Cache-Control", parsed.date || parsed.city || parsed.country || parsed.scope !== "all" || bridgeRows.length || file.ok
        ? "public, max-age=300, s-maxage=300"
        : "public, max-age=600, s-maxage=3600, stale-while-revalidate=86400");
      const publicRaces = normalizeArchiveRows(races).map((race) => {
        // Program numarası bitiş sırası olan eski satırlarda numarayı isme göre yeniden ver:
        // sonuç eşitlik kırıcıdan ve arayüzden sızmasın, satır eğitime uygun olsun.
        archiveNumbering.repairFinishOrder(race);
        return { ...race, sourceUrls: publiclyVerifiedSourceUrls(race.sourceUrls) };
      });
      if (parsed.compact) response.setHeader("X-Archive-Compact", "1");
      return response.status(200).json(parsed.compact ? publicRaces.map(compactArchiveRow) : publicRaces);
    } catch (error) {
      if (!response.headersSent) return response.status(503).json({ error: "Historical archive is temporarily unavailable", code: classifyDatabaseError(error) });
    } finally {
      if (connection?.close) await connection.close().catch(() => {});
    }
  };
}

module.exports = createRaceHistoryHandler();
module.exports.createRaceHistoryHandler = createRaceHistoryHandler;
module.exports.classifyDatabaseError = classifyDatabaseError;
module.exports.parseArchiveQuery = parseArchiveQuery;
module.exports.buildArchiveConditions = buildArchiveConditions;
module.exports.domesticCondition = domesticCondition;
module.exports.mergeArchiveRows = mergeArchiveRows;
module.exports.compactArchiveRow = compactArchiveRow;
module.exports.COMPACT_RUNNER_FIELDS = COMPACT_RUNNER_FIELDS;
