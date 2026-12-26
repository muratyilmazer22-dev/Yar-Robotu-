const { assessRaceQuality } = require('./archive-quality');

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

module.exports = { summarizeArchiveQuality };
