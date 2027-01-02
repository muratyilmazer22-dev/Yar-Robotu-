const { assessRaceQuality } = require('./archive-quality');
const { normalizeName } = require('./tjk-csv');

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
    // Program dosyasından gelen Son 6, KGS, s20 ve En İyi D. puanlamanın gerçek girdileridir.
    if (String(runner?.form || '').trim()) score += 3;
    for (const field of ['daysSinceLastRace', 's20']) if (hasNumber(runner?.[field])) score += 2;
    if (String(runner?.bestTime || '').trim()) score += 1;
  }
  for (const runner of results) {
    if (String(runner?.time || '').trim()) score += 3;
    if (hasNumber(runner?.odds)) score += 2;
    if (hasNumber(runner?.marginLengths)) score += 1;
  }
  // Sonuç PDF'i CSV'den geç çıkabilir; Son 800'ü sonradan gelen koşu yeniden yazılır.
  if (record?.results?.last800?.length) score += 1;
  return score;
}

function isEmptyValue(value) {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

// A re-import replaces program numbers with the real ones, but the result page does not carry
// every field the older row had (weather, track condition, workouts, form notes). Fill only the
// gaps from the matched horse; never copy identity fields, because the old numbers may be
// finish-order numbers.
function mergeArchiveRecord(record, existing) {
  if (!record || !existing || typeof record !== 'object' || typeof existing !== 'object') return record;
  const program = { ...(record.program || {}) };
  const oldProgram = existing.program || {};
  for (const [key, value] of Object.entries(oldProgram)) {
    if (key === 'runners') continue;
    if (isEmptyValue(program[key]) && !isEmptyValue(value)) program[key] = value;
  }
  const oldRunners = Array.isArray(oldProgram.runners) ? oldProgram.runners : [];
  const oldByKey = new Map();
  for (const runner of oldRunners) {
    const key = normalizeName(runner?.name);
    if (key && !oldByKey.has(key)) oldByKey.set(key, runner);
  }
  if (Array.isArray(program.runners)) {
    program.runners = program.runners.map((runner) => {
      const old = oldByKey.get(normalizeName(runner?.name));
      if (!old) return runner;
      const merged = { ...runner };
      for (const [key, value] of Object.entries(old)) {
        if (key === 'horseNumber' || key === 'no' || key === 'name') continue;
        if (isEmptyValue(merged[key]) && !isEmptyValue(value)) merged[key] = value;
      }
      return merged;
    });
  }
  let results = Array.isArray(record.results?.runners) && record.results.runners.length
    ? record.results
    : existing.results || record.results;
  if (results && !results.last800?.length && existing.results?.last800?.length) results = { ...results, last800: existing.results.last800 };
  return { ...record, program, results };
}

function partitionRecordsForUpsert(records, existingRows = []) {
  const existingByKey = new Map((Array.isArray(existingRows) ? existingRows : []).map((row) => [raceKey(row), row]));
  const richest = new Map();
  const qualitySkipped = [];
  for (const record of Array.isArray(records) ? records : []) {
    const quality = assessRaceQuality(record);
    if (quality.status !== 'complete') {
      qualitySkipped.push(record);
      continue;
    }
    const key = raceKey(record);
    const [date, city, raceNo] = key.split('|');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !city || !Number.isSafeInteger(Number(raceNo)) || Number(raceNo) < 1) continue;
    const previous = richest.get(key);
    if (!previous || archiveRichness(record) > archiveRichness(previous)) richest.set(key, record);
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

module.exports = { archiveRichness, mergeArchiveRecord, partitionRecordsForUpsert, raceKey };
