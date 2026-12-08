#!/usr/bin/env node
// Read-only domestic/foreign comparison of the public archive. It fetches rows from
// /api/race-history and scores them with the same lib/archive-scoring + scoring pipeline as
// /api/backtest, so the percentages describe the shipped model, not a second implementation.
//
// Usage:
//   node scripts/compare-archive-scopes.js
//   node scripts/compare-archive-scopes.js --sample=2000 --json
//   node scripts/compare-archive-scopes.js --from=2026-09-06 --to=2026-12-07
const { analyzeRace } = require('../scoring');
const { createArchiveIndexes, buildScoringRace } = require('../lib/archive-scoring');
const { partitionBacktestRows } = require('../lib/archive-quality');
const { archiveCountry } = require('../lib/archive-normalization');

const DEFAULT_BASE = 'https://yaris-robotu.vercel.app';
const DEFAULT_SAMPLE = 1500;
const FETCH_LIMIT = 5000;

function argument(name, fallback) {
  const prefix = `--${name}=`;
  const found = process.argv.slice(2).find((value) => value.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

function identity(horse) {
  const number = horse?.horseNumber ?? horse?.no ?? horse?.number;
  if (number != null && Number.isFinite(Number(number))) return `number:${Number(number)}`;
  return `name:${String(horse?.name || '').toLocaleUpperCase('tr-TR').replace(/[^A-Z0-9]+/g, ' ').trim()}`;
}

async function fetchScope(base, scope) {
  const rows = [];
  for (let offset = 0; offset < FETCH_LIMIT; offset += 1000) {
    const limit = Math.min(1000, FETCH_LIMIT - offset);
    const url = `${base}/api/race-history?scope=${scope}&limit=${limit}&offset=${offset}`;
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`${scope} archive answered ${response.status}`);
    const page = await response.json();
    if (!Array.isArray(page) || !page.length) break;
    rows.push(...page);
    if (page.length < limit) break;
  }
  return rows;
}

function prepare(row) {
  const country = archiveCountry(row);
  return {
    ...row,
    raceDate: String(row.race_date || row.raceDate || '').slice(0, 10),
    raceNo: Number(row.race_no ?? row.raceNo),
    country: country.name,
    countryCode: country.code
  };
}

function evenly(rows, count) {
  if (rows.length <= count) return rows;
  const step = rows.length / count;
  return Array.from({ length: count }, (_, index) => rows[Math.floor(index * step)]);
}

function evaluate(rows, indexes) {
  const result = {
    races: rows.length, evaluated: 0,
    top1: 0, top3: 0, top5: 0, bucket4to6: 0, bucket7plus: 0,
    marketTop1: 0, marketTop3: 0, marketRaces: 0,
    modelBrier: 0, modelLogLoss: 0, marketBrier: 0, marketLogLoss: 0,
    modelTop1Market: 0, modelTop3Market: 0, modelBrierMarket: 0, modelLogLossMarket: 0,
    leaderProbabilitySum: 0, winnerProbabilitySum: 0, winnerRankSum: 0
  };
  for (const row of rows) {
    const program = row.program || {};
    const horses = Array.isArray(program.runners) ? program.runners : [];
    const finishers = Array.isArray(row.results?.runners) ? row.results.runners : [];
    if (horses.length < 2 || !finishers.length) continue;
    const finishById = new Map(finishers
      .map((horse) => [identity(horse), Number(horse.finishPosition)])
      .filter(([, place]) => Number.isFinite(place) && place > 0));
    const { scoringRace } = buildScoringRace(row, indexes);
    const scores = analyzeRace(scoringRace);
    const winner = scores.find((horse) => finishById.get(identity(horse)) === 1);
    if (!winner) continue;
    result.evaluated += 1;
    const rank = scores.findIndex((horse) => identity(horse) === identity(winner)) + 1;
    result.winnerRankSum += rank;
    if (rank === 1) result.top1 += 1;
    if (rank <= 3) result.top3 += 1;
    if (rank <= 5) result.top5 += 1;
    else if (rank <= 6) result.bucket4to6 += 1;
    else result.bucket7plus += 1;

    const market = scores.filter((horse) => Number(horse.agf) > 0).sort((a, b) => Number(b.agf) - Number(a.agf));
    if (market.length) {
      const marketRank = market.findIndex((horse) => identity(horse) === identity(winner)) + 1;
      if (marketRank === 1) result.marketTop1 += 1;
      if (marketRank > 0 && marketRank <= 3) result.marketTop3 += 1;
    }

    const winnerProbability = Number(winner.theoreticalProbability);
    const leaderProbability = Number(scores[0]?.theoreticalProbability);
    if (Number.isFinite(winnerProbability) && winnerProbability > 0) {
      result.leaderProbabilitySum += Number.isFinite(leaderProbability) ? leaderProbability : 0;
      result.winnerProbabilitySum += winnerProbability;
      result.modelLogLoss -= Math.log(winnerProbability);
      result.modelBrier += scores.reduce((sum, horse) => sum + ((Number(horse.theoreticalProbability) || 0) - (identity(horse) === identity(winner) ? 1 : 0)) ** 2, 0);
    }

    const totalAgf = scores.reduce((sum, horse) => sum + Math.max(0, Number(horse.agf) || 0), 0);
    const winnerAgf = Math.max(0, Number(winner.agf) || 0);
    if (totalAgf > 0 && winnerAgf > 0) {
      result.marketRaces += 1;
      if (rank === 1) result.modelTop1Market += 1;
      if (rank <= 3) result.modelTop3Market += 1;
      if (Number.isFinite(winnerProbability) && winnerProbability > 0) {
        result.modelLogLossMarket -= Math.log(winnerProbability);
        result.modelBrierMarket += scores.reduce((sum, horse) => sum + ((Number(horse.theoreticalProbability) || 0) - (identity(horse) === identity(winner) ? 1 : 0)) ** 2, 0);
      }
      result.marketLogLoss -= Math.log(winnerAgf / totalAgf);
      result.marketBrier += scores.reduce((sum, horse) => {
        const probability = Math.max(0, Number(horse.agf) || 0) / totalAgf;
        return sum + (probability - (identity(horse) === identity(winner) ? 1 : 0)) ** 2;
      }, 0);
    }
  }
  return result;
}

function percent(value, total) {
  return total ? `${((value / total) * 100).toFixed(1)}%` : '—';
}

function report(label, result) {
  const n = result.evaluated;
  return [
    `${label}: ${n} değerlendirilen koşu (${result.races} satır)`,
    `  Model 1. sıra: ${percent(result.top1, n)} · ilk 3: ${percent(result.top3, n)} · ilk 5: ${percent(result.top5, n)} · 4-6: ${percent(result.bucket4to6, n)} · 7+: ${percent(result.bucket7plus, n)} · ortalama sıra: ${n ? (result.winnerRankSum / n).toFixed(2) : '—'}`,
    `  Piyasa (AGF) 1. sıra: ${percent(result.marketTop1, n)} · ilk 3: ${percent(result.marketTop3, n)}`,
    `  Model Brier: ${n ? (result.modelBrier / n).toFixed(4) : '—'} · log-loss: ${n ? (result.modelLogLoss / n).toFixed(4) : '—'}`,
    `  AGF tam alt kümede model 1. sıra: ${percent(result.modelTop1Market, result.marketRaces)} · ilk 3: ${percent(result.modelTop3Market, result.marketRaces)} · Brier: ${result.marketRaces ? (result.modelBrierMarket / result.marketRaces).toFixed(4) : '—'} · log-loss: ${result.marketRaces ? (result.modelLogLossMarket / result.marketRaces).toFixed(4) : '—'}`,
    `  Piyasa Brier: ${result.marketRaces ? (result.marketBrier / result.marketRaces).toFixed(4) : '—'} · log-loss: ${result.marketRaces ? (result.marketLogLoss / result.marketRaces).toFixed(4) : '—'} (${result.marketRaces} AGF koşusu)`,
    `  Liderin ortalama olasılığı: ${n ? (result.leaderProbabilitySum / n * 100).toFixed(2) : '—'}% · kazananın ortalama olasılığı: ${n ? (result.winnerProbabilitySum / n * 100).toFixed(2) : '—'}%`
  ].join('\n');
}

(async () => {
  const base = String(argument('base', DEFAULT_BASE)).replace(/\/+$/, '');
  const sample = Math.max(50, Number.parseInt(argument('sample', DEFAULT_SAMPLE), 10) || DEFAULT_SAMPLE);
  const domesticRaw = await fetchScope(base, 'domestic');
  const foreignRaw = await fetchScope(base, 'foreign');
  const domestic = domesticRaw.map(prepare).filter((row) => row.raceDate);
  const foreign = foreignRaw.map(prepare).filter((row) => row.raceDate);
  const requestedFrom = argument('from', '');
  const requestedTo = argument('to', '');
  const from = requestedFrom || [domestic.at(-1)?.raceDate, foreign.at(-1)?.raceDate].filter(Boolean).sort().at(-1);
  const to = requestedTo || [domestic[0]?.raceDate, foreign[0]?.raceDate].filter(Boolean).sort()[0];
  const inWindow = (row) => row.raceDate >= from && row.raceDate <= to;
  const domesticWindow = domestic.filter(inWindow);
  const foreignWindow = foreign.filter(inWindow);
  const domesticRows = evenly(partitionBacktestRows(domesticWindow).eligible, sample);
  const foreignRows = evenly(partitionBacktestRows(foreignWindow).eligible, sample);
  const indexes = createArchiveIndexes([...domesticRows, ...foreignRows]);
  const domesticResult = evaluate(domesticRows, indexes);
  const foreignResult = evaluate(foreignRows, indexes);
  const payload = { from, to, sample, domestic: domesticResult, foreign: foreignResult };
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }
  console.log(`Ortak pencere: ${from} → ${to}`);
  console.log(`Penceredeki satır: yerli ${domesticWindow.length} · yabancı ${foreignWindow.length}`);
  console.log(`Puanlanacak: yerli ${domesticRows.length} · yabancı ${foreignRows.length}`);
  console.log(report('YERLİ', domesticResult));
  console.log(report('YABANCI', foreignResult));
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
