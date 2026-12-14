#!/usr/bin/env node
// Signal gate: the data-accumulation trigger for the features the archive could not test yet.
//
// KGS (restFit), form and En İyi D. (bestTimeFit) live in the TJK program page, which is only
// published on race day. The archive imported before that merge carries none of them, so their
// weights (restFit 1.5, form 19, bestTimeFit 0) have never been validated out of sample.
// This gate does nothing while coverage is thin. Once a signal passes the coverage threshold it
// runs the existing 5-fold walk-forward automatically and reports, per signal, whether it beats
// the fixed baseline with a paired p < 0,05. It never changes a weight.
//
// Usage: npm run signal:gate [-- --json] [--min-horses=100] [--min-races=30] [--min-days=23] [--limit=N]
const path = require('node:path');
const { coverageOf } = require('../lib/program-fields');
const { buildWalkForwardRaces } = require('../lib/walk-forward-report');
const { evaluateWalkForward } = require('../lib/advanced-model-evaluation');
const { loadBacktestRows } = require('../lib/archive-file');
const { normalizeArchiveRows } = require('../lib/archive-normalization');

const SIGNALS = [
  { key: 'kgs', feature: 'restFit', label: 'KGS → restFit' },
  { key: 'form', feature: 'form', label: 'Son 6 → form' },
  { key: 'bestTime', feature: 'bestTimeFit', label: 'En İyi D. → bestTimeFit' }
];

function argValue(name, fallback = null) {
  const hit = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

function hasValue(value) {
  return value !== null && value !== undefined && String(value).trim() !== '';
}

function fieldPresence(rows, key) {
  const dates = new Set();
  let races = 0;
  for (const row of rows) {
    const runners = Array.isArray(row?.program?.runners) ? row.program.runners : [];
    const present = runners.some((horse) => (key === 'daysSinceLastRace'
      ? Number.isFinite(Number(horse?.[key])) && hasValue(horse?.[key])
      : hasValue(horse?.[key])));
    if (!present) continue;
    races += 1;
    const date = String(row?.race_date || row?.raceDate || '').slice(0, 10);
    if (date) dates.add(date);
  }
  return { races, days: dates.size };
}

function coverageGate(rows, thresholds = {}) {
  const minHorses = Number(thresholds.minHorses) > 0 ? Number(thresholds.minHorses) : 100;
  const minRaces = Number(thresholds.minRaces) > 0 ? Number(thresholds.minRaces) : 30;
  const minDays = Number(thresholds.minDays) > 0 ? Number(thresholds.minDays) : 23;
  const coverage = coverageOf(rows);
  return SIGNALS.map((signal) => {
    const horses = Number(coverage[signal.key]) || 0;
    const presence = fieldPresence(rows, signal.key === 'kgs' ? 'daysSinceLastRace' : signal.key);
    const ready = horses >= minHorses && presence.races >= minRaces && presence.days >= minDays;
    return {
      ...signal,
      horses,
      horsesPct: Number(coverage[`${signal.key}Pct`]) || 0,
      races: presence.races,
      days: presence.days,
      ready,
      gap: ready ? null : {
        horses: Math.max(0, minHorses - horses),
        races: Math.max(0, minRaces - presence.races),
        days: Math.max(0, minDays - presence.days)
      }
    };
  });
}

function verdictFor(signal, evaluation) {
  if (!signal.ready) return `yetersiz (${signal.horses} at / ${signal.races} koşu / ${signal.days} gün)`;
  if (!evaluation) return 'kapsam var, walk-forward sonucu yok';
  if (!evaluation.validated) return `walk-forward yetersiz (${evaluation.eligibleRaces} koşu; 5 dilim + 30 koşu gerekir)`;
  if (evaluation.beatsBaseline === true) return 'KANIT VAR: ağırlık adayı (testte anlamlı)';
  return 'KANIT YOK: ağırlık 0’da / mevcut ağırlıkta kalır';
}

function run(args = {}) {
  const rawRows = args.rows || loadBacktestRows({ scope: 'domestic', limit: Number(args.limit) > 0 ? Number(args.limit) : undefined });
  if (!rawRows) throw new Error('Arşiv dosyası tam değil (meta.complete !== true); sinyal kapısı çalıştırılamaz.');
  const rows = normalizeArchiveRows(rawRows);
  const signals = coverageGate(rows, args);
  const anyReady = signals.some((signal) => signal.ready);
  let evaluation = null;
  let walkForwardError = null;
  if (anyReady) {
    try {
      const build = args.buildWalkForward || buildWalkForwardRaces;
      const evaluate = args.evaluateWalkForward || evaluateWalkForward;
      const { races } = build(rows);
      evaluation = evaluate(races).signalEvaluation || {};
    } catch (error) {
      walkForwardError = error?.message || String(error);
    }
  }
  const results = signals.map((signal) => {
    const signalEvaluation = evaluation ? evaluation[signal.feature] || null : null;
    return {
      key: signal.key,
      feature: signal.feature,
      label: signal.label,
      horses: signal.horses,
      horsesPct: signal.horsesPct,
      races: signal.races,
      days: signal.days,
      ready: signal.ready,
      gap: signal.gap,
      evaluation: signalEvaluation ? {
        validated: Boolean(signalEvaluation.validated),
        beatsBaseline: signalEvaluation.beatsBaseline,
        skillPValue: signalEvaluation.skillPValue,
        pointBetter: signalEvaluation.pointBetter,
        eligibleRaces: signalEvaluation.eligibleRaces,
        topOneHitRate: signalEvaluation.topOneHitRate,
        baselineTopOneHitRate: signalEvaluation.baselineTopOneHitRate
      } : null,
      verdict: walkForwardError ? `walk-forward hatası: ${walkForwardError}` : verdictFor(signal, signalEvaluation)
    };
  });
  return {
    archive: { rows: rows.length, from: rows.map((row) => row.race_date).filter(Boolean).sort()[0] || null, to: rows.map((row) => row.race_date).filter(Boolean).sort().at(-1) || null },
    thresholds: {
      minHorses: Number(args.minHorses) > 0 ? Number(args.minHorses) : 100,
      minRaces: Number(args.minRaces) > 0 ? Number(args.minRaces) : 30,
      minDays: Number(args.minDays) > 0 ? Number(args.minDays) : 23
    },
    walkForwardRan: anyReady && !walkForwardError,
    signals: results
  };
}

function format(report) {
  const lines = [];
  lines.push(`Sinyal kapısı · ${report.archive.rows} satır · ${report.archive.from} → ${report.archive.to}`);
  lines.push(`Eşik: ≥${report.thresholds.minHorses} at · ≥${report.thresholds.minRaces} koşu · ≥${report.thresholds.minDays} gün`);
  for (const signal of report.signals) {
    const coverage = `${signal.horses} at (%${signal.horsesPct}) · ${signal.races} koşu · ${signal.days} gün`;
    lines.push(`  ${signal.label.padEnd(22)} ${coverage.padEnd(38)} ${signal.verdict}`);
    if (signal.evaluation) {
      lines.push(`    top-1 ${signal.evaluation.topOneHitRate} vs taban ${signal.evaluation.baselineTopOneHitRate} · p=${signal.evaluation.skillPValue}`);
    }
  }
  if (!report.walkForwardRan) lines.push('Walk-forward çalıştırılmadı: kapsam eşiği geçilmedi (veri birikmesi bekleniyor).');
  return lines.join('\n');
}

if (require.main === module) {
  try {
    const report = run({
      minHorses: argValue('min-horses', 100),
      minRaces: argValue('min-races', 30),
      minDays: argValue('min-days', 23),
      limit: argValue('limit', 0)
    });
    if (process.argv.includes('--json')) {
      const target = argValue('out', path.join(__dirname, '..', 'tmp', 'signal-gate.json'));
      require('node:fs').mkdirSync(path.dirname(target), { recursive: true });
      require('node:fs').writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`);
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(format(report));
    }
  } catch (error) {
    console.error(error?.message || String(error));
    process.exit(1);
  }
}

module.exports = { run, coverageGate, verdictFor, fieldPresence, format, SIGNALS };
