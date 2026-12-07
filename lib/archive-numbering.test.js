const test = require('node:test');
const assert = require('node:assert/strict');
const { suspected } = require('./archive-numbering');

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
