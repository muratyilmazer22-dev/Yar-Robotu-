const test = require('node:test');
const assert = require('node:assert/strict');
const { dateInTurkey, shiftDate, syncRecentTjkResults } = require('./tjk-sync');

test('TJK sync uses the Turkish calendar date and a three-day window when the archive is deep enough', async () => {
  let received = null;
  const result = await syncRecentTjkResults({
    now: new Date('2026-12-04T22:30:00.000Z'),
    coverage: async () => 24,
    importer: async (options) => {
      received = options;
      return { insertedRaces: 3 };
    }
  });

  assert.deepEqual(received, { startDate: '2026-12-02', endDate: '2026-12-05', refreshModel: false });
  assert.deepEqual(result, { insertedRaces: 3, syncWindowDays: 3, bootstrap: false });
});

test('TJK sync widens to a bootstrap window when the archive has too few dates', async () => {
  let received = null;
  const result = await syncRecentTjkResults({
    now: new Date('2026-12-04T12:00:00.000Z'),
    coverage: async () => 10,
    bootstrapDays: 14,
    importer: async (options) => {
      received = options;
      return { insertedRaces: 7 };
    }
  });

  assert.deepEqual(received, { startDate: '2026-11-20', endDate: '2026-12-04', refreshModel: false });
  assert.equal(result.bootstrap, true);
  assert.equal(result.syncWindowDays, 14);
});

test('TJK sync falls back to three days when archive coverage cannot be read', async () => {
  let received = null;
  await syncRecentTjkResults({
    now: new Date('2026-12-04T12:00:00.000Z'),
    coverage: async () => { throw new Error('database unavailable'); },
    importer: async (options) => {
      received = options;
      return {};
    }
  });

  assert.equal(received.startDate, '2026-12-01');
});

test('TJK sync date helpers stay stable across month boundaries', () => {
  assert.deepEqual(dateInTurkey(new Date('2026-03-01T21:30:00.000Z')), { year: '2026', month: '03', day: '02' });
  assert.equal(shiftDate('2026-03-02', -3), '2026-02-27');
});
