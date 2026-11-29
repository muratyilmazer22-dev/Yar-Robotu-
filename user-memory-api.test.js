const test = require('node:test');
const assert = require('node:assert/strict');
const { createUserMemoryHandler, cleanMemory } = require('./api/user-memory');
const { createUserAncestorsHandler, cleanEntries } = require('./api/user-ancestors');
const { userRaceMemory, userUnknownAncestors } = require('./lib/db/schema');

function createResponse() {
  return {
    headers: {}, statusCode: null, body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

test('user memory rejects invalid or oversized payloads and excludes shared archive outcomes', () => {
  assert.equal(cleanMemory([]), null);
  assert.equal(cleanMemory({ predictions: 'not-an-array' }), null);
  assert.equal(cleanMemory({ memoryNotes: [{ text: 'x'.repeat(3_500_001) }] }), null);
  assert.deepEqual(cleanMemory({ predictions: [], outcomes: [{ sourceKey: 'tjk:2026-01-01' }, { sourceKey: 'personal:1' }], injectedOwnerId: 'other' }), {
    predictions: [], outcomes: [{ sourceKey: 'personal:1' }]
  });
});

test('user memory reads and writes are scoped to the verified account owner', async () => {
  let stored;
  let selectedOwner;
  let writtenOwner;
  const database = {
    select(fields) {
      assert.equal(fields.memory, userRaceMemory.memory);
      return { from(table) {
        assert.equal(table, userRaceMemory);
        return { where(condition) {
          selectedOwner = condition;
          return { limit: async () => stored ? [stored] : [] };
        } };
      } };
    },
    insert(table) {
      assert.equal(table, userRaceMemory);
      return { values(value) {
        writtenOwner = value.ownerId;
        return { onConflictDoUpdate: async ({ set }) => { stored = { memory: set.memory }; } };
      } };
    }
  };
  const handler = createUserMemoryHandler({ database, verifyToken: async (token) => token === 'valid' ? 'user-42' : null });
  const headers = { authorization: 'Bearer valid' };
  const saveResponse = createResponse();

  await handler({ method: 'PUT', headers, body: { memory: { predictions: [], outcomes: [] } } }, saveResponse);

  assert.equal(saveResponse.statusCode, 200);
  assert.equal(writtenOwner, 'user-42');
  const getResponse = createResponse();
  await handler({ method: 'GET', headers }, getResponse);
  assert.equal(getResponse.statusCode, 200);
  assert.deepEqual(getResponse.body.memory, { predictions: [], outcomes: [] });
  assert.ok(selectedOwner);
});

test('user memory rejects requests without a verified Firebase identity', async () => {
  const handler = createUserMemoryHandler({ database: {}, verifyToken: async () => null });
  const res = createResponse();
  await handler({ method: 'GET', headers: {} }, res);
  assert.equal(res.statusCode, 401);
});

test('unknown ancestor queue validates roles and stores only verified owners', async () => {
  assert.deepEqual(cleanEntries([
    { normalizedName: 'torok', displayName: 'TOROK', roles: ['sire', 'admin'] },
    { normalizedName: 'torok', displayName: 'other', roles: ['damSire'] }
  ]), [{ normalizedName: 'torok', displayName: 'other', roles: ['damSire'] }]);
  let values;
  const database = {
    insert(table) {
      assert.equal(table, userUnknownAncestors);
      return { values(rows) {
        values = rows;
        return { onConflictDoNothing: () => ({ returning: async () => [{ normalizedName: 'torok' }] }) };
      } };
    }
  };
  const handler = createUserAncestorsHandler({ database, verifyToken: async () => 'user-42' });
  const res = createResponse();
  await handler({ method: 'POST', headers: { authorization: 'Bearer token' }, body: { entries: [{ normalizedName: 'torok', roles: ['sire'] }] } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.added, 1);
  assert.equal(values[0].ownerId, 'user-42');
});
