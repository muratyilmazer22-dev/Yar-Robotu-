const test = require('node:test');
const assert = require('node:assert/strict');
const { dateInTurkey, shiftDate, syncRecentTjkResults } = require('./tjk-sync');

async function windowFor(now, lastDate) {
  let received = null;
  const result = await syncRecentTjkResults({ now: new Date(now), lastDate, importer: async (options) => { received = options; return { insertedRaces: 3 }; } });
  assert.equal(result.insertedRaces, 3);
  assert.equal(result.from, received.startDate);
  return received;
}

test('the sync uses the Turkish calendar date and re-reads the last three days', async () => {
  assert.deepEqual(await windowFor('2026-12-04T22:30:00.000Z', async () => '2026-12-04'), { startDate: '2026-12-02', endDate: '2026-12-05' });
});

test('after an outage the window starts where the archive stopped, bounded to 21 days', async () => {
  assert.equal((await windowFor('2026-12-04T12:00:00.000Z', async () => '2026-11-20')).startDate, '2026-11-20');
  assert.equal((await windowFor('2026-12-04T12:00:00.000Z', async () => '2026-01-01')).startDate, '2026-11-13');
});

test('the sync falls back to three days when the archive cannot be read', async () => {
  assert.equal((await windowFor('2026-12-04T12:00:00.000Z', async () => { throw new Error('offline'); })).startDate, '2026-12-01');
});

test('TJK sync date helpers stay stable across month boundaries', () => {
  assert.deepEqual(dateInTurkey(new Date('2026-03-01T21:30:00.000Z')), { year: '2026', month: '03', day: '02' });
  assert.equal(shiftDate('2026-03-02', -3), '2026-02-27');
});
