(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceMarketMovement = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  const NEUTRAL_SCORE = 50;
  const SCALE = 3;
  const MOVE_THRESHOLD = 0.1;

  function finiteOrNull(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : null;
  }

  function round2(value) {
    return Math.round(value * 100) / 100;
  }

  function raceKey(meta, race) {
    const date = String(meta?.date || "").trim();
    const city = String(meta?.city || "").trim().toLocaleUpperCase("tr-TR");
    const no = Number(race?.no) || 0;
    return `${date}|${city}|${no}`;
  }

  function snapshotRace(race, meta) {
    if (!race || !Array.isArray(race.horses)) return null;
    const horses = race.horses
      .map((horse) => ({
        number: Number(horse?.number),
        name: String(horse?.name || ""),
        agf: finiteOrNull(horse?.agf),
        odds: finiteOrNull(horse?.odds)
      }))
      .filter((horse) => Number.isSafeInteger(horse.number) && horse.number > 0 && (horse.agf !== null || horse.odds !== null));
    if (horses.length < 2) return null;
    const takenAt = Number(meta?.takenAt);
    return {
      key: raceKey(meta, race),
      takenAt: Number.isFinite(takenAt) && takenAt > 0 ? takenAt : Date.now(),
      horses
    };
  }

  // Both ratios read "money came in": a shorter price, or a larger pool share.
  function ratioOf(before, after) {
    if (before.odds !== null && after.odds !== null) return before.odds / after.odds;
    if (before.agf !== null && after.agf !== null) return after.agf / before.agf;
    return null;
  }

  function labelOf(move) {
    if (move >= MOVE_THRESHOLD) return "öne geldi";
    if (move <= -MOVE_THRESHOLD) return "geri çekildi";
    return "sabit";
  }

  function compareSnapshots(before, after) {
    if (!before || !after || before.key !== after.key) return null;
    const previous = new Map(before.horses.map((horse) => [horse.number, horse]));
    const rows = [];
    for (const horse of after.horses) {
      const old = previous.get(horse.number);
      if (!old) continue;
      const ratio = ratioOf(old, horse);
      if (ratio === null || !Number.isFinite(ratio) || ratio <= 0) continue;
      const move = Math.log(ratio);
      rows.push({
        number: horse.number,
        name: horse.name,
        beforeAgf: old.agf,
        afterAgf: horse.agf,
        beforeOdds: old.odds,
        afterOdds: horse.odds,
        move: round2(move),
        score: Math.round(NEUTRAL_SCORE + NEUTRAL_SCORE * Math.tanh(SCALE * move)),
        label: labelOf(move)
      });
    }
    if (rows.length < 2) return null;
    rows.sort((a, b) => b.move - a.move || a.number - b.number);
    const steamed = rows.filter((row) => row.label === "öne geldi");
    const drifted = rows.filter((row) => row.label === "geri çekildi");
    return {
      key: after.key,
      rows,
      steamed,
      drifted,
      changed: steamed.length + drifted.length,
      from: before.takenAt,
      to: after.takenAt
    };
  }

  function sameSnapshot(a, b) {
    if (!a || !b) return false;
    if (a.key !== b.key || a.horses.length !== b.horses.length) return false;
    return a.horses.every((horse, index) => {
      const other = b.horses[index];
      return other && horse.number === other.number && horse.agf === other.agf && horse.odds === other.odds;
    });
  }

  function describe(movement, formatOdds) {
    if (!movement || !movement.changed) return "";
    const format = typeof formatOdds === "function" ? formatOdds : (value) => String(value);
    const parts = movement.rows
      .filter((row) => row.label !== "sabit")
      .slice(0, 4)
      .map((row) => {
        const price = row.beforeOdds !== null && row.afterOdds !== null
          ? `oran ${format(row.beforeOdds)} → ${format(row.afterOdds)}`
          : row.beforeAgf !== null && row.afterAgf !== null
            ? `AGF %${row.beforeAgf} → %${row.afterAgf}`
            : "";
        return `#${row.number} ${row.label}${price ? ` (${price})` : ""}`;
      });
    return parts.join(" · ");
  }

  return {
    MOVE_THRESHOLD,
    NEUTRAL_SCORE,
    snapshotRace,
    compareSnapshots,
    sameSnapshot,
    describe,
    raceKey
  };
});
