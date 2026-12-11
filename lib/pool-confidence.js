(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RacePoolConfidence = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  // A pick-six pool is easier to cover when the market concentrates its AGF on two horses in every
  // leg. 55 is the smallest round cut that still keeps a usable sample (78 of 207 archived pools);
  // the gain holds at every budget and in the out-of-sample date split (AGENTS.md, v197).
  const THRESHOLD = 55;
  const MINIMUM_AGF_MASS = 50;

  // Measured on 1,349 archived races (1.25 TL/column, real planner) on 2026-12-10.
  const MEASURED = Object.freeze({
    date: '2026-12-10',
    races: 1349,
    pools: 207,
    unit: 1.25,
    rows: Object.freeze([
      { budget: 80, concentrated: { pools: 78, fourOrBetter: 50.0 }, diffuse: { pools: 129, fourOrBetter: 24.8 } },
      { budget: 120, concentrated: { pools: 78, fourOrBetter: 57.7 }, diffuse: { pools: 129, fourOrBetter: 28.7 } },
      { budget: 300, concentrated: { pools: 78, fourOrBetter: 71.8 }, diffuse: { pools: 129, fourOrBetter: 41.9 } },
      { budget: 600, concentrated: { pools: 78, fourOrBetter: 78.2 }, diffuse: { pools: 129, fourOrBetter: 48.1 } }
    ])
  });

  function legShare(ranked) {
    const agfs = (Array.isArray(ranked) ? ranked : [])
      .map((selection) => Number(selection?.agf))
      .filter((value) => Number.isFinite(value) && value > 0);
    const mass = agfs.reduce((total, value) => total + value, 0);
    if (agfs.length < 2 || mass < MINIMUM_AGF_MASS) return null;
    const [first, second] = [...agfs].sort((a, b) => b - a);
    return (first + second) / mass * 100;
  }

  function concentration(legs) {
    const shares = (Array.isArray(legs) ? legs : []).map(legShare);
    if (!shares.length || shares.some((share) => share === null)) return null;
    return shares.reduce((total, share) => total + share, 0) / shares.length;
  }

  function referenceRow(budget) {
    const cost = Number(budget);
    if (!Number.isFinite(cost) || cost <= 0) return null;
    return MEASURED.rows.reduce((best, row) => (Math.abs(row.budget - cost) < Math.abs(best.budget - cost) ? row : best), MEASURED.rows[0]);
  }

  function label(legs, budget) {
    const value = concentration(legs);
    if (value === null) return '';
    const row = referenceRow(budget);
    if (!row) return '';
    const key = value >= THRESHOLD ? 'concentrated' : 'diffuse';
    const side = row[key];
    const name = key === 'concentrated' ? 'Piyasa derişik' : 'Piyasa dağınık';
    return `${name} (ilk-2 AGF ort. %${Math.round(value)}) · arşivde ${row.budget} TL'de 4/6+ %${side.fourOrBetter.toFixed(1)} (${side.pools} havuz)`;
  }

  return { THRESHOLD, MINIMUM_AGF_MASS, MEASURED, legShare, concentration, referenceRow, label };
});
