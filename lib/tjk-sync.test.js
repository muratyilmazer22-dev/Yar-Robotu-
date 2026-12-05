const test = require('node:test');
const assert = require('node:assert/strict');
const { dateInTurkey, shiftDate, syncRecentTjkResults } = require('./tjk-sync');

test('TJK sync uses the Turkish calendar date and a three-day window', async () => {
  let received = null;
  const result = await syncRecentTjkResults({
    now: new Date('2026-12-04T22:30:00.000Z'),
    importer: async (options) => {
      received = options;
      return { insertedRaces: 3 };
    }
  });

  assert.deepEqual(received, { startDate: '2026-12-02', endDate: '2026-12-05', refreshModel: false });
  assert.deepEqual(result, { insertedRaces: 3 });
});

test('TJK sync date helpers stay stable across month boundaries', () => {
  assert.deepEqual(dateInTurkey(new Date('2026-03-01T21:30:00.000Z')), { year: '2026', month: '03', day: '02' });
  assert.equal(shiftDate('2026-03-02', -3), '2026-02-27');
});
