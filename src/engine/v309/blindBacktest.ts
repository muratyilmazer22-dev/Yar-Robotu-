// KÖR ARŞİV TESTİ (1.349 koşu) — üç yapılandırma yan yana.
//   v308            : canlı v308 çekirdeği (analyzeRace sırası + planCoupon)
//   v309-baseline   : v309 iskeleti (softmax+MC olasılık; sendika formülleri KAPALI)
//   v309.1          : sendika yükseltmesi (5 formül + arşiv onarımları AÇIK)
// Kazanan gizlenir: sonuç alanları silinir, gizleme doğrulaması masked vs full sıralamayı kıyaslar.
// v308 dosyaları yalnızca OKUNUR.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import ns_scoring from '../../../scoring.js';
const { analyzeRace } = ns_scoring;
import ns_archive_scoring from '../../../lib/archive-scoring.js';
const { createArchiveIndexes, buildScoringRace } = ns_archive_scoring;
import ns_archive_normalization from '../../../lib/archive-normalization.js';
const { normalizeArchiveRows } = ns_archive_normalization;
import ns_ekuri from '../../../lib/ekuri.js';
const { selectionUnits } = ns_ekuri;
import ns_pipeline from '../../../lib/pipeline.js';
const { buildCouponLeg, legsToPicks, planCoupon } = ns_pipeline;
import * as v309 from './index.ts';

const POST_RACE_HORSE_FIELDS = ['time', 'margin', 'marginLengths', 'finishPosition', 'speed', 'basicSpeed', 'speedRating'];

function loadRows() {
  const tmp = path.join(import.meta.dirname, '..', '..', '..', 'tmp', 'archive-before-import.json');
  if (fs.existsSync(tmp)) return { rows: JSON.parse(fs.readFileSync(tmp, 'utf8')), source: 'tmp/archive-before-import.json' };
  const gz = path.join(import.meta.dirname, '..', '..', '..', 'data', 'archive-domestic.json.gz');
  return { rows: JSON.parse(zlib.gunzipSync(fs.readFileSync(gz))).rows, source: 'data/archive-domestic.json.gz' };
}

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

function rankOfWinner(order, number) {
  return order.findIndex((horse) => horseKey(horse) === Number(number)) + 1;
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

/** Eşleşmiş McNemar: kesin iki yönlü binom p (normal yaklaşım değil). */
function mcnemarExact(onlyA, onlyB) {
  const n = onlyA + onlyB;
  if (!n) return 1;
  const logChoose = (total, k) => {
    let value = 0;
    for (let index = 1; index <= k; index += 1) value += Math.log(total - k + index) - Math.log(index);
    return value;
  };
  let tail = 0;
  for (let k = Math.max(onlyA, onlyB); k <= n; k += 1) tail += Math.exp(logChoose(n, k) - n * Math.log(2));
  return Math.min(1, Math.round(tail * 2 * 10000) / 10000);
}

function paired(a, b) {
  let onlyA = 0;
  let onlyB = 0;
  let both = 0;
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] && b[index]) both += 1;
    else if (a[index]) onlyA += 1;
    else if (b[index]) onlyB += 1;
  }
  return { onlyReference: onlyA, onlyCandidate: onlyB, both, p: mcnemarExact(onlyA, onlyB) };
}

function raceMeta(row) {
  const program = row.program || {};
  return {
    date: String(row.race_date || row.raceDate || '').slice(0, 10),
    city: String(row.city || ''),
    raceNo: Number(row.race_no ?? row.raceNo),
    distance: Number(program.distance) || null,
    surface: program.surface || '',
    trackCondition: program.trackCondition || ''
  };
}

function configForMode(mode) {
  if (mode === 'v309-baseline') return v309.configFor('v309-baseline');
  if (mode === 'v309.1') return v309.configFor('v309.1');
  return v309.configFor('v309-baseline');
}

function configFromFlags(overrides) {
  const base = v309.configFor('v309.1');
  // Ablasyon: temel = v309 İLK KURULUM (tüm sendika bayrakları kapalı), üzerine verilen bayraklar.
  return {
    ...base,
    version: `v309.1[${Object.entries(overrides).map(([key, value]) => `${key}:${value ? 1 : 0}`).join(',')}]`,
    flags: { ...v309.BASELINE_FLAGS, ...overrides }
  };
}

function runBacktest(options = {}) {
  const modes = Array.isArray(options.modes) && options.modes.length ? [...options.modes] : ['v308', 'v309-baseline', 'v309.1'];
  const budgets = Array.isArray(options.budgets) && options.budgets.length ? options.budgets : [96, 180, 300];
  const unit = Number(options.unit) > 0 ? Number(options.unit) : 1.25;
  const limit = Number(options.limit) > 0 ? Number(options.limit) : Infinity;

  const { rows: rawRows, source } = loadRows();
  const rows = normalizeArchiveRows(rawRows).filter((row) => Array.isArray(row.program?.runners) && row.program.runners.length >= 2).slice(0, limit === Infinity ? undefined : limit);
  const v308Indexes = createArchiveIndexes(rows);
  const v309Index = v309.buildIndex(rows);
  const configs = new Map(modes.filter((mode) => mode !== 'v308').map((mode) => [mode, configForMode(mode)]));
  if (options.flags) {
    configs.set('v309.ablate', configFromFlags(options.flags));
    if (!modes.includes('v309.ablate')) modes.push('v309.ablate');
  }

  const state = new Map(modes.map((mode) => [mode, {
    evaluated: 0,
    top1: 0,
    top3: 0,
    top5: 0,
    ambushRaces: 0,
    ambushHit: 0,
    leakage: 0,
    hits: { top1: [], top3: [], top5: [] },
    poolHits: new Map(budgets.map((budget) => [budget, []])),
    diagnostics: {
      maidenProfileHorses: 0,
      overlayBonusHorses: 0,
      goldenDebutHorses: 0,
      meltdownRaces: 0,
      styleDataHorses: 0,
      speedDataHorses: 0,
      pedigreeDataHorses: 0,
      jockeyDataHorses: 0,
      ambushDataHorses: 0,
      totalHorses: 0
    },
    budgets: new Map(budgets.map((budget) => [budget, { pools: 0, hit6: 0, columns: 0, fill: 0, unbuildable: 0, hits: [] }]))
  }]));

  const scoredByRace = new Map();
  let omitted = 0;

  for (const row of rows) {
    const winner = winnerNumber(row);
    if (winner === null) { omitted += 1; continue; }
    const masked = maskRow(row);
    const { scoringRace } = buildScoringRace(masked, v308Indexes);
    const scores = analyzeRace(scoringRace);
    if (!scores.length || rankOfWinner(scores, winner) < 1) { omitted += 1; continue; }

    const full = analyzeRace(buildScoringRace(row, v308Indexes).scoringRace);
    const maskedRanking = scores.map(horseKey).join(',');
    const fullRanking = full.map(horseKey).join(',');
    if (maskedRanking !== fullRanking) {
      for (const mode of modes) state.get(mode).leakage += 1;
    }

    const meta = raceMeta(row);
    const orders = { v308: scores };
    const ambushByMode = {};
    // v308'de pusu robotu yoktur: yalnızca bülten form dizesi okunur (arşivde boş → aday yok).
    {
      const v308Config = v309.configFor('v309-baseline');
      const entries = scores.map((horse) => ({
        key: v309.horseKey(horse),
        result: v309.computeAmbush(
          { form: horse.form, last6: horse.last6, formScore: horse.formScore, priorPlaces: [] },
          null,
          null,
          v308Config
        )
      }));
      const top = v309.rankAmbush(entries, v308Config);
      ambushByMode.v308 = { candidates: entries.filter((entry) => entry.result.hasData).length, top };
    }
    for (const [mode, config] of configs) {
      const result = v309.orchestrateRace({ horses: scores, race: meta, index: v309Index, config });
      orders[mode] = result.horses;
      const bucket = state.get(mode);
      if (bucket) {
        const diag = bucket.diagnostics;
        diag.maidenProfileHorses += result.diagnostics.maidenProfileHorses;
        diag.overlayBonusHorses += result.diagnostics.overlayBonusHorses;
        diag.goldenDebutHorses += result.flags.goldenDebutHorses.length;
        diag.meltdownRaces += result.flags.earlyPaceMeltdown ? 1 : 0;
        diag.styleDataHorses += result.flags.styleDataHorses;
        diag.totalHorses += result.horses.length;
        diag.speedDataHorses += result.horses.filter((horse) => horse.v309?.speed?.hasData).length;
        diag.pedigreeDataHorses += result.horses.filter((horse) => horse.v309?.pedigree?.hasData).length;
        diag.jockeyDataHorses += result.horses.filter((horse) => horse.v309?.jockey?.hasData).length;
        diag.ambushDataHorses += result.horses.filter((horse) => horse.v309?.ambush?.hasData).length;
      }
      ambushByMode[mode] = {
        candidates: result.horses.filter((horse) => horse.v309?.ambush?.hasData).length,
        top: result.horses
          .filter((horse) => horse.v309?.ambush?.valueRank !== null && horse.v309.ambush.valueRank <= config.ambushTop)
          .map((horse) => horseKey(horse))
      };
    }

    for (const mode of modes) {
      const order = orders[mode];
      const bucket = state.get(mode);
      const rank = rankOfWinner(order, winner);
      bucket.evaluated += 1;
      if (rank === 1) bucket.top1 += 1;
      if (rank <= 3) bucket.top3 += 1;
      if (rank <= 5) bucket.top5 += 1;
      bucket.hits.top1.push(rank === 1);
      bucket.hits.top3.push(rank <= 3);
      bucket.hits.top5.push(rank <= 5);
      const ambush = ambushByMode[mode] || { candidates: 0, top: [] };
      if (ambush.candidates >= 1) {
        bucket.ambushRaces += 1;
        if (ambush.top.includes(Number(winner))) bucket.ambushHit += 1;
      }
    }

    scoredByRace.set(`${row.race_date}|${row.city}|${row.race_no}`, { row, winner, orders });
  }

  const windows = poolWindows([...scoredByRace.values()].map((entry) => entry.row));
  for (const mode of modes) {
    const bucket = state.get(mode);
    const config = configs.get(mode);
    for (const window of windows) {
      const legs = [];
      const winners = [];
      let complete = true;
      for (const race of window.races) {
        const entry = scoredByRace.get(`${race.race_date}|${race.city}|${race.race_no}`);
        if (!entry) { complete = false; break; }
        legs.push(buildCouponLeg({ no: Number(race.race_no) }, selectionUnits(entry.orders[mode]), { foreignContext: false }));
        winners.push(entry.winner);
      }
      if (!complete || legs.length !== 6) continue;
      const picks = legsToPicks(legs);
      for (const budget of budgets) {
        const target = bucket.budgets.get(budget);
        const planned = planCoupon(picks, budget, unit, 'auto', { breakMode: true });
        if (!planned.ok) { target.unbuildable += 1; continue; }
        let counts = planned.plan.counts.slice();
        if (mode !== 'v308' && config.flags.budgetFill) {
          const filled = v309.fillBudget(
            picks,
            counts,
            budget,
            unit,
            (leg, nextCount) => Number(picks[leg]?.ranked?.[nextCount - 1]?.modelShare) || 0,
            config
          );
          counts = filled.counts;
        }
        const columns = counts.reduce((value, count) => value * count, 1);
        target.pools += 1;
        target.columns += columns;
        target.fill += (columns * unit) / budget;
        let hits = 0;
        counts.forEach((count, index) => {
          const selected = (picks[index]?.ranked || []).slice(0, count);
          if (selected.some((unitHorse) => unitCoversWinner(unitHorse, winners[index]))) hits += 1;
        });
        if (hits === 6) target.hit6 += 1;
        target.hits.push(hits === 6);
      }
    }
  }

  const reference = state.get('v308');
  const report = { source, unit, budgets, omittedRaces: omitted, windows: windows.length, modes: {} };
  for (const mode of modes) {
    const bucket = state.get(mode);
    report.modes[mode] = {
      evaluated: bucket.evaluated,
      top1: pct(bucket.top1, bucket.evaluated),
      top3: pct(bucket.top3, bucket.evaluated),
      top5: pct(bucket.top5, bucket.evaluated),
      ambush: {
        racesWithCandidates: bucket.ambushRaces,
        coverage: pct(bucket.ambushRaces, bucket.evaluated),
        top5Hit: pct(bucket.ambushHit, bucket.ambushRaces)
      },
      leakageMismatches: bucket.leakage,
      diagnostics: bucket.diagnostics,
      pairedVsV308: reference && reference !== bucket ? {
        top1: paired(reference.hits.top1, bucket.hits.top1),
        top3: paired(reference.hits.top3, bucket.hits.top3),
        top5: paired(reference.hits.top5, bucket.hits.top5),
        budgets: Object.fromEntries(budgets.map((budget) => [
          budget,
          paired(reference.budgets.get(budget).hits, bucket.budgets.get(budget).hits)
        ]))
      } : null,
      budgets: Object.fromEntries(budgets.map((budget) => {
        const target = bucket.budgets.get(budget);
        return [budget, {
          pools: target.pools,
          hit6: target.hit6,
          hit6Rate: pct(target.hit6, target.pools),
          averageColumns: target.pools ? Math.round((target.columns / target.pools) * 10) / 10 : null,
          averageFill: target.pools ? Math.round((target.fill / target.pools) * 10000) / 10000 : null,
          unbuildablePools: target.unbuildable
        }];
      }))
    };
  }
  return report;
}

function parseArgs(argv) {
  const options = { modes: ['v308', 'v309-baseline', 'v309.1'], budgets: [96, 180, 300], unit: 1.25, json: false };
  for (const arg of argv) {
    if (arg === '--json') options.json = true;
    else if (arg.startsWith('--modes=')) options.modes = arg.slice(8).split(',').filter(Boolean);
    else if (arg.startsWith('--budgets=')) options.budgets = arg.slice(10).split(',').map(Number).filter((value) => value > 0);
    else if (arg.startsWith('--unit=')) options.unit = Number(arg.slice(7));
    else if (arg.startsWith('--limit=')) options.limit = Number(arg.slice(8));
    else if (arg.startsWith('--flags=')) {
      options.flags = {};
      for (const pair of arg.slice(8).split(',').filter(Boolean)) {
        const [key, value] = pair.split(':');
        options.flags[key] = value !== '0';
      }
    }
  }
  return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = parseArgs(process.argv.slice(2));
  const report = runBacktest(options);
  if (options.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    console.log(`Kör arşiv · ${report.source} · birim ${report.unit} TL · ${report.windows} havuz`);
    for (const [mode, value] of Object.entries(report.modes)) {
      console.log(`\n${mode}  (puanlanan ${value.evaluated} koşu · sızıntı ${value.leakageMismatches})`);
      console.log(`  Top-1 %${value.top1} · Top-3 %${value.top3} · Top-5 %${value.top5}`);
      console.log(`  Pusu adayı olan koşu %${value.ambush.coverage} · Pusu Top-5 %${value.ambush.top5Hit}`);
      for (const [budget, entry] of Object.entries(value.budgets)) {
        console.log(`  ${budget} TL: 6/6 ${entry.hit6}/${entry.pools} (%${entry.hit6Rate}) · ort ${entry.averageColumns} kolon · doluluk %${Math.round((entry.averageFill || 0) * 1000) / 10} · kurulamayan ${entry.unbuildablePools}`);
      }
    }
  }
}

export { runBacktest, maskRow, winnerNumber, poolWindows };
