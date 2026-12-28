'use strict';
// SIZINTI KİLİDİ (lookahead bias). Bir koşunun özellikleri yalnız o günden ÖNCEKİ bilgiyle kurulur.
// Kanıt metinle değil ölçümle verilir: gelecekteki bütün koşular silinir, aynı günün sonuçları ters
// çevrilir; eğitim hattının ve kör kapının ürettiği özellikler tek hane bile değişmemelidir.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadArchiveData } = require('../lib/archive-file');
const { raceToTrainingExample } = require('../lib/automatic-learning');
const { createArchiveIndexes, buildScoringRace } = require('../lib/archive-scoring');
const scoring = require('../scoring');
const raceContext = require('../lib/race-context');
const classHistory = require('../class-history');
const pedigreeHistory = require('../lib/pedigree-history');
const raceRelations = require('../lib/race-relations');

const both = (row) => ({ ...row, raceDate: row.race_date ?? row.raceDate, raceNo: Number(row.race_no ?? row.raceNo), race_date: row.race_date ?? row.raceDate, race_no: Number(row.race_no ?? row.raceNo) });
const all = loadArchiveData().rows.map(both);
const dates = [...new Set(all.map((row) => row.raceDate))].sort();
const DAYS = [0.35, 0.6, 0.85].map((share) => dates[Math.floor(dates.length * share)]);

// Aynı günün gerçek sonucu yerine tersi: kazanan sonuncu olur, derece ve ganyan da değişir.
function falsified(row) {
  const runners = row.results?.runners || [];
  const places = runners.map((runner) => runner.finishPosition).reverse();
  return { ...row, results: { ...row.results, runners: runners.map((runner, index) => ({ ...runner, finishPosition: places[index], time: '9.99.99', finishTime: '9.99.99', odds: 77 })) } };
}
const pastOnly = (day) => all.filter((row) => row.raceDate <= day).map((row) => (row.raceDate === day ? falsified(row) : row));

function trainingFeatures(rows, day) {
  const indexes = { contextIndex: raceContext.createIndex(rows), classIndex: classHistory.createIndex(rows), pedigreeIndex: pedigreeHistory.createIndex(rows), relationIndex: raceRelations.createIndex(rows) };
  return rows.filter((row) => row.raceDate === day).map((row) => [`${row.city}|${row.raceNo}`, raceToTrainingExample(row, indexes)])
    .filter(([, example]) => example)
    .map(([key, example]) => [key, example.horses.map(({ odds, ...horse }) => horse)]);
}

function gateFeatures(rows, day) {
  const indexes = createArchiveIndexes(rows);
  return rows.filter((row) => row.raceDate === day).map((row) => {
    const { scoringRace } = buildScoringRace(row, indexes);
    return [`${row.city}|${row.raceNo}`, scoring.analyzeRace(scoringRace).map((horse) => ({ number: horse.number, score: horse.score, features: horse.features }))];
  });
}

for (const day of DAYS) {
  test(`${day}: eğitim özellikleri gelecekten ve günün sonucundan etkilenmez`, () => {
    const honest = trainingFeatures(pastOnly(day), day);
    assert.ok(honest.length >= 5, `ölçülecek koşu az: ${honest.length}`);
    assert.deepEqual(trainingFeatures(all, day), honest);
  });
  test(`${day}: kör kapının puanı gelecekten ve günün sonucundan etkilenmez`, () => {
    const honest = gateFeatures(pastOnly(day), day);
    assert.ok(honest.length >= 5, `ölçülecek koşu az: ${honest.length}`);
    assert.deepEqual(gateFeatures(all, day), honest);
  });
}
