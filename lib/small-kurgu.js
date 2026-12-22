(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceSmallKurgu = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  // Archive rates are hit rates over the 261 pool scan (155 first / 106 second pools,
  // 2026-09-06..2026-12-06) with the winner mapped by time when the old archive carried
  // finish-order numbers. They are evidence, not a guarantee. The pick ladder matters more
  // than the leg count: at 25 columns the two-leg five-pick plan hits 82.6% (first pool)
  // while the three-leg three-pick plan hits 37.4% at 27 columns.
  const OPTIONS = Object.freeze([
    { key: "2x2", label: "İkili · 2 ayak × 2 at", legCount: 2, picksPerLeg: 2, archive: { first: 42.6, second: 39.6, firstNear: 87.7, secondNear: 85.8 } },
    { key: "2x3", label: "İkili · 2 ayak × 3 at", legCount: 2, picksPerLeg: 3, archive: { first: 60.0, second: 51.9, firstNear: 92.9, secondNear: 92.5 } },
    { key: "2x4", label: "İkili · 2 ayak × 4 at", legCount: 2, picksPerLeg: 4, archive: { first: 72.9, second: 67.0, firstNear: 97.4, secondNear: 94.3 } },
    { key: "2x5", label: "İkili · 2 ayak × 5 at", legCount: 2, picksPerLeg: 5, archive: { first: 82.6, second: 77.4, firstNear: 98.1, secondNear: 96.2 } },
    { key: "2x6", label: "İkili · 2 ayak × 6 at", legCount: 2, picksPerLeg: 6, archive: { first: 91.0, second: 88.7, firstNear: 99.4, secondNear: 100.0 } },
    { key: "3x2", label: "Üçlü · 3 ayak × 2 at", legCount: 3, picksPerLeg: 2, archive: { first: 21.9, second: 19.8, firstNear: 63.2, secondNear: 59.4 } },
    { key: "3x3", label: "Üçlü · 3 ayak × 3 at", legCount: 3, picksPerLeg: 3, archive: { first: 37.4, second: 33.0, firstNear: 80.6, secondNear: 76.4 } },
    { key: "3x3b", label: "Üçlü · 3 ayak × 3 at + 1 banko", legCount: 3, picksPerLeg: 3, banko: true, archive: { first: 25.8, second: 15.1, firstNear: 67.1, secondNear: 68.9 } },
    { key: "3x4", label: "Üçlü · 3 ayak × 4 at", legCount: 3, picksPerLeg: 4, archive: { first: 54.2, second: 55.7, firstNear: 91.0, secondNear: 85.8 } },
    { key: "3x5", label: "Üçlü · 3 ayak × 5 at", legCount: 3, picksPerLeg: 5, archive: { first: 67.1, second: 66.0, firstNear: 95.5, secondNear: 90.6 } },
    { key: "4x2", label: "Dörtlü · 4 ayak × 2 at", legCount: 4, picksPerLeg: 2, archive: { first: 11.0, second: 10.4, firstNear: 42.6, secondNear: 39.6 } },
    { key: "4x3", label: "Dörtlü · 4 ayak × 3 at", legCount: 4, picksPerLeg: 3, archive: { first: 22.6, second: 19.8, firstNear: 63.9, secondNear: 61.3 } },
    { key: "4x4", label: "Dörtlü · 4 ayak × 4 at", legCount: 4, picksPerLeg: 4, archive: { first: 40.0, second: 36.8, firstNear: 80.0, secondNear: 78.3 } },
    { key: "5x2", label: "Beşli · 5 ayak × 2 at", legCount: 5, picksPerLeg: 2, archive: { first: 4.5, second: 2.8, firstNear: 25.8, secondNear: 21.7 } },
    { key: "6x2", label: "Altılı · 6 ayak × 2 at", legCount: 6, picksPerLeg: 2, archive: { first: 0.6, second: 1.9, firstNear: 14.2, secondNear: 6.6 } }
  ]);

  // v330 — KARTA ÖZEL CANLI OLASILIK. `archive` yüzdeleri 261 havuzluk tarihsel taramadır ve
  // bugünkü kartın şansı DEĞİLDİR. Aşağıdaki hesap yalnız bu bültendeki AGF paylarını kullanır:
  // her ayakta seçilen atların AGF kütlesi / ayaktaki toplam AGF kütlesi çarpılır, sonra
  // kupon-optimizer ile aynı piyasa kalibrasyonu (0,75) uygulanır. Piyasa verisi eksikse null.
  const MARKET_CALIBRATION = 0.75;
  const MINIMUM_AGF_MASS = 50;

  function livePlanProbability(plan, picks) {
    const legs = Array.isArray(plan?.legs) ? plan.legs : [];
    const list = Array.isArray(picks) ? picks : [];
    if (!legs.length) return null;
    let product = 1;
    for (const leg of legs) {
      const pick = list.find((item) => Number(item?.no) === Number(leg.no));
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      const values = ranked.map((unit) => Math.max(0, Number(topAgf(unit)) || 0));
      const mass = values.reduce((sum, value) => sum + value, 0);
      if (!(mass >= MINIMUM_AGF_MASS)) return null;
      const covered = values.slice(0, Math.max(1, Number(leg.count) || 1)).reduce((sum, value) => sum + value, 0);
      product *= covered / mass;
    }
    return Math.round(product * MARKET_CALIBRATION * 10000) / 100;
  }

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
    // A shape can only be offered when every chosen leg really has that many horses; otherwise
    // the plan would quietly run on fewer picks while showing the rate of the full shape.
    if (chosen.some(({ pick }) => (Array.isArray(pick.ranked) ? pick.ranked.length : 0) < option.picksPerLeg)) return null;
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
      archive: option.archive,
      liveProbability: livePlanProbability({ legs: chosen.map(({ pick }, index) => ({ no: Number(pick.no), count: counts[index] })) }, picks)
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

  return { OPTIONS, MARKET_CALIBRATION, legCoverage, livePlanProbability, options, planOption, recommended };
});
