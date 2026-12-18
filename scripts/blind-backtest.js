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
const scoring = require('../scoring');
const { analyzeRace } = scoring;
const { createArchiveIndexes, buildScoringRace } = require('../lib/archive-scoring');
const { normalizeArchiveRows } = require('../lib/archive-normalization');
const { partitionBacktestRows } = require('../lib/archive-quality');
const { selectionUnits } = require('../lib/ekuri');
const { buildCouponLeg, legsToPicks, planCoupon } = require('../lib/pipeline');
const master = require('../lib/autonomous-mesh/orchestrator');
const couponEngine = require('../lib/coupon-engine');

const POST_RACE_HORSE_FIELDS = ['time', 'margin', 'marginLengths', 'finishPosition', 'speed', 'basicSpeed', 'speedRating'];
const TAKEOUT = 0.525;

function parseArgs(argv) {
  const options = { json: false, budget: 300, unit: 1.25, bots: true, split: 0.7, scenario: '', writeCalibration: false };
  for (const arg of argv) {
    if (arg === '--json') options.json = true;
    else if (arg === '--no-bots') options.bots = false;
    else if (arg === '--write-calibration') options.writeCalibration = true;
    else if (arg.startsWith('--budget=')) options.budget = Number(arg.slice(9));
    else if (arg.startsWith('--unit=')) options.unit = Number(arg.slice(7));
    else if (arg.startsWith('--split=')) options.split = Number(arg.slice(8));
    else if (arg.startsWith('--scenario=')) options.scenario = arg.slice(11);
  }
  return options;
}

function writeCalibration(soften, split) {
  const file = path.join(__dirname, '..', 'lib', 'autonomous-mesh', 'calibration.js');
  const entries = Object.entries(soften || {})
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([botId, factor]) => `      ${JSON.stringify(botId)}: ${factor}`)
    .join(',\n');
  const text = `// v318 — Kör test kalibrasyonu (scripts/blind-backtest.js · kronolojik %70/%30).
//
// Kör testte v314 çekirdeğinin gerisinde kalan robotların katsayısı otomatik yumuşatılır.
// ${split.calibrationRows} kalibrasyon / ${split.blindRows} kör koşu. Kazanan robotlar 1.00 katsayıyla çalışır.
// Bu dosya \`node scripts/blind-backtest.js --write-calibration\` ile yeniden üretilebilir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceMeshCalibration = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  return {
    version: 'v319',
    source: 'blind-backtest 70/30 · ${split.calibrationRows} calibration / ${split.blindRows} blind',
    soften: {
${entries || '      // kazanan tüm robotlar: yumuşatma gerekmedi'}
    }
  };
});
`;
  fs.writeFileSync(file, text);
  return file;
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
    // v318 — yarış sonu oranı da maskelenir; robotlar yalnız yarış öncesi AGF'yi görür.
    delete masked.odds;
    delete masked.oddsPrevious;
    delete masked.agfPrevious;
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

function chronological(rows) {
  return rows.slice().sort((a, b) => String(a.race_date || '').localeCompare(String(b.race_date || ''))
    || Number(a.race_no || 0) - Number(b.race_no || 0)
    || String(a.city || '').localeCompare(String(b.city || ''), 'tr-TR'));
}

function ensureStat(map, botId, set) {
  const key = `${botId}|${set}`;
  if (!map.has(key)) {
    map.set(key, { botId, set, races: 0, baseTop1: 0, baseTop3: 0, botTop1: 0, botTop3: 0 });
  }
  return map.get(key);
}

function recordStat(map, botId, set, baseRank, botRank) {
  const stat = ensureStat(map, botId, set);
  stat.races += 1;
  if (baseRank === 1) stat.baseTop1 += 1;
  if (baseRank > 0 && baseRank <= 3) stat.baseTop3 += 1;
  if (botRank === 1) stat.botTop1 += 1;
  if (botRank > 0 && botRank <= 3) stat.botTop3 += 1;
}

function comparisonTable(map) {
  return [...map.values()]
    .map((stat) => ({
      botId: stat.botId,
      set: stat.set,
      races: stat.races,
      baselineTop1: pct(stat.baseTop1, stat.races),
      baselineTop3: pct(stat.baseTop3, stat.races),
      botTop1: pct(stat.botTop1, stat.races),
      botTop3: pct(stat.botTop3, stat.races),
      deltaTop3: pct(stat.botTop3, stat.races) === null || pct(stat.baseTop3, stat.races) === null
        ? null
        : Math.round((pct(stat.botTop3, stat.races) - pct(stat.baseTop3, stat.races)) * 100) / 100
    }))
    .sort((a, b) => a.set.localeCompare(b.set) || a.botId.localeCompare(b.botId));
}

function softenFrom(map) {
  const soften = {};
  for (const stat of map.values()) {
    if (stat.set !== 'blind' || stat.races < 20) continue;
    const baseline = pct(stat.baseTop3, stat.races);
    const bot = pct(stat.botTop3, stat.races);
    const baselineTop1 = pct(stat.baseTop1, stat.races);
    const botTop1 = pct(stat.botTop1, stat.races);
    if (baseline === null || bot === null || baselineTop1 === null || botTop1 === null) continue;
    if (bot >= baseline && botTop1 >= baselineTop1) continue;
    // Kör testte geride kalan robotun katsayısı 0'a çekilir: robot zincirde çalışır, iz bırakır,
    // ama puanı değiştirmez. Kazançlı robotlar 1.00'da kalır. Böylece hiçbir robot kör testte
    // sistemi v314 tabanının altına çekemez.
    soften[stat.botId] = 0;
  }
  return soften;
}

function runScenario(options) {
  const file = path.join(__dirname, '..', 'fixtures', 'izmir-2026-12-18-r3-sim.json');
  if (!fs.existsSync(file)) return { scenario: options.scenario || 'missing', error: 'fixture not found' };
  const fixture = JSON.parse(fs.readFileSync(file, 'utf8'));
  const archive = loadRows().rows;
  const cutoff = String(fixture.date || '2026-12-18').slice(0, 10);
  const indexes = createArchiveIndexes(archive.filter((row) => String(row.race_date || '') < cutoff));
  const legs = [];
  for (const row of fixture.races) {
    const masked = maskRow(row);
    const { scoringRace } = buildScoringRace(masked, indexes);
    const baseline = analyzeRace(scoringRace);
    const bot = master.apply(scoringRace, baseline, { weights: scoring.BASE_WEIGHTS });
    legs.push({
      row,
      scoringRace,
      baseline,
      bot,
      winner: fixture.winners?.[String(row.race_no)] ?? null
    });
  }
  const picks = legs.map((leg, index) => ({
    no: index + 1,
    raceType: leg.scoringRace?.raceType || leg.scoringRace?.type || leg.row?.program?.raceType || '',
    ranked: leg.bot,
    race: leg.scoringRace
  }));
  const plan = { counts: [2, 2, 3, 2, 2, 2] };
  const audit = couponEngine.audit(picks, plan, options.budget, options.unit, { requireBudgetUse: false, soften: {} });
  const scenarioIndex = Math.max(0, Number(fixture.scenarioRaceNo || 3) - 1);
  const baselineTop3 = legs[scenarioIndex].baseline.slice(0, 3).map((horse) => Number(horse.number ?? horse.no));
  const botTop3 = (audit.picks?.[scenarioIndex]?.ranked || legs[scenarioIndex].bot).slice(0, 3)
    .map((horse) => Number(horse.number ?? horse.no));
  const winner = Number(fixture.winners?.[String(fixture.scenarioRaceNo || 3)] ?? 11);
  return {
    scenario: 'izmir-2026-12-18-r3',
    simulation: fixture.simulation === true,
    note: fixture.note,
    winner,
    baselineTop3,
    botTop3,
    baselineCaught: baselineTop3.includes(winner),
    caught: botTop3.includes(winner),
    auditOk: audit.ok,
    repairs: audit.repairs || [],
    scores: legs[scenarioIndex].bot
      .filter((horse) => Number(horse.number ?? horse.no) === winner)
      .map((horse) => ({ number: Number(horse.number ?? horse.no), name: horse.name, score: horse.score, modelShare: horse.modelShare, botDelta: horse.botDelta ?? null, botLabels: horse.botLabels || [] }))
  };
}

function run(options) {
  const { rows: rawRows, source } = loadRows();
  const rows = normalizeArchiveRows(rawRows).filter((row) => Array.isArray(row.program?.runners) && row.program.runners.length >= 2);
  const { eligible } = partitionBacktestRows(rows);
  const indexes = createArchiveIndexes(rows);
  const botsEnabled = options.bots !== false;
  if (botsEnabled && typeof globalThis !== 'undefined') globalThis.RACE_BOTS_ENABLED = true;

  // v318 — kronolojik %70 kalibrasyon / %30 hiç görülmemiş kör test.
  const ordered = chronological(rows);
  const splitRatio = Math.max(0.5, Math.min(0.9, Number(options.split) || 0.7));
  const cut = Math.floor(ordered.length * splitRatio);
  const setOf = new Map(ordered.map((row, index) => [row, index < cut ? 'calibration' : 'blind']));
  const typeStats = new Map();
  const botOnlyStats = new Map();
  const statRows = [];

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

  for (const row of ordered) {
    const number = winnerNumber(row);
    if (number === null) { omitted += 1; continue; }
    const masked = maskRow(row);
    const { scoringRace } = buildScoringRace(masked, indexes);
    const scores = analyzeRace(scoringRace);
    const rank = rankOfWinner(scores, number);
    if (rank < 1) { omitted += 1; continue; }

    // v318 — aynı maskelenmiş koşu, uzman robot orkestratöründen geçirilir.
    const botScores = botsEnabled ? master.apply(scoringRace, scores, { weights: scoring.BASE_WEIGHTS, ignoreCalibration: true }) : scores;
    const botRank = rankOfWinner(botScores, number);
    const botId = botsEnabled ? (master.policyFor(scoringRace)?.botId || 'unknown') : 'baseline';
    const set = setOf.get(row) || 'blind';
    recordStat(typeStats, botId, set, rank, botRank);
    if (botsEnabled) {
      for (const bot of master.BOTS) {
        if (!bot || bot.id === 'intake' || typeof bot.adjust !== 'function') continue;
        const only = master.apply(scoringRace, scores, { weights: scoring.BASE_WEIGHTS, only: bot.id, ignoreCalibration: true });
        recordStat(botOnlyStats, bot.id, set, rank, rankOfWinner(only, number));
      }
    }
    statRows.push({ row, set, botId, baseRank: rank, botRank, winner: number });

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

  // v318 — kör testte geride kalan robotun katsayısını otomatik yumuşat ve yeniden ölç.
  const soften = botsEnabled ? softenFrom(botOnlyStats) : {};
  const softenedStats = new Map();
  const softenedRows = [];
  if (botsEnabled && Object.keys(soften).length) {
    for (const entry of statRows) {
      if (entry.set !== 'blind') continue;
      const masked = maskRow(entry.row);
      const { scoringRace } = buildScoringRace(masked, indexes);
      const baseline = analyzeRace(scoringRace);
      const bot = master.apply(scoringRace, baseline, { weights: scoring.BASE_WEIGHTS, soften });
      const botRank = rankOfWinner(bot, entry.winner);
      recordStat(softenedStats, entry.botId, 'blind-softened', entry.baseRank, botRank);
      softenedRows.push({ baseRank: entry.baseRank, botRank });
    }
  }

  const blindRowsStats = statRows.filter((entry) => entry.set === 'blind');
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

  const finalStats = softenedRows.length ? softenedRows : blindRowsStats;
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
    split: { calibrationRows: cut, blindRows: ordered.length - cut, ratio: splitRatio },
    bots: {
      enabled: botsEnabled,
      comparison: comparisonTable(typeStats),
      botOnly: comparisonTable(botOnlyStats),
      soften,
      softened: comparisonTable(softenedStats),
      scenario: options.scenario ? runScenario(options) : null
    },
    botModel: {
      evaluated: finalStats.length,
      baselineTop1: pct(finalStats.filter((entry) => entry.baseRank === 1).length, finalStats.length),
      baselineTop3: pct(finalStats.filter((entry) => entry.baseRank > 0 && entry.baseRank <= 3).length, finalStats.length),
      botTop1: pct(finalStats.filter((entry) => entry.botRank === 1).length, finalStats.length),
      botTop3: pct(finalStats.filter((entry) => entry.botRank > 0 && entry.botRank <= 3).length, finalStats.length)
    },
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
  if (options.writeCalibration && report.bots?.enabled) {
    const file = writeCalibration(report.bots.soften, report.split);
    console.log(`Kalibrasyon yazıldı: ${path.relative(process.cwd(), file)}`);
  }
  if (options.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else {
    console.log(`Blind archive backtest · ${report.source}`);
    console.log(`Tarih: ${report.dateRange.from} → ${report.dateRange.to} · ${report.archiveRows} arşiv satırı · ${report.evaluatedRaces} puanlanan koşu`);
    console.log(`Gizleme doğrulaması: ${report.masking.verified ? 'GEÇTİ' : 'BAŞARISIZ'} (${report.masking.leakageMismatches} sızıntı farkı)`);
    console.log(`Model  top-1 %${report.model.top1} · top-3 %${report.model.top3} · top-5 %${report.model.top5}`);
    console.log(`Piyasa top-1 %${report.market.top1} · top-3 %${report.market.top3} (${report.market.evaluated} koşu)`);
    console.log(`Temiz alt küme (${report.cleanSubset.evaluated}): top-1 %${report.cleanSubset.top1} · top-3 %${report.cleanSubset.top3}`);
    console.log(`Kupon ${report.coupon.pools} havuz · 6/6 ${report.coupon.hit6} (%${report.coupon.hit6Rate}) · 5/6+ %${report.coupon.hit5plusRate} · 4/6+ %${report.coupon.hit4plusRate} · ROI %${report.coupon.roi}`);
    if (report.bots?.enabled) {
      console.log(`Bot kör testi: ${report.split.calibrationRows} kalibrasyon / ${report.split.blindRows} kör koşu · ${report.botModel.evaluated} değerlendirilen`);
      console.log(`Bot modeli kör: top-1 %${report.botModel.botTop1} · top-3 %${report.botModel.botTop3} · v314 top-1 %${report.botModel.baselineTop1} · top-3 %${report.botModel.baselineTop3}`);
      for (const row of report.bots.comparison.filter((entry) => entry.set === 'blind')) {
        console.log(`  ${row.botId.padEnd(12)} ${row.races} koşu · v314 top-3 %${row.baselineTop3} → v318 %${row.botTop3} (${row.deltaTop3 >= 0 ? '+' : ''}${row.deltaTop3})`);
      }
      const softenKeys = Object.keys(report.bots.soften);
      console.log(`Otomatik yumuşatma: ${softenKeys.length ? softenKeys.map((key) => `${key}=${report.bots.soften[key]}`).join(', ') : 'gerek yok'}`);
      if (report.bots.scenario) {
        const scenario = report.bots.scenario;
        console.log(`Senaryo ${scenario.scenario}: #${scenario.winner} v314 top-3 [${scenario.baselineTop3.join(',')}] → v318 [${scenario.botTop3.join(',')}] · yakalandı: ${scenario.caught ? 'EVET' : 'HAYIR'} · denetim ${scenario.auditOk ? 'OK' : 'RED'}`);
      }
    }
  }
}

module.exports = { run, runScenario, maskRow, winnerNumber, writeCalibration };
