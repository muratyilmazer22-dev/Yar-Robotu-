const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const bridge = require('./bridge-client');

async function startServer(handler) {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}/api/bridge/openhands`,
    close: () => new Promise((resolve) => {
      server.closeAllConnections?.();
      server.close(resolve);
    })
  };
}

function jsonResponse(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

test('the client sends the bearer token and the bulletin query, then normalizes both key styles', async (t) => {
  let seen = null;
  const { baseUrl, close } = await startServer((req, res) => {
    seen = { url: req.url, authorization: req.headers.authorization };
    jsonResponse(res, 200, {
      total: 2,
      bulletins: [
        {
          bulletinKey: 'abc',
          hipodrom: 'MAHONING VALLEY ABD',
          raceDate: '2026-12-08',
          isDomestic: false,
          canonicalText: 'text',
          rawCsv: 'csv',
          sourceUrl: 'https://www.tjk.org/source',
          csvUrl: 'https://www.tjk.org/csv'
        },
        {
          bulletin_key: 'def',
          venue: 'LINGFIELD BIRLESIK KRALLIK',
          race_date: '2026-08-25',
          is_domestic: false,
          canonical_text: 'text-2'
        }
      ]
    });
  });
  t.after(close);

  const result = await bridge.listBulletins({
    isDomestic: false,
    from: '2026-12-01',
    to: '2026-12-08',
    limit: 50,
    offset: 10,
    baseUrl,
    token: 'secret-token'
  });

  assert.equal(seen.authorization, 'Bearer secret-token');
  const url = new URL(`http://bridge${seen.url}`);
  assert.equal(url.pathname, '/api/bridge/openhands/bulletins');
  assert.equal(url.searchParams.get('isDomestic'), 'false');
  assert.equal(url.searchParams.get('from'), '2026-12-01');
  assert.equal(url.searchParams.get('to'), '2026-12-08');
  assert.equal(url.searchParams.get('limit'), '50');
  assert.equal(url.searchParams.get('offset'), '10');
  assert.equal(result.total, 2);
  assert.deepEqual(result.bulletins[0], {
    bulletinKey: 'abc',
    hipodrom: 'MAHONING VALLEY ABD',
    raceDate: '2026-12-08',
    canonicalText: 'text',
    rawCsv: 'csv',
    sourceUrl: 'https://www.tjk.org/source',
    csvUrl: 'https://www.tjk.org/csv',
    isDomestic: false,
    raceCount: 0,
    runnerCount: 0
  });
  assert.equal(result.bulletins[1].bulletinKey, 'def');
  assert.equal(result.bulletins[1].raceDate, '2026-08-25');
  assert.equal(result.bulletins[1].isDomestic, false);
});

test('the client reads a bare array, a nested data list and a single bulletin', async (t) => {
  const { baseUrl, close } = await startServer((req, res) => {
    if (req.url.startsWith('/api/bridge/openhands/bulletins/')) {
      return jsonResponse(res, 200, { bulletin: { bulletin_key: 'one', hipodrom: 'SHA TIN HONG KONG', race_date: '2026-12-07' } });
    }
    if (req.url.includes('nested=1')) {
      return jsonResponse(res, 200, { data: { items: [{ bulletinKey: 'n1' }], total: 7 } });
    }
    return jsonResponse(res, 200, [{ bulletinKey: 'b1' }, { bulletinKey: 'b2' }]);
  });
  t.after(close);

  const bare = await bridge.listBulletins({ baseUrl });
  assert.deepEqual(bare.bulletins.map((item) => item.bulletinKey), ['b1', 'b2']);
  assert.equal(bare.total, 2);

  const nested = await bridge.requestJson('bulletins', { baseUrl, query: { nested: 1 } });
  assert.equal(bridge.bulletinList(nested).total, 7);
  assert.equal(bridge.bulletinList(nested).list.length, 1);

  const single = await bridge.getBulletin('one/two', { baseUrl });
  assert.equal(single.bulletinKey, 'one');
  assert.equal(single.raceDate, '2026-12-07');
});

test('an HTTP error, a non-JSON body and a timeout keep a machine-readable code', async (t) => {
  const { baseUrl, close } = await startServer((req, res) => {
    if (req.url.includes('slow')) return setTimeout(() => jsonResponse(res, 200, { ok: true }), 200);
    if (req.url.includes('html')) {
      res.statusCode = 200;
      res.setHeader('content-type', 'text/html');
      return res.end('<html>nope</html>');
    }
    return jsonResponse(res, 503, { error: 'bridge down' });
  });
  t.after(close);

  await assert.rejects(() => bridge.getStatus({ baseUrl }), (error) => {
    assert.equal(error.code, 'bridge_http_error');
    assert.equal(error.status, 503);
    return true;
  });
  await assert.rejects(() => bridge.requestJson('html', { baseUrl }), (error) => {
    assert.equal(error.code, 'bridge_invalid_json');
    return true;
  });
  await assert.rejects(() => bridge.requestJson('slow', { baseUrl, timeoutMs: 25 }), (error) => {
    assert.equal(error.code, 'bridge_timeout');
    return true;
  });
});

test('the bridge URL, token and off switch come from the environment', () => {
  assert.equal(bridge.bridgeBaseUrl({ OPENHANDS_BRIDGE_URL: 'https://example.test/api/bridge/openhands/' }), 'https://example.test/api/bridge/openhands');
  assert.equal(bridge.bridgeBaseUrl({}), bridge.DEFAULT_BASE_URL);
  assert.equal(bridge.bridgeToken({ OPENHANDS_BRIDGE_TOKEN: '  token  ' }), 'token');
  assert.equal(bridge.bridgeEnabled({}), true);
  assert.equal(bridge.bridgeEnabled({ OPENHANDS_BRIDGE_DISABLED: '1' }), false);
  assert.equal(bridge.bridgeEnabled({ OPENHANDS_BRIDGE_DISABLED: 'true' }), false);
});
