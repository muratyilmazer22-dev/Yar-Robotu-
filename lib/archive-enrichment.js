const { assessRaceQuality } = require('./archive-quality');
const { repairRaceNumbers } = require('./archive-repair');

function normalizeKeyPart(value) {
  return String(value || '').trim().toLocaleLowerCase('tr-TR');
}

function raceKey(record) {
  const date = String(record?.raceDate || record?.race_date || '').slice(0, 10);
  const city = normalizeKeyPart(record?.city);
  const raceNo = Number(record?.raceNo ?? record?.race_no);
  return `${date}|${city}|${raceNo}`;
}

function hasNumber(value) {
  return value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(Number(value));
}

function archiveRichness(record) {
  const program = record?.program || {};
  const runners = Array.isArray(program.runners) ? program.runners : [];
  const results = Array.isArray(record?.results?.runners) ? record.results.runners : [];
  let score = 0;
  for (const field of ['weather', 'trackCondition', 'surface', 'distance', 'raceType', 'title']) {
    if (String(program[field] || '').trim()) score += 1;
  }
  for (const runner of runners) {
    if (String(runner?.trainer || '').trim()) score += 3;
    if (String(runner?.jockey || '').trim()) score += 2;
    if (String(runner?.sire || '').trim()) score += 1;
    if (String(runner?.dam || '').trim()) score += 1;
    if (hasNumber(runner?.weight)) score += 1;
    if (hasNumber(runner?.agf)) score += 2;
    if (hasNumber(runner?.handicapPoints)) score += 2;
    if (Array.isArray(runner?.tack) && runner.tack.length) score += 1;
  }
  for (const runner of results) {
    if (String(runner?.time || '').trim()) score += 3;
    if (hasNumber(runner?.odds)) score += 2;
    if (hasNumber(runner?.marginLengths)) score += 1;
  }
  return score;
}

function partitionRecordsForUpsert(records, existingRows = []) {
  const existingByKey = new Map((Array.isArray(existingRows) ? existingRows : []).map((row) => [raceKey(row), row]));
  const richest = new Map();
  const qualitySkipped = [];
  for (const record of Array.isArray(records) ? records : []) {
    const repaired = repairRaceNumbers(record).record;
    const quality = assessRaceQuality(repaired);
    if (quality.status !== 'complete') {
      qualitySkipped.push(record);
      continue;
    }
    const key = raceKey(repaired);
    const [date, city, raceNo] = key.split('|');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !city || !Number.isSafeInteger(Number(raceNo)) || Number(raceNo) < 1) continue;
    const previous = richest.get(key);
    if (!previous || archiveRichness(repaired) > archiveRichness(previous)) richest.set(key, repaired);
  }

  const inserts = [];
  const updates = [];
  const skipped = [...qualitySkipped];
  for (const [key, record] of richest) {
    const existing = existingByKey.get(key);
    if (!existing) {
      inserts.push(record);
      continue;
    }
    const newQuality = assessRaceQuality(record);
    const existingQuality = assessRaceQuality(existing);
    const repairsNumbering = existingQuality.issues.includes('finish_order_numbering_suspected')
      && !newQuality.issues.includes('finish_order_numbering_suspected');
    if (archiveRichness(record) > archiveRichness(existing)
      || repairsNumbering
      || (newQuality.status === 'complete' && existingQuality.status !== 'complete')) {
      updates.push(record);
    } else {
      skipped.push(record);
    }
  }
  return { inserts, updates, skipped };
}

module.exports = { archiveRichness, partitionRecordsForUpsert, raceKey };
