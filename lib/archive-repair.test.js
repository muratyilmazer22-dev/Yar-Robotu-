const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanHorseName, repairRaceNumbers, repairArchiveRecords } = require('./archive-repair');

function record(overrides = {}) {
  return {
    raceDate: '2026-11-22',
    city: 'İzmir',
    raceNo: 1,
    program: {
      runners: [
        { no: 7, name: 'ALP' },
        { no: 2, name: 'BORA' },
        { no: 4, name: 'CAN' }
      ]
    },
    results: {
      runners: [
        { no: 1, name: 'ALP', finishPosition: 1 },
        { no: 2, name: 'BORA', finishPosition: 2 },
        { no: 3, name: 'CAN', finishPosition: 3 }
      ]
    },
    ...overrides
  };
}

test('cleans tack descriptions that are attached to the horse name', () => {
  assert.equal(cleanHorseName('SARMAN RÜZGARI KGKapalı gözlük takılacağını ifade eder. DBDilinin bağlanacağını ifade eder. (Koşmaz)'), 'SARMAN RÜZGARI');
  assert.equal(cleanHorseName('STEPHENSON KGKapalı gözlük takılacağını ifade eder. KKulaklık takılacağını ifade eder. (Koşmaz)'), 'STEPHENSON');
});

test('repairs shifted program numbers by matching result names', () => {
  const result = repairRaceNumbers(record());

  assert.equal(result.repaired, true);
  assert.deepEqual(result.record.program.runners.map((runner) => runner.no), [1, 2, 3]);
  assert.equal(result.quality.status, 'complete');
});

test('repairs an unnumbered scratched runner that appears in the result', () => {
  const result = repairRaceNumbers(record({
    program: {
      runners: [
        { no: 7, name: 'ALP' },
        { no: 2, name: 'BORA' },
        { no: null, name: 'CAN KGKapalı gözlük takılacağını ifade eder. (Koşmaz)' }
      ]
    }
  }));

  assert.equal(result.repaired, true);
  assert.equal(result.record.program.runners[2].no, 3);
  assert.equal(result.record.program.runners[2].name, 'CAN');
});

test('leaves unresolved duplicate-number records unchanged', () => {
  const corrupt = record({
    program: { runners: [{ no: 1, name: 'ALP' }, { no: 1, name: 'BORA' }] },
    results: { runners: [{ no: 1, name: '', finishPosition: 1 }, { no: 1, name: '', finishPosition: 2 }] }
  });
  const result = repairRaceNumbers(corrupt);

  assert.equal(result.repaired, false);
  assert.equal(result.record, corrupt);
  assert.equal(result.quality.status, 'needs_review');
});

test('repairArchiveRecords separates repaired and unresolved races', () => {
  const result = repairArchiveRecords([record(), record({
    raceNo: 2,
    program: { runners: [{ no: 1, name: 'ALP' }, { no: 1, name: 'BORA' }] },
    results: { runners: [{ no: 1, name: '', finishPosition: 1 }, { no: 1, name: '', finishPosition: 2 }] }
  })]);

  assert.equal(result.repaired.length, 1);
  assert.equal(result.unresolved.length, 1);
});
