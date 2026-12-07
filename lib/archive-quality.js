function assessRaceQuality(record) {
  const program = Array.isArray(record.program?.runners) ? record.program.runners : [];
  const results = Array.isArray(record.results?.runners) ? record.results.runners : [];
  const identities = program.map((horse) => Number(horse.horseNumber ?? horse.no)).filter((number) => Number.isSafeInteger(number) && number > 0);
  const resultIdentities = results.map((horse) => Number(horse.horseNumber ?? horse.no)).filter((number) => Number.isSafeInteger(number) && number > 0);
  const duplicateRunnerNumbers = identities.length - new Set(identities).size;
  const duplicateResultNumbers = resultIdentities.length - new Set(resultIdentities).size;
  const winnerCount = results.filter((horse) => Number(horse.finishPosition) === 1).length;
  const programNumbers = new Set(identities);
  const invalidFinishPositions = results.some((horse) => !Number.isSafeInteger(Number(horse.finishPosition)) || Number(horse.finishPosition) < 1);
  const unmatchedResultNumbers = resultIdentities.some((number) => !programNumbers.has(number));
  const programNumberList = program.map((horse) => Number(horse.horseNumber ?? horse.no));
  const programIsSequential = programNumberList.length >= 3
    && programNumberList.every((number, index) => number === index + 1);
  const normalize = (value) => String(value || "").toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, " ").trim();
  const hasResultNames = results.length > 0 && results.every((horse) => String(horse.name || "").trim());
  const sameNameOrder = !hasResultNames || results.every((horse, index) => normalize(horse.name) === normalize(program[index]?.name));
  const finishOrderNumberingSuspected = programIsSequential
    && results.length >= 3
    && sameNameOrder
    && results.every((horse) => {
      const number = Number(horse.horseNumber ?? horse.no);
      const finish = Number(horse.finishPosition);
      return Number.isSafeInteger(number) && Number.isSafeInteger(finish) && number === finish;
    });
  const issues = [];

  if (program.length < 2) issues.push('program_missing_or_incomplete');
  if (identities.length !== program.length) issues.push('runner_identity_invalid');
  if (!results.length) issues.push('results_missing');
  if (resultIdentities.length !== results.length) issues.push('result_identity_invalid');
  if (invalidFinishPositions) issues.push('finish_position_invalid');
  if (unmatchedResultNumbers) issues.push('result_runner_not_in_program');
  if (duplicateRunnerNumbers) issues.push('duplicate_runner_numbers');
  if (duplicateResultNumbers) issues.push('duplicate_result_numbers');
  if (results.length && winnerCount !== 1) issues.push('winner_count_invalid');
  if (finishOrderNumberingSuspected) issues.push('finish_order_numbering_suspected');

  return {
    status: issues.length ? 'needs_review' : 'complete',
    programRunnerCount: program.length,
    resultRunnerCount: results.length,
    identifiedRunnerCount: identities.length,
    duplicateRunnerNumbers,
    duplicateResultNumbers,
    winnerCount,
    finishOrderNumberingSuspected,
    issues
  };
}

function trustedTjkSource(sourceUrls) {
  const candidates = sourceUrls && typeof sourceUrls === 'object' && !Array.isArray(sourceUrls)
    ? Object.values(sourceUrls)
    : [];
  return candidates.some((value) => {
    if (typeof value !== 'string' || value.length > 2048) return false;
    try {
      const url = new URL(value);
      return url.protocol === 'https:'
        && !url.username
        && !url.password
        && (url.hostname === 'tjk.org' || url.hostname.endsWith('.tjk.org'));
    } catch {
      return false;
    }
  });
}

function publiclyVerifiedSourceUrls(sourceUrls) {
  return trustedTjkSource(sourceUrls) ? { tjk: 'https://www.tjk.org/' } : {};
}

function createQualityAuditRows(date, records, warnings = [], source = 'manual_import') {
  return records.map((record) => ({
    raceDate: date,
    city: String(record.city || 'Bilinmiyor'),
    raceNo: Number(record.raceNo),
    eventType: 'import_quality',
    details: {
      source,
      quality: assessRaceQuality(record),
      warnings: warnings.map((warning) => String(warning).slice(0, 500)),
      auditedAt: new Date().toISOString()
    }
  })).filter((record) => Number.isSafeInteger(record.raceNo) && record.raceNo > 0);
}

function partitionBacktestRows(rows) {
  const eligible = [];
  const excluded = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    (assessRaceQuality(row).status === 'complete' ? eligible : excluded).push(row);
  }
  return { eligible, excluded };
}

module.exports = { assessRaceQuality, createQualityAuditRows, partitionBacktestRows, trustedTjkSource, publiclyVerifiedSourceUrls };
