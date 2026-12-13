const test = require('node:test');
const assert = require('node:assert/strict');
const { validateArchiveRow, summarizeValidation, NUMERIC_LIMITS } = require('./archive-validation');

function row(overrides = {}) {
  return {
    race_date: '2026-11-15',
    city: 'İstanbul',
    race_no: 1,
    program: {
      distance: 1400,
      surface: 'Kum',
      runners: [
        { no: 1, horseNumber: 1, name: 'AT BİR', agf: 32, odds: 2.5, weight: 58 },
        { no: 2, horseNumber: 2, name: 'AT İKİ', agf: 18, odds: 5.1, weight: 56 }
      ]
    },
    ...overrides
  };
}

test('a clean archive row passes validation untouched', () => {
  const result = validateArchiveRow(row());
  assert.equal(result.ok, true);
  assert.deepEqual(result.issues, []);
  assert.equal(result.sanitized.program.runners[0].agf, 32);
  assert.equal(result.sanitized.program.distance, 1400);
});

test('out-of-range and non-numeric values become null instead of 0', () => {
  const result = validateArchiveRow(row({
    program: {
      distance: 99999,
      runners: [
        { no: 1, horseNumber: 1, name: 'AT BİR', agf: 150, odds: 'abc', weight: 0 },
        { no: 2, horseNumber: 2, name: 'AT İKİ', agf: 18, odds: 5.1, weight: 56 }
      ]
    }
  }));
  assert.equal(result.ok, false);
  assert.ok(result.issues.includes('agf_outlier'));
  assert.ok(result.issues.includes('odds_invalid'));
  assert.ok(result.issues.includes('weight_outlier'));
  assert.ok(result.issues.includes('distance_outlier'));
  assert.equal(result.sanitized.program.runners[0].agf, null);
  assert.equal(result.sanitized.program.runners[0].odds, null);
  assert.equal(result.sanitized.program.runners[0].weight, null);
  assert.equal(result.sanitized.program.distance, null);
});

test('duplicate numbers and unnamed runners are reported', () => {
  const result = validateArchiveRow(row({
    program: {
      runners: [
        { no: 1, horseNumber: 1, name: 'AT BİR' },
        { no: 1, horseNumber: 1, name: ' ' }
      ]
    }
  }));
  assert.equal(result.ok, false);
  assert.ok(result.issues.includes('duplicate_runner_number'));
  assert.ok(result.issues.includes('runner_name_missing'));
});

test('a one-runner program is incomplete', () => {
  const result = validateArchiveRow({ program: { runners: [{ no: 1, name: 'TEK AT' }] } });
  assert.ok(result.issues.includes('program_incomplete'));
});

test('summarizeValidation counts clean and flagged rows', () => {
  const summary = summarizeValidation([row(), row({ program: { runners: [{ no: 1, name: 'X', agf: 200 }, { no: 2, name: 'Y' }] } })]);
  assert.equal(summary.rows, 2);
  assert.equal(summary.clean, 1);
  assert.equal(summary.flagged, 1);
  assert.equal(summary.issueCounts.agf_outlier, 1);
  assert.deepEqual(NUMERIC_LIMITS.agf, [0, 100]);
});
