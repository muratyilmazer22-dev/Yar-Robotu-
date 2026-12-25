#!/usr/bin/env node
// v345.0 — ÇOKLU YARIŞ DOĞRULAMA (OUT-OF-SAMPLE / WALK-FORWARD GATE).
//
// Amaç: tek bir yarış gününü/hipodromu "kurtaran" ama diğer günlerde başarıyı düşüren
// (overfitting) değişiklikleri yakalamak. Puanlama ağırlıklarını DEĞİŞTİRMEZ; yalnız ölçer.
//
//   node scripts/verify-multi-fixture.js                     # referans (mevcut ağırlıklar)
//   node scripts/verify-multi-fixture.js --candidate=w.json  # aday ağırlıklarla karşılaştır
//   node scripts/verify-multi-fixture.js --json
//
// Kapsam:
//   1) fixtures/ altındaki TÜM .txt (yerli + yabancı) ve archive biçimli .json bültenleri:
//      parse + plan (kolon/TL) + kaos/PAS GEÇ + bilinen kazanan varsa top-1/top-3.
//   2) Yerleşik arşivdeki TÜM farklı yarış günü + hipodrom grupları (data/archive-domestic.json.gz):
//      gün/hipodrom başına top-1/top-3. Overfitting kararı bu gruplardan verilir.
//
// Aday dosyası biçimi: { "weights": { "market": 34, "rating": 11, ... } }
// (BASE_WEIGHT_POINTS ile aynı ölçek; verilmeyen ölçütler mevcut ağırlığını korur.)
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const parser = require('../parser');
const scoring = require('../scoring');
const ekuri = require('../lib/ekuri');
const protection = require('../lib/coupon-protection');
const kasaGuard = require('../lib/v345-kasa-guard');
const { createArchiveIndexes, buildScoringRace } = require('../lib/archive-scoring');
const { loadBacktestRows } = require('../lib/archive-file');

const FIXTURE_DIR = path.join(ROOT, 'fixtures');
const MIN_DELTA_DEFAULT = 1;

function parseArgs(argv) {
  const options = {
    json: false,
    candidate: '',
    minDelta: MIN_DELTA_DEFAULT,
    budget: 300,
    unit: 1.25,
    archive: true,
    fixtures: true
  };
  for (const arg of argv) {
    if (arg === '--json') options.json = true;
    else if (arg === '--no-archive') options.archive = false;
    else if (arg === '--fixtures-only') options.archive = false;
    else if (arg.startsWith('--candidate=')) options.candidate = arg.slice('--candidate='.length);
    else if (arg.startsWith('--min-delta=')) options.minDelta = Number(arg.slice('--min-delta='.length)) || MIN_DELTA_DEFAULT;
    else if (arg.startsWith('--budget=')) options.budget = Number(arg.slice('--budget='.length)) || 300;
    else if (arg.startsWith('--unit=')) options.unit = Number(arg.slice('--unit='.length)) || 1.25;
  }
  return options;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function discoverFixtures(dir = FIXTURE_DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => /\.(txt|json)$/i.test(name))
    .sort()
    .map((name) => path.join(dir, name));
}

function isArchiveRow(value) {
  return Boolean(value && typeof value === 'object' && value.program && Array.isArray(value.program.runners));
}

function fixtureRaces(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (/\.json$/i.test(file)) {
    const parsed = readJson(file);
    if (!parsed) return { kind: 'json-invalid', races: [], winners: null, archiveRows: [] };
    if (Array.isArray(parsed) && parsed.every(isArchiveRow)) {
      return { kind: 'json-archive', races: [], winners: null, archiveRows: parsed };
    }
    if (Array.isArray(parsed?.races) && parsed.races.every(isArchiveRow)) {
      return { kind: 'json-archive', races: [], winners: parsed.winners || null, archiveRows: parsed.races };
    }
    if (Array.isArray(parsed?.races)) {
      return { kind: 'json-races', races: parsed.races, winners: parsed.winners || null, archiveRows: [] };
    }
    return { kind: 'json-skip', races: [], winners: null, archiveRows: [] };
  }
  const detailed = parser.parseRacesDetailed(text);
  return { kind: 'text', races: Array.isArray(detailed?.races) ? detailed.races : [], winners: null, archiveRows: [] };
}

function dayKeyOfRace(race, fallback) {
  const date = String(race?.date || '').trim();
  const city = String(race?.city || '').trim();
  return date || city ? `${date}|${city}` : fallback;
}

function winnerNumberFromRow(row) {
  const results = Array.isArray(row?.results)
    ? row.results
    : Array.isArray(row?.results?.runners)
      ? row.results.runners
      : [];
  const winner = results.find((runner) => Number(runner?.finishPosition) === 1);
  return winner ? scoring.horseNumber({ number: winner.horseNumber ?? winner.no ?? winner.number }) : null;
}

function rankOfWinner(horses, winner) {
  if (!(winner > 0)) return null;
  const index = (horses || []).findIndex((horse) => scoring.horseNumber(horse) === winner);
  return index >= 0 ? index + 1 : null;
}

function summarizeRanks(ranks) {
  const list = ranks.filter((rank) => Number.isFinite(rank));
  if (!list.length) return { races: 0, top1: null, top3: null };
  return {
    races: list.length,
    top1: Number(((list.filter((rank) => rank === 1).length / list.length) * 100).toFixed(2)),
    top3: Number(((list.filter((rank) => rank <= 3).length / list.length) * 100).toFixed(2))
  };
}

function buildPlan(races, budget, unit) {
  const open = (races || []).filter((race) => race && Array.isArray(race.horses) && race.horses.length);
  if (open.length < 6) return { ok: false, reason: `açık koşu ${open.length} (<6)` };
  const legs = open.slice(0, 6).map((race) => {
    const ranking = scoring.analyzeBulletinRace(race, []);
    return protection.buildLeg(race, ekuri.selectionUnits(ranking));
  });
  const picks = protection.legsToPicks(legs);
  const planned = protection.planCoupon(picks, budget, unit, 'auto');
  if (!planned?.ok) return { ok: false, reason: planned?.error || 'plan kurulamadı' };
  const guard = kasaGuard.evaluate(picks.map((pick, index) => ({ ...pick, count: planned.plan.counts?.[index] })));
  return {
    ok: true,
    counts: planned.plan.counts,
    columns: planned.plan.columns,
    total: planned.plan.total,
    chaosCount: guard.chaosCount,
    noBet: guard.noBet
  };
}

function evaluateFixture(file, { budget, unit }) {
  const parsed = fixtureRaces(file);
  const name = path.relative(ROOT, file);
  if (!parsed.races.length && !parsed.archiveRows.length) {
    return { name, kind: parsed.kind, skipped: true };
  }
  if (parsed.archiveRows.length) {
    const indexes = createArchiveIndexes(parsed.archiveRows);
    const rows = parsed.archiveRows.map((row) => {
      const race = buildScoringRace(row, indexes);
      const horses = scoring.analyzeRace(race);
      const winner = Number(parsed.winners?.[row.race_no] ?? winnerNumberFromRow(row)) || null;
      return { race, horses, winner };
    });
    const ranks = rows.map((row) => rankOfWinner(row.horses, row.winner));
    const first = parsed.archiveRows[0] || {};
    return {
      name,
      kind: parsed.kind,
      day: `${first.race_date || ''}|${first.city || ''}`,
      races: parsed.archiveRows.length,
      horses: parsed.archiveRows.reduce((sum, row) => sum + (row.program?.runners?.length || 0), 0),
      ...summarizeRanks(ranks),
      plan: buildPlan(rows.map((row) => row.race), budget, unit)
    };
  }
  const ranks = [];
  for (const race of parsed.races) {
    const horses = scoring.analyzeBulletinRace(race, []);
    const winner = Number(parsed.winners?.[race.no]) || null;
    ranks.push(rankOfWinner(horses, winner));
  }
  return {
    name,
    kind: parsed.kind,
    day: dayKeyOfRace(parsed.races[0], name),
    races: parsed.races.length,
    horses: parsed.races.reduce((sum, race) => sum + (race.horses?.length || 0), 0),
    ...summarizeRanks(ranks),
    plan: buildPlan(parsed.races, budget, unit)
  };
}

function evaluateArchiveDays(candidateWeights, { minRaces = 1 } = {}) {
  const rows = loadBacktestRows({ scope: 'all' });
  if (!rows || !rows.length) return { ok: false, reason: 'arşiv dosyası tam değil / yok', days: [] };
  const indexes = createArchiveIndexes(rows);
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.race_date || ''}|${row.city || ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const days = [];
  for (const [key, list] of groups) {
    if (list.length < minRaces) continue;
    const baselineRanks = [];
    const candidateRanks = [];
    for (const row of list) {
      const race = buildScoringRace(row, indexes);
      const horses = scoring.analyzeRace(race);
      const winner = winnerNumberFromRow(row);
      if (!winner) continue;
      baselineRanks.push(rankOfWinner(horses, winner));
      candidateRanks.push(rankOfWinner(candidateWeights ? scoring.rankForWeights(horses, candidateWeights) : horses, winner));
    }
    const base = summarizeRanks(baselineRanks);
    const cand = summarizeRanks(candidateRanks);
    if (!base.races) continue;
    days.push({
      day: key,
      races: base.races,
      baseline: base,
      candidate: cand,
      deltaTop1: cand.top1 - base.top1,
      deltaTop3: cand.top3 - base.top3
    });
  }
  days.sort((a, b) => a.day.localeCompare(b.day));
  return { ok: true, days };
}

function detectOverfit(rows, { metric = 'deltaTop3', minDelta = MIN_DELTA_DEFAULT } = {}) {
  const scored = (rows || []).filter((row) => Number.isFinite(Number(row?.[metric])));
  const improved = scored.filter((row) => Number(row[metric]) >= minDelta);
  const degraded = scored.filter((row) => Number(row[metric]) <= -minDelta);
  const overfit = improved.length > 0 && degraded.length > 0;
  const sorted = scored.slice().sort((a, b) => Number(b[metric]) - Number(a[metric]));
  const best = sorted.length ? Number(sorted[0][metric]).toFixed(2) : '0.00';
  const worst = sorted.length ? Number(sorted[sorted.length - 1][metric]).toFixed(2) : '0.00';
  return {
    metric,
    minDelta,
    overfit,
    improved,
    degraded,
    maxGain: sorted.length ? Number(sorted[0][metric]) : 0,
    maxLoss: sorted.length ? Number(sorted[sorted.length - 1][metric]) : 0,
    summary: overfit
      ? `OVERFIT: ${improved.length} gün iyileşiyor, ${degraded.length} gün kötüleşiyor (en iyi +${best} / en kötü ${worst} puan). Değişiklik tek güne özgü; yayına alınmamalı.`
      : `Tutarlı: iyileşen ve kötüleşen günler birlikte görülmedi (en iyi +${best} / en kötü ${worst} puan).`
  };
}

function candidateWeightsFrom(file) {
  if (!file) return null;
  const data = readJson(path.isAbsolute(file) ? file : path.join(ROOT, file));
  if (!data) throw new Error(`aday dosyası okunamadı: ${file}`);
  const overrides = data.weights || data.overrides || data;
  if (!overrides || typeof overrides !== 'object') throw new Error('aday dosyası { "weights": { ... } } biçiminde olmalı');
  return scoring.projectWeights({ ...scoring.BASE_WEIGHT_POINTS, ...overrides });
}

function run(options = {}) {
  const settings = { ...parseArgs([]), ...options };
  const weights = candidateWeightsFrom(settings.candidate);
  const fixtures = settings.fixtures
    ? discoverFixtures().map((file) => evaluateFixture(file, settings))
    : [];
  const archive = settings.archive ? evaluateArchiveDays(weights) : { ok: false, reason: 'atlandı', days: [] };
  const overfit = archive.ok
    ? detectOverfit(archive.days, { minDelta: settings.minDelta })
    : detectOverfit([], { minDelta: settings.minDelta });
  return { candidate: settings.candidate || null, weights, fixtures, archive, overfit };
}

function formatPercent(value) {
  return value === null || value === undefined ? '—' : `${Number(value).toFixed(1)}%`;
}

function printReport(result) {
  console.log(`\n=== v345.0 ÇOKLU YARIŞ DOĞRULAMA ${result.candidate ? `· ADAY: ${result.candidate}` : '· REFERANS (mevcut ağırlıklar)'} ===`);
  const fixtures = result.fixtures.filter((row) => !row.skipped);
  const domestic = fixtures.filter((row) => !/foreign|abroad/i.test(row.kind) && !/tampa|cranbourne|oaklawn|penn|turfway|philadelphia|valparaiso|zia/i.test(row.name));
  const foreign = fixtures.filter((row) => !domestic.includes(row));
  console.log(`Fikstür: ${fixtures.length} (yerli ${domestic.length} · yabancı ${foreign.length}) · at ${fixtures.reduce((sum, row) => sum + (row.horses || 0), 0)}`);
  for (const row of fixtures) {
    const plan = row.plan?.ok ? `${row.plan.columns} kolon · ${Number(row.plan.total).toFixed(2)} TL · kaos ${row.plan.chaosCount}${row.plan.noBet ? ' · PAS GEÇ' : ''}` : `plan yok (${row.plan?.reason || '—'})`;
    const hit = row.races && row.top3 !== null ? `top-1 ${formatPercent(row.top1)} · top-3 ${formatPercent(row.top3)} (${row.races} koşu)` : 'kazanan yok (program-only)';
    console.log(`  · ${row.name} [${row.kind}] ${row.races} koşu · ${hit} · ${plan}`);
  }
  if (result.archive.ok) {
    console.log(`\nArşiv gün/hipodrom grubu: ${result.archive.days.length}`);
    const worst = result.archive.days.slice().sort((a, b) => a.deltaTop3 - b.deltaTop3).slice(0, 5);
    const best = result.archive.days.slice().sort((a, b) => b.deltaTop3 - a.deltaTop3).slice(0, 5);
    console.log(`  En iyi 5 gün (Δtop-3): ${best.map((row) => `${row.day} +${row.deltaTop3.toFixed(2)}`).join(' · ')}`);
    console.log(`  En kötü 5 gün (Δtop-3): ${worst.map((row) => `${row.day} ${row.deltaTop3.toFixed(2)}`).join(' · ')}`);
    const totals = result.archive.days.reduce((acc, row) => {
      acc.base += row.baseline.top3 * row.races;
      acc.cand += row.candidate.top3 * row.races;
      acc.races += row.races;
      return acc;
    }, { base: 0, cand: 0, races: 0 });
    if (totals.races) {
      console.log(`  Ağırlıklı top-3: referans ${(totals.base / totals.races).toFixed(2)}% → aday ${(totals.cand / totals.races).toFixed(2)}% (${totals.races} koşu)`);
    }
  } else {
    console.log(`\nArşiv grubu atlandı: ${result.archive.reason}`);
  }
  console.log(`\nSONUÇ: ${result.overfit.summary}`);
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const result = run(options);
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else printReport(result);
  if (result.overfit.overfit) process.exitCode = 1;
}

module.exports = {
  MIN_DELTA_DEFAULT,
  parseArgs,
  discoverFixtures,
  fixtureRaces,
  evaluateFixture,
  evaluateArchiveDays,
  detectOverfit,
  candidateWeightsFrom,
  run
};

if (require.main === module) main();
