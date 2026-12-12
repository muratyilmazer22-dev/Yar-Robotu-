const { analyzeRace } = require('../scoring');
const { createArchiveIndexes, buildScoringRace } = require('./archive-scoring');
const { partitionBacktestRows } = require('./archive-quality');
const { evaluateWalkForward } = require('./advanced-model-evaluation');
const { MODEL_VERSION } = require('./model-version');

function identity(horse) {
  const number = horse?.horseNumber ?? horse?.no ?? horse?.number;
  if (number != null && Number.isFinite(Number(number))) return `number:${Number(number)}`;
  return `name:${String(horse?.name || '').toLocaleUpperCase('tr-TR').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I').replace(/[^A-Z0-9]+/g, ' ').trim()}`;
}

function walkForwardFingerprint(rows) {
  const dates = rows.map((row) => String(row.raceDate || row.race_date || '').slice(0, 10)).filter(Boolean).sort();
  return `${MODEL_VERSION}:${rows.length}:${dates[0] || ''}:${dates.at(-1) || ''}`;
}

function buildWalkForwardRaces(rows) {
  const { eligible } = partitionBacktestRows(Array.isArray(rows) ? rows : []);
  const indexes = createArchiveIndexes(eligible);
  const races = [];
  for (const row of eligible) {
    const program = row.program || {};
    const results = row.results || {};
    const horses = Array.isArray(program.runners) ? program.runners : [];
    const finishers = Array.isArray(results.runners) ? results.runners : [];
    if (horses.length < 2 || finishers.length < 1) continue;
    const finishById = new Map(finishers.map((horse) => [identity(horse), Number(horse.finishPosition)]).filter(([, place]) => Number.isFinite(place) && place > 0));
    const { scoringRace, raceDate } = buildScoringRace(row, indexes);
    const scores = analyzeRace(scoringRace);
    const winner = scores.find((horse) => finishById.get(identity(horse)) === 1);
    if (!winner) continue;
    races.push({
      date: raceDate,
      city: String(row.city || ''),
      country: String(row.country || program.country || ''),
      countryCode: String(row.countryCode || program.countryCode || ''),
      surface: String(program.surface || ''),
      distance: Number.isFinite(Number(program.distance)) ? Number(program.distance) : null,
      winner: Number(winner.number),
      horses: scores.map((horse) => ({
        number: Number(horse.number),
        finishPosition: finishById.get(identity(horse)) ?? null,
        agf: Number.isFinite(horse.agf) ? horse.agf : null,
        features: horse.features,
        coverage: horse.coverage,
        runningStyle: horse.runningStyle,
        isFrontRunner: horse.isFrontRunner,
        frontRunner: horse.frontRunner,
        isSprinter: horse.isSprinter,
        style: horse.style,
        runningType: horse.runningType,
        marketAgreement: horse.marketAgreement
      }))
    });
  }
  return { eligible, races };
}

function computeWalkForwardReport(rows) {
  const { eligible, races } = buildWalkForwardRaces(rows);
  return { fingerprint: walkForwardFingerprint(eligible), races: races.length, report: evaluateWalkForward(races) };
}

module.exports = { walkForwardFingerprint, buildWalkForwardRaces, computeWalkForwardReport };
