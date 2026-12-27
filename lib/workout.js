(function (root, factory) {
  const workout = factory();
  if (typeof module === "object" && module.exports) module.exports = workout;
  else root.RaceWorkout = workout;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  const DISTANCE_HEADERS = ["1400m", "1200m", "1000m", "800m", "600m", "400m", "200m"];

  function decodeEntities(value) {
    return String(value || "")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
  }

  function textFromHtml(value) {
    return decodeEntities(String(value || "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
  }

  function normalizeName(value) {
    return String(value || "")
      .toLocaleLowerCase("tr-TR")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/ı/g, "i")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function cleanHorseName(value) {
    const tokens = String(value || "").replace(/\(Koşmaz\)/gi, " ").trim().split(/\s+/).filter(Boolean);
    while (tokens.length > 1) {
      const token = tokens.at(-1).toUpperCase().replace(/[^A-ZÇĞİÖŞÜ]/g, "");
      if (!/^(KG|K|DB|SKG|SK|GKR|DS|KB|BB|GÖ|G)$/.test(token)) break;
      tokens.pop();
    }
    return tokens.join(" ").trim();
  }

  function parseTime(value) {
    const text = String(value || "").trim();
    if (!text) return null;
    const parts = text.split(/[.:]/).map((part) => Number(part));
    if (parts.length === 3 && parts.every(Number.isFinite)) {
      const [minutes, seconds, hundredths] = parts;
      if (seconds >= 60 || hundredths >= 100) return null;
      return minutes * 60 + seconds + hundredths / 100;
    }
    if (parts.length === 2 && parts.every(Number.isFinite)) {
      return parts[0] + parts[1] / 100;
    }
    return null;
  }

  function isoDate(value) {
    const match = String(value || "").trim().match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
    if (!match) return "";
    return `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  }

  function daysBetween(from, to) {
    if (!from || !to) return null;
    const start = Date.parse(`${from}T00:00:00Z`);
    const end = Date.parse(`${to}T00:00:00Z`);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
    return Math.round((end - start) / 86400000);
  }

  function parseWorkoutHtml(html) {
    const table = String(html || "").match(/<table\b[^>]*>([\s\S]*?)<\/table>/i)?.[1];
    if (!table) return [];
    const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
      [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => textFromHtml(cell[1]))
    );
    if (rows.length < 2) return [];
    const header = rows[0].map((cell) => cell.toLocaleLowerCase("tr-TR"));
    const indexOf = (label) => header.findIndex((cell) => cell === label.toLocaleLowerCase("tr-TR"));
    const nameIndex = indexOf("At Adı");
    const dateIndex = indexOf("İ. Tarihi");
    if (nameIndex < 0 || dateIndex < 0) return [];
    const distanceIndexes = Object.fromEntries(DISTANCE_HEADERS.map((label) => [label, indexOf(label)]));
    const venueIndex = indexOf("İ. Hip.");
    const trackIndex = indexOf("Pist");
    const typeIndex = indexOf("İ. Türü");
    const jockeyIndex = indexOf("İ. Jokeyi");
    return rows.slice(1).map((cells) => {
      const name = cleanHorseName(cells[nameIndex]);
      const times = {};
      for (const label of DISTANCE_HEADERS) {
        const index = distanceIndexes[label];
        const seconds = index >= 0 ? parseTime(cells[index]) : null;
        if (seconds) times[Number(label.replace("m", ""))] = seconds;
      }
      if (!name || !Object.keys(times).length) return null;
      return {
        name,
        key: normalizeName(name),
        date: isoDate(cells[dateIndex]),
        venue: venueIndex >= 0 ? cells[venueIndex] : "",
        track: trackIndex >= 0 ? cells[trackIndex] : "",
        type: typeIndex >= 0 ? cells[typeIndex] : "",
        jockey: jockeyIndex >= 0 ? cells[jockeyIndex] : "",
        times
      };
    }).filter(Boolean);
  }

  function weightedPercentile(entries, percentile) {
    if (!entries.length) return null;
    const sorted = [...entries].sort((a, b) => a.value - b.value);
    const total = sorted.reduce((sum, entry) => sum + entry.weight, 0);
    if (!total) return sorted[Math.floor((sorted.length - 1) * percentile)]?.value ?? null;
    const target = total * percentile;
    let running = 0;
    for (const entry of sorted) {
      running += entry.weight;
      if (running >= target) return entry.value;
    }
    return sorted.at(-1).value;
  }

  function scoreWorkouts(rows, raceDistance, raceDate) {
    const targetDistance = Number(raceDistance) || 1000;
    const entries = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      const age = daysBetween(row.date, raceDate);
      if (age !== null && age < 0) continue;
      for (const [distanceText, seconds] of Object.entries(row.times || {})) {
        const distance = Number(distanceText);
        if (!Number.isFinite(distance) || !Number.isFinite(seconds) || seconds <= 0) continue;
        const speed = distance / seconds;
        const distanceWeight = 1 / (1 + Math.abs(distance - targetDistance) / 600);
        const recencyWeight = age === null ? 0.7 : Math.max(0.5, 1 / (1 + age / 90));
        entries.push({
          key: row.key,
          name: row.name,
          distance,
          seconds,
          speed,
          weight: distanceWeight * recencyWeight,
          row
        });
      }
    }
    if (!entries.length) return new Map();
    // v346 GALOP MESAFE NORMALİZASYONU: ham "mesafe / saniye" hızı doğrudan puana çevrilince
    // kısa (400 m) galoplar uzun (1200 m) galopları ezip 100'e yakın puan alıyordu. Her galop
    // AYNI mesafedeki referans hıza oranlanır (göreli hız); puan bu göreli hızdan üretilir.
    const buckets = new Map();
    for (const entry of entries) {
      const bucket = buckets.get(entry.distance) || { weighted: 0, weight: 0 };
      bucket.weighted += entry.speed * entry.weight;
      bucket.weight += entry.weight;
      buckets.set(entry.distance, bucket);
    }
    const references = new Map();
    for (const [distance, bucket] of buckets) {
      if (bucket.weight > 0) references.set(distance, bucket.weighted / bucket.weight);
    }
    for (const entry of entries) {
      const reference = references.get(entry.distance);
      entry.relativeSpeed = Number.isFinite(reference) && reference > 0 ? entry.speed / reference : null;
    }
    const comparable = entries.filter((entry) => Number.isFinite(entry.relativeSpeed));
    const speeds = comparable.map((entry) => ({ value: entry.relativeSpeed, weight: entry.weight }));
    const median = weightedPercentile(speeds, 0.5);
    const p10 = weightedPercentile(speeds, 0.1);
    const p90 = weightedPercentile(speeds, 0.9);
    const spread = p90 !== null && p10 !== null ? p90 - p10 : 0;
    const byHorse = new Map();
    for (const entry of entries) {
      if (!Number.isFinite(entry.relativeSpeed)) continue;
      const normalized = spread > 0
        ? 50 + ((entry.relativeSpeed - median) / spread) * 50
        : 50;
      const adjusted = Math.max(0, Math.min(100, normalized)) * (0.7 + 0.3 * Math.min(1, entry.weight));
      const previous = byHorse.get(entry.key);
      if (!previous || adjusted > previous.score) {
        byHorse.set(entry.key, {
          score: Math.round(adjusted * 10) / 10,
          speed: Math.round(entry.speed * 100) / 100,
          relativeSpeed: Math.round(entry.relativeSpeed * 1000) / 1000,
          distance: entry.distance,
          time: entry.seconds,
          date: entry.row.date,
          venue: entry.row.venue,
          track: entry.row.track,
          type: entry.row.type
        });
      }
    }
    return byHorse;
  }

  function workoutSignal(horse, marketRank) {
    const score = Number(horse?.workoutFit);
    if (!Number.isFinite(score)) return "İdman yok";
    const rank = Number(marketRank);
    if (score >= 70 && Number.isFinite(rank) && rank <= 3) return "İdman + piyasa";
    if (score >= 70 && Number.isFinite(rank) && rank >= 4) return "İdman sürprizi";
    if (score < 40 && Number.isFinite(rank) && rank <= 3) return "Piyasa ama idman zayıf";
    return "Nötr";
  }

  function enrichRace(race, rows) {
    if (!race || !Array.isArray(race.horses)) return 0;
    const fieldKeys = new Set(race.horses.map((horse) => normalizeName(horse.name)));
    const fieldRows = (Array.isArray(rows) ? rows : []).filter((row) => fieldKeys.has(row.key));
    const scores = scoreWorkouts(fieldRows, race.distance, race.date);
    if (!scores.size) return 0;
    const marketRank = new Map(
      [...race.horses]
        .filter((horse) => Number(horse.agf) > 0)
        .sort((a, b) => Number(b.agf) - Number(a.agf))
        .map((horse, index) => [normalizeName(horse.name), index + 1])
    );
    let attached = 0;
    for (const horse of race.horses) {
      const key = normalizeName(horse.name);
      const score = scores.get(key);
      if (!score) continue;
      horse.workoutFit = score.score;
      horse.workout = score;
      horse.workoutSource = "TJK İdman";
      if (!Number.isFinite(Number(horse.speed)) || Number(horse.speed) <= 0) horse.speed = score.speed;
      horse.workoutSignal = workoutSignal(horse, marketRank.get(key));
      attached += 1;
    }
    return attached;
  }

  function enrichRaces(races, rows) {
    let attached = 0;
    for (const race of Array.isArray(races) ? races : []) attached += enrichRace(race, rows);
    return attached;
  }

  const CITY_IDS = {
    adana: 1,
    izmir: 2,
    istanbul: 3,
    bursa: 4,
    ankara: 5,
    sanliurfa: 6,
    elazig: 7,
    diyarbakir: 8,
    kocaeli: 9,
    antalya: 10
  };

  function cityIdFor(city) {
    return CITY_IDS[normalizeName(city)] || null;
  }

  function toTjkDate(value) {
    const iso = String(value || "").slice(0, 10);
    const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? `${match[3]}.${match[2]}.${match[1]}` : "";
  }

  async function fetchWorkoutRows(date, city, options = {}) {
    const cityId = options.cityId || cityIdFor(city);
    const tjkDate = toTjkDate(date);
    if (!cityId || !tjkDate) throw new Error("A valid race date and city are required.");
    const url = `https://www.tjk.org/TR/YarisSever/Query/Data/IdmanIstatistikleri?QueryParameter_tarih=${encodeURIComponent(tjkDate)}&QueryParameter_SehirId=${cityId}&Era=past`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs || 9000);
    try {
      const response = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
          "X-Requested-With": "XMLHttpRequest",
          "Accept": "text/html, */*; q=0.01",
          "Referer": "https://www.tjk.org/TR/YarisSever/Query/Page/IdmanIstatistikleri"
        },
        signal: controller.signal
      });
      if (!response.ok) throw Object.assign(new Error(`TJK idman request failed (${response.status}).`), { status: response.status });
      return parseWorkoutHtml(await response.text());
    } finally {
      clearTimeout(timer);
    }
  }

  return { parseTime, isoDate, parseWorkoutHtml, scoreWorkouts, enrichRace, enrichRaces, workoutSignal, normalizeName, cleanHorseName, cityIdFor, toTjkDate, fetchWorkoutRows };
});
