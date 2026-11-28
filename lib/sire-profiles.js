(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceSireProfiles = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  const NEUTRAL_COEFFICIENT = 0.5;
  const ANCESTOR_WEIGHTS = { sire: 0.65, damSire: 0.35 };

  function normalizeName(value) {
    return String(value || "")
      .toLocaleUpperCase("tr-TR")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Z0-9]+/g, " ")
      .trim()
      .replace(/\s+/g, " ");
  }

  function normalizeSurface(value) {
    const surface = normalizeName(value);
    if (/^(CIM|TURF|GRASS)(?:\s|$)/.test(surface)) return "cim";
    if (/^(KUM|DIRT|SAND)(?:\s|$)/.test(surface)) return "kum";
    if (/^(SENTETIK|SYNTHETIC|AW|POLYTRACK|TAPETA)(?:\s|$)/.test(surface)) return "sentetik";
    return "";
  }

  function distanceBand(distance) {
    const value = Number(distance);
    if (!Number.isFinite(value) || value <= 0) return "";
    if (value <= 1300) return "kisa";
    if (value < 1800) return "orta";
    return "uzun";
  }

  function validCoefficient(value) {
    if (value === null || value === undefined || value === "") return null;
    const coefficient = Number(value);
    return Number.isFinite(coefficient) && coefficient >= 0 && coefficient <= 1 ? coefficient : null;
  }

  function hasProfileData(profile) {
    return [profile?.surfaces, profile?.distances].some((axis) => axis && typeof axis === "object"
      && Object.values(axis).some((value) => validCoefficient(value) !== null));
  }

  function createIndex(database) {
    const index = new Map();
    const profiles = database && typeof database === "object" && database.profiles && typeof database.profiles === "object"
      ? database.profiles
      : {};
    for (const [name, profile] of Object.entries(profiles)) {
      const key = normalizeName(name);
      if (!key || !profile || typeof profile !== "object" || Array.isArray(profile) || !hasProfileData(profile)) continue;
      if (!index.has(key)) index.set(key, profile);
    }
    return index;
  }

  function scoreForAncestor(index, name, surface, distance) {
    if (!(index instanceof Map)) return NEUTRAL_COEFFICIENT;
    const profile = index.get(normalizeName(name));
    if (!profile) return NEUTRAL_COEFFICIENT;
    const surfaceKey = normalizeSurface(surface);
    const distanceKey = distanceBand(distance);
    if (!surfaceKey || !distanceKey) return NEUTRAL_COEFFICIENT;
    const surfaceCoefficient = validCoefficient(profile.surfaces?.[surfaceKey]) ?? NEUTRAL_COEFFICIENT;
    const distanceCoefficient = validCoefficient(profile.distances?.[distanceKey]) ?? NEUTRAL_COEFFICIENT;
    return Math.sqrt(surfaceCoefficient * distanceCoefficient);
  }

  function parseOrigin(origin) {
    const parts = String(origin || "").split(/\s*[-–—]\s*/);
    const damLine = parts.slice(1).join(" - ").split(/\s*\/\s*/);
    return {
      sire: (parts[0] || "").trim(),
      damSire: (damLine.slice(1).join(" / ") || "").trim()
    };
  }

  function horseAncestors(horse) {
    const parsed = parseOrigin(horse?.origin);
    return {
      sire: String(horse?.sire || parsed.sire || "").trim(),
      damSire: String(horse?.damSire || parsed.damSire || "").trim()
    };
  }

  function scoreForHorse(index, horse, context = {}) {
    if (!(index instanceof Map) || !normalizeSurface(context.surface) || !distanceBand(context.distance)) return null;
    const ancestors = horseAncestors(horse);
    const sireKnown = Boolean(index.has(normalizeName(ancestors.sire)) && normalizeName(ancestors.sire));
    const damSireKnown = Boolean(index.has(normalizeName(ancestors.damSire)) && normalizeName(ancestors.damSire));
    if (!sireKnown && !damSireKnown) return null;
    const sireScore = scoreForAncestor(index, ancestors.sire, context.surface, context.distance);
    const damSireScore = scoreForAncestor(index, ancestors.damSire, context.surface, context.distance);
    const weightedScore = (sireScore * ANCESTOR_WEIGHTS.sire + damSireScore * ANCESTOR_WEIGHTS.damSire) * 100;
    return Math.round(weightedScore * 10) / 10;
  }

  function collectUnknownAncestors(index, races) {
    const unknown = new Map();
    for (const race of Array.isArray(races) ? races : []) {
      for (const horse of Array.isArray(race?.horses) ? race.horses : []) {
        const ancestors = horseAncestors(horse);
        for (const role of ["sire", "damSire"]) {
          const displayName = ancestors[role].slice(0, 100);
          const normalizedName = normalizeName(displayName);
          if (!normalizedName || index?.has?.(normalizedName)) continue;
          const existing = unknown.get(normalizedName);
          if (existing) {
            if (!existing.roles.includes(role)) existing.roles.push(role);
          } else {
            unknown.set(normalizedName, { normalizedName, displayName, roles: [role] });
          }
        }
      }
    }
    return [...unknown.values()].sort((a, b) => a.normalizedName.localeCompare(b.normalizedName, "tr"));
  }

  return {
    NEUTRAL_COEFFICIENT,
    ANCESTOR_WEIGHTS,
    normalizeName,
    normalizeSurface,
    distanceBand,
    createIndex,
    scoreForAncestor,
    scoreForHorse,
    collectUnknownAncestors
  };
});
