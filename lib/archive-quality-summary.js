const { assessRaceQuality } = require('./archive-quality');
const { raceHistory } = require('./db/schema');

let cachedSummary = null;
let cachedAt = 0;
const CACHE_TTL_MS = 60 * 1000;

function summarizeArchiveQuality(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const issueCounts = {};
  let needsReview = 0;
  for (const row of list) {
    const quality = assessRaceQuality(row);
    if (quality.status === 'complete') continue;
    needsReview += 1;
    for (const issue of quality.issues) issueCounts[issue] = (issueCounts[issue] || 0) + 1;
  }
  return {
    auditedCount: list.length,
    needsReview,
    analysisEligible: list.length - needsReview,
    issueCounts
  };
}

async function loadArchiveQualitySummary(database, { maxAgeMs = CACHE_TTL_MS } = {}) {
  if (cachedSummary && Date.now() - cachedAt < maxAgeMs) return cachedSummary;
  const rows = await database.select({ program: raceHistory.program, results: raceHistory.results }).from(raceHistory);
  cachedSummary = summarizeArchiveQuality(rows);
  cachedAt = Date.now();
  return cachedSummary;
}

function clearArchiveQualitySummaryCache() {
  cachedSummary = null;
  cachedAt = 0;
}

module.exports = { summarizeArchiveQuality, loadArchiveQualitySummary, clearArchiveQualitySummaryCache };
