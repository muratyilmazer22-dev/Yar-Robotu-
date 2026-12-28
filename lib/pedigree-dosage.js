(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RacePedigreeDosage = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  const COMPONENTS = ["B", "I", "C", "S", "P"];
  const DEFAULT_DI = 1.5;
  const DEFAULT_CD = 0.3;
  const COVERAGE_WEIGHTS = { sireDosage: 0.5, damsireDosage: 0.2, raceDistance: 0.1, surface: 0.1, age: 0.1 };
  const PROFILES = [
    { name: "Saf Sürat", cdMin: 1.25, diMin: 4, cdDistance: "1000–1200 m", diDistance: "800–1300 m" },
    { name: "Sürat – Kısa Orta", cdMin: 0.75, cdMax: 1.25, diMin: 2.5, diMax: 4, cdDistance: "1300–1500 m", diDistance: "1200–1600 m" },
    { name: "Klasik Miler", cdMin: 0.25, cdMax: 0.75, diMin: 1.5, diMax: 2.5, cdDistance: "1600–1900 m", diDistance: "1400–2000 m" },
    { name: "Klasik – Orta Uzun", cdMin: -0.25, cdMax: 0.25, diMin: 1, diMax: 1.5, cdDistance: "2000–2200 m", diDistance: "1800–2400 m" },
    { name: "Uzun Mesafe / Stayer", cdMax: -0.25, diMax: 1, cdDistance: "2400 m ve üzeri", diDistance: "2100–3000+ m" }
  ];
  const FIELD_ALIASES = {
    B: ["B", "brilliant", "brilliance"],
    I: ["I", "intermediate"],
    C: ["C", "classic", "classical"],
    S: ["S", "stout", "stamina"],
    P: ["P", "professional", "pro stamina"]
  };

  function normalizeName(value) {
    return String(value || "")
      .trim()
      .replace(/\[[A-Z/ ]+\]/gi, " ")
      .replace(/\s*\([A-Z]{2,4}\)\s*$/gi, " ")
      .replace(/(?:\s+[a-z]{1,2})+$/, " ")
      .replace(/^(?:(?:G[1-4]|CH)\.?\s+)+/i, " ")
      .replace(/[İı]/g, "I")
      .replace(/[Şş]/g, "S")
      .replace(/[Ğğ]/g, "G")
      .replace(/[Üü]/g, "U")
      .replace(/[Öö]/g, "O")
      .replace(/[Çç]/g, "C")
      .toUpperCase()
      .replace(/[\s.'’\-–—]/g, "");
  }

  function normalizeNames(value) {
    return String(value || "").split(/\r?\n|\s\|\s/).map((name) => normalizeName(name)).filter(Boolean);
  }

  function getComponent(profile, key) {
    const aliases = FIELD_ALIASES[key];
    for (const alias of aliases) {
      const matchedKey = Object.keys(profile || {}).find((candidate) => candidate.toLocaleLowerCase("en-US") === alias.toLocaleLowerCase("en-US"));
      if (matchedKey !== undefined && profile[matchedKey] !== "" && profile[matchedKey] !== null) {
        const number = Number(profile[matchedKey]);
        if (Number.isFinite(number) && number >= 0) return number;
      }
    }
    return null;
  }

  function recordFrom(name, profile, source, priority) {
    if (!name || !profile || typeof profile !== "object" || Array.isArray(profile)) return null;
    const sourcePoints = profile.points || profile.dosage || profile.dosagePoints || profile;
    const points = Object.fromEntries(COMPONENTS.map((key) => [key, getComponent(sourcePoints, key)]));
    const present = COMPONENTS.filter((key) => points[key] !== null).length;
    if (!present || !COMPONENTS.some((key) => Number(points[key]) > 0)) return null;
    return { name: String(name).trim(), key: normalizeName(name), points, present, source, priority };
  }

  function addProfileContainer(records, container, source, priority) {
    if (!container || typeof container !== "object") return;
    if (container instanceof Map) {
      for (const [name, profile] of container.entries()) {
        const candidate = recordFrom(name, profile, source, priority);
        if (candidate) records.push(candidate);
      }
      return;
    }
    const entries = Array.isArray(container)
      ? container.map((entry) => [entry?.name || entry?.stallion || entry?.horse || entry?.aygir, entry])
      : Object.entries(container);
    for (const [name, profile] of entries) {
      const candidate = recordFrom(name || profile?.name || profile?.stallion || profile?.horse || profile?.aygir, profile, source, priority);
      if (candidate) records.push(candidate);
    }
  }

  function parseMemoryContent(content, records) {
    const text = String(content || "").trim();
    if (!text) return;
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) addProfileContainer(records, parsed, "Soykütük DNA hafızası", 0);
      else if (parsed && typeof parsed === "object") {
        const nested = parsed.profiles || parsed.chefDeRace || parsed.chefs || parsed.stallions || parsed.records || parsed.entries;
        if (nested) addProfileContainer(records, nested, "Soykütük DNA hafızası", 0);
        else if (parsed.name || parsed.stallion || parsed.horse || parsed.aygir) {
          const candidate = recordFrom(parsed.name || parsed.stallion || parsed.horse || parsed.aygir, parsed, "Soykütük DNA hafızası", 0);
          if (candidate) records.push(candidate);
        } else addProfileContainer(records, parsed, "Soykütük DNA hafızası", 0);
      }
      return;
    } catch { /* JSON değil: aşağıda satır satır okunur */ }

    for (const line of text.split(/\r?\n/)) {
      const labeled = line.match(/^\s*(.+?)\s*(?:\||;|,)\s*B\s*[:=]\s*(-?\d+(?:[.,]\d+)?)\s*[,;| ]+\s*I\s*[:=]\s*(-?\d+(?:[.,]\d+)?)\s*[,;| ]+\s*C\s*[:=]\s*(-?\d+(?:[.,]\d+)?)\s*[,;| ]+\s*S\s*[:=]\s*(-?\d+(?:[.,]\d+)?)\s*[,;| ]+\s*P\s*[:=]\s*(-?\d+(?:[.,]\d+)?)\s*$/i);
      const compact = line.match(/^\s*(.+?)\s*(?:\||;)\s*(-?\d+(?:[.,]\d+)?)\s*[,;|]\s*(-?\d+(?:[.,]\d+)?)\s*[,;|]\s*(-?\d+(?:[.,]\d+)?)\s*[,;|]\s*(-?\d+(?:[.,]\d+)?)\s*[,;|]\s*(-?\d+(?:[.,]\d+)?)\s*$/);
      const match = labeled || compact;
      if (!match) continue;
      const values = match.slice(2).map((value) => Number(String(value).replace(",", ".")));
      const candidate = recordFrom(match[1], Object.fromEntries(COMPONENTS.map((key, index) => [key, values[index]])), "Soykütük DNA hafızası", 0);
      if (candidate) records.push(candidate);
    }
  }

  function hasVerifiedPedigreeSource(note) {
    const contentSource = String(note?.content || "").match(/(?:kaynak|source)\s*[:=]\s*(https:\/\/[^\s"'<>]+)/i)?.[1];
    const candidate = String(note?.sourceUrl || contentSource || "").trim();
    if (!candidate || candidate.length > 2048) return false;
    try {
      const url = new URL(candidate);
      return url.protocol === "https:" && !url.username && !url.password && (url.hostname === "tjk.org" || url.hostname.endsWith(".tjk.org"));
    } catch {
      return false;
    }
  }

  function createIndex(memoryNotes = [], fallbackDatabase = {}) {
    const records = [];
    for (const note of Array.isArray(memoryNotes) ? memoryNotes : []) {
      if (!note || typeof note !== "object" || !hasVerifiedPedigreeSource(note)) continue;
      const category = String(note.category || "").toLocaleLowerCase("tr-TR");
      const heading = String(note.title || note.name || "").toLocaleLowerCase("tr-TR");
      const categoryKey = normalizeName(category);
      if (category !== "pedigree" && categoryKey !== "SOYKUTUKDNA" && !heading.includes("soykütük dna") && !heading.includes("soykutuk dna")) continue;
      parseMemoryContent(note.content, records);
    }
    const fallbackSource = "chefDeRace veri tabanı";
    if (fallbackDatabase && typeof fallbackDatabase === "object") {
      addProfileContainer(records, fallbackDatabase.chefDeRace || fallbackDatabase.chefs || fallbackDatabase.stallions, fallbackSource, 1);
      addProfileContainer(records, fallbackDatabase.profiles, fallbackSource, 1);
      addProfileContainer(records, fallbackDatabase, fallbackSource, 1);
    }
    const index = new Map();
    for (const record of records) {
      if (!record.key) continue;
      const previous = index.get(record.key);
      if (!previous || record.priority < previous.priority) index.set(record.key, record);
    }
    return index;
  }

  function matchRecord(index, name) {
    const query = normalizeName(name);
    if (!query || !(index instanceof Map)) return null;
    // Yalnız tam ad eşleşir (ön ek, ülke ve tip etiketleri normalizeName'de temizlenir). Alt dizi
    // eşleşmesi GALILEO GOLD'a GALILEO'nun dozajını yazıyordu: başka aygırın verisi uydurmadır.
    return index.get(query) || null;
  }

  function calculateDosage(record) {
    const values = Object.fromEntries(COMPONENTS.map((key) => [key, Number(record?.points?.[key]) || 0]));
    const totalPoints = COMPONENTS.reduce((sum, key) => sum + values[key], 0);
    const denominator = values.C / 2 + values.S + values.P;
    const di = denominator > 0 ? (values.B + values.I + values.C / 2) / denominator : 9.99;
    const cd = totalPoints > 0 ? (2 * values.B + values.I - values.S - 2 * values.P) / totalPoints : null;
    return {
      points: values,
      totalPoints,
      di: Number.isFinite(di) ? di : null,
      cd: Number.isFinite(cd) ? cd : null,
      dataCoverage: Math.round((Number(record?.present || 0) / COMPONENTS.length) * 100)
    };
  }

  function isStaminaOnlyDosage(dosage) {
    const points = dosage?.points;
    if (!points || !(Number(dosage?.totalPoints) > 0)) return false;
    return Number(points.B) === 0 && Number(points.I) === 0 && Number(points.C) === 0
      && (Number(points.S) > 0 || Number(points.P) > 0);
  }

  function classifyDI(di) {
    const value = Number(di);
    if (!Number.isFinite(value)) return null;
    return PROFILES.find((profile) => (profile.diMin === undefined || value >= profile.diMin) && (profile.diMax === undefined || value < profile.diMax)) || null;
  }

  function classifyCD(cd) {
    const value = Number(cd);
    if (!Number.isFinite(value)) return null;
    return PROFILES.find((profile) => (profile.cdMin === undefined || value >= profile.cdMin) && (profile.cdMax === undefined || value < profile.cdMax)) || null;
  }

  function distancePenaltyScore(deviation, directionFactor = 1) {
    if (deviation === null || deviation === undefined || deviation === "") return null;
    const distance = Number(deviation);
    if (!Number.isFinite(distance) || distance < 0) return null;
    if (distance <= 200) return 100;
    if (distance <= 400) {
      const progress = (distance - 200) / 200;
      const smoothProgress = progress * progress * (3 - 2 * progress);
      return 100 - 15 * smoothProgress;
    }
    const adjustedTail = (distance - 400) * Number(directionFactor || 1);
    return 85 * Math.exp(-((adjustedTail / 600) ** 2));
  }

  function evaluateHorse(index, horse = {}, race = {}) {
    const sireName = String(horse.sire || "").trim();
    const damsireName = String(horse.damSire || "").trim();
    const sireRecord = matchRecord(index, sireName);
    const damsireRecord = matchRecord(index, damsireName);
    const damsireDosage = damsireRecord ? calculateDosage(damsireRecord) : null;
    const calculatedSireDosage = sireRecord ? calculateDosage(sireRecord) : null;
    const staminaOnly = isStaminaOnlyDosage(calculatedSireDosage);
    const profileMatched = Boolean(calculatedSireDosage && calculatedSireDosage.di !== null && calculatedSireDosage.cd !== null);
    const sireDosage = profileMatched
      ? calculatedSireDosage
      : { points: calculatedSireDosage?.points || null, totalPoints: calculatedSireDosage?.totalPoints || 0, di: DEFAULT_DI, cd: DEFAULT_CD, dataCoverage: calculatedSireDosage?.dataCoverage || 0 };
    const staminaProfile = PROFILES[PROFILES.length - 1];
    const cdClass = staminaOnly ? staminaProfile : classifyCD(sireDosage.cd);
    const diClass = staminaOnly ? staminaProfile : classifyDI(sireDosage.di);
    const classesAgree = profileMatched ? (staminaOnly ? true : Boolean(cdClass && diClass && cdClass.name === diClass.name)) : null;
    const rawIdealDistance = staminaOnly ? 2200 : 2050 - 550 * sireDosage.cd;
    const damsireCorrection = staminaOnly ? 0 : sireDosage.di > 3.5 && damsireDosage?.di !== null && damsireDosage?.di < 1 ? 150 : 0;
    const idealDistance = rawIdealDistance + damsireCorrection;
    const baseRaceDistance = Number(race.distance);
    const surfaceText = String(race.surface || "").toLocaleLowerCase("tr-TR");
    const conditionText = String(race.trackCondition || race.condition || "").toLocaleLowerCase("tr-TR");
    const normalizedSurface = surfaceText.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i");
    const normalizedCondition = conditionText.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i");
    const heavyTurf = /cim|turf|grass/.test(normalizedSurface) && /agir|yumusak|heavy|soft/.test(normalizedCondition);
    const synthetic = /sentetik|polytrack|tapeta|synthetic|\baw\b/.test(normalizedSurface);
    const surfaceDistanceAdjustment = synthetic || heavyTurf ? 150 : 0;
    const adjustedRaceDistance = Number.isFinite(baseRaceDistance) && baseRaceDistance > 0 ? baseRaceDistance + surfaceDistanceAdjustment : null;
    const rawDeviation = adjustedRaceDistance === null ? null : Math.abs(adjustedRaceDistance - idealDistance);
    const directionFactor = rawDeviation > 400 ? adjustedRaceDistance > idealDistance ? 1.5 : 0.75 : 1;
    const effectiveDeviation = rawDeviation === null
      ? null
      : rawDeviation <= 400 ? rawDeviation : 400 + (rawDeviation - 400) * directionFactor;
    const rawSuitability = distancePenaltyScore(rawDeviation, directionFactor);
    const agreementAdjustedSuitability = rawSuitability === null
      ? null
      : 100 - (100 - rawSuitability) * (classesAgree === false ? 0.7 : 1);
    const age = Number.parseInt(String(horse.age || "").match(/\d+/)?.[0] || "", 10);
    const parsedRaceMonth = Number(String(race.date || "").slice(5, 7));
    const raceMonth = Number.isInteger(parsedRaceMonth) && parsedRaceMonth >= 1 && parsedRaceMonth <= 12 ? parsedRaceMonth : null;
    const breedContext = [race.breed, race.raceType, race.raceCategory, race.type, race.title].filter(Boolean).join(" ").toLocaleLowerCase("tr-TR");
    const isEnglishThoroughbred = /ingiliz|thoroughbred|\btb\b/.test(breedContext);
    const juvenileFactor = age === 2 && isEnglishThoroughbred && baseRaceDistance >= 1000 && baseRaceDistance <= 1400 && raceMonth !== null && raceMonth <= 11 ? 0.2 : 1;
    const lowConfidence = profileMatched && sireDosage.totalPoints < 8;
    const dosageConfidenceFactor = lowConfidence ? 0.5 : 1;
    const confidenceFactor = juvenileFactor * dosageConfidenceFactor;
    const distanceSuitability = agreementAdjustedSuitability === null
      ? null
      : 100 - (100 - agreementAdjustedSuitability) * confidenceFactor;
    const dataCoverage = Math.round(
      sireDosage.dataCoverage * COVERAGE_WEIGHTS.sireDosage
      + (damsireDosage?.dataCoverage || 0) * COVERAGE_WEIGHTS.damsireDosage
      + (Number.isFinite(baseRaceDistance) && baseRaceDistance > 0 ? COVERAGE_WEIGHTS.raceDistance * 100 : 0)
      + (surfaceText ? COVERAGE_WEIGHTS.surface * 100 : 0)
      + (Number.isFinite(age) ? COVERAGE_WEIGHTS.age * 100 : 0)
    );
    const status = !profileMatched
      ? "Dozaj kaydı yok"
      : staminaOnly
        ? "Eşleşti · dayanıklılık profili (S/P ağırlıklı)"
        : lowConfidence
          ? "Tahmini - düşük güven"
          : classesAgree
            ? "Eşleşti · DI/CD sınıfı tutarlı"
            : "Eşleşti · DI/CD sınıfı farklı";

    return {
      matched: profileMatched,
      staminaOnly,
      pedigreeScore: !profileMatched || distanceSuitability === null ? null : Math.round(distanceSuitability * 10) / 10,
      status,
      source: sireRecord?.source || "Kayıt yok",
      sireRecordName: sireRecord?.name || null,
      damsireRecordName: damsireRecord?.name || null,
      // Dozaj kaydı olmayan aygır için varsayılan DI/CD ve ideal mesafe veri gibi yayınlanmaz.
      di: profileMatched ? sireDosage.di : null,
      cd: profileMatched ? sireDosage.cd : null,
      dp: sireDosage.totalPoints,
      points: sireDosage.points,
      totalPoints: sireDosage.totalPoints,
      componentCoverage: sireRecord ? `${sireRecord.present}/5` : "0/5",
      lowConfidence,
      dataCoverage,
      diClass: profileMatched ? diClass?.name || null : null,
      cdClass: profileMatched ? cdClass?.name || null : null,
      classesAgree,
      diDistanceRange: profileMatched ? diClass?.diDistance || null : null,
      cdDistanceRange: profileMatched ? cdClass?.cdDistance || null : null,
      idealDistance: profileMatched ? Math.round(idealDistance) : null,
      rawIdealDistance: profileMatched ? Math.round(rawIdealDistance) : null,
      damsireCorrection,
      adjustedRaceDistance: adjustedRaceDistance === null ? null : Math.round(adjustedRaceDistance),
      surfaceDistanceAdjustment,
      rawDeviation: !profileMatched || rawDeviation === null ? null : Math.round(rawDeviation),
      effectiveDeviation: !profileMatched || effectiveDeviation === null ? null : Math.round(effectiveDeviation),
      rawSuitability: !profileMatched || rawSuitability === null ? null : Math.round(rawSuitability * 10) / 10,
      confidenceAdjustedSuitability: !profileMatched || agreementAdjustedSuitability === null ? null : Math.round(agreementAdjustedSuitability * 10) / 10,
      distanceSuitability: !profileMatched || distanceSuitability === null ? null : Math.round(distanceSuitability * 10) / 10,
      directionFactor,
      dosageConfidenceFactor,
      juvenileFactor,
      confidenceFactor,
      sireMatched: Boolean(sireRecord),
      damsireMatched: Boolean(damsireRecord),
      missingAncestors: [
        ...(!sireRecord && sireName ? [{ name: sireName, role: "baba" }] : []),
        ...(!damsireRecord && damsireName ? [{ name: damsireName, role: "kısrak babası" }] : [])
      ]
    };
  }

  function collectMissingAncestors(analyses) {
    const missing = new Map();
    for (const analysis of Array.isArray(analyses) ? analyses : []) {
      for (const ancestor of analysis?.missingAncestors || []) {
        const key = normalizeName(ancestor.name);
        if (!key) continue;
        const entry = missing.get(key) || { name: ancestor.name, roles: new Set() };
        entry.roles.add(ancestor.role);
        missing.set(key, entry);
      }
    }
    return [...missing.values()].sort((a, b) => a.name.localeCompare(b.name, "tr-TR")).map((entry) => ({ ...entry, roles: [...entry.roles] }));
  }

  return { COMPONENTS, PROFILES, DEFAULT_DI, DEFAULT_CD, COVERAGE_WEIGHTS, normalizeName, normalizeNames, createIndex, matchRecord, calculateDosage, classifyDI, classifyCD, distancePenaltyScore, evaluateHorse, collectMissingAncestors };
});
