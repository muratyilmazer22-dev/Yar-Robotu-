#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const { analyzeRace } = require(path.join(ROOT, 'scoring'));
const { createArchiveIndexes, buildScoringRace } = require(path.join(ROOT, 'lib/archive-scoring'));
const { normalizeArchiveRows } = require(path.join(ROOT, 'lib/archive-normalization'));
const { assessRaceQuality } = require(path.join(ROOT, 'lib/archive-quality'));
const { parseRaceTime } = require(path.join(ROOT, 'lib/race-context'));
const { selectionUnits } = require(path.join(ROOT, 'lib/ekuri'));
const stage = require(path.join(ROOT, 'lib/top-five-stage'));

const DEFAULT_URL = 'https://yaris-robotu.vercel.app/api/race-history?limit=5000';
const DEFAULT_UNIT = 1.25;

function argument(name) {
  const prefix = `--${name}=`;
  const entry = process.argv.slice(2).find((value) => value.startsWith(prefix));
  return entry ? entry.slice(prefix.length) : null;
}

function flag(name) {
  return process.argv.slice(2).includes(`--${name}`);
}

async function loadArchive() {
  const file = argument('file');
  if (file) return JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  const url = argument('url') || DEFAULT_URL;
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`Arşiv isteği başarısız: HTTP ${response.status}`);
  return response.json();
}

function identity(horse) {
  const value = Number(horse?.horseNumber ?? horse?.no ?? horse?.number);
  return Number.isFinite(value) ? `number:${value}` : `name:${String(horse?.name || '').toLocaleUpperCase('tr-TR')}`;
}

function usableRows(rows) {
  return rows.filter((row) => {
    const quality = assessRaceQuality(row);
    if (quality.issues.includes('duplicate_runner_numbers') || quality.issues.includes('duplicate_result_numbers')) return false;
    return (row.program?.runners || []).length >= 2;
  });
}

function suspectedNumbering(row) {
  return assessRaceQuality(row).issues.includes('finish_order_numbering_suspected');
}

// In suspected rows the stored program order is the finish order, so the winner is the
// fastest recorded time (falling back to the first program number). Clean rows match the
// result table by horse number, exactly like the backtest does.
function resolveWinner(row, scores) {
  const horses = Array.isArray(row.program?.runners) ? row.program.runners : [];
  if (suspectedNumbering(row)) {
    const timed = horses.filter((horse) => !horse.scratched && Number.isFinite(parseRaceTime(horse.time)));
    const pool = timed.length ? timed : horses.filter((horse) => !horse.scratched && Number(horse.no) === 1);
    const winner = [...pool].sort((a, b) => parseRaceTime(a.time) - parseRaceTime(b.time) || Number(a.no) - Number(b.no))[0] || null;
    return winner ? { number: Number(winner.no ?? winner.horseNumber), name: winner.name, couplingGroup: winner.couplingGroup || '' } : null;
  }
  const finishers = Array.isArray(row.results?.runners) ? row.results.runners : [];
  const finishById = new Map(finishers
    .map((horse) => [identity(horse), Number(horse.finishPosition)])
    .filter(([, place]) => Number.isFinite(place) && place > 0));
  const winner = scores.find((horse) => finishById.get(identity(horse)) === 1);
  if (!winner) return null;
  return { number: Number(winner.number ?? winner.no ?? winner.horseNumber), name: winner.name, couplingGroup: winner.couplingGroup || '' };
}

function buildRecords(rows) {
  const indexes = createArchiveIndexes(rows);
  const records = [];
  const skipped = [];
  for (const row of rows) {
    const { scoringRace } = buildScoringRace(row, indexes);
    const scores = analyzeRace(scoringRace);
    if (!scores.length) {
      skipped.push({ row, reason: 'puanlanamadı' });
      continue;
    }
    const winner = resolveWinner(row, scores);
    if (!winner) {
      skipped.push({ row, reason: 'kazanan bulunamadı' });
      continue;
    }
    records.push({
      date: String(row.race_date || row.raceDate || '').slice(0, 10),
      city: String(row.city || ''),
      raceNo: Number(row.race_no ?? row.raceNo),
      winner,
      ranked: selectionUnits(scores)
    });
  }
  return { records, skipped };
}

function marketFavoriteTop1(records) {
  let races = 0;
  let hits = 0;
  for (const record of records) {
    const ranked = (record.ranked || []).filter((unit) => Number.isFinite(Number(unit.agf)) && Number(unit.agf) > 0);
    if (!ranked.length) continue;
    races += 1;
    const favorite = [...ranked].sort((a, b) => Number(b.agf) - Number(a.agf) || Number(a.number) - Number(b.number))[0];
    if (Number(favorite.number) === Number(record.winner.number)) hits += 1;
  }
  return { races, hits, rate: races ? Math.round(hits / races * 1000) / 10 : null };
}

function marketFavoritePoolCoverage(records) {
  let races = 0;
  let inside = 0;
  for (const record of records) {
    const ranked = (record.ranked || []).filter((unit) => Number.isFinite(Number(unit.agf)) && Number(unit.agf) > 0);
    if (!ranked.length) continue;
    races += 1;
    const favorite = [...ranked].sort((a, b) => Number(b.agf) - Number(a.agf) || Number(a.number) - Number(b.number))[0];
    const pool = stage.selectTopPool(record.ranked);
    if (pool.some((unit) => Number(unit.number) === Number(favorite.number))) inside += 1;
  }
  return { races, inside, rate: races ? Math.round(inside / races * 1000) / 10 : null };
}

function formatPct(value) {
  return value === null || value === undefined ? '—' : `${Number(value).toFixed(1)}%`;
}

function printReport({ records, skipped, summary, stageEvaluation, coupons, fullField, market }) {
  const lines = [];
  const dates = records.map((record) => record.date).filter(Boolean).sort();
  lines.push('TOP-5 İKİNCİ AŞAMA DENEYİ (arşiv)');
  lines.push('='.repeat(72));
  lines.push(`Arşiv satırı: ${summary.rows} · kullanılabilir: ${summary.usable} · puanlanan koşu: ${records.length} · atlanan: ${skipped.length}`);
  lines.push(`Tarih aralığı: ${dates[0] || '—'} → ${dates.at(-1) || '—'}`);
  lines.push('');
  lines.push('1) MODEL SIRALAMASINDA KAZANAN ATIN YERİ');
  const ranks = summary.winnerRanks;
  lines.push(`İlk 5 içinde: ${formatPct(ranks.insidePoolRate)} (${ranks.insidePool}/${ranks.races})`);
  for (const position of Object.keys(ranks.cumulative)) {
    lines.push(`  İlk ${position}: ${formatPct(ranks.cumulative[position].rate)}`);
  }
  lines.push(`  Tam sıra dağılımı: ${Object.entries(ranks.exact).sort((a, b) => (a[0] === 'outside' ? 99 : Number(a[0])) - (b[0] === 'outside' ? 99 : Number(b[0]))).map(([rank, count]) => `${rank === 'outside' ? 'dışarıda' : `#${rank}`}=${count}`).join(', ')}`);
  lines.push(`Piyasa favorisi (tam saha) ilk-1: ${formatPct(market.rate)} (${market.hits}/${market.races})`);
  lines.push(`Piyasa favorisi model ilk-5 içinde: ${formatPct(market.poolRate)} (${market.poolInside}/${market.poolRaces})`);
  lines.push('');
  lines.push('2) BEŞ ATIN İKİNCİ AŞAMA PUANLAMASI (kazananı ilk sıraya koyma)');
  lines.push('  Varyant                                  İlk-1   İlk-2   İlk-3   Ort.sıra');
  for (const variant of stageEvaluation.variants) {
    lines.push(`  ${variant.label.padEnd(40)} ${formatPct(variant.top1Rate).padStart(6)}  ${formatPct(variant.top2Rate).padStart(6)}  ${formatPct(variant.top3Rate).padStart(6)}  ${variant.averageRankWithinPool === null ? '—' : variant.averageRankWithinPool.toFixed(2)}`);
  }
  lines.push('');
  lines.push('3) KUPON SONUÇLARI (sabit seçim ve bütçeli plan; 1. ve 2. Altılı)');
  for (const definition of stage.LEG_SETS) {
    lines.push(`  ${definition.label} (${coupons.pools[definition.key].pools} tam havuz)`);
    lines.push('  Varyant                              Seçim   6/6    5/6+   4/6+   Ort.  Kolon   Tutar');
    for (const variant of coupons.variants) {
      for (const count of coupons.pickCounts) {
        const row = variant.fixed[definition.key][String(count)];
        lines.push(`  ${variant.label.padEnd(34)} ${(`ilk ${count}`).padStart(6)} ${formatPct(row.sixRate).padStart(6)} ${formatPct(row.fiveOrBetterRate).padStart(6)} ${formatPct(row.fourOrBetterRate).padStart(6)} ${row.averageHits === null ? '—' : row.averageHits.toFixed(2)}`);
      }
      for (const row of variant.budgets[definition.key]) {
        lines.push(`  ${variant.label.padEnd(34)} ${(`₺${row.budget}`).padStart(6)} ${formatPct(row.sixRate).padStart(6)} ${formatPct(row.fiveOrBetterRate).padStart(6)} ${formatPct(row.fourOrBetterRate).padStart(6)} ${row.averageHits === null ? '—' : row.averageHits.toFixed(2)} ${row.averageColumns === undefined ? '' : row.averageColumns.toFixed(0).padStart(6)} ${row.averageCost === undefined ? '' : row.averageCost.toFixed(0).padStart(8)}`);
      }
    }
    const full = fullField[definition.key];
    lines.push(`  TAM SAHA model sırası (referans)     bütçe   ${formatPct(full.sixRate).padStart(6)} ${formatPct(full.fiveOrBetterRate).padStart(6)} ${formatPct(full.fourOrBetterRate).padStart(6)} ${full.averageHits === null ? '—' : full.averageHits.toFixed(2)} ${full.averageColumns.toFixed(0).padStart(6)} ${full.averageCost.toFixed(0).padStart(8)}`);
    lines.push('');
  }
  lines.push('Not: Bu bir deneydir; canlı puanlama, kupon varsayılanları veya model ağırlıkları değişmedi.');
  process.stdout.write(`${lines.join('\n')}\n`);
}

async function main() {
  const raw = await loadArchive();
  const rows = normalizeArchiveRows(raw);
  const usable = usableRows(rows);
  const { records, skipped } = buildRecords(usable);
  const budgets = [80, 300, 1286.25];
  const unit = Number(argument('unit')) > 0 ? Number(argument('unit')) : DEFAULT_UNIT;
  const summary = {
    rows: rows.length,
    usable: usable.length,
    winnerRanks: stage.summarizeWinnerRanks(records)
  };
  const stageEvaluation = stage.evaluateStage(records);
  const coupons = stage.evaluateCoupons(records, { budgets, unit, pickCounts: [1, 2, 3] });
  const fullFieldCoupons = stage.evaluateCoupons(records, { budgets, unit, pickCounts: [1, 2, 3], variants: ['model'], limit: 99 });
  const fullField = {};
  for (const definition of stage.LEG_SETS) {
    const rowsForSet = fullFieldCoupons.variants[0]?.budgets[definition.key] || [];
    const row = rowsForSet.find((entry) => entry.budget === budgets[1]) || rowsForSet[0] || {};
    fullField[definition.key] = {
      sixRate: row.sixRate,
      fiveOrBetterRate: row.fiveOrBetterRate,
      fourOrBetterRate: row.fourOrBetterRate,
      averageHits: row.averageHits,
      averageColumns: row.averageColumns || 0,
      averageCost: row.averageCost || 0
    };
  }
  const payload = {
    generatedAt: new Date().toISOString(),
    summary,
    market: (() => {
      const coverage = marketFavoritePoolCoverage(records);
      return { ...marketFavoriteTop1(records), poolRaces: coverage.races, poolInside: coverage.inside, poolRate: coverage.rate };
    })(),
    stage: stageEvaluation,
    coupons,
    fullFieldCoupons
  };
  printReport({ records, skipped, summary, stageEvaluation, coupons, fullField, market: payload.market });
  const jsonPath = argument('json');
  if (jsonPath) {
    fs.writeFileSync(path.resolve(jsonPath), `${JSON.stringify(payload, null, 2)}\n`);
    process.stderr.write(`JSON: ${path.resolve(jsonPath)}\n`);
  }
}

main().catch((error) => {
  process.stderr.write(`${error?.stack || error}\n`);
  process.exitCode = 1;
});
