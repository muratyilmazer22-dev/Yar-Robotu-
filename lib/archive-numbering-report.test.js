const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeNumbering, countNumberingRepairs } = require('./archive-numbering-report');

function race({ date = '2026-12-06', city = 'Adana', raceNo = 1, program = [1, 2, 3, 4], results = [[1, 1], [2, 2], [3, 3], [4, 4]] } = {}) {
  return {
    raceDate: date,
    city,
    raceNo,
    program: { runners: program.map((number, index) => ({ horseNumber: number, name: `P${index + 1}` })) },
    results: { runners: results.map(([number, place]) => ({ horseNumber: number, finishPosition: place })) }
  };
}

test('summarizeNumbering counts suspected and missing-number rows', () => {
  const report = summarizeNumbering([
    race(),
    race({ raceNo: 2, program: [1, 2, 4, 5], results: [[1, 1], [4, 2], [2, 3], [5, 4]] }),
    race({ raceNo: 3, program: [1, null, 3, 4], results: [[1, 1], [3, 2], [4, 3]] })
  ]);
  assert.equal(report.total, 3);
  assert.equal(report.suspected, 1);
  assert.equal(report.missingNumbers, 1);
  assert.deepEqual(report.suspectedSample, ['2026-12-06|adana|1']);
  assert.deepEqual(report.missingSample, ['2026-12-06|adana|3']);
});

test('summarizeNumbering reads stored archive rows that use snake_case keys', () => {
  const stored = {
    race_date: '2026-10-24',
    city: 'İzmir',
    race_no: 4,
    program: { runners: [{ horseNumber: 1 }, { horseNumber: 2 }, { horseNumber: 3 }] },
    results: { runners: [{ horseNumber: 1, finishPosition: 1 }, { horseNumber: 2, finishPosition: 2 }, { horseNumber: 3, finishPosition: 3 }] }
  };
  const report = summarizeNumbering([stored]);
  assert.equal(report.suspected, 1);
  assert.deepEqual(report.suspectedSample, ['2026-10-24|izmir|4']);
});

test('countNumberingRepairs counts only suspected rows replaced by real numbers', () => {
  const existing = [
    race({ raceNo: 1 }),
    race({ raceNo: 2 }),
    race({ raceNo: 3, program: [1, 2, 4], results: [[1, 1], [4, 2], [2, 3]] })
  ];
  const updates = [
    race({ raceNo: 1, program: [1, 2, 4, 5], results: [[10, 1], [2, 2], [11, 3], [5, 4]] }),
    race({ raceNo: 3, program: [1, 2, 4], results: [[1, 1], [4, 2], [2, 3]] })
  ];
  assert.equal(countNumberingRepairs(updates, existing), 1);
});

test('countNumberingRepairs ignores updates without a stored row', () => {
  assert.equal(countNumberingRepairs([race({ raceNo: 9 })], []), 0);
});
