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
  assert.deepEqual(cleanMemory({
    predictions: [],
    outcomes: [
      { sourceKey: 'tjk:2026-01-01:Adana:1' },
      { sourceKey: 'arc:GB:2026-12-01:Ascot:2' },
      { sourceKey: 'personal:1' }
    ],
    injectedOwnerId: 'other'
  }), {
    predictions: [], outcomes: [{ sourceKey: 'personal:1' }]
  });
});

test('user memory reads and writes are scoped to the verified account owner with compare-and-swap versions', async () => {
  let stored;
  let selectedOwner;
  let writtenOwner;
  let rejectNextUpdate = false;
  const database = {
    select(fields) {
      assert.equal(fields.memory, userRaceMemory.memory);
      assert.equal(fields.updatedAt, userRaceMemory.updatedAt);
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
        return { onConflictDoNothing: () => ({ returning: async () => {
          if (stored) return [];
          stored = { memory: value.memory, updatedAt: value.updatedAt };
          return [{ updatedAt: stored.updatedAt }];
        } }) };
      } };
    },
    update(table) {
      assert.equal(table, userRaceMemory);
      return { set(value) {
        return { where: (condition) => ({ returning: async () => {
          if (rejectNextUpdate) {
            rejectNextUpdate = false;
            return [];
          }
          stored = { ...stored, memory: value.memory, updatedAt: value.updatedAt };
          return [{ updatedAt: stored.updatedAt }];
        } }) };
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
  assert.ok(getResponse.body.updatedAt);
  assert.ok(selectedOwner);

  rejectNextUpdate = true;
  const conflictResponse = createResponse();
  await handler({ method: 'PUT', headers, body: { expectedUpdatedAt: getResponse.body.updatedAt, memory: { predictions: [{ id: 'local' }], outcomes: [] } } }, conflictResponse);
  assert.equal(conflictResponse.statusCode, 409);
  assert.deepEqual(conflictResponse.body.memory, { predictions: [], outcomes: [] });
  assert.equal(conflictResponse.body.updatedAt, getResponse.body.updatedAt);

  const retryResponse = createResponse();
  await handler({ method: 'PUT', headers, body: { expectedUpdatedAt: conflictResponse.body.updatedAt, memory: { predictions: [{ id: 'local' }], outcomes: [] } } }, retryResponse);
  assert.equal(retryResponse.statusCode, 200);
  assert.deepEqual(stored.memory, { predictions: [{ id: 'local' }], outcomes: [] });
});

test('same-version concurrent writes use a strictly newer version and return the winning memory on conflict', async () => {
  const initialUpdatedAt = new Date('2026-01-01T00:00:00.000Z');
  let stored = { memory: { predictions: [], outcomes: [] }, updatedAt: initialUpdatedAt };
  const database = {
    select() {
      return { from() {
        return { where() {
          return { limit: async () => [stored] };
        } };
      } };
    },
    update() {
      return { set(value) {
        return { where() {
          return { returning: async () => {
            if (stored.updatedAt.getTime() !== initialUpdatedAt.getTime()) return [];
            stored = { memory: value.memory, updatedAt: value.updatedAt };
            return [{ updatedAt: stored.updatedAt }];
          } };
        } };
      } };
    }
  };
  const handler = createUserMemoryHandler({
    database,
    verifyToken: async () => 'user-42',
    clock: () => initialUpdatedAt.getTime()
  });
  const request = (id) => ({
    method: 'PUT',
    headers: { authorization: 'Bearer valid' },
    body: { expectedUpdatedAt: initialUpdatedAt.toISOString(), memory: { predictions: [{ id }], outcomes: [] } }
  });
  const firstResponse = createResponse();
  const secondResponse = createResponse();

  await Promise.all([
    handler(request('tab-a'), firstResponse),
    handler(request('tab-b'), secondResponse)
  ]);

  const responses = [firstResponse, secondResponse];
  const saved = responses.find((response) => response.statusCode === 200);
  const conflict = responses.find((response) => response.statusCode === 409);
  assert.ok(saved);
  assert.ok(conflict);
  assert.equal(Date.parse(saved.body.updatedAt), initialUpdatedAt.getTime() + 1);
  assert.deepEqual(conflict.body.memory, stored.memory);
  assert.equal(conflict.body.updatedAt, saved.body.updatedAt);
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
