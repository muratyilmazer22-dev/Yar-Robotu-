const { loadArchive } = require("../archive-store");
const { publiclyVerifiedSourceUrls } = require("../archive-quality");
const archiveNumbering = require("../archive-numbering");
const { resolveCountryFilter } = require("../archive-normalization");
const { todayInTurkey } = require("../race-dates");
const { bridgeEnabled } = require("../bridge-client");
const { summarizeBridgeRows, bridgeMaxBulletins } = require("../bridge-archive");
const { filterArchiveRows, summarizeArchiveRows, PAGE_LIMIT } = require("../archive-file");

const ARCHIVE_SCOPES = new Set(["all", "domestic", "foreign"]);
const SCOPE_ALIASES = new Map([
  ["hepsi", "all"], ["tumu", "all"], ["tümü", "all"],
  ["yerli", "domestic"], ["tr", "domestic"], ["turkiye", "domestic"], ["türkiye", "domestic"],
  ["yabanci", "foreign"], ["yabancı", "foreign"]
]);
const ARCHIVE_SOURCES = new Set(["auto", "archive", "bridge"]);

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
    return { status: 400, error: "source must be one of auto, archive or bridge." };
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

function numberOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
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
// program/results JSON also carries prize, per-runner finish times, comments and other
// fields no client path reads; sending them costs ~9.7 MB per cold sync. compact=1 keeps only
// the fields lib/race-context, lib/class-history, lib/race-relations, lib/pedigree-history,
// lib/long-history and script.js archiveRowToOutcome actually consume. A field the model learns
// from must never be dropped here: without ageGroup the breed of new horses stayed unknown and the
// live probabilities drifted away from the measured ones (tests/v373-live-equals-measured.test.js).
const COMPACT_PROGRAM_FIELDS = ["title", "country", "countryCode", "raceType", "raceCategory", "ageGroup", "distance", "surface", "weather", "trackCondition", "surfaceChange"];
const COMPACT_RUNNER_FIELDS = ["no", "horseNumber", "name", "scratched", "jockey", "trainer", "owner", "sire", "dam", "damSire", "origin", "weight", "tack", "handicapPoints", "agf", "odds", "form", "couplingGroup", "bestTime", "daysSinceLastRace", "s20", "weightExtra", "startStall", "age", "sex"];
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
      // Son 800 (lib/running-position.js): düşerse canlı olasılık ölçülenden ayrılır.
      ...(Array.isArray(results.last800) ? { last800: results.last800 } : {}),
      runners: (Array.isArray(results.runners) ? results.runners : []).map((runner) => pickFields(runner, COMPACT_RESULT_FIELDS))
    }
  };
}

// Bridge rows use camelCase only; every client reads the same race number and date whatever
// the source was.
function apiArchiveRow(row) {
  const raceDate = String(row.race_date || row.raceDate || "").slice(0, 10);
  const raceNo = Number(row.race_no ?? row.raceNo);
  return { ...row, race_date: raceDate, race_no: raceNo, raceDate, raceNo };
}

function mergeArchiveRows(archiveRows, bridgeRows) {
  const merged = new Map();
  for (const row of archiveRows) {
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

// Supabase yanıt vermezse yerleşik dosya bu süre sonunda döner. Tarayıcı isteği 10 saniyede bırakıyor; sunucu 12 saniye
// beklediğinde dosya hazır olduğu hâlde arşiv hiç gelmiyordu. Soğuk açılış 1,5 saniye ekler; toplam, analizin 8 saniyelik
// arşiv beklemesinin altında kalır.
const CLOUD_WAIT_MS = 5000;
// `cloud=0`: Supabase'e hiç bakmadan yalnız yerleşik dosya; her sunucuda aynı sayfaları verir.
const readStored = ({ fileOnly = false } = {}) => loadArchive(fileOnly ? { store: null, maxAgeMs: 0 } : { cloudWaitMs: CLOUD_WAIT_MS });
function createRaceHistoryHandler({ archive = readStored, bridgeArchive } = {}) {
  const loadBridge = bridgeArchive || ((options) => require("../bridge-archive").loadBridgeRaces(options));

  async function readBridge(parsed) {
    const failed = (error) => ({ rows: [], bulletinsRead: 0, total: 0, truncated: false, error });
    const configured = Boolean(String(process.env.OPENHANDS_BRIDGE_URL || "").trim() || String(process.env.OPENHANDS_BRIDGE_TOKEN || "").trim() || bridgeArchive);
    if (!configured) return failed("bridge_not_configured");
    if (!bridgeEnabled()) return failed("bridge_disabled");
    try {
      return await loadBridge({ date: parsed.date, city: parsed.city, country: parsed.country, scope: parsed.scope, maxBulletins: parsed.maxBulletins });
    } catch (error) {
      return failed(error?.code || "bridge_unavailable");
    }
  }

  return async function handler(request, response) {
    if (request.method !== "GET") {
      response.setHeader("Allow", "GET");
      return response.status(405).json({ error: "Method not allowed" });
    }
    const parsed = parseArchiveQuery(request.query || {});
    if (parsed.status !== 200) return response.status(parsed.status).json({ error: parsed.error });

    const stored = parsed.source === "bridge" ? null : await archive({ fileOnly: String(request.query?.cloud ?? "") === "0" });
    const rows = stored ? filterArchiveRows(stored.rows, parsed) : [];
    // The optional AI Studio bridge only answers for foreign meetings the archive does not hold.
    const bridgeWanted = parsed.source === "bridge"
      || (parsed.source === "auto" && parsed.scope !== "domestic" && (parsed.summary || parsed.scope === "foreign" || parsed.date || parsed.city || !rows.length));
    const bridge = bridgeWanted ? await readBridge(parsed) : null;
    if (parsed.source === "bridge" && bridge.error) {
      return response.status(503).json({ error: "The AI Studio bridge is temporarily unavailable", code: bridge.error });
    }
    if (stored && !stored.rows.length && !bridge?.rows.length) {
      return response.status(503).json({ error: "Historical archive is temporarily unavailable", code: stored.cloud.error || "archive_unavailable" });
    }
    // The bundled file ends on a known day. When Supabase cannot be read, "no rows" for a later
    // date would be a lie, so that request says the archive is unavailable instead.
    if (stored && parsed.date && !rows.length && !stored.cloud.ok && stored.fileLastDate && parsed.date > stored.fileLastDate) {
      return response.status(503).json({ error: "Historical archive is temporarily unavailable", code: stored.cloud.error });
    }

    if (parsed.summary) {
      const archiveSummary = summarizeArchiveRows(rows);
      const bridgeSummary = summarizeBridgeRows(bridge?.rows || []);
      // Foreign rows already in the archive are the imported copy of the bridge's bulletins.
      const useBridgeForeign = parsed.scope !== "domestic" && archiveSummary.foreignCount === 0 && bridgeSummary.total > 0;
      const foreignTotal = useBridgeForeign ? bridgeSummary.total : archiveSummary.foreignCount;
      const dates = [archiveSummary.firstDate, archiveSummary.lastDate, useBridgeForeign ? bridgeSummary.firstDate : null, useBridgeForeign ? bridgeSummary.lastDate : null].filter(Boolean).sort();
      response.setHeader("Cache-Control", "public, max-age=300, s-maxage=300");
      return response.status(200).json({
        scope: parsed.scope,
        total: archiveSummary.domesticCount + foreignTotal,
        firstDate: dates[0] || null,
        lastDate: dates.at(-1) || null,
        countries: useBridgeForeign ? mergeCountryLists(archiveSummary.countries, bridgeSummary.countries) : archiveSummary.countries,
        venues: useBridgeForeign ? mergeVenueLists(archiveSummary.venues, bridgeSummary.venues).slice(0, 60) : archiveSummary.venues,
        bridgeTotal: bridgeSummary.total,
        bridgeBulletins: numberOr(bridge?.bulletinsRead, 0),
        bridgeTruncated: Boolean(bridge?.truncated),
        sources: {
          archive: { source: stored?.source || "none", domestic: archiveSummary.domesticCount, foreign: archiveSummary.foreignCount, cloud: stored?.cloud || null },
          bridge: {
            ok: Boolean(bridge && !bridge.error),
            configured: Boolean(bridge) && bridge.error !== "bridge_not_configured",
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
    const merged = mergeArchiveRows(rows, bridgeRows);
    // The full archive is above the 4.5 MB Vercel response limit when sent in one piece; clients
    // page through it and stop at the first short page.
    const races = merged.slice(parsed.offset, parsed.offset + Math.min(parsed.limit, PAGE_LIMIT));
    response.setHeader("X-Archive-Source", [stored?.source, bridgeRows.length ? "bridge" : null].filter(Boolean).join("+") || "none");
    response.setHeader("X-Archive-Total", String(merged.length));
    if (stored) response.setHeader("X-Archive-File-Quality", stored.complete ? "complete" : "partial");
    if (stored?.cloud.error) response.setHeader("X-Archive-Cloud-Error", stored.cloud.error);
    if (bridge?.error) response.setHeader("X-Archive-Bridge-Error", bridge.error);
    // Supabase'e ulaşılamadıysa son günler eksiktir; eksik yanıt beş dakika boyunca herkese dağıtılmaz.
    response.setHeader("Cache-Control", stored?.cloud.error && stored.cloud.configured ? "public, max-age=0, s-maxage=30" : "public, max-age=300, s-maxage=300");
    const publicRaces = races.map((race) => {
      // Program numarası bitiş sırası olan eski satırlarda numara isme göre yeniden verilir:
      // sonuç eşitlik kırıcıdan ve arayüzden sızmasın, satır eğitime uygun olsun.
      const copy = structuredClone(race);
      archiveNumbering.repairFinishOrder(copy);
      return { ...copy, sourceUrls: publiclyVerifiedSourceUrls(copy.sourceUrls) };
    });
    if (parsed.compact) response.setHeader("X-Archive-Compact", "1");
    return response.status(200).json(parsed.compact ? publicRaces.map(compactArchiveRow) : publicRaces);
  };
}

module.exports = createRaceHistoryHandler();
module.exports.createRaceHistoryHandler = createRaceHistoryHandler;
module.exports.parseArchiveQuery = parseArchiveQuery;
module.exports.mergeArchiveRows = mergeArchiveRows;
module.exports.compactArchiveRow = compactArchiveRow;
module.exports.COMPACT_RUNNER_FIELDS = COMPACT_RUNNER_FIELDS;
