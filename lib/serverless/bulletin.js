// Read-only proxy for the official TJK daily program CSV. The browser cannot fetch tjk.org
// directly (cross-origin), so the coupon reader asks this route for the same file the
// "CSV Program" link on the TJK page downloads. Nothing is parsed here: the client runs the
// same parser on the returned text, so the paste path and this path can never disagree.
const { cityIdFor } = require("../workout");
const { parseCsvLink } = require("../tjk-csv");

const ORIGIN = "https://www.tjk.org";
const USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36";
const MAX_CSV_BYTES = 2 * 1024 * 1024;

function isIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function tjkDate(isoDate) {
  const [year, month, day] = isoDate.split("-");
  return `${day}/${month}/${year}`;
}

function programPageUrl(isoDate, city, cityId) {
  const date = encodeURIComponent(tjkDate(isoDate));
  return `${ORIGIN}/TR/YarisSever/Info/Sehir/GunlukYarisProgrami?SehirId=${cityId}&QueryParameter_Tarih=${date}&Era=today&SehirAdi=${encodeURIComponent(city)}`;
}

async function fetchText(url, { timeoutMs = 9000, accept = "text/html" } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: accept, Referer: ORIGIN },
      signal: controller.signal
    });
    if (!response.ok) {
      const error = new Error(`TJK returned HTTP ${response.status}.`);
      error.code = "tjk_http_error";
      error.status = response.status;
      throw error;
    }
    return await response.text();
  } catch (error) {
    if (!error.code) error.code = error.name === "AbortError" ? "tjk_timeout" : "tjk_unreachable";
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function looksLikeProgramCsv(text) {
  return typeof text === "string"
    && text.length > 0
    && text.length <= MAX_CSV_BYTES
    && /At No\s*;\s*At İsmi/i.test(text);
}

function createBulletinHandler({ fetchText: fetchImpl = fetchText } = {}) {
  return async function bulletinHandler(request, response) {
    if (request.method !== "GET") {
      response.setHeader("Allow", "GET");
      return response.status(405).json({ error: "Method not allowed" });
    }
    const date = String(request.query?.date || "").slice(0, 10);
    const city = String(request.query?.city || "").trim();
    if (!isIsoDate(date) || !city || city.length > 80) {
      return response.status(400).json({ error: "A valid race date (YYYY-MM-DD) and city are required." });
    }
    const cityId = cityIdFor(city);
    if (!cityId) {
      return response.status(400).json({ error: "Unsupported race city for TJK program lookup." });
    }
    try {
      const page = await fetchImpl(programPageUrl(date, city, cityId));
      const csvUrl = parseCsvLink(page);
      if (!csvUrl) {
        return response.status(404).json({
          error: "TJK has not published a program for this date and racecourse.",
          code: "tjk_no_program"
        });
      }
      const bulletin = await fetchImpl(csvUrl, { accept: "text/csv,text/plain,*/*" });
      if (!looksLikeProgramCsv(bulletin)) {
        return response.status(502).json({ error: "TJK returned an unexpected program file.", code: "tjk_invalid_csv" });
      }
      response.setHeader("Cache-Control", "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600");
      return response.status(200).json({ date, city, cityId, sourceUrl: csvUrl, bulletin });
    } catch (error) {
      const code = error?.code || "tjk_unreachable";
      return response.status(502).json({
        error: "The TJK program could not be loaded. Download the CSV and load it as a file instead.",
        code,
        detail: String(error?.message || error).slice(0, 200)
      });
    }
  };
}

module.exports = createBulletinHandler();
module.exports.createBulletinHandler = createBulletinHandler;
module.exports.programPageUrl = programPageUrl;
module.exports.looksLikeProgramCsv = looksLikeProgramCsv;
