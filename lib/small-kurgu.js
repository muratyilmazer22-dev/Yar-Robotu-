(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceSmallKurgu = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  // Archive rates are hit rates over the full 2026-09-06..2026-12-06 scan (126 first /
  // 98 second pools), with the winner mapped by time when the old archive carried
  // finish-order numbers. They are evidence, not a guarantee.
  const OPTIONS = Object.freeze([
    { key: "2x2", label: "İkili · 2 ayak × 2 at", legCount: 2, picksPerLeg: 2, archive: { first: 38.1, second: 38.8, firstNear: 88.9, secondNear: 84.7 } },
    { key: "2x3", label: "İkili · 2 ayak × 3 at", legCount: 2, picksPerLeg: 3, archive: { first: 53.2, second: 48.0, firstNear: 94.4, secondNear: 90.8 } },
    { key: "3x2", label: "Üçlü · 3 ayak × 2 at", legCount: 3, picksPerLeg: 2, archive: { first: 19.8, second: 17.3, firstNear: 63.5, secondNear: 64.3 } },
    { key: "3x3", label: "Üçlü · 3 ayak × 3 at", legCount: 3, picksPerLeg: 3, archive: { first: 34.9, second: 27.6, firstNear: 79.4, secondNear: 74.5 } },
    { key: "3x3b", label: "Üçlü · 3 ayak × 3 at + 1 banko", legCount: 3, picksPerLeg: 3, banko: true, archive: { first: 19.8, second: 11.2, firstNear: 65.9, secondNear: 66.3 } },
    { key: "4x2", label: "Dörtlü · 4 ayak × 2 at", legCount: 4, picksPerLeg: 2, archive: { first: 11.1, second: 12.2, firstNear: 41.3, secondNear: 36.7 } },
    { key: "4x3", label: "Dörtlü · 4 ayak × 3 at", legCount: 4, picksPerLeg: 3, archive: { first: 22.2, second: 18.4, firstNear: 60.3, secondNear: 56.1 } },
    { key: "5x2", label: "Beşli · 5 ayak × 2 at", legCount: 5, picksPerLeg: 2, archive: { first: 4.8, second: 3.1, firstNear: 24.6, secondNear: 21.4 } },
    { key: "6x2", label: "Altılı · 6 ayak × 2 at", legCount: 6, picksPerLeg: 2, archive: { first: 1.6, second: 1.0, firstNear: 17.5, secondNear: 10.2 } }
  ]);

  function unitAgf(unit) {
    const agf = Number(unit?.agf);
    return Number.isFinite(agf) && agf > 0 ? agf : null;
  }

  function topAgf(unit) {
    const members = Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit];
    const values = members.map(unitAgf).filter((value) => value !== null);
    return values.length ? Math.max(...values) : null;
  }

  function legCoverage(pick, count) {
    const units = Array.isArray(pick?.ranked) ? pick.ranked : [];
    return units
      .map(topAgf)
      .filter((value) => value !== null)
      .sort((a, b) => b - a)
      .slice(0, Math.max(1, count))
      .reduce((sum, value) => sum + value, 0);
  }

  function planOption(picks, option, unit, budget = 0) {
    const price = Number(unit);
    if (!Array.isArray(picks) || picks.length < option.legCount || !Number.isFinite(price) || price <= 0) return null;
    const ordered = picks
      .map((pick, index) => ({
        pick,
        index,
        coverage: legCoverage(pick, option.picksPerLeg),
        leader: topAgf(pick?.ranked?.[0]) || 0
      }))
      .filter((entry) => Array.isArray(entry.pick?.ranked) && entry.pick.ranked.length)
      .sort((a, b) => b.coverage - a.coverage || b.leader - a.leader || a.index - b.index);
    if (ordered.length < option.legCount) return null;
    const chosen = ordered.slice(0, option.legCount).sort((a, b) => Number(a.pick.no) - Number(b.pick.no));
    const counts = chosen.map(({ pick }) => Math.min(option.picksPerLeg, pick.ranked.length));
    let bankoNo = null;
    if (option.banko) {
      const strongest = chosen
        .map((entry, index) => ({ index, agf: topAgf(entry.pick.ranked[0]) || 0 }))
        .sort((a, b) => b.agf - a.agf)[0];
      if (strongest && strongest.agf >= 35) {
        counts[strongest.index] = 1;
        bankoNo = Number(chosen[strongest.index].pick.no);
      }
    }
    const columns = counts.reduce((product, count) => product * count, 1);
    const total = Math.round(columns * price * 100) / 100;
    return {
      key: option.key,
      label: option.label,
      legCount: option.legCount,
      picksPerLeg: option.picksPerLeg,
      bankoNo,
      legs: chosen.map(({ pick }, index) => ({
        no: Number(pick.no),
        count: counts[index],
        horses: pick.ranked.slice(0, counts[index]).map((unitItem) => ({
          number: unitItem.number ?? unitItem.no ?? null,
          name: unitItem.name || ""
        }))
      })),
      counts,
      columns,
      total,
      affordable: !(budget > 0) || total <= budget,
      archive: option.archive
    };
  }

  function options(picks, unit, budget = 0) {
    return OPTIONS.map((option) => planOption(picks, option, unit, budget)).filter(Boolean);
  }

  function recommended(plans) {
    const list = Array.isArray(plans) ? plans : [];
    if (!list.length) return null;
    const affordable = list.filter((plan) => plan.affordable);
    const pool = affordable.length ? affordable : list;
    return [...pool].sort((a, b) => b.archive.first - a.archive.first)[0] || null;
  }

  return { OPTIONS, legCoverage, options, planOption, recommended };
});
