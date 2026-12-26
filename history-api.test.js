const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyFirebaseIdToken } = require('./lib/history-import-security');

test('Firebase ID tokens are checked by the configured Firebase project', async (t) => {
  const originalFetch = global.fetch;
  const originalApiKey = process.env.apiKey;
  process.env.apiKey = 'test-api-key';
  let requestUrl = '';
  let requestBody = null;
  global.fetch = async (url, options) => {
    requestUrl = String(url);
    requestBody = JSON.parse(options.body);
    return { ok: true, json: async () => ({ users: [{ localId: 'verified-uid' }] }) };
  };
  t.after(() => {
    global.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.apiKey;
    else process.env.apiKey = originalApiKey;
  });

  assert.equal(await verifyFirebaseIdToken('sample-token'), 'verified-uid');
  assert.match(requestUrl, /identitytoolkit\.googleapis\.com\/v1\/accounts:lookup/);
  assert.deepEqual(requestBody, { idToken: 'sample-token' });
});
