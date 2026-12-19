// Schema, type and outlier validation for archived races before they reach the scoring core.
// Invalid numeric values are set to null (never to 0, which would read as "worst possible") so
// the weighted score renormalizes over the features that do carry data.
const NUMERIC_LIMITS = Object.freeze({
  agf: [0, 100],
  odds: [0.01, 10000],
  weight: [25, 80],
  distance: [600, 4000],
  handicapPoints: [0, 200]
});

function toNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function sanitizeNumeric(target, field, issues) {
  if (!Object.prototype.hasOwnProperty.call(target, field)) return;
  if (target[field] === null || target[field] === undefined || String(target[field]).trim() === '') return;
  const number = toNumber(target[field]);
  if (number === null) {
    issues.push(`${field}_invalid`);
    target[field] = null;
    return;
  }
  const [min, max] = NUMERIC_LIMITS[field];
  if (number < min || number > max) {
    issues.push(`${field}_outlier`);
    target[field] = null;
    return;
  }
  target[field] = number;
}

function validateArchiveRow(row) {
  const issues = [];
  const program = row?.program && typeof row.program === 'object' ? row.program : {};
  const runners = Array.isArray(program.runners) ? program.runners : [];
  if (runners.length < 2) issues.push('program_incomplete');

  const sanitizedProgram = { ...program };
  sanitizeNumeric(sanitizedProgram, 'distance', issues);

  const seen = new Set();
  const sanitizedRunners = runners.map((horse, index) => {
    const source = horse && typeof horse === 'object' ? horse : {};
    const sanitized = { ...source };
    for (const field of ['agf', 'odds', 'weight', 'handicapPoints']) sanitizeNumeric(sanitized, field, issues);
    if (!String(sanitized.name || '').trim()) issues.push('runner_name_missing');
    const number = toNumber(sanitized.horseNumber ?? sanitized.no);
    if (number !== null) {
      if (seen.has(number)) issues.push('duplicate_runner_number');
      seen.add(number);
    }
    return sanitized;
  });

  return {
    ok: issues.length === 0,
    issues: [...new Set(issues)],
    sanitized: { ...row, program: { ...sanitizedProgram, runners: sanitizedRunners } }
  };
}

function summarizeValidation(rows) {
  const summary = { rows: 0, clean: 0, flagged: 0, issueCounts: {} };
  for (const row of Array.isArray(rows) ? rows : []) {
    summary.rows += 1;
    const result = validateArchiveRow(row);
    if (result.ok) summary.clean += 1;
    else {
      summary.flagged += 1;
      for (const issue of result.issues) summary.issueCounts[issue] = (summary.issueCounts[issue] || 0) + 1;
    }
  }
  return summary;
}

const ARCHIVE_VALIDATION_API = { NUMERIC_LIMITS, validateArchiveRow, summarizeValidation };
if (typeof module === 'object' && module.exports) module.exports = ARCHIVE_VALIDATION_API;
else if (typeof globalThis !== 'undefined') globalThis.RaceArchiveValidation = ARCHIVE_VALIDATION_API;
