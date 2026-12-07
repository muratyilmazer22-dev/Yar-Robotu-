const { sameSelection } = require('./ekuri');
const { classifyRaceDifficulty, isValidatedSingle, getFlexibleCouponPlan } = require('./coupon-optimizer');

// Experiment: keep the model's top five horses per leg as a fixed pool, re-score only that
// pool, and measure whether the second stage finds the winner better than the model order.
// Nothing here changes live scoring or coupon defaults; it exists to be validated offline.
const TOP_FIVE_LIMIT = 5;

const LEG_SETS = Object.freeze([
  { key: 'first', label: 'Birinci Altılı', legs: [1, 2, 3, 4, 5, 6] },
  { key: 'second', label: 'İkinci Altılı', legs: [3, 4, 5, 6, 7, 8] }
]);

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round((Number(value) || 0) * factor) / factor;
}

function rate(value, total) {
  return total ? round(value / total * 100, 1) : null;
}

function number(unit) {
  const value = Number(unit?.number ?? unit?.no ?? unit?.horseNumber);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function feature(unit, key) {
  const value = Number(unit?.features?.[key]);
  return Number.isFinite(value) ? value : null;
}

function marketValue(unit) {
  const agf = Number(unit?.agf);
  if (Number.isFinite(agf) && agf > 0) return agf;
  const odds = Number(unit?.odds);
  if (Number.isFinite(odds) && odds > 1) return 100 / odds;
  return null;
}

function marketShares(units) {
  const values = units.map(marketValue);
  const total = values.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
  return values.map((value) => (Number.isFinite(value) && total > 0 ? value / total * 100 : null));
}

function rankValues(values) {
  const entries = values
    .map((value, index) => ({ value, index }))
    .filter((entry) => Number.isFinite(entry.value));
  entries.sort((a, b) => b.value - a.value || a.index - b.index);
  const ranks = new Array(values.length).fill(null);
  let previous = null;
  let previousRank = 0;
  entries.forEach((entry, position) => {
    if (previous === null || entry.value !== previous) previousRank = position + 1;
    ranks[entry.index] = previousRank;
    previous = entry.value;
  });
  return ranks;
}

function weightedScores(units, shares, weights) {
  return units.map((unit, index) => {
    let totalWeight = 0;
    let total = 0;
    const share = Number.isFinite(shares[index]) ? shares[index] : null;
    const marketWeight = Number(weights.market) || 0;
    if (share !== null && marketWeight > 0) {
      total += share * marketWeight;
      totalWeight += marketWeight;
    }
    for (const [key, weight] of Object.entries(weights)) {
      if (key === 'market' || !weight) continue;
      const value = feature(unit, key);
      if (!Number.isFinite(value)) continue;
      total += value * weight;
      totalWeight += weight;
    }
    return totalWeight > 0 ? total / totalWeight : null;
  });
}

function poolContext(units) {
  const shares = marketShares(units);
  const ranks = {
    model: units.map((_, index) => index + 1),
    market: rankValues(units.map(marketValue)),
    form: rankValues(units.map((unit) => feature(unit, 'form'))),
    classHistory: rankValues(units.map((unit) => feature(unit, 'classHistory')))
  };
  return { shares, ranks };
}

function consensusScore(context, index) {
  const values = ['model', 'market', 'form', 'classHistory']
    .map((key) => context.ranks[key][index])
    .filter((rank) => Number.isFinite(rank));
  return values.length >= 2 ? -(values.reduce((sum, rank) => sum + rank, 0) / values.length) : -99;
}

const SECOND_STAGE_VARIANTS = Object.freeze([
  {
    key: 'model',
    label: 'Model sırası (kontrol)',
    description: 'İlk aşama puan sırasını korur; ikinci aşama yok.',
    scores: (units, context) => units.map((unit) => Number(unit?.modelShare) || 0)
  },
  {
    key: 'market',
    label: 'Piyasa (AGF/oran)',
    description: 'Beş atı yalnızca AGF/oran ile sıralar.',
    scores: (units, context) => context.shares.map((share) => (share === null ? -1 : share))
  },
  {
    key: 'form',
    label: 'Son form',
    description: 'Beş atı yalnızca son form puanıyla sıralar.',
    scores: (units) => units.map((unit) => feature(unit, 'form') ?? -1)
  },
  {
    key: 'rating',
    label: 'HP (sınıf)',
    description: 'Beş atı yalnızca handicaping puanıyla sıralar.',
    scores: (units) => units.map((unit) => feature(unit, 'rating') ?? -1)
  },
  {
    key: 'marketForm',
    label: 'Piyasa + form',
    description: 'AGF payının %65’i ile form puanının %35’ini birleştirir.',
    scores: (units, context) => weightedScores(units, context.shares, { market: 0.65, form: 0.35 })
      .map((value) => (Number.isFinite(value) ? value : -1))
  },
  {
    key: 'consensus',
    label: 'Konsensüs (model+piyasa+form+sınıf)',
    description: 'Model, piyasa, form ve sınıf sıralarının ortalamasını kullanır.',
    scores: (units, context) => units.map((_, index) => consensusScore(context, index))
  },
  {
    key: 'precision',
    label: 'Hassas karma (piyasa ağırlıklı)',
    description: 'AGF, form, derece, rakip geçmişi, jokey ve sınıfı ağırlıklı birleştirir.',
    scores: (units, context) => weightedScores(units, context.shares, {
      market: 0.35,
      form: 0.2,
      timeFit: 0.15,
      rivalFit: 0.1,
      jockeyFit: 0.1,
      classHistory: 0.1
    }).map((value) => (Number.isFinite(value) ? value : -1))
  }
]);

function variantByKey(key) {
  return SECOND_STAGE_VARIANTS.find((variant) => variant.key === key) || SECOND_STAGE_VARIANTS[0];
}

function selectTopPool(ranked, limit = TOP_FIVE_LIMIT) {
  return (Array.isArray(ranked) ? ranked : [])
    .slice(0, Math.max(1, limit))
    .map((unit, index) => ({ ...unit, stageRank: index + 1 }));
}

function rankPool(units, variantKey = 'model') {
  const pool = Array.isArray(units) ? units : [];
  const variant = variantByKey(variantKey);
  const scores = variant.scores(pool, poolContext(pool));
  const stageRank = new Map(pool.map((unit, index) => [unit, Number(unit?.stageRank) || index + 1]));
  return [...pool]
    .map((unit, index) => ({ unit, index, score: Number(scores[index]) }))
    .sort((a, b) => {
      const left = Number.isFinite(a.score) ? a.score : -Infinity;
      const right = Number.isFinite(b.score) ? b.score : -Infinity;
      return right - left
        || (stageRank.get(a.unit) || 99) - (stageRank.get(b.unit) || 99)
        || (number(a.unit) ?? Number.MAX_SAFE_INTEGER) - (number(b.unit) ?? Number.MAX_SAFE_INTEGER)
        || a.index - b.index;
    })
    .map((entry) => entry.unit);
}

function winnerRankInPool(pool, winner) {
  if (!winner) return null;
  const index = (Array.isArray(pool) ? pool : []).findIndex((unit) => sameSelection(unit, winner));
  return index >= 0 ? index + 1 : null;
}

function summarizeWinnerRanks(records, limit = TOP_FIVE_LIMIT) {
  const exact = {};
  let races = 0;
  let inside = 0;
  const cumulative = Object.fromEntries(Array.from({ length: limit }, (_, index) => [index + 1, 0]));
  for (const record of Array.isArray(records) ? records : []) {
    const pool = selectTopPool(record?.ranked, limit);
    if (!pool.length) continue;
    races += 1;
    const rank = winnerRankInPool(pool, record?.winner);
    if (rank === null) {
      exact.outside = (exact.outside || 0) + 1;
      continue;
    }
    inside += 1;
    exact[String(rank)] = (exact[String(rank)] || 0) + 1;
    for (let position = rank; position <= limit; position += 1) cumulative[position] += 1;
  }
  return {
    limit,
    races,
    insidePool: inside,
    insidePoolRate: rate(inside, races),
    exact,
    cumulative: Object.fromEntries(Object.entries(cumulative).map(([position, count]) => [position, { count, rate: rate(count, races) }])),
    averageRankInsidePool: inside
      ? round(Object.entries(exact).reduce((sum, [rank, count]) => sum + (rank === 'outside' ? 0 : Number(rank) * count), 0) / inside, 2)
      : null
  };
}

function evaluateStage(records, options = {}) {
  const limit = Number(options.limit) > 0 ? Number(options.limit) : TOP_FIVE_LIMIT;
  const keys = Array.isArray(options.variants) && options.variants.length ? options.variants : SECOND_STAGE_VARIANTS.map((variant) => variant.key);
  const rows = Array.isArray(records) ? records : [];
  const base = summarizeWinnerRanks(rows, limit);
  const variants = keys.map((key) => {
    const variant = variantByKey(key);
    let top1 = 0;
    let top2 = 0;
    let top3 = 0;
    let ranked = 0;
    let rankSum = 0;
    for (const record of rows) {
      const pool = selectTopPool(record?.ranked, limit);
      if (!pool.length) continue;
      const rank = winnerRankInPool(rankPool(pool, key), record?.winner);
      if (rank === null) continue;
      ranked += 1;
      rankSum += rank;
      if (rank === 1) top1 += 1;
      if (rank <= 2) top2 += 1;
      if (rank <= 3) top3 += 1;
    }
    return {
      key,
      label: variant.label,
      description: variant.description,
      ranked,
      top1,
      top2,
      top3,
      top1Rate: rate(top1, base.races),
      top2Rate: rate(top2, base.races),
      top3Rate: rate(top3, base.races),
      top1WithinPool: rate(top1, ranked),
      top2WithinPool: rate(top2, ranked),
      top3WithinPool: rate(top3, ranked),
      averageRankWithinPool: ranked ? round(rankSum / ranked, 2) : null
    };
  });
  return { limit, races: base.races, insidePool: base.insidePool, insidePoolRate: base.insidePoolRate, variants };
}

function groupPools(records) {
  const grouped = new Map();
  for (const record of Array.isArray(records) ? records : []) {
    const date = String(record?.date || '').slice(0, 10);
    const city = String(record?.city || '').trim();
    const raceNo = Number(record?.raceNo);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !city || !Number.isSafeInteger(raceNo) || raceNo < 1) continue;
    const key = `${date}|${city.toLocaleLowerCase('tr-TR')}`;
    const day = grouped.get(key) || { date, city, races: new Map() };
    day.races.set(raceNo, record);
    grouped.set(key, day);
  }
  return [...grouped.values()];
}

function orderedLeg(record, variantKey, limit) {
  const pool = selectTopPool(record?.ranked, limit);
  const ordered = rankPool(pool, variantKey);
  return {
    date: record.date,
    city: record.city,
    no: record.raceNo,
    ranked: ordered,
    winner: record.winner,
    difficulty: classifyRaceDifficulty(ordered),
    singleEligible: isValidatedSingle(ordered)
  };
}

function tally(hits, extras = {}) {
  const total = hits.length;
  const six = hits.filter((hit) => hit === 6).length;
  const five = hits.filter((hit) => hit === 5).length;
  const four = hits.filter((hit) => hit === 4).length;
  const sum = hits.reduce((totalHits, hit) => totalHits + hit, 0);
  return {
    pools: total,
    six,
    five,
    four,
    sixRate: rate(six, total),
    fiveOrBetterRate: rate(six + five, total),
    fourOrBetterRate: rate(six + five + four, total),
    averageHits: total ? round(sum / total, 2) : null,
    ...extras
  };
}

function evaluateFixedPicks(pool, legs, variantKey, pickCount, limit) {
  return legs.map((raceNo) => {
    const record = pool.races.get(raceNo);
    const ordered = rankPool(selectTopPool(record?.ranked, limit), variantKey);
    const selected = ordered.slice(0, Math.min(pickCount, ordered.length));
    return selected.some((unit) => sameSelection(unit, record?.winner)) ? 1 : 0;
  });
}

function evaluateBudgetPlan(pool, legs, variantKey, budget, unit, limit) {
  const picks = legs.map((raceNo) => orderedLeg(pool.races.get(raceNo), variantKey, limit));
  const plan = getFlexibleCouponPlan(picks, budget, unit);
  if (!plan || plan.error || !Array.isArray(plan.counts) || plan.counts.length !== picks.length) return null;
  const hits = picks.map((pick, index) => {
    const selected = pick.ranked.slice(0, plan.counts[index]);
    return selected.some((horse) => sameSelection(horse, pick.winner)) ? 1 : 0;
  });
  return {
    hits,
    columns: Number(plan.columns) || 0,
    total: Number(plan.total) || 0,
    budgetCoverageLimited: Boolean(plan.budgetCoverageLimited)
  };
}

function evaluateCoupons(records, options = {}) {
  const limit = Number(options.limit) > 0 ? Number(options.limit) : TOP_FIVE_LIMIT;
  const unit = Number(options.unit) > 0 ? Number(options.unit) : 1.25;
  const budgets = Array.isArray(options.budgets) && options.budgets.length ? options.budgets : [80, 300, 1286.25];
  const pickCounts = Array.isArray(options.pickCounts) && options.pickCounts.length ? options.pickCounts : [1, 2, 3];
  const keys = Array.isArray(options.variants) && options.variants.length ? options.variants : SECOND_STAGE_VARIANTS.map((variant) => variant.key);
  const pools = groupPools(records);
  const result = { unit, budgets, pickCounts, limit, pools: {}, variants: [] };
  for (const definition of LEG_SETS) {
    const eligible = pools.filter((pool) => definition.legs.every((raceNo) => pool.races.has(raceNo)));
    result.pools[definition.key] = { label: definition.label, legs: definition.legs, pools: eligible.length };
    for (const key of keys) {
      const variant = variantByKey(key);
      const entry = result.variants.find((item) => item.key === key) || (() => {
        const created = { key, label: variant.label, fixed: {}, budgets: {} };
        result.variants.push(created);
        return created;
      })();
      const fixed = {};
      for (const count of pickCounts) {
        fixed[String(count)] = tally(eligible.map((pool) => evaluateFixedPicks(pool, definition.legs, key, count, limit).reduce((sum, hit) => sum + hit, 0)));
      }
      entry.fixed[definition.key] = fixed;
      const budgetRows = [];
      for (const budget of budgets) {
        const evaluated = eligible.map((pool) => evaluateBudgetPlan(pool, definition.legs, key, budget, unit, limit)).filter(Boolean);
        if (!evaluated.length) {
          budgetRows.push({ budget, pools: 0 });
          continue;
        }
        const hits = evaluated.map((row) => row.hits.reduce((sum, hit) => sum + hit, 0));
        budgetRows.push({
          budget,
          ...tally(hits),
          averageColumns: round(evaluated.reduce((sum, row) => sum + row.columns, 0) / evaluated.length, 1),
          averageCost: round(evaluated.reduce((sum, row) => sum + row.total, 0) / evaluated.length, 2),
          budgetCoverageLimited: evaluated.filter((row) => row.budgetCoverageLimited).length
        });
      }
      entry.budgets[definition.key] = budgetRows;
    }
  }
  return result;
}

module.exports = {
  TOP_FIVE_LIMIT,
  LEG_SETS,
  SECOND_STAGE_VARIANTS,
  selectTopPool,
  rankPool,
  winnerRankInPool,
  summarizeWinnerRanks,
  evaluateStage,
  evaluateCoupons
};
