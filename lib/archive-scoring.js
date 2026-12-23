const raceContext = require('./race-context');
const classHistory = require('../class-history');
const pedigreeHistory = require('./pedigree-history');
const pedigreeGuard = require('./pedigree-guard');
const raceRelations = require('./race-relations');
const { validateArchiveRow } = require('./archive-validation');

// The backtest and the offline experiments must score archived races with the same derived
// features; otherwise an experiment measures a different pipeline than the one that ships.
function archiveFormScore(index, horse, raceDate) {
  if (String(horse?.form || '').trim()) return null;
  const prior = raceContext.findHorseStarts(index, horse?.name, raceDate)
    .filter((start) => start.date < raceDate)
    .slice(0, 6);
  if (!prior.length) return null;
  const average = prior.reduce((sum, start) => sum + Math.max(0, 10 - Math.min(10, Number(start.place) || 10)), 0) / prior.length;
  return Math.round(average * 10);
}

function createArchiveIndexes(rows) {
  return {
    contextIndex: raceContext.createIndex(rows),
    classIndex: classHistory.createIndex(rows),
    pedigreeIndex: pedigreeHistory.createIndex(rows),
    damIndex: pedigreeGuard.createDamLineIndex(rows),
    relationIndex: raceRelations.createIndex(rows)
  };
}

// v335.0 — `keepOdds` yarış öncesi Ganyan'ı korur (neden: bağlam hafızası Ganyan sinyallerini
// gerçek veriden kalibre edebilsin). Varsayılan KAPALI ⇒ puanlama, kapılar ve altın kart birebir.
function buildScoringRace(row, indexes, options = {}) {
  const { contextIndex, classIndex, pedigreeIndex, damIndex, relationIndex } = indexes || {};
  const keepOdds = Boolean(options && options.keepOdds === true);
  const validation = validateArchiveRow(row);
  const safeRow = validation.sanitized;
  const program = safeRow.program || {};
  const horses = Array.isArray(program.runners) ? program.runners : [];
  const raceDate = String(safeRow.raceDate || safeRow.race_date || '').slice(0, 10);
  const scoringHorses = horses.map((horse) => ({
    ...horse,
    odds: keepOdds && Number.isFinite(Number(horse.odds)) && Number(horse.odds) > 0 ? Number(horse.odds) : null,
    ...raceContext.scoreForHorse(contextIndex, horse.name, {
      city: safeRow.city,
      country: safeRow.country || program.country || '',
      countryCode: safeRow.countryCode || program.countryCode || '',
      weather: program.weather,
      surface: program.surface,
      trackCondition: program.trackCondition,
      surfaceChange: program.surfaceChange,
      distance: program.distance,
      jockey: horse.jockey,
      trainer: horse.trainer,
      weight: horse.weight,
      tack: horse.tack
    }, raceDate),
    formScore: archiveFormScore(contextIndex, horse, raceDate),
    classHistoryScore: classHistory.scoreForHorse(classIndex, horse.name, program.raceType || program.raceCategory || program.title || '', raceDate),
    groupFit: classHistory.groupFitForHorse(classIndex, horse.name, raceDate),
    pedigreeFit: (pedigreeGuard.youngSireScore(pedigreeHistory, pedigreeIndex, horse, { surface: program.surface, distance: program.distance }, raceDate) || {}).score ?? null,
    damLineProven: Boolean(pedigreeGuard.damLineProven(damIndex, horse, raceDate).proven),
    rivalFit: raceRelations.scoreAgainstField({ horses: horses.filter((runner) => !runner.scratched) }, horse, relationIndex, raceDate)
  }));
  const scoringRace = {
    distance: Number.isFinite(Number(program.distance)) && Number(program.distance) > 0 ? Number(program.distance) : null,
    surface: program.surface,
    type: program.raceCategory || program.raceType,
    city: safeRow.city,
    country: safeRow.country || program.country || '',
    countryCode: safeRow.countryCode || program.countryCode || '',
    venueConfig: safeRow.venueConfig || program.venueConfig || program.courseConfig || program.trackConfiguration || '',
    horses: scoringHorses
  };
  return { scoringRace, horses, raceDate, validation };
}

module.exports = { archiveFormScore, createArchiveIndexes, buildScoringRace };
