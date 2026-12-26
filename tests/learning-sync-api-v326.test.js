// v326.0 — Bulut öğrenme senkronu API testleri.
// Kapsam: bulut yapılandırılmadığında dürüst yerel mod, Supabase REST yolu,
// anahtar/biçim/boyut doğrulaması ve silme.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createLearningSyncHandler, createSupabaseStore, MAX_VALUE_BYTES } = require('../api/learning-sync.js');

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

// v346.2: kayıt yazma/okuma/silme Firebase oturumu ister. Testte sahte doğrulayıcı kullanılır.
const verifyToken = async (token) => (token.startsWith('uid-') ? token.slice(4) : null);
const signedIn = (uid = 'ali') => ({ authorization: `Bearer uid-${uid}` });

test('v326.0 bulut tanımlı değilken API 200 { cloud:false } döner (yerel yol kesintisiz)', async () => {
  const handler = createLearningSyncHandler({ env: {}, clock: () => 1766000000000 });
  const res = mockRes();
  await handler({ method: 'GET', headers: {}, query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.cloud, false);
  assert.match(res.body.message, /IndexedDB/);
});

test('v326.0 Supabase REST yoluyla yazma, okuma ve silme çalışır', async () => {
  const rows = new Map();
  const fetchImpl = async (url, init = {}) => {
    const method = init.method || 'GET';
    const parsed = new URL(url);
    if (method === 'POST') {
      const body = JSON.parse(init.body);
      rows.set(body.owner_key, { value: body.value, updated_at: body.updated_at });
      return { ok: true, status: 201, json: async () => [body] };
    }
    if (method === 'DELETE') {
      const key = decodeURIComponent(parsed.searchParams.get('owner_key') || '').replace(/^eq\./, '');
      rows.delete(key);
      return { ok: true, status: 204, json: async () => null };
    }
    const key = decodeURIComponent(parsed.searchParams.get('owner_key') || '').replace(/^eq\./, '');
    const row = rows.get(key);
    return { ok: true, status: 200, json: async () => (row ? [{ value: row.value, updated_at: row.updated_at }] : []) };
  };
  const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'secret' };
  const handler = createLearningSyncHandler({ env, fetchImpl, verifyToken, clock: () => 1766000000000 });

  const statusRes = mockRes();
  await handler({ method: 'GET', headers: {}, query: {} }, statusRes);
  assert.equal(statusRes.body.cloud, true);
  assert.equal(statusRes.body.provider, 'supabase');

  const putRes = mockRes();
  await handler({ method: 'PUT', headers: signedIn(), query: { key: 'learning-state' }, body: { key: 'learning-state', value: { samples: { races: 4 } } } }, putRes);
  assert.equal(putRes.statusCode, 200);
  assert.equal(putRes.body.ok, true);

  const getRes = mockRes();
  await handler({ method: 'GET', headers: signedIn(), query: { key: 'learning-state' } }, getRes);
  assert.equal(getRes.body.cloud, true);
  assert.equal(getRes.body.value.samples.races, 4);

  assert.deepEqual([...rows.keys()], ['u:ali:learning-state'], 'kayıt hesaba özel anahtara yazılır');

  // v330 — oturumsuz istek asıl öğrenme kaydını silemez (fail-closed).
  const delRes = mockRes();
  await handler({ method: 'DELETE', headers: {}, query: { key: 'learning-state' } }, delRes);
  assert.equal(delRes.statusCode, 403);
  assert.equal(delRes.body.code, 'delete_requires_token');
  assert.equal(rows.has('u:ali:learning-state'), true, 'yetkisiz silme kaydı düşürmemeli');

  // Hafıza testi anahtarı da artık oturum ister; oturumluyken temizlik çalışır.
  const probeRes = mockRes();
  await handler({ method: 'DELETE', headers: signedIn(), query: { key: 'learning-probe' } }, probeRes);
  assert.equal(probeRes.body.ok, true);

  // Token tanımlıyken doğru Bearer ile silme serbesttir.
  const tokenHandler = createLearningSyncHandler({
    env: { ...env, LEARNING_SYNC_TOKEN: 'abc' },
    fetchImpl,
    clock: () => 1766000000000
  });
  const authorised = mockRes();
  await tokenHandler({ method: 'DELETE', headers: { authorization: 'Bearer abc' }, query: { key: 'learning-state' } }, authorised);
  assert.equal(authorised.body.ok, true);
});

test('v326.0 API geçersiz anahtar, eksik gövde ve aşırı boyutu reddeder', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => [] });
  const handler = createLearningSyncHandler({ env: { SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' }, fetchImpl, verifyToken });
  const invalidKey = mockRes();
  await handler({ method: 'GET', headers: {}, query: { key: 'kötü anahtar!' } }, invalidKey);
  assert.equal(invalidKey.statusCode, 400);
  assert.equal(invalidKey.body.code, 'invalid_key');

  const invalidBody = mockRes();
  await handler({ method: 'PUT', headers: signedIn(), query: { key: 'learning-state' }, body: { key: 'other', value: {} } }, invalidBody);
  assert.equal(invalidBody.statusCode, 400);

  const tooLarge = mockRes();
  await handler({ method: 'PUT', headers: signedIn(), query: { key: 'learning-state' }, body: { key: 'learning-state', value: { text: 'x'.repeat(MAX_VALUE_BYTES) } } }, tooLarge);
  assert.equal(tooLarge.statusCode, 413);
  assert.equal(tooLarge.body.code, 'value_too_large');
});

test('v326.0 LEARNING_SYNC_TOKEN tanımlıysa yetkisiz istek reddedilir', async () => {
  const handler = createLearningSyncHandler({ env: { LEARNING_SYNC_TOKEN: 'abc' }, fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({}) }) });
  const res = mockRes();
  await handler({ method: 'GET', headers: {}, query: {} }, res);
  assert.equal(res.statusCode, 401);
});

test('v326.0 Supabase tablosu yoksa açıklayıcı 503 döner (sessiz veri kaybı yok)', async () => {
  const store = createSupabaseStore({ url: 'https://x', key: 'k', fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }) });
  await assert.rejects(() => store.get('learning-state'), (error) => error.code === 'cloud_table_missing');
});

test('v326.2 NEXT_PUBLIC Supabase adlarıyla durum ucu tabloyu yoklar; eksik tablo cloud:false döner', async () => {
  const fetchImpl = async () => ({ ok: false, status: 404, json: async () => ({ code: 'PGRST205', message: "Could not find the table 'public.learning_state'" }) });
  const handler = createLearningSyncHandler({
    env: { NEXT_PUBLIC_SUPABASE_URL: 'https://x', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' },
    fetchImpl
  });
  const res = mockRes();
  await handler({ method: 'GET', headers: {}, query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.cloud, false);
  assert.equal(res.body.configured, true);
  assert.equal(res.body.ready, false);
  assert.equal(res.body.code, 'cloud_table_missing');
  assert.match(res.body.error, /20261221_learning_state/);
});

test('v326.2 publishable anahtar yetkisizse durum ucu cloud:false + cloud_auth_failed döner', async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, json: async () => ({ message: 'permission denied' }) });
  const handler = createLearningSyncHandler({
    env: { SUPABASE_URL: 'https://x', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' },
    fetchImpl
  });
  const res = mockRes();
  await handler({ method: 'GET', headers: {}, query: {} }, res);
  assert.equal(res.body.cloud, false);
  assert.equal(res.body.code, 'cloud_auth_failed');
  assert.match(res.body.error, /SERVICE_ROLE_KEY/);
});
