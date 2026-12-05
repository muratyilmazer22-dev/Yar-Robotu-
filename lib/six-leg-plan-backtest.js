const { sameSelection } = require('./ekuri');
const { getFlexibleCouponPlan, getSixHunterPlan } = require('./coupon-optimizer');

const LEG_SETS = Object.freeze([
  { key: 'first', label: 'Birinci Altılı', legs: [1, 2, 3, 4, 5, 6] },
  { key: 'second', label: 'İkinci Altılı', legs: [3, 4, 5, 6, 7, 8] }
]);
const DEFAULT_BUDGETS = Object.freeze([80, 120, 180, 300, 1286.25]);

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round((Number(value) || 0) * factor) / factor;
}

function groupPools(racePlanIndex) {
  const entries = racePlanIndex instanceof Map ? [...racePlanIndex.values()] : [...(racePlanIndex || [])];
  const grouped = new Map();
  for (const race of entries) {
    const date = String(race?.date || '').slice(0, 10);
    const city = String(race?.city || '').trim();
    const raceNo = Number(race?.no);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !city || !Number.isSafeInteger(raceNo) || raceNo < 1) continue;
    const key = `${date}|${city.toLocaleLowerCase('tr-TR')}`;
    const day = grouped.get(key) || { date, city, races: new Map() };
    day.races.set(raceNo, race);
    grouped.set(key, day);
  }
  return [...grouped.values()];
}

function planFor(mode, picks, budget, unit) {
  return mode === 'sixHunter'
    ? getSixHunterPlan(picks, budget, unit)
    : getFlexibleCouponPlan(picks, budget, unit);
}

function evaluatePool(pool, legs, mode, budget, unit) {
  const picks = legs.map((raceNo) => pool.races.get(raceNo));
  if (picks.some((pick) => !pick || !Array.isArray(pick.ranked) || !pick.ranked.length || !pick.winner)) return null;
  const plan = planFor(mode, picks, budget, unit);
  if (!plan || plan.error || !Array.isArray(plan.counts) || plan.counts.length !== picks.length) return null;
  const legHits = picks.map((pick, index) => {
    const selected = pick.ranked.slice(0, plan.counts[index]).flatMap((selection) => selection.members?.length ? selection.members : [selection]);
    return selected.some((horse) => sameSelection(horse, pick.winner)) ? 1 : 0;
  });
  return {
    date: pool.date,
    city: pool.city,
    legHits,
    hits: legHits.reduce((total, hit) => total + hit, 0),
    columns: Number(plan.columns) || 0,
    total: Number(plan.total) || 0,
    sixLegProbability: Number.isFinite(Number(plan.sixLegProbability)) ? Number(plan.sixLegProbability) : null,
    budgetCoverageLimited: Boolean(plan.budgetCoverageLimited)
  };
}

function summarize(eligiblePools, legs, mode, budget, unit) {
  const rows = eligiblePools.map((pool) => evaluatePool(pool, legs, mode, budget, unit)).filter(Boolean);
  const poolCount = rows.length;
  const sixOfSix = rows.filter((row) => row.hits === 6).length;
  const fiveOfSix = rows.filter((row) => row.hits === 5).length;
  const fourOfSix = rows.filter((row) => row.hits === 4).length;
  const threeOrLess = rows.filter((row) => row.hits <= 3).length;
  const totalHits = rows.reduce((total, row) => total + row.hits, 0);
  const totalCost = rows.reduce((total, row) => total + row.total, 0);
  const estimated = rows.filter((row) => Number.isFinite(row.sixLegProbability)).map((row) => row.sixLegProbability);
  const averageEstimated = estimated.length ? estimated.reduce((total, value) => total + value, 0) / estimated.length : null;
  return {
    mode,
    budget,
    pools: poolCount,
    skippedPools: eligiblePools.length - poolCount,
    sixOfSix,
    fiveOfSix,
    fourOfSix,
    threeOrLess,
    sixOfSixRate: poolCount ? round(sixOfSix / poolCount * 100, 1) : null,
    fiveOrBetterRate: poolCount ? round((sixOfSix + fiveOfSix) / poolCount * 100, 1) : null,
    fourOrBetterRate: poolCount ? round((sixOfSix + fiveOfSix + fourOfSix) / poolCount * 100, 1) : null,
    averageHits: poolCount ? round(totalHits / poolCount, 2) : null,
    averageColumns: poolCount ? round(rows.reduce((total, row) => total + row.columns, 0) / poolCount, 1) : null,
    averageCost: poolCount ? round(totalCost / poolCount, 2) : null,
    totalCost: round(totalCost, 2),
    budgetUsage: budget > 0 && poolCount ? round(totalCost / poolCount / budget * 100, 1) : null,
    averageSixLegProbability: averageEstimated == null ? null : round(averageEstimated * 100, 3),
    observedSixRate: poolCount ? round(sixOfSix / poolCount * 100, 1) : null,
    calibrationRatio: averageEstimated && poolCount ? round((sixOfSix / poolCount) / averageEstimated, 2) : null,
    budgetCoverageLimitedPools: rows.filter((row) => row.budgetCoverageLimited).length
  };
}

function evaluateSixLegPlans(racePlanIndex, options = {}) {
  const unit = Number(options.unit) > 0 ? Number(options.unit) : 1.25;
  const budgets = Array.isArray(options.budgets) && options.budgets.length ? options.budgets : DEFAULT_BUDGETS;
  const pools = groupPools(racePlanIndex);
  const results = LEG_SETS.map((definition) => {
    const eligiblePools = pools.filter((pool) => definition.legs.every((raceNo) => pool.races.has(raceNo)));
    return {
      key: definition.key,
      label: definition.label,
      legs: definition.legs,
      pools: eligiblePools.length,
      byBudget: budgets.map((budget) => ({
        budget,
        balanced: summarize(eligiblePools, definition.legs, 'balanced', budget, unit),
        sixHunter: summarize(eligiblePools, definition.legs, 'sixHunter', budget, unit)
      }))
    };
  });
  return {
    unit,
    budgets,
    note: 'Arşivdeki 1–6 ve 3–8. koşu grupları altılı proxy’si olarak kullanılır. Kupon planları gerçek model sıralamasıyla üretilir; ödeme/ROI bu testte yoktur. Küçük örnekte 6/6 oranı tek başına gelecek garantisi değildir.',
    results
  };
}

module.exports = { LEG_SETS, DEFAULT_BUDGETS, groupPools, evaluateSixLegPlans };
