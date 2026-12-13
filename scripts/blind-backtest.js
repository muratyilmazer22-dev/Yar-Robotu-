// Blind archive backtest: scores every archived race with the result of that race removed,
// so a feature can only read races that finished *before* it. Prints the required metrics as JSON.
//
//   node scripts/blind-backtest.js [--json] [--budget=300] [--unit=1.25]
//
// The archive is read from tmp/archive-before-import.json when present, otherwise from the
// committed data/archive-domestic.json.gz snapshot.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { analyzeRace } = require('../scoring');
const { createArchiveIndexes, buildScoringRace } = require('../lib/archive-scoring');
const { normalizeArchiveRows } = require('../lib/archive-normalization');
const { partitionBacktestRows } = require('../lib/archive-quality');
const { selectionUnits } = require('../lib/ekuri');
const { buildCouponLeg, legsToPicks, planCoupon } = require('../lib/pipeline');

const POST_RACE_HORSE_FIELDS = ['time', 'margin', 'marginLengths', 'finishPosition', 'speed', 'basicSpeed', 'speedRating'];
const TAKEOUT = 0.525;

function parseArgs(argv) {
  const options = { json: false, budget: 300, unit: 1.25 };
  for (const arg of argv) {
    if (arg === '--json') options.json = true;
    else if (arg.startsWith('--budget=')) options.budget = Number(arg.slice(9));
    else if (arg.startsWith('--unit=')) options.unit = Number(arg.slice(7));
  }
  return options;
}

function loadRows() {
  const tmp = path.join(__dirname, '..', 'tmp', 'archive-before-import.json');
  if (fs.existsSync(tmp)) return { rows: JSON.parse(fs.readFileSync(tmp, 'utf8')), source: 'tmp/archive-before-import.json' };
  const gz = path.join(__dirname, '..', 'data', 'archive-domestic.json.gz');
  return { rows: JSON.parse(zlib.gunzipSync(fs.readFileSync(gz))).rows, source: 'data/archive-domestic.json.gz' };
}

// Strip everything that is only known after the race has been run. The horse keeps its pre-race
// bulletin fields (AGF, odds, HP, form, weight, jockey, trainer, pedigree, gate, equipment).
function maskRow(row) {
  const program = row.program || {};
  const runners = (Array.isArray(program.runners) ? program.runners : []).map((horse) => {
    const masked = { ...horse };
    for (const field of POST_RACE_HORSE_FIELDS) delete masked[field];
    return masked;
  });
  return { ...row, program: { ...program, runners }, results: undefined };
}

function winnerNumber(row) {
  const finishers = Array.isArray(row.results?.runners) ? row.results.runners : [];
  const winner = finishers.find((horse) => Number(horse.finishPosition) === 1);
  if (!winner) return null;
  const number = Number(winner.horseNumber ?? winner.no);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function horseKey(horse) {
  return Number(horse.number ?? horse.horseNumber ?? horse.no);
}

function unitCoversWinner(unit, winner) {
  if (!unit) return false;
  if (horseKey(unit) === Number(winner)) return true;
  return Array.isArray(unit.members) && unit.members.some((member) => horseKey(member) === Number(winner));
}

function rankOfWinner(scores, number) {
  return scores.findIndex((horse) => horseKey(horse) === number) + 1;
}

function poolWindows(rows) {
  const byMeeting = new Map();
  for (const row of rows) {
    const key = `${row.race_date}|${row.city}`;
    if (!byMeeting.has(key)) byMeeting.set(key, []);
    byMeeting.get(key).push(row);
  }
  const windows = [];
  for (const races of byMeeting.values()) {
    races.sort((a, b) => Number(a.race_no) - Number(b.race_no));
    if (races.length < 6) continue;
    const add = (slice) => {
      if (slice.length === 6 && new Set(slice.map((race) => Number(race.race_no))).size === 6) {
        const signature = slice.map((race) => `${race.race_date}:${race.city}:${race.race_no}`).join('|');
        if (!windows.some((window) => window.signature === signature)) windows.push({ signature, races: slice });
      }
    };
    add(races.slice(0, 6));
    add(races.slice(-6));
  }
  return windows;
}

function pct(hit, total) {
  return total ? Math.round((hit / total) * 10000) / 100 : null;
}

function run(options) {
  const { rows: rawRows, source } = loadRows();
  const rows = normalizeArchiveRows(rawRows).filter((row) => Array.isArray(row.program?.runners) && row.program.runners.length >= 2);
  const { eligible } = partitionBacktestRows(rows);
  const indexes = createArchiveIndexes(rows);

  const dates = [...new Set(rows.map((row) => row.race_date))].sort();
  const scoresByRace = new Map();
  const scored = [];
  let top1 = 0;
  let top3 = 0;
  let top5 = 0;
  let evaluated = 0;
  let omitted = 0;
  let leakageMismatches = 0;
  let marketTop1 = 0;
  let marketTop3 = 0;
  let marketEvaluated = 0;

  for (const row of rows) {
    const number = winnerNumber(row);
    if (number === null) { omitted += 1; continue; }
    const masked = maskRow(row);
    const { scoringRace } = buildScoringRace(masked, indexes);
    const scores = analyzeRace(scoringRace);
    const rank = rankOfWinner(scores, number);
    if (rank < 1) { omitted += 1; continue; }

    // Leakage proof: scoring the fully-masked row and the untouched row must produce identical
    // rankings. If a feature read the result, the two outputs would differ.
    const full = analyzeRace(buildScoringRace(row, indexes).scoringRace);
    const maskedRanking = scores.map((horse) => horseKey(horse)).join(',');
    const fullRanking = full.map((horse) => horseKey(horse)).join(',');
    if (maskedRanking !== fullRanking) leakageMismatches += 1;

    evaluated += 1;
    if (rank === 1) top1 += 1;
    if (rank <= 3) top3 += 1;
    if (rank <= 5) top5 += 1;

    const market = scores.filter((horse) => Number.isFinite(Number(horse.marketScore))).sort((a, b) => Number(b.marketScore) - Number(a.marketScore));
    if (market.length) {
      marketEvaluated += 1;
      const marketRank = market.findIndex((horse) => horseKey(horse) === number) + 1;
      if (marketRank === 1) marketTop1 += 1;
      if (marketRank <= 3) marketTop3 += 1;
    }

    scoresByRace.set(`${row.race_date}|${row.city}|${row.race_no}`, { row, scores, winner: number });
    scored.push({ row, scores, winner: number });
  }

  const windows = poolWindows(scored.map((entry) => entry.row));
  let pools = 0;
  let poolsHit6 = 0;
  let poolsHit5 = 0;
  let poolsHit4 = 0;
  let staked = 0;
  let returned = 0;
  let columnsTotal = 0;
  for (const window of windows) {
    const legs = [];
    const winners = [];
    let agfProduct = 1;
    let marketComplete = true;
    for (const race of window.races) {
      const entry = scoresByRace.get(`${race.race_date}|${race.city}|${race.race_no}`);
      if (!entry) { marketComplete = false; break; }
      legs.push(buildCouponLeg({ no: Number(race.race_no) }, selectionUnits(entry.scores), { foreignContext: false }));
      winners.push(entry.winner);
      const winnerHorse = entry.scores.find((horse) => horseKey(horse) === entry.winner);
      const share = Number(winnerHorse?.agf) / 100;
      if (!Number.isFinite(share) || share <= 0) marketComplete = false;
      else agfProduct *= share;
    }
    if (legs.length !== 6) continue;
    const picks = legsToPicks(legs);
    const planned = planCoupon(picks, options.budget, options.unit, 'auto', { breakMode: true });
    if (!planned.ok) continue;
    const plan = planned.plan;
    pools += 1;
    columnsTotal += plan.columns;
    const cost = plan.columns * options.unit;
    staked += cost;
    let hits = 0;
    plan.counts.forEach((count, index) => {
      const selected = (picks[index]?.ranked || []).slice(0, count);
      if (selected.some((unit) => unitCoversWinner(unit, winners[index]))) hits += 1;
    });
    if (hits === 6) poolsHit6 += 1;
    if (hits >= 5) poolsHit5 += 1;
    if (hits >= 4) poolsHit4 += 1;
    if (hits === 6 && marketComplete && agfProduct > 0) returned += options.unit * (1 - TAKEOUT) / agfProduct;
  }

  const cleanEvaluated = scored.filter(({ row }) => eligible.includes(row));
  const cleanTop1 = cleanEvaluated.filter(({ scores, winner }) => rankOfWinner(scores, winner) === 1).length;
  const cleanTop3 = cleanEvaluated.filter(({ scores, winner }) => rankOfWinner(scores, winner) <= 3).length;

  return {
    source,
    dateRange: { from: dates[0] || null, to: dates.at(-1) || null },
    archiveRows: rows.length,
    qualityCompleteRows: eligible.length,
    evaluatedRaces: evaluated,
    omittedRaces: omitted,
    masking: { leakageMismatches, verified: leakageMismatches === 0 },
    model: { top1: pct(top1, evaluated), top3: pct(top3, evaluated), top5: pct(top5, evaluated) },
    market: { top1: pct(marketTop1, marketEvaluated), top3: pct(marketTop3, marketEvaluated), evaluated: marketEvaluated },
    cleanSubset: { evaluated: cleanEvaluated.length, top1: pct(cleanTop1, cleanEvaluated.length), top3: pct(cleanTop3, cleanEvaluated.length) },
    coupon: {
      pools,
      budget: options.budget,
      unit: options.unit,
      averageColumns: pools ? Math.round((columnsTotal / pools) * 10) / 10 : null,
      hit6: poolsHit6,
      hit5plus: poolsHit5,
      hit4plus: poolsHit4,
      hit6Rate: pct(poolsHit6, pools),
      hit5plusRate: pct(poolsHit5, pools),
      hit4plusRate: pct(poolsHit4, pools),
      staked: Math.round(staked * 100) / 100,
      returned: Math.round(returned * 100) / 100,
      roi: staked ? Math.round(((returned - staked) / staked) * 10000) / 100 : null
    }
  };
}

if (require.main === module) {
  const options = parseArgs(process.argv.slice(2));
  const report = run(options);
  if (options.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else {
    console.log(`Blind archive backtest · ${report.source}`);
    console.log(`Tarih: ${report.dateRange.from} → ${report.dateRange.to} · ${report.archiveRows} arşiv satırı · ${report.evaluatedRaces} puanlanan koşu`);
    console.log(`Gizleme doğrulaması: ${report.masking.verified ? 'GEÇTİ' : 'BAŞARISIZ'} (${report.masking.leakageMismatches} sızıntı farkı)`);
    console.log(`Model  top-1 %${report.model.top1} · top-3 %${report.model.top3} · top-5 %${report.model.top5}`);
    console.log(`Piyasa top-1 %${report.market.top1} · top-3 %${report.market.top3} (${report.market.evaluated} koşu)`);
    console.log(`Temiz alt küme (${report.cleanSubset.evaluated}): top-1 %${report.cleanSubset.top1} · top-3 %${report.cleanSubset.top3}`);
    console.log(`Kupon ${report.coupon.pools} havuz · 6/6 ${report.coupon.hit6} (%${report.coupon.hit6Rate}) · 5/6+ %${report.coupon.hit5plusRate} · 4/6+ %${report.coupon.hit4plusRate} · ROI %${report.coupon.roi}`);
  }
}

module.exports = { run, maskRow, winnerNumber };
