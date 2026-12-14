#!/usr/bin/env node
// Model vs market scorecard on the committed archive.
//
// The repository rule is that the model is never presented as a market-beating predictor unless a
// held-out comparison proves it. This script is that comparison: it scores the archive with the
// production modules and reports model and market side by side, with a McNemar test on the paired
// top-1/top-3 outcomes. It never changes weights; it only answers the question with numbers.
//
// Usage: npm run model:gate [-- --limit=400 --json]
const fs = require('fs');
const path = require('path');
const { analyzeRace } = require('../scoring');
const { createArchiveIndexes, buildScoringRace } = require('../lib/archive-scoring');
const { loadBacktestRows } = require('../lib/archive-file');
const { partitionBacktestRows } = require('../lib/archive-quality');
const archiveNumbering = require('../lib/archive-numbering');
const { normalizeArchiveRows } = require('../lib/archive-normalization');

function argValue(name, fallback = null) {
  const hit = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

// Exact two-sided binomial p for McNemar (b wins for A, c wins for B).
function mcnemarExact(b, c) {
  const n = b + c;
  if (!n) return 1;
  const logChoose = (n, k) => {
    let sum = 0;
    for (let i = 1; i <= k; i += 1) sum += Math.log(n - k + i) - Math.log(i);
    return sum;
  };
  const k = Math.min(b, c);
  let tail = 0;
  for (let i = 0; i <= k; i += 1) tail += Math.exp(logChoose(n, i) - n * Math.LN2);
  return Math.min(1, 2 * tail);
}

function rankOf(sorted, horseNumber) {
  const index = sorted.findIndex((horse) => Number(horse.number) === Number(horseNumber));
  return index < 0 ? null : index + 1;
}

function evaluate(limit) {
  const rows = loadBacktestRows({ scope: 'domestic', limit: limit || undefined });
  if (!rows) throw new Error('Arşiv dosyası tam değil (meta.complete !== true); kapı çalıştırılamaz.');
  const normalized = normalizeArchiveRows(rows);
  for (const row of normalized) archiveNumbering.repairFinishOrder(row);
  const { eligible } = partitionBacktestRows(normalized);
  const indexes = createArchiveIndexes(eligible);

  const tally = { races: 0, modelTop1: 0, marketTop1: 0, modelTop3: 0, marketTop3: 0, bothTop1: 0, modelOnlyTop1: 0, marketOnlyTop1: 0, bothTop3: 0, modelOnlyTop3: 0, marketOnlyTop3: 0, agfComplete: 0 };

  for (const row of eligible) {
    const program = row.program || {};
    const results = row.results || {};
    const horses = Array.isArray(program.runners) ? program.runners : [];
    const finishers = Array.isArray(results.runners) ? results.runners : [];
    if (horses.length < 2 || !finishers.length) continue;
    const winner = finishers.find((horse) => Number(horse.finishPosition) === 1);
    if (!winner) continue;
    const { scoringRace } = buildScoringRace(row, indexes);
    const scores = analyzeRace(scoringRace);
    if (scores.length < 2) continue;

    const priced = scores.filter((horse) => Number.isFinite(horse.marketScore));
    if (priced.length !== scores.length) continue; // market comparison needs a complete market
    tally.agfComplete += 1;

    const modelOrder = scores;
    const marketOrder = [...scores].sort((a, b) => b.marketScore - a.marketScore);
    const modelRank = rankOf(modelOrder, winner.horseNumber);
    const marketRank = rankOf(marketOrder, winner.horseNumber);
    if (!modelRank || !marketRank) continue;

    tally.races += 1;
    const modelHit1 = modelRank === 1;
    const marketHit1 = marketRank === 1;
    const modelHit3 = modelRank <= 3;
    const marketHit3 = marketRank <= 3;
    if (modelHit1) tally.modelTop1 += 1;
    if (marketHit1) tally.marketTop1 += 1;
    if (modelHit3) tally.modelTop3 += 1;
    if (marketHit3) tally.marketTop3 += 1;
    if (modelHit1 && marketHit1) tally.bothTop1 += 1;
    else if (modelHit1) tally.modelOnlyTop1 += 1;
    else if (marketHit1) tally.marketOnlyTop1 += 1;
    if (modelHit3 && marketHit3) tally.bothTop3 += 1;
    else if (modelHit3) tally.modelOnlyTop3 += 1;
    else if (marketHit3) tally.marketOnlyTop3 += 1;
  }

  const rate = (hits, total) => (total ? Number(((hits / total) * 100).toFixed(2)) : null);
  const top1P = mcnemarExact(tally.modelOnlyTop1, tally.marketOnlyTop1);
  const top3P = mcnemarExact(tally.modelOnlyTop3, tally.marketOnlyTop3);
  return {
    archive: { races: tally.races, marketCompleteRaces: tally.agfComplete },
    model: { top1: rate(tally.modelTop1, tally.races), top3: rate(tally.modelTop3, tally.races) },
    market: { top1: rate(tally.marketTop1, tally.races), top3: rate(tally.marketTop3, tally.races) },
    paired: {
      top1: { modelOnly: tally.modelOnlyTop1, marketOnly: tally.marketOnlyTop1, both: tally.bothTop1, p: Number(top1P.toFixed(4)) },
      top3: { modelOnly: tally.modelOnlyTop3, marketOnly: tally.marketOnlyTop3, both: tally.bothTop3, p: Number(top3P.toFixed(4)) }
    },
    verdict: {
      beatsMarketTop1: tally.modelTop1 > tally.marketTop1 && top1P < 0.05,
      beatsMarketTop3: tally.modelTop3 > tally.marketTop3 && top3P < 0.05,
      note: 'Model piyasayı ancak iki oran da yüksek ve McNemar p < 0,05 ise geçmiş sayılır.'
    }
  };
}

function format(report) {
  const line = (label, value) => `${label.padEnd(22, ' ')} ${String(value).padStart(8, ' ')}`;
  return [
    `Arşiv: ${report.archive.races} koşu (tam piyasa: ${report.archive.marketCompleteRaces})`,
    line('', 'top-1 %'),
    line('Model', report.model.top1),
    line('Piyasa', report.market.top1),
    line('', 'top-3 %'),
    line('Model', report.model.top3),
    line('Piyasa', report.market.top3),
    `Eşleşmiş top-1: model +${report.paired.top1.modelOnly} / piyasa +${report.paired.top1.marketOnly} · McNemar p=${report.paired.top1.p}`,
    `Eşleşmiş top-3: model +${report.paired.top3.modelOnly} / piyasa +${report.paired.top3.marketOnly} · McNemar p=${report.paired.top3.p}`,
    report.verdict.beatsMarketTop1 || report.verdict.beatsMarketTop3
      ? 'SONUÇ: model piyasayı geçiyor (kanıt var).'
      : 'SONUÇ: model piyasayı GEÇMİYOR; sistem kapsam aracıdır, piyasa-geçen tahminci olarak sunulmaz.'
  ].join('\n');
}

if (require.main === module) {
  const report = evaluate(Number(argValue('limit', 0)) || 0);
  if (process.argv.includes('--json')) {
    const target = argValue('out', path.join(__dirname, '..', 'tmp', 'model-gate.json'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(format(report));
  }
}

module.exports = { evaluate, mcnemarExact, format };
