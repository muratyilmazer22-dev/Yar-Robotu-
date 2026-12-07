const { suspected } = require('./archive-numbering');

function horseNumber(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function raceKey(race) {
  const date = String(race?.raceDate || race?.race_date || '').slice(0, 10);
  const city = String(race?.city || '').trim().toLocaleLowerCase('tr-TR');
  const raceNo = Number(race?.raceNo ?? race?.race_no);
  return `${date}|${city}|${raceNo}`;
}

function hasMissingNumbers(race) {
  const runners = Array.isArray(race?.program?.runners) ? race.program.runners : [];
  if (!runners.length) return true;
  return runners.some((runner) => horseNumber(runner?.horseNumber ?? runner?.no) === null);
}

function summarizeNumbering(rows, sampleSize = 10) {
  const list = Array.isArray(rows) ? rows : [];
  const suspectedKeys = [];
  const missingKeys = [];
  for (const race of list) {
    const key = raceKey(race);
    if (suspected(race)) suspectedKeys.push(key);
    if (hasMissingNumbers(race)) missingKeys.push(key);
  }
  return {
    total: list.length,
    suspected: suspectedKeys.length,
    missingNumbers: missingKeys.length,
    suspectedSample: suspectedKeys.slice(0, sampleSize),
    missingSample: missingKeys.slice(0, sampleSize)
  };
}

// Updates replace a finish-order row with real program numbers, so the drop in suspected
// rows between the stored archive and the incoming batch is the repair count.
function countNumberingRepairs(updates, existingRows) {
  const existingByKey = new Map((Array.isArray(existingRows) ? existingRows : []).map((row) => [raceKey(row), row]));
  let repaired = 0;
  for (const record of Array.isArray(updates) ? updates : []) {
    const existing = existingByKey.get(raceKey(record));
    if (existing && suspected(existing) && !suspected(record)) repaired += 1;
  }
  return repaired;
}

module.exports = { summarizeNumbering, countNumberingRepairs };
