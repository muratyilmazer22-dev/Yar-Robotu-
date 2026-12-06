const test = require('node:test');
const assert = require('node:assert/strict');
const { refreshAutomaticModel, MODEL_VERSION } = require('./lib/automatic-learning');
const { modelTrainingRuns, raceHistory, robotMemory } = require('./lib/db/schema');

function createDatabase({ locked = true } = {}) {
  const writes = [];
  const database = {
    insert(table) {
      return { values(value) {
        if (table === modelTrainingRuns) return { returning: async () => [{ id: 17 }] };
        if (table === robotMemory) return { onConflictDoUpdate: async () => { writes.push({ table, value }); } };
        throw new Error('Unexpected insert table');
      } };
    },
    select() {
      return { from(table) {
        assert.ok([raceHistory, robotMemory].includes(table));
        return {
          where() {
            return {
              orderBy: async () => [],
              limit: async () => []
            };
          }
        };
      } };
    },
    update(table) {
      return { set(value) { return { where: async () => { writes.push({ table, value }); } }; } };
    },
    transaction(callback) {
      return callback({
        execute: async (statement) => {
          assert.ok(statement);
          return { rows: [{ locked }] };
        },
        insert: database.insert,
        select: database.select,
        update: database.update
      });
    },
    writes
  };
  return database;
}

test('scheduled model refresh completes and retains baseline weights when archive samples are insufficient', async () => {
  const database = createDatabase();
  const result = await refreshAutomaticModel({ database, now: new Date('2026-11-29T04:00:00.000Z') });

  assert.equal(result.runId, 17);
  assert.equal(result.model, MODEL_VERSION);
  assert.match(result.report.reason, /ayrı yarış günü/);
  assert.equal(database.writes.some(({ table, value }) => table === modelTrainingRuns && value.metrics?.status === 'completed'), true);
});

test('a concurrent model refresh is skipped instead of queued behind the advisory lock', async () => {
  const database = createDatabase({ locked: false });
  const result = await refreshAutomaticModel({ database, now: new Date('2026-11-29T04:00:00.000Z') });

  assert.equal(result.runId, 17);
  assert.equal(result.skipped, true);
  assert.equal(result.report.updated, false);
  assert.equal(database.writes.some(({ table, value }) => table === modelTrainingRuns && value.metrics?.status === 'skipped'), true);
  assert.equal(database.writes.some(({ table }) => table === robotMemory), false);
});
