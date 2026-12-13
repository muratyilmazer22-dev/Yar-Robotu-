#!/usr/bin/env node
// Measures the two signals that the archive could not test until the program fields were merged:
// KGS (restFit) and best time (bestTimeFit). It refuses to draw a conclusion on a thin sample.
const fs = require('fs');
const fields = require('../lib/program-fields');

function parseArgs(argv) {
  const args = { json: false, min: 100 };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--json') args.json = true;
    else if (arg.startsWith('--archive=')) args.archive = arg.slice('--archive='.length);
    else if (arg.startsWith('--min=')) args.min = Number(arg.slice('--min='.length)) || 100;
  }
  return args;
}

function readArchive(file) {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(parsed) ? parsed : parsed.rows || [];
}

function run(args) {
  if (!args.archive) throw new Error('--archive=<json> gerekli.');
  const rows = readArchive(args.archive);
  const coverage = fields.coverageOf(rows);
  const rest = coverage.kgs >= args.min ? fields.restBands(rows) : [];
  const best = coverage.bestTime >= args.min ? fields.bestTimeAuc(rows) : { pairs: 0, auc: null };
  const kgsVerdict = coverage.kgs < args.min
    ? `yetersiz (${coverage.kgs}/${args.min})`
    : rest.length ? 'ölçüldü' : 'kapsam var, sonuç yok';
  const bestVerdict = coverage.bestTime < args.min
    ? `yetersiz (${coverage.bestTime}/${args.min})`
    : best.auc !== null ? 'ölçüldü' : 'kapsam var, sonuç yok';
  const verdict = { kgs: kgsVerdict, bestTime: bestVerdict };
  // Terfi ölçümü walk-forward ister: en az 18 eğitim günü + 5 test dilimi ve her sinyalin
  // en az 30 koşuda kapsaması gerekir. Eksik miktarı yaz ki veri toplama hedefi net olsun.
  const datesOf = (list) => new Set(list.map((row) => String(row?.race_date || row?.raceDate || '').slice(0, 10)).filter(Boolean));
  const daysWithField = (key) => datesOf(rows.filter((row) => (row?.program?.runners || []).some((horse) => horse?.[key] !== null && horse?.[key] !== undefined && String(horse[key]).trim() !== ''))).size;
  const sample = {
    dates: datesOf(rows).size,
    kgsDays: daysWithField('daysSinceLastRace'),
    bestTimeDays: daysWithField('bestTime'),
    neededDates: 23
  };
  return { archive: args.archive, min: args.min, coverage, rest, bestTime: best, verdict, sample };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const report = run(args);
  if (args.json) { console.log(JSON.stringify(report, null, 2)); return; }
  console.log('Sinyal doğrulama · ' + report.archive);
  console.log(`  Kapsam: KGS ${report.coverage.kgs}/${report.coverage.total} (%${report.coverage.kgsPct}) · En İyi D. ${report.coverage.bestTime}/${report.coverage.total} (%${report.coverage.bestTimePct})`);
  console.log(`  KGS (restFit): ${report.verdict.kgs}`);
  if (report.rest.length) {
    for (const band of report.rest) console.log(`    ${band.label.padEnd(7)} n=${String(band.n).padStart(5)} kazanma ${band.winPct.toFixed(2)}% beklenti ${band.expectedPct.toFixed(2)}% oran ${band.ratio.toFixed(2)}x`);
  }
  console.log(`  En İyi D. (bestTimeFit): ${report.verdict.bestTime}`);
  if (report.bestTime.auc !== null) console.log(`    AUC ${report.bestTime.auc.toFixed(3)} (${report.bestTime.pairs} ikili)`);
  if (report.verdict.kgs !== 'ölçüldü' || report.verdict.bestTime !== 'ölçüldü') {
    console.log('  Not: ölçüm için önce program CSV alanlarını arşive ekleyin (npm run backfill:program).');
    console.log(`  Ölçüm eşiği: ≥${args.min} at kapsam, ≥30 koşu ve ≥${report.sample.neededDates} farklı yarış günü (18 eğitim + 5 test dilimi).`);
    console.log(`  Arşivde ${report.sample.dates} gün var; KGS'li ${report.sample.kgsDays} gün, En İyi D.'li ${report.sample.bestTimeDays} gün.`);
  }
}

if (require.main === module) {
  try { main(); } catch (error) { console.error(error?.message || String(error)); process.exit(1); }
}

module.exports = { run };
