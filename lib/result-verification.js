(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceResultVerification = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  const REASONS = Object.freeze({
    duplicateRace: "duplicate_race_number",
    duplicateNumber: "duplicate_horse_number",
    missingNumber: "missing_horse_number",
    noWinner: "no_finish_order",
    noHorses: "no_runners"
  });

  const REASON_TEXT = Object.freeze({
    [REASONS.duplicateRace]: "aynı koşu numarası birden fazla kez okundu",
    [REASONS.duplicateNumber]: "at numarası tekrar etti, en iyi dereceye sahip satır tutuldu",
    [REASONS.missingNumber]: "at numarası okunamayan satır atlandı",
    [REASONS.noWinner]: "bitiriş sırası okunamadı",
    [REASONS.noHorses]: "at satırı okunamadı"
  });

  const toNumber = (value) => {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : null;
  };
  const toPlace = (value) => {
    const place = Number(value);
    return Number.isSafeInteger(place) && place > 0 ? place : null;
  };

  // A race is usable for comparison when at least one runner carries a finish place and a
  // horse number. Duplicated numbers (coupled entries, repeated rows) keep the best place
  // instead of dropping the whole race, which used to discard every race of a paste.
  function normalizeRace(race) {
    const horses = Array.isArray(race?.horses) ? race.horses : [];
    const byNumber = new Map();
    let duplicateNumbers = 0;
    let withoutNumber = 0;
    for (const horse of horses) {
      const number = toNumber(horse?.number);
      if (!number) {
        withoutNumber += 1;
        continue;
      }
      const place = toPlace(horse?.place);
      const candidate = { ...horse, number, place };
      const existing = byNumber.get(number);
      if (!existing) {
        byNumber.set(number, candidate);
        continue;
      }
      duplicateNumbers += 1;
      const existingPlace = existing.place ?? Number.POSITIVE_INFINITY;
      const candidatePlace = candidate.place ?? Number.POSITIVE_INFINITY;
      if (candidatePlace < existingPlace) byNumber.set(number, candidate);
    }
    const runners = [...byNumber.values()];
    const winners = runners.filter((horse) => horse.place === 1);
    const reasons = [];
    if (duplicateNumbers) reasons.push(REASONS.duplicateNumber);
    if (withoutNumber) reasons.push(REASONS.missingNumber);
    if (!runners.length) reasons.push(REASONS.noHorses);
    else if (!winners.length) reasons.push(REASONS.noWinner);
    return {
      race: { ...race, horses: runners },
      usable: runners.length > 0 && winners.length > 0,
      reasons,
      winner: winners[0] || null,
      deadHeat: winners.length > 1
    };
  }

  // Pastes that carry two result blocks (for example two racecourses on the same day) repeat
  // the race numbers. Keep the richest occurrence of each number instead of dropping both.
  function verifyParsedRaces(races) {
    const list = Array.isArray(races) ? races : [];
    const groups = new Map();
    const unnumbered = [];
    for (const race of list) {
      const no = toNumber(race?.no);
      if (!no) {
        unnumbered.push(race);
        continue;
      }
      const bucket = groups.get(no) || [];
      bucket.push(race);
      groups.set(no, bucket);
    }
    const verified = [];
    const excluded = [];
    const orderedNumbers = [...groups.keys()].sort((a, b) => a - b);
    for (const no of orderedNumbers) {
      const bucket = groups.get(no);
      const normalized = bucket.map((race) => normalizeRace(race));
      const ranked = [...normalized].sort((a, b) => {
        const usableDelta = Number(b.usable) - Number(a.usable);
        if (usableDelta) return usableDelta;
        return b.race.horses.length - a.race.horses.length;
      });
      const chosen = ranked[0];
      if (!chosen.usable) {
        excluded.push({ no, reasons: chosen.reasons });
        continue;
      }
      if (bucket.length > 1) chosen.reasons = [...chosen.reasons, REASONS.duplicateRace];
      verified.push({ ...chosen.race, no, verification: { reasons: chosen.reasons, deadHeat: chosen.deadHeat } });
      const dropped = ranked.slice(1).filter((entry) => entry.usable);
      if (dropped.length) excluded.push({ no, reasons: [REASONS.duplicateRace], dropped: dropped.length });
    }
    for (const race of unnumbered) {
      const normalized = normalizeRace(race);
      if (normalized.usable) verified.push({ ...normalized.race, verification: { reasons: normalized.reasons, deadHeat: normalized.deadHeat } });
      else excluded.push({ no: null, reasons: normalized.reasons });
    }
    return {
      races: verified,
      excluded,
      horseCount: verified.reduce((sum, race) => sum + race.horses.length, 0),
      summary: describe(verified, excluded)
    };
  }

  function describe(verified, excluded) {
    if (!verified.length && !excluded.length) return "";
    const notes = [];
    const counts = new Map();
    for (const entry of excluded) {
      for (const reason of entry.reasons || []) counts.set(reason, (counts.get(reason) || 0) + 1);
    }
    const detail = [...counts.entries()]
      .map(([reason, count]) => `${count} koşuda ${REASON_TEXT[reason] || reason}`)
      .join("; ");
    if (verified.length && excluded.length) notes.push(`${verified.length} koşu karşılaştırmaya alındı, ${excluded.length} koşu yalnızca arşive yazıldı${detail ? ` (${detail})` : ""}.`);
    else if (verified.length) notes.push(`${verified.length} koşu karşılaştırmaya alındı.`);
    else notes.push(`Hiçbir koşu karşılaştırmaya alınamadı${detail ? `: ${detail}` : ""}.`);
    const duplicates = verified.filter((race) => race.verification?.reasons?.includes(REASONS.duplicateNumber)).length;
    if (duplicates) notes.push(`${duplicates} koşuda tekrar eden at numarası en iyi dereceye göre birleştirildi.`);
    const deadHeats = verified.filter((race) => race.verification?.deadHeat).length;
    if (deadHeats) notes.push(`${deadHeats} koşuda birden fazla at birinci göründü; ilk satır kazanan sayıldı.`);
    return notes.join(" ");
  }

  return { verifyParsedRaces, normalizeRace, REASONS, REASON_TEXT };
});
