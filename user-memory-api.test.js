const test = require('node:test');
const assert = require('node:assert/strict');
const { createUserMemoryHandler, cleanMemory } = require('./api/user-memory');
const { createUserAncestorsHandler, cleanEntries } = require('./api/user-ancestors');
const { fakeSupabase, response } = require('./tests/helpers/fake-supabase');

const verifyToken = async (token) => (token.startsWith('uid-') ? token.slice(4) : null);
const headers = (uid) => ({ authorization: `Bearer uid-${uid}` });
const memoryOf = (...ids) => ({ predictions: ids.map((id) => ({ id })), outcomes: [] });

async function call(handler, method, uid, body) {
  const res = response();
  await handler({ method, headers: uid ? headers(uid) : {}, body }, res);
  return res;
}

test('user memory rejects invalid or oversized payloads and excludes shared archive outcomes', () => {
  assert.equal(cleanMemory([]), null);
  assert.equal(cleanMemory({ predictions: 'not-an-array' }), null);
  assert.equal(cleanMemory({ memoryNotes: [{ text: 'x'.repeat(3_500_001) }] }), null);
  assert.deepEqual(cleanMemory({
    predictions: [],
    outcomes: [{ sourceKey: 'tjk:2026-01-01:Adana:1' }, { sourceKey: 'arc:GB:2026-12-01:Ascot:2' }, { sourceKey: 'personal:1' }],
    injectedOwnerId: 'other'
  }), { predictions: [], outcomes: [{ sourceKey: 'personal:1' }] });
});

test('each account reads and writes only its own memory, with compare-and-swap versions', async () => {
  const cloud = fakeSupabase();
  const handler = createUserMemoryHandler({ store: cloud.store, verifyToken });
  assert.equal((await call(handler, 'GET', 'ali')).body.memory, null);
  const saved = await call(handler, 'PUT', 'ali', { memory: memoryOf('ilk') });
  assert.equal(saved.statusCode, 200);
  assert.deepEqual([...cloud.rows.keys()], ['u:ali:race-memory']);
  assert.equal((await call(handler, 'GET', 'veli')).body.memory, null);

  const current = await call(handler, 'GET', 'ali');
  assert.deepEqual(current.body.memory, memoryOf('ilk'));
  assert.equal(current.body.updatedAt, saved.body.updatedAt);

  // Sürüm bilmeyen ikinci "ilk kayıt" ve eski sürümlü yazma reddedilir; sunucudaki kayıt döner.
  const blind = await call(handler, 'PUT', 'ali', { memory: memoryOf('kör') });
  assert.equal(blind.statusCode, 409);
  assert.deepEqual(blind.body.memory, memoryOf('ilk'));
  const next = await call(handler, 'PUT', 'ali', { expectedUpdatedAt: current.body.updatedAt, memory: memoryOf('ilk', 'yeni') });
  assert.equal(next.statusCode, 200);
  assert.equal((await call(handler, 'PUT', 'ali', { expectedUpdatedAt: current.body.updatedAt, memory: memoryOf('eski sekme') })).statusCode, 409);
  assert.deepEqual(cloud.value('u:ali:race-memory'), memoryOf('ilk', 'yeni'));
});

test('two tabs writing the same version: one wins with a strictly newer version, the other gets the winner', async () => {
  const at = '2026-01-01T00:00:00.000Z';
  const cloud = fakeSupabase({ 'u:ali:race-memory': memoryOf() });
  const handler = createUserMemoryHandler({ store: cloud.store, verifyToken, clock: () => Date.parse(at) });
  const responses = await Promise.all(['a', 'b'].map((id) => call(handler, 'PUT', 'ali', { expectedUpdatedAt: at, memory: memoryOf(id) })));
  const saved = responses.find((res) => res.statusCode === 200);
  const conflict = responses.find((res) => res.statusCode === 409);
  assert.ok(saved && conflict);
  assert.equal(Date.parse(saved.body.updatedAt), Date.parse(at) + 1);
  assert.deepEqual(conflict.body.memory, cloud.value('u:ali:race-memory'));
  assert.equal(conflict.body.updatedAt, saved.body.updatedAt);
});

test('user memory needs a verified Firebase identity and reports a Supabase outage as 503', async () => {
  const cloud = fakeSupabase();
  const handler = createUserMemoryHandler({ store: cloud.store, verifyToken });
  assert.equal((await call(handler, 'GET', null)).statusCode, 401);
  assert.equal(cloud.requests.length, 0);
  cloud.fail({ status: 500 });
  const down = await call(handler, 'GET', 'ali');
  assert.equal(down.statusCode, 503);
  assert.match(down.body.error, /Supabase/);
});

test('unknown ancestor queue validates roles, adds new names once and stays per account', async () => {
  assert.deepEqual(cleanEntries([
    { normalizedName: 'torok', displayName: 'TOROK', roles: ['sire', 'admin'] },
    { normalizedName: 'torok', displayName: 'other', roles: ['damSire'] }
  ]), [{ normalizedName: 'torok', displayName: 'other', roles: ['damSire'] }]);
  const cloud = fakeSupabase();
  const handler = createUserAncestorsHandler({ store: cloud.store, verifyToken });
  const entries = [{ normalizedName: 'torok', roles: ['sire'] }];
  assert.equal((await call(handler, 'POST', 'ali', { entries })).body.added, 1);
  assert.equal((await call(handler, 'POST', 'ali', { entries })).body.added, 0);
  assert.deepEqual((await call(handler, 'GET', 'ali')).body.entries.map((entry) => entry.normalizedName), ['torok']);
  assert.deepEqual((await call(handler, 'GET', 'veli')).body.entries, []);
});
