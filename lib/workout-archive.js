// v353.1 — GALOP ARŞİVİ (yalnız veri toplar; puana, tek ve kupon kuralına girmez).
//
// Toplantı başına bir kısa kayıt: { d: yarış günü, c: hipodrom, s: kaynak, w: [satır] }.
// Satır: [at, idman tarihi, tür, jokey, pist, [mesafe, saniye, mesafe, saniye, …]].
//   • Yarış gününden SONRAKİ ve tarihi okunamayan idman yazılmaz: kör teste sonuç sonrası bilgi sızar.
//   • Aynı idman iki kaynaktan gelirse bir kez sayılır.
// Modül saftır: DOM, ağ ve saat okumaz.
(function (root, factory) {
  const isNode = typeof module === "object" && module.exports;
  const api = factory(isNode ? require("./workout") : root.RaceWorkout);
  if (isNode) module.exports = api;
  else root.RaceWorkoutArchive = api;
})(typeof globalThis === "undefined" ? this : globalThis, function (workout) {
  const CAPACITY = 250;
  const VERSION = 1;
  const list = (value) => (Array.isArray(value) ? value : []);
  const day = (value) => (/^\d{4}-\d{2}-\d{2}/.test(String(value || "")) ? String(value).slice(0, 10) : "");
  const cityKey = (value) => workout.normalizeName(value);
  // Program yabancı doğumlu atı "HEYBETLİ (IRE)" yazar, sonuç dosyası ülke ekini basmaz.
  const horseKey = (value) => workout.normalizeName(String(value || "").replace(/\s*\([A-Z]{2,3}\)\s*$/, ""));
  const recordKey = (record) => `${record.d}|${cityKey(record.c)}`;
  const rowKey = (row) => `${horseKey(row[0])}|${row[1]}|${row[5].join(",")}`;
  const validRecord = (record) => Boolean(day(record?.d)) && Array.isArray(record?.w);

  function packTimes(times) {
    return Object.entries(times || {})
      .map(([distance, seconds]) => [Number(distance), Number(seconds)])
      .filter(([distance, seconds]) => distance >= 100 && Number.isFinite(seconds) && seconds > 0)
      .sort((a, b) => b[0] - a[0])
      .flat();
  }

  // `horses` verilirse yalnız kartta koşan atların satırları alınır. Uygun satır yoksa null döner.
  function pack(rows, { date, city, source = "", horses = null } = {}) {
    const raceDay = day(date);
    if (!raceDay) return null;
    const field = horses ? new Set(horses.map(horseKey).filter(Boolean)) : null;
    const kept = new Map();
    for (const row of list(rows)) {
      const workoutDay = day(row?.date);
      const times = packTimes(row?.times);
      if (!horseKey(row?.name) || !workoutDay || workoutDay > raceDay || !times.length) continue;
      if (field && !field.has(horseKey(row.name))) continue;
      const packed = [String(row.name).trim(), workoutDay, String(row.type || ""), String(row.jockey || ""), String(row.track || ""), times];
      kept.set(rowKey(packed), packed);
    }
    return kept.size ? { d: raceDay, c: String(city || "").trim(), s: source, w: [...kept.values()] } : null;
  }

  // Toplantı kayıtlarını birleştirir; dolunca en eski yarış günü çıkar.
  function combine(groups, capacity = CAPACITY) {
    const records = new Map();
    for (const record of list(groups).flat()) {
      if (!validRecord(record)) continue;
      const previous = records.get(recordKey(record));
      const rows = new Map([...list(previous?.w), ...record.w].filter((row) => Array.isArray(row?.[5])).map((row) => [rowKey(row), row]));
      records.set(recordKey(record), { d: record.d, c: previous?.c || record.c || "", s: previous?.s || record.s || "", w: [...rows.values()] });
    }
    return [...records.values()].sort((a, b) => a.d.localeCompare(b.d) || cityKey(a.c).localeCompare(cityKey(b.c))).slice(-capacity);
  }

  // `RaceWorkout.enrichRaces` ve `scoreWorkouts` ile aynı satır biçimi.
  function unpack(record) {
    return list(record?.w).map(([name, date, type, jockey, track, times]) => ({
      name, key: horseKey(name), date, venue: "", track, type, jockey,
      times: Object.fromEntries(list(times).flatMap((value, index) => (index % 2 ? [] : [[value, times[index + 1]]])))
    }));
  }

  function summary(records) {
    const usable = list(records).filter((record) => validRecord(record) && record.w.length);
    return {
      meetings: usable.length,
      horses: new Set(usable.flatMap((record) => record.w.map((row) => horseKey(row[0])))).size,
      workouts: usable.reduce((total, record) => total + record.w.length, 0),
      firstDate: usable.map((record) => record.d).sort()[0] || "",
      lastDate: usable.map((record) => record.d).sort().at(-1) || ""
    };
  }

  // Sonuçlu arşiv koşularının ne kadarında galop var? Kör testin koşulabileceği veri budur.
  function coverage(raceRows, records) {
    const horsesByDay = new Map();
    for (const record of list(records).filter(validRecord)) {
      if (!horsesByDay.has(record.d)) horsesByDay.set(record.d, new Set());
      for (const row of record.w) horsesByDay.get(record.d).add(horseKey(row[0]));
    }
    const report = { races: 0, racesWithAny: 0, racesWithHalf: 0, runners: 0, runnersWithWorkout: 0, days: new Set() };
    for (const race of list(raceRows)) {
      const runners = list(race?.program?.runners);
      if (!runners.length) continue;
      const raceDay = day(race.race_date || race.raceDate);
      const known = horsesByDay.get(raceDay);
      const matched = known ? runners.filter((runner) => known.has(horseKey(runner.name))).length : 0;
      report.races += 1;
      report.runners += runners.length;
      report.runnersWithWorkout += matched;
      if (matched) { report.racesWithAny += 1; report.days.add(raceDay); }
      if (matched * 2 >= runners.length) report.racesWithHalf += 1;
    }
    return { ...report, days: report.days.size };
  }

  return { CAPACITY, VERSION, pack, combine, unpack, summary, coverage };
});
