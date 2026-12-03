(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceClassHistory = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  function normalizeName(value) {
    return String(value || "").toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, " ").trim();
  }

  function classText(value) {
    return normalizeName(typeof value === "string" ? value : value?.program?.raceType || value?.program?.raceCategory || value?.program?.title || value?.raceType || value?.raceCategory || value?.title || "");
  }

  function raceTypeCategory(value) {
    const text = classText(value);
    if (text.includes("maiden")) return "Maiden";
    if (text.includes("satis") || text.includes("selling")) return "Satış";
    const levelMatch = text.match(/(?:handikap|handicap|kv|kisa vade|sartli|acik|open|grup|g)\s*[- ]?(\d{1,2})(?!\d)/);
    const level = Number(levelMatch?.[1]);
    if (text.includes("handikap") || text.includes("handicap")) {
      if (level >= 21 && level <= 24) return "Handikap 21-24";
      if (level >= 16 && level <= 17) return "Handikap 16-17";
      if (level >= 13 && level <= 15) return "Handikap 13-15";
    }
    if (text.includes("sartli") || text.includes("conditions")) {
      if (level === 1) return "Şartlı 1";
      if (level >= 2 && level <= 3) return "Şartlı 2-3";
      if (level >= 4 && level <= 5) return "Şartlı 4-5";
    }
    if (text.includes("kv") || text.includes("kisa vade") || text.includes("short term")) {
      if (level >= 6 && level <= 9) return `KV-${level}`;
    }
    if (text.includes("acik") || text.includes("open") || text.includes("grup") || /\bg\s*\d/.test(text)) {
      if (level >= 1 && level <= 3) return `Açık-${level} (G${level})`;
    }
    return classTypeLabel(value);
  }

  function classTypeLabel(value) {
    const text = classText(value);
    const numbered = text.match(/(?:handikap|handicap|kv|kisa vade|sartli|acik|open|grup|g)\s*[- ]?(\d{1,2})(?!\d)/);
    const level = Number(numbered?.[1]);
    if (text.includes("maiden")) return "Maiden";
    if (text.includes("satis") || text.includes("selling")) return "Satış";
    if (text.includes("handikap") || text.includes("handicap")) return numbered ? `Handikap ${numbered[1]}` : "Handikap";
    if (text.includes("sartli") || text.includes("conditions")) return numbered ? `Şartlı ${numbered[1]}` : "Şartlı";
    if (text.includes("kv") || text.includes("kisa vade") || text.includes("short term")) return level ? `Kısa Vade ${level}` : "Kısa Vade";
    if (text.includes("grup") || text.includes("group")) return level ? `Grup ${level}` : "Grup";
    if (text.includes("acik") || text.includes("open") || /\bg\s*\d/.test(text)) return level ? `Açık-${level} (G${level})` : "Açık";
    return "Diğer";
  }

  function classRank(value) {
    const text = classText(value);
    const numbered = text.match(/(?:handikap|handicap|kv|kisa vade|sartli|acik|open|grup|g)\s*[- ]?(\d{1,2})(?!\d)/);
    const level = Number(numbered?.[1]);
    if (text.includes("maiden")) return 5;
    if (text.includes("satis") || text.includes("selling")) return 10;
    if (text.includes("sartli") || text.includes("conditions")) return level >= 4 ? 18 : level >= 2 ? 16 : level === 1 ? 12 : null;
    if (text.includes("handikap") || text.includes("handicap")) return level >= 21 ? 22 : level >= 16 ? 17 : level >= 13 ? 15 : level >= 1 ? 14 : null;
    if (text.includes("kv") || text.includes("kisa vade") || text.includes("short term")) return level === 6 ? 20 : level === 7 ? 21 : level === 8 ? 23 : level === 9 ? 24 : level ? 20 + level : null;
    if (text.includes("acik") || text.includes("open") || text.includes("grup") || /\bg\s*\d/.test(text)) return level ? 31 + (10 - level) : null;
    return null;
  }

  function createIndex(archive) {
    const index = new Map();
    for (const row of Array.isArray(archive) ? archive : []) {
      const date = String(row?.race_date || row?.raceDate || "").slice(0, 10);
      const rank = classRank(row);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const runners = Array.isArray(row.program?.runners) ? row.program.runners : [];
      const results = new Map((Array.isArray(row.results?.runners) ? row.results.runners : []).map((item) => [Number(item.horseNumber ?? item.no), Number(item.finishPosition)]));
      const hpValues = runners.filter((runner) => runner && !runner.scratched).map((runner) => Number(runner.handicapPoints)).filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
      const middle = Math.floor(hpValues.length / 2);
      const medianHp = hpValues.length ? hpValues.length % 2 ? hpValues[middle] : (hpValues[middle - 1] + hpValues[middle]) / 2 : null;
      const classSignal = rank === null ? null : Math.max(0, Math.min(100, (rank - 5) / 30 * 100));
      const fieldSignal = medianHp === null ? null : Math.max(0, Math.min(100, medianHp));
      const groupStrength = classSignal !== null && fieldSignal !== null ? classSignal * 0.55 + fieldSignal * 0.45 : classSignal ?? fieldSignal;
      for (const runner of runners) {
        if (!runner?.name || runner.scratched) continue;
        const place = results.get(Number(runner.horseNumber ?? runner.no));
        if (!Number.isInteger(place) || place < 1 || place > 20) continue;
        const name = normalizeName(runner.name);
        if (!name) continue;
        const groupFit = groupStrength;
        const starts = index.get(name) || [];
        starts.push({ date, rank, raceType: row.program?.raceType || row.program?.raceCategory || row.program?.title || "", place, groupStrength, groupFit });
        index.set(name, starts);
      }
    }
    for (const starts of index.values()) starts.sort((a, b) => b.date.localeCompare(a.date));
    return index;
  }

  function scoreForHorse(archive, horseName, targetClass, beforeDate) {
    const name = normalizeName(horseName);
    const targetRank = classRank(targetClass);
    if (!name || targetRank === null) return null;
    const cutoff = String(beforeDate || "").slice(0, 10);
    const index = archive instanceof Map ? archive : createIndex(archive);
    const recent = (index.get(name) || []).filter((start) => !cutoff || start.date < cutoff).slice(0, 6);
    if (!recent.length) return null;
    const performances = recent.map(({ rank, place }, index) => {
      const finishScore = Math.max(0, 100 - (place - 1) * 10);
      const classAdjustment = Math.max(-6, Math.min(6, (rank - targetRank) * 0.6));
      const recencyWeight = 1 / (index + 1);
      return { score: Math.max(0, Math.min(100, finishScore + classAdjustment)), weight: recencyWeight };
    });
    const totalWeight = performances.reduce((sum, item) => sum + item.weight, 0);
    const average = performances.reduce((sum, item) => sum + item.score * item.weight, 0) / totalWeight;
    const confidence = Math.min(1, recent.length / 3);
    return Math.round((50 + (average - 50) * confidence) * 10) / 10;
  }

  function classMovementForHorse(archive, horseName, targetClass, beforeDate) {
    const name = normalizeName(horseName);
    const targetRank = classRank(targetClass);
    if (!name || targetRank === null) return null;
    const cutoff = String(beforeDate || "").slice(0, 10);
    const index = archive instanceof Map ? archive : createIndex(archive);
    const previous = (index.get(name) || []).find((start) => (!cutoff || start.date < cutoff) && start.rank !== null);
    if (!previous) return null;
    const difference = targetRank - previous.rank;
    return {
      direction: difference > 0 ? "yükseliş" : difference < 0 ? "düşüş" : "aynı seviye",
      fromType: classTypeLabel(previous.raceType),
      toType: classTypeLabel(targetClass),
      date: previous.date,
      fromRank: previous.rank,
      toRank: targetRank
    };
  }

  function groupFitForHorse(archive, horseName, beforeDate) {
    const name = normalizeName(horseName);
    if (!name) return null;
    const cutoff = String(beforeDate || "").slice(0, 10);
    const index = archive instanceof Map ? archive : createIndex(archive);
    const recent = (index.get(name) || []).filter((start) => (!cutoff || start.date < cutoff) && Number.isFinite(start.groupFit)).slice(0, 6);
    if (!recent.length) return null;
    const weighted = recent.map((start, position) => ({ score: start.groupFit, weight: 1 / (position + 1) }));
    const totalWeight = weighted.reduce((sum, item) => sum + item.weight, 0);
    const average = weighted.reduce((sum, item) => sum + item.score * item.weight, 0) / totalWeight;
    const confidence = recent.length / (recent.length + 3);
    return Math.round((50 + (average - 50) * confidence) * 10) / 10;
  }

  return { normalizeName, classTypeLabel, raceTypeCategory, classRank, createIndex, scoreForHorse, classMovementForHorse, groupFitForHorse };
});
