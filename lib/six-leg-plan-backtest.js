const { sameSelection } = require('./ekuri');
const { getFlexibleCouponPlan, getSixHunterPlan, applyFormWildcard, applySurpriseWildcard } = require('./coupon-optimizer');
const couponProtection = require('./coupon-protection');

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

// The live app builds each coupon leg with coupon-protection.buildLeg, which re-ranks the union
// order by model score (rankUnits), and then allocates with planProtected. Reproduce exactly that
// for the `guarded` mode so the backtest's "live coupon" row equals the coupon the app prints.
function picksForMode(mode, picks) {
  if (mode !== 'guarded') return picks;
  return picks.map((pick) => ({
    ...pick,
    ranked: couponProtection.rankUnits(pick?.ranked),
    distance: Number(pick?.distance) || 0,
    surface: pick?.surface || '',
    count: 1
  }));
}

function planFor(mode, picks, budget, unit, wildcard = null, surpriseCount = 2) {
  if (mode === 'guarded') {
    const result = couponProtection.planProtected(picks, budget, unit);
    return result && result.ok ? result.plan : { error: result?.error || 'Koruma planı üretilemedi.' };
  }
  let plan = mode === 'sixHunter'
    ? getSixHunterPlan(picks, budget, unit)
    : getFlexibleCouponPlan(picks, budget, unit);
  if (!plan || plan.error) return plan;
  if (wildcard === 'form' || wildcard === 'form+surprise') {
    const next = applyFormWildcard(picks, plan, budget, unit, true);
    if (!next.error) plan = next;
  }
  if (wildcard === 'form+surprise' || wildcard === 'surprise') {
    const next = applySurpriseWildcard(picks, plan, budget, unit, { count: surpriseCount });
    if (!next.error) plan = next;
  }
  return plan;
}

function winnerRank(pick) {
  if (!pick || !pick.winner || !Array.isArray(pick.ranked)) return null;
  const index = pick.ranked.findIndex((selection) => {
    const members = Array.isArray(selection?.members) && selection.members.length ? selection.members : [selection];
    return members.some((horse) => sameSelection(horse, pick.winner));
  });
  return index >= 0 ? index + 1 : null;
}

function oracleForPool(pool, legs, unit) {
  const picks = legs.map((raceNo) => pool.races.get(raceNo));
  if (picks.some((pick) => !pick || !Array.isArray(pick.ranked) || !pick.ranked.length || !pick.winner)) return null;
  const winnerRanks = picks.map(winnerRank);
  if (winnerRanks.some((rank) => !Number.isFinite(rank))) return null;
  const columns = winnerRanks.reduce((product, rank) => product * rank, 1);
  return {
    date: pool.date,
    city: pool.city,
    winnerRanks,
    columns,
    cost: round(columns * unit, 2)
  };
}

function summarizeOracle(eligiblePools, legs, unit, budgets) {
  const details = eligiblePools.map((pool) => oracleForPool(pool, legs, unit)).filter(Boolean);
  const byBudget = budgets.map((budget) => {
    const feasible = details.filter((detail) => detail.cost <= budget).length;
    return {
      budget,
      feasiblePools: feasible,
      pools: details.length,
      feasibleRate: details.length ? round(feasible / details.length * 100, 1) : null
    };
  });
  const sortedColumns = details.map((detail) => detail.columns).sort((a, b) => a - b);
  const middle = Math.floor(sortedColumns.length / 2);
  return {
    note: 'Oracle üst sınırı, her ayakta kazananı kapsamak için gereken en az kolon sayısıdır; gerçek planın kazananı bilmesi beklenmez. Bütçe bu sınırın altındaysa 6/6 yalnızca sıralama/dağıtım hatasıyla değil, kapsama sınırıyla da imkânsızdır.',
    pools: details.length,
    averageColumns: sortedColumns.length ? round(sortedColumns.reduce((sum, value) => sum + value, 0) / sortedColumns.length, 1) : null,
    medianColumns: sortedColumns.length ? (sortedColumns.length % 2 ? sortedColumns[middle] : (sortedColumns[middle - 1] + sortedColumns[middle]) / 2) : null,
    byBudget,
    details
  };
}

function evaluatePool(pool, legs, mode, budget, unit, wildcard = null, surpriseCount = 2) {
  const basePicks = legs.map((raceNo) => pool.races.get(raceNo));
  if (basePicks.some((pick) => !pick || !Array.isArray(pick.ranked) || !pick.ranked.length || !pick.winner)) return null;
  const picks = picksForMode(mode, basePicks);
  const plan = planFor(mode, picks, budget, unit, wildcard, surpriseCount);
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

function summarize(eligiblePools, legs, mode, budget, unit, wildcard = null, surpriseCount = 2) {
  const rows = eligiblePools.map((pool) => evaluatePool(pool, legs, mode, budget, unit, wildcard, surpriseCount)).filter(Boolean);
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
    wildcard: wildcard || 'none',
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
      oracle: summarizeOracle(eligiblePools, definition.legs, unit, budgets),
      byBudget: budgets.map((budget) => ({
        budget,
        guarded: summarize(eligiblePools, definition.legs, 'guarded', budget, unit),
        balanced: summarize(eligiblePools, definition.legs, 'balanced', budget, unit),
        balancedForm: summarize(eligiblePools, definition.legs, 'balanced', budget, unit, 'form'),
        balancedSurprise2: summarize(eligiblePools, definition.legs, 'balanced', budget, unit, 'form+surprise', 2),
        balancedSurprise4: summarize(eligiblePools, definition.legs, 'balanced', budget, unit, 'form+surprise', 4),
        sixHunter: summarize(eligiblePools, definition.legs, 'sixHunter', budget, unit)
      }))
    };
  });
  return {
    unit,
    budgets,
    note: 'Arşivdeki 1–6 ve 3–8. koşu grupları altılı proxy’si olarak kullanılır. "Kupon koruması" satırı CANLI uygulamanın bastığı kuponun aynısını (model sırası + koruyucu tabanlar) ölçer; Dengeli/6/6 avcısı eski karşılaştırma planlarıdır. Ödeme/ROI bu testte yoktur. Küçük örnekte 6/6 oranı tek başına gelecek garantisi değildir.',
    results
  };
}

module.exports = { LEG_SETS, DEFAULT_BUDGETS, groupPools, evaluateSixLegPlans };
