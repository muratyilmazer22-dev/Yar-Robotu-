#!/usr/bin/env node
// Backfill the program-only fields (KGS, best time, form, s20, weightExtra, tack) into archive
// rows that were imported before the program CSV merge existed. The program page is only
// published on race day, so the source is either a program CSV you saved or the stored
// tjk_program_snapshots capture. Dry-run by default; pass --apply to write.
const fs = require('fs');
const path = require('path');
const parser = require('../parser');
const fields = require('../lib/program-fields');

function parseArgs(argv) {
  const args = { programs: [], apply: false, db: false, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--apply') args.apply = true;
    else if (arg === '--db') args.db = true;
    else if (arg === '--json') args.json = true;
    else if (arg === '--dry-run') args.apply = false;
    else if (arg.startsWith('--archive=')) args.archive = arg.slice('--archive='.length);
    else if (arg.startsWith('--program=')) args.programs.push(...arg.slice('--program='.length).split(',').filter(Boolean));
    else if (arg.startsWith('--date=')) args.date = arg.slice('--date='.length);
    else if (arg.startsWith('--city=')) args.city = arg.slice('--city='.length);
  }
  return args;
}

function readArchive(file) {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(parsed) ? parsed : parsed.rows || [];
}

function writeArchive(file, rows) {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (Array.isArray(parsed)) fs.writeFileSync(file, JSON.stringify(rows));
  else fs.writeFileSync(file, JSON.stringify({ ...parsed, rows }, null, 0));
}

function parseProgramCsv(file, args) {
  const text = fs.readFileSync(file, 'utf8');
  const detailed = parser.parseRacesDetailed(text);
  const metadata = typeof parser.parseBulletinMetadata === 'function' ? parser.parseBulletinMetadata(text) : {};
  const races = (detailed.races || []).map((race) => ({
    no: Number(race.no),
    distance: race.distance,
    surface: race.surface,
    horses: race.horses || []
  }));
  return { races, date: String(metadata?.date || '').slice(0, 10), city: metadata?.city || '' };
}

function runJson(args) {
  if (!args.archive) throw new Error('--archive=<json> gerekli.');
  if (!args.programs.length) throw new Error('En az bir --program=<csv> gerekli.');
  const rows = readArchive(args.archive);
  const before = fields.coverageOf(rows);
  const parsedPrograms = args.programs.map((file) => parseProgramCsv(file, args));
  const programRaces = parsedPrograms.flatMap((item) => item.races);
  // Tarih/pist kartın kendisinden okunur; okunamazsa --date/--city zorunlu. Aksi hâlde kart
  // bütün arşiv günlerine yazılırdı.
  const date = String(args.date || parsedPrograms.map((item) => item.date).find(Boolean) || '').slice(0, 10);
  const city = String(args.city || parsedPrograms.map((item) => item.city).find(Boolean) || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Program kartının tarihi okunamadı. --date=YYYY-MM-DD (ve varsa --city=...) verin; kart yalnızca kendi gününe yazılır.');
  }
  const merged = fields.mergeIntoArchive(rows, programRaces, { date, city });
  const after = fields.coverageOf(rows);
  if (args.apply && merged.matchedRunners) writeArchive(args.archive, rows);
  return { mode: 'json', archive: args.archive, programs: args.programs, before, after, ...merged, applied: Boolean(args.apply && merged.matchedRunners) };
}

async function runDb(args) {
  const { db, pool } = require('../lib/db');
  const { raceHistory } = require('../lib/db/schema');
  const { and, eq } = require('drizzle-orm');
  const { rows: snapshots } = await pool.query('select race_date, city, raw_csv from public.tjk_program_snapshots order by race_date, city');
  let matchedRunners = 0;
  let touchedRaces = 0;
  let scannedSnapshots = 0;
  let before = { total: 0, kgs: 0, bestTime: 0 };
  let after = { total: 0, kgs: 0, bestTime: 0 };
  for (const snapshot of snapshots) {
    const date = String(snapshot.race_date).slice(0, 10);
    const city = snapshot.city;
    if (args.date && date !== args.date) continue;
    if (args.city && String(city).toLocaleUpperCase('tr-TR') !== String(args.city).toLocaleUpperCase('tr-TR')) continue;
    const programRaces = parseProgramCsvText(snapshot.raw_csv);
    if (!programRaces.length) continue;
    scannedSnapshots += 1;
    const raceRows = await db.select().from(raceHistory).where(and(eq(raceHistory.raceDate, date), eq(raceHistory.city, city)));
    const adapted = raceRows.map((row) => ({ race_date: row.raceDate, city: row.city, race_no: row.raceNo, program: row.program }));
    before = addCoverage(before, fields.coverageOf(adapted));
    const merged = fields.mergeIntoArchive(adapted, programRaces);
    after = addCoverage(after, fields.coverageOf(adapted));
    matchedRunners += merged.matchedRunners;
    touchedRaces += merged.touchedRaces;
    if (args.apply && merged.matchedRunners) {
      for (const row of adapted) {
        await db.update(raceHistory).set({ program: row.program }).where(and(
          eq(raceHistory.raceDate, row.race_date),
          eq(raceHistory.city, row.city),
          eq(raceHistory.raceNo, row.race_no)
        ));
      }
    }
  }
  return { mode: 'db', snapshots: scannedSnapshots, matchedRunners, touchedRaces, before, after, applied: Boolean(args.apply && matchedRunners) };
}

function parseProgramCsvText(text) {
  const races = parser.parseRacesDetailed(String(text || '')).races || [];
  return races.map((race) => ({ no: Number(race.no), horses: race.horses || [] }));
}

function addCoverage(a, b) {
  return {
    total: (a.total || 0) + (b.total || 0),
    kgs: (a.kgs || 0) + (b.kgs || 0),
    bestTime: (a.bestTime || 0) + (b.bestTime || 0)
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const summary = args.db ? await runDb(args) : runJson(args);
  if (args.json) console.log(JSON.stringify(summary, null, 2));
  else {
    console.log(`Program alanları geri doldurma · ${summary.mode === 'db' ? 'veritabanı' : 'JSON'} · ${summary.applied ? 'UYGULANDI' : 'deneme (yazılmadı)'}`);
    console.log(`  eşleşen at: ${summary.matchedRunners} · dokunulan koşu: ${summary.touchedRaces}`);
    console.log(`  KGS: ${summary.before.kgs}/${summary.before.total} -> ${summary.after.kgs}/${summary.after.total}`);
    console.log(`  En İyi D.: ${summary.before.bestTime}/${summary.before.total} -> ${summary.after.bestTime}/${summary.after.total}`);
    if (!summary.matchedRunners) console.log('  Not: eşleşme yok. Program CSV\'si arşivdeki tarih/şehirle aynı olmalı; TJK geçmiş program sayfası yayınlamıyor.');
  }
}

if (require.main === module) {
  main().catch((error) => { console.error(error?.stack || String(error)); process.exit(1); });
}

module.exports = { parseArgs, runJson, runDb, parseProgramCsvText };
