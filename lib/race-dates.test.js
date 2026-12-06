const test = require('node:test');
const assert = require('node:assert/strict');
const { dateInTurkey, shiftDate, todayInTurkey } = require('./race-dates');

test('Turkey-local today does not use the UTC calendar day', () => {
  assert.equal(todayInTurkey(new Date('2026-12-06T21:30:00.000Z')), '2026-12-07');
  assert.equal(todayInTurkey(new Date('2026-12-06T20:59:00.000Z')), '2026-12-06');
});

test('Turkey-local date parts and date shifting stay stable across month boundaries', () => {
  assert.deepEqual(dateInTurkey(new Date('2026-12-31T21:30:00.000Z')), { year: '2027', month: '01', day: '01' });
  assert.equal(shiftDate('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDate('2026-03-01', -1), '2026-02-28');
});
