// Program-only fields (KGS, best time, form, s20) live in the TJK program CSV, not in the result
// CSV. The archive import merges them at race day, but rows imported before that merge carry none.
// This module is the shared, Node-only helper for the backfill and validation scripts.
const { mergeProgramData } = require('./tjk-csv');

function hasValue(value) {
  return value !== null && value !== undefined && String(value).trim() !== '';
}

function coverageOf(rows) {
  let total = 0;
  let kgs = 0;
  let bestTime = 0;
  let form = 0;
  let s20 = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    for (const horse of row?.program?.runners || []) {
      total += 1;
      if (Number.isFinite(Number(horse?.daysSinceLastRace)) && hasValue(horse?.daysSinceLastRace)) kgs += 1;
      if (hasValue(horse?.bestTime)) bestTime += 1;
      if (hasValue(horse?.form)) form += 1;
      if (Number.isFinite(Number(horse?.s20)) && hasValue(horse?.s20)) s20 += 1;
    }
  }
  const pct = (value) => (total ? Math.round((value / total) * 1000) / 10 : 0);
  return {
    total,
    kgs,
    bestTime,
    form,
    s20,
    kgsPct: pct(kgs),
    bestTimePct: pct(bestTime),
    formPct: pct(form),
    s20Pct: pct(s20)
  };
}

// Tarih zorunludur: program kartı yalnızca kendi gününe yazılabilir. Tarih (ve varsa pist)
// verilmezse aynı numaralı koşular bütün arşiv günlerine eşleşiyordu — 62 atlık bir kart
// 8.799 atı "eşleştirdi". Kart dolu olsaydı tek günün formu 91 güne yazılacaktı.
function mergeIntoArchive(archiveRows, programRaces, options = {}) {
  const rows = Array.isArray(archiveRows) ? archiveRows : [];
  const date = String(options.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('mergeIntoArchive: tarih zorunlu (YYYY-MM-DD). Program kartı yalnızca kendi gününe yazılır.');
  }
  const city = String(options.city || '').trim();
  const byRaceNo = new Map();
  for (const race of Array.isArray(programRaces) ? programRaces : []) {
    const no = Number(race?.no ?? race?.raceNo);
    if (Number.isSafeInteger(no) && no > 0 && !byRaceNo.has(no)) byRaceNo.set(no, race);
  }
  let matchedRunners = 0;
  let touchedRaces = 0;
  let skippedByCondition = 0;
  for (const row of rows) {
    if (String(row?.race_date || '').slice(0, 10) !== date) continue;
    if (city && String(row?.city || '').toLocaleUpperCase('tr-TR') !== city.toLocaleUpperCase('tr-TR')) continue;
    const race = byRaceNo.get(Number(row?.race_no));
    if (!race) continue;
    // Aynı gün/pist/koşu numarası iki farklı karta ait olabilir; mesafe ya da yüzey uyuşmuyorsa yazma.
    const rowDistance = Number(row?.program?.distance);
    const raceDistance = Number(race?.distance);
    if (Number.isFinite(rowDistance) && Number.isFinite(raceDistance) && rowDistance !== raceDistance) {
      skippedByCondition += 1;
      continue;
    }
    const rowSurface = String(row?.program?.surface || '').trim().toLocaleLowerCase('tr-TR');
    const raceSurface = String(race?.surface || '').trim().toLocaleLowerCase('tr-TR');
    if (rowSurface && raceSurface && rowSurface !== raceSurface) {
      skippedByCondition += 1;
      continue;
    }
    const adapted = { no: Number(row.race_no), program: row.program };
    const result = mergeProgramData([adapted], [race]);
    if (result.matched) {
      matchedRunners += result.matched;
      touchedRaces += 1;
    }
  }
  return { matchedRunners, touchedRaces, skippedByCondition };
}

function parseRaceTime(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  const parts = text.split(':').map(Number);
  if (parts.some((part) => !Number.isFinite(part))) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return null;
}

function winnerNumberOf(row) {
  const winner = (row?.results?.runners || []).find((horse) => Number(horse?.finishPosition) === 1);
  if (!winner) return null;
  const number = Number(winner.horseNumber ?? winner.no);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

// Mann-Whitney AUC of the within-race best-time fit (fastest = highest). 0.5 means no signal.
function bestTimeAuc(rows) {
  let pairs = 0;
  let wins = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    const runners = row?.program?.runners || [];
    const winnerNo = winnerNumberOf(row);
    if (winnerNo === null) continue;
    const times = runners.map((horse) => parseRaceTime(horse?.bestTime));
    const valid = times.filter((time) => Number.isFinite(time) && time > 0);
    if (valid.length < 2) continue;
    const fastest = Math.min(...valid);
    const slowest = Math.max(...valid);
    if (!(slowest > fastest)) continue;
    const fit = (time) => (Number.isFinite(time) && time > 0 ? (slowest - time) / (slowest - fastest) : null);
    const winnerIndex = runners.findIndex((horse) => Number(horse.horseNumber ?? horse.no) === winnerNo);
    const winnerFit = winnerIndex >= 0 ? fit(times[winnerIndex]) : null;
    if (winnerFit === null) continue;
    runners.forEach((horse, index) => {
      if (index === winnerIndex) return;
      const otherFit = fit(times[index]);
      if (otherFit === null) return;
      pairs += 1;
      if (winnerFit > otherFit) wins += 1;
      else if (winnerFit === otherFit) wins += 0.5;
    });
  }
  return { pairs, auc: pairs ? wins / pairs : null };
}

function restBands(rows) {
  const bands = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const runners = row?.program?.runners || [];
    const winnerNo = winnerNumberOf(row);
    if (winnerNo === null) continue;
    const mass = runners.reduce((sum, horse) => sum + (Number(horse?.agf) || 0), 0);
    for (const horse of runners) {
      const days = Number(horse?.daysSinceLastRace);
      if (!Number.isFinite(days) || days < 0) continue;
      const label = days <= 15 ? '<=15' : days <= 30 ? '16-30' : days <= 60 ? '31-60' : days <= 120 ? '61-120' : '120+';
      if (!bands.has(label)) bands.set(label, { n: 0, wins: 0, expected: 0 });
      const band = bands.get(label);
      band.n += 1;
      band.expected += mass > 0 ? (Number(horse.agf) || 0) / mass : 1 / runners.length;
      if (Number(horse.horseNumber ?? horse.no) === winnerNo) band.wins += 1;
    }
  }
  const order = ['<=15', '16-30', '31-60', '61-120', '120+'];
  return order.filter((label) => bands.has(label)).map((label) => {
    const band = bands.get(label);
    return {
      label,
      n: band.n,
      wins: band.wins,
      winPct: band.n ? (band.wins / band.n) * 100 : 0,
      expectedPct: band.n ? (band.expected / band.n) * 100 : 0,
      ratio: band.expected > 0 ? band.wins / band.expected : 0
    };
  });
}

module.exports = { coverageOf, mergeIntoArchive, parseRaceTime, bestTimeAuc, restBands };
