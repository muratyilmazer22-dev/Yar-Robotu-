const { Pool } = require("pg");
const { drizzle } = require("drizzle-orm/node-postgres");
const { getDatabaseUrl, secureDatabaseConnectionString } = require("../db/connection-string");
const { and, asc, desc, eq, sql } = require("drizzle-orm");
const { publiclyVerifiedSourceUrls } = require("../archive-quality");
const { normalizeArchiveRows, resolveCountryFilter, TURKISH_COURSE_NAMES } = require("../archive-normalization");
const { COUNTRIES } = require("../../parser");
const { raceHistory } = require("../db/schema");
const { todayInTurkey } = require("../race-dates");

const ARCHIVE_SCOPES = new Set(["all", "domestic", "foreign"]);
const SCOPE_ALIASES = new Map([
  ["hepsi", "all"], ["tumu", "all"], ["tümü", "all"],
  ["yerli", "domestic"], ["tr", "domestic"], ["turkiye", "domestic"], ["türkiye", "domestic"],
  ["yabanci", "foreign"], ["yabancı", "foreign"]
]);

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
  return {
    status: 200,
    summary: ["1", "true"].includes(String(summaryValue)),
    date: date || "",
    city: city ? city.trim() : "",
    scope,
    country: resolveCountryFilter(countryValue),
    limit: Math.min(5000, Math.max(1, Number.parseInt(query.limit, 10) || 5000)),
    offset: Math.max(0, Number.parseInt(query.offset, 10) || 0)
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

function createRaceHistoryHandler({ connect } = {}) {
  const openDatabase = connect || (async (databaseUrl) => {
    const pool = new Pool({ connectionString: secureDatabaseConnectionString(databaseUrl), max: 1, connectionTimeoutMillis: 5000, idleTimeoutMillis: 1000 });
    return { db: drizzle(pool), close: () => pool.end().catch(() => {}) };
  });
  return async function handler(request, response) {
    if (request.method !== "GET") {
      response.setHeader("Allow", "GET");
      return response.status(405).json({ error: "Method not allowed" });
    }
    const parsed = parseArchiveQuery(request.query || {});
    if (parsed.status !== 200) return response.status(parsed.status).json({ error: parsed.error });
    const databaseUrl = getDatabaseUrl();
    if (!databaseUrl) {
      return response.status(503).json({ error: "Historical archive is not configured" });
    }
    let connection;
    try {
      connection = await openDatabase(databaseUrl);
      const conditions = buildArchiveConditions(parsed);
      if (parsed.summary) {
        const where = conditions.length ? and(...conditions) : undefined;
        const counts = connection.db.select({
          total: sql`count(*)::int`,
          firstDate: sql`min(${raceHistory.raceDate})::text`,
          lastDate: sql`max(${raceHistory.raceDate})::text`
        }).from(raceHistory);
        const [totals] = await (where ? counts.where(where) : counts);
        const countryQuery = connection.db.select({
          code: sql`upper(coalesce(${raceHistory.program}->>'countryCode', ''))`,
          races: sql`count(*)::int`
        }).from(raceHistory);
        const countries = await (where ? countryQuery.where(where) : countryQuery)
          .groupBy(sql`1`)
          .orderBy(sql`2 desc`);
        const venueQuery = connection.db.select({
          city: raceHistory.city,
          races: sql`count(*)::int`
        }).from(raceHistory);
        const venues = await (where ? venueQuery.where(where) : venueQuery)
          .groupBy(raceHistory.city)
          .orderBy(sql`2 desc`)
          .limit(60);
        response.setHeader("Cache-Control", "public, max-age=600, s-maxage=600");
        return response.status(200).json({
          scope: parsed.scope,
          total: Number(totals?.total || 0),
          firstDate: totals?.firstDate || null,
          lastDate: totals?.lastDate || null,
          countries: countries.map((row) => ({
            code: row.code || "",
            name: COUNTRIES.find((country) => country.code === row.code)?.name || row.code || "",
            races: Number(row.races)
          })),
          venues: venues.map((row) => ({ city: row.city, races: Number(row.races) }))
        });
      }
      let query = connection.db.select({
        city: raceHistory.city,
        race_date: raceHistory.raceDate,
        race_no: raceHistory.raceNo,
        program: raceHistory.program,
        results: raceHistory.results,
        sourceUrls: raceHistory.sourceUrls
      }).from(raceHistory);
      if (conditions.length) query = query.where(and(...conditions));
      const races = await query
        .orderBy(desc(raceHistory.raceDate), asc(raceHistory.city), asc(raceHistory.raceNo))
        .limit(parsed.limit)
        .offset(parsed.offset);
      response.setHeader("Cache-Control", parsed.date || parsed.city || parsed.country || parsed.scope !== "all"
        ? "public, max-age=300, s-maxage=300"
        : "public, max-age=600, s-maxage=3600, stale-while-revalidate=86400");
      const publicRaces = normalizeArchiveRows(races).map((race) => ({
        ...race,
        sourceUrls: publiclyVerifiedSourceUrls(race.sourceUrls)
      }));
      return response.status(200).json(publicRaces);
    } catch {
      return response.status(503).json({ error: "Historical archive is temporarily unavailable" });
    } finally {
      if (connection?.close) await connection.close().catch(() => {});
    }
  };
}

module.exports = createRaceHistoryHandler();
module.exports.createRaceHistoryHandler = createRaceHistoryHandler;
module.exports.parseArchiveQuery = parseArchiveQuery;
module.exports.buildArchiveConditions = buildArchiveConditions;
module.exports.domesticCondition = domesticCondition;
