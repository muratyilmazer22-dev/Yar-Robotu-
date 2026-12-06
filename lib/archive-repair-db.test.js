const test = require('node:test');
const assert = require('node:assert/strict');
const { repairArchiveDatabase } = require('./archive-repair-db');

function fakeDatabase(rows) {
  const updates = [];
  return {
    updates,
    select() {
      return { from: async () => rows };
    },
    update() {
      return {
        set(values) {
          return {
            where: async () => {
              updates.push(values);
            }
          };
        }
      };
    }
  };
}

function row(overrides = {}) {
  return {
    raceDate: '2026-11-22',
    city: 'İzmir',
    raceNo: 1,
    program: { runners: [{ no: 7, name: 'ALP' }, { no: 2, name: 'BORA' }] },
    results: { runners: [{ no: 1, name: 'ALP', finishPosition: 1 }, { no: 2, name: 'BORA', finishPosition: 2 }] },
    ...overrides
  };
}

test('archive repair updates only races whose numbers can be resolved by name', async () => {
  const complete = row({ raceNo: 2, program: { runners: [{ no: 1, name: 'ALP' }, { no: 2, name: 'BORA' }] } });
  const repairable = row();
  const unresolved = row({
    raceNo: 3,
    program: { runners: [{ no: 1, name: 'ALP' }, { no: 1, name: 'BORA' }] },
    results: { runners: [{ no: 1, name: '', finishPosition: 1 }, { no: 1, name: '', finishPosition: 2 }] }
  });
  const database = fakeDatabase([complete, repairable, unresolved]);

  const summary = await repairArchiveDatabase(database);

  assert.equal(summary.scanned, 3);
  assert.equal(summary.repaired, 1);
  assert.equal(summary.unresolved, 1);
  assert.equal(database.updates.length, 1);
  assert.deepEqual(database.updates[0].program.runners.map((runner) => runner.no), [1, 2]);
});
