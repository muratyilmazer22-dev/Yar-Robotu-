const { fetchWorkoutRows, cityIdFor } = require("../workout");

function isIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

module.exports = async function handler(request, response) {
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
    return response.status(400).json({ error: "Unsupported race city for TJK workout lookup." });
  }
  try {
    const rows = await fetchWorkoutRows(date, city, { cityId, timeoutMs: 8500 });
    response.setHeader("Cache-Control", "public, max-age=300, s-maxage=600, stale-while-revalidate=3600");
    return response.status(200).json({ date, city, cityId, count: rows.length, rows });
  } catch (error) {
    // TJK isteği reddettiğinde (429) kart idmansız da çalışır: tarayıcıda kırmızı hata yerine açık "alınamadı"
    // yanıtı döner. Kısa önbellek, her analizde TJK'ya yeniden gidilmesini önler.
    response.setHeader("Cache-Control", "public, max-age=60, s-maxage=300");
    return response.status(200).json({ status: "unavailable", date, city, cityId, count: 0, rows: [], error: "TJK workout data could not be loaded.", detail: String(error?.message || error).slice(0, 200) });
  }
};
