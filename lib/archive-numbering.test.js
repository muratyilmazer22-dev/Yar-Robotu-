const test = require('node:test');
const assert = require('node:assert/strict');
const numbering = require('./archive-numbering');
const { suspected } = numbering;

function race(programNumbers, results) {
  return {
    program: { runners: programNumbers.map((number, index) => ({ no: number, name: `P${index + 1}` })) },
    results: { runners: results.map(([number, place]) => ({ no: number, finishPosition: place, name: `H${number}` })) }
  };
}

test('flags the old finish-order numbering pattern', () => {
  assert.equal(suspected(race([1, 2, 3, 4], [[1, 1], [2, 2], [3, 3], [4, 4]])), true);
});

test('keeps a clean race with real program numbers', () => {
  assert.equal(suspected(race([1, 2, 3, 4], [[7, 1], [10, 2], [8, 3], [4, 4]])), false);
});

test('does not flag a small field', () => {
  assert.equal(suspected(race([1, 2], [[1, 1], [2, 2]])), false);
});

test('does not flag sequential results that are not in finish order', () => {
  assert.equal(suspected(race([1, 2, 3, 4], [[1, 2], [2, 1], [3, 4], [4, 3]])), false);
});

test('does not flag a race with missing result numbers', () => {
  assert.equal(suspected(race([1, 2, 3, 4], [[1, 1], [2, 2], [3, 3], [null, 4]])), false);
});

// --- v253: bitiş sırası numaralandırmasını isme göre onarma ---
function finishOrderRow() {
  return {
    race_date: '2026-11-01',
    city: 'Adana',
    race_no: 1,
    program: { runners: [
      { no: 1, name: 'ZEYTİN', agf: 30 },
      { no: 2, name: 'AHMET', agf: 10 },
      { no: 3, name: 'MEHMET', agf: 5 }
    ] },
    results: { runners: [
      { horseNumber: 1, finishPosition: 1 },
      { horseNumber: 2, finishPosition: 2 },
      { horseNumber: 3, finishPosition: 3 }
    ] }
  };
}

test('repairFinishOrder keeps the winner, neutralizes the numbers and is idempotent', () => {
  const row = finishOrderRow();
  assert.equal(numbering.suspected(row), true);
  const info = numbering.repairFinishOrder(row);
  assert.deepEqual(info, { repaired: true, runners: 3, numbering: 'finish_order' });
  assert.equal(numbering.suspected(row), false, 'onarımdan sonra şüphe kalmamalı');
  const numbers = row.program.runners.map((horse) => horse.no);
  assert.deepEqual([...numbers].sort((a, b) => a - b), [1, 2, 3], 'numaralar 1..N kalmalı');
  assert.notDeepEqual(numbers, [1, 2, 3], 'numara artık bitiş sırası olmamalı');
  const winnerNumber = row.results.runners.find((runner) => runner.finishPosition === 1).horseNumber;
  assert.equal(row.program.runners.find((horse) => horse.no === winnerNumber).name, 'ZEYTİN', 'kazanan korunmalı');
  assert.equal(numbering.repairFinishOrder(row), null, 'ikinci çağrı bir şey yapmamalı');
});

test('repairFinishOrder leaves a clean row untouched', () => {
  const row = finishOrderRow();
  row.program.runners = [{ no: 4, name: 'A' }, { no: 7, name: 'B' }, { no: 9, name: 'C' }];
  row.results.runners = [
    { horseNumber: 7, finishPosition: 1 },
    { horseNumber: 4, finishPosition: 2 },
    { horseNumber: 9, finishPosition: 3 }
  ];
  assert.equal(numbering.repairFinishOrder(row), null);
  assert.deepEqual(row.program.runners.map((horse) => horse.no), [4, 7, 9]);
});

test('repairFinishOrder gives duplicate names distinct numbers without losing the winner', () => {
  const row = finishOrderRow();
  row.program.runners[1].name = 'ZEYTİN';
  numbering.repairFinishOrder(row);
  const numbers = row.program.runners.map((horse) => horse.no);
  assert.equal(new Set(numbers).size, 3, 'numaralar tekil olmalı');
  const winnerNumber = row.results.runners.find((runner) => runner.finishPosition === 1).horseNumber;
  assert.ok(Number.isSafeInteger(winnerNumber) && winnerNumber >= 1 && winnerNumber <= 3);
});

test('a repaired finish-order row becomes analysis eligible', () => {
  const { assessRaceQuality } = require('./archive-quality');
  const row = finishOrderRow();
  row.program.distance = 1400;
  row.program.surface = 'Kum';
  assert.notEqual(assessRaceQuality(row).status, 'complete');
  numbering.repairFinishOrder(row);
  assert.equal(assessRaceQuality(row).status, 'complete');
});
