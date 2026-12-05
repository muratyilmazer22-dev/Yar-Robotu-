const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://user:pass@127.0.0.1:1/test';

const { getPage } = require('./import-tjk-history');
const { pool } = require('./lib/db');

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function urlFor(server) {
  return `http://127.0.0.1:${server.address().port}/`;
}

test('getPage retries transient server errors', async () => {
  let hits = 0;
  const server = await listen((request, response) => {
    hits += 1;
    if (hits < 3) {
      response.statusCode = 500;
      response.end('fail');
      return;
    }
    response.end('ok');
  });
  try {
    const body = await getPage(urlFor(server), 'text/html', { attempts: 3, timeoutMs: 2000, retryDelayMs: 5 });
    assert.equal(body, 'ok');
    assert.equal(hits, 3);
  } finally {
    await close(server);
  }
});

test('getPage does not retry client errors', async () => {
  let hits = 0;
  const server = await listen((request, response) => {
    hits += 1;
    response.statusCode = 404;
    response.end('missing');
  });
  try {
    await assert.rejects(getPage(urlFor(server), 'text/html', { attempts: 3, timeoutMs: 2000, retryDelayMs: 5 }), /HTTP 404/);
    assert.equal(hits, 1);
  } finally {
    await close(server);
  }
});

test('getPage retries timeouts', async () => {
  let hits = 0;
  const server = await listen((request, response) => {
    hits += 1;
    response.on('error', () => {});
    setTimeout(() => response.end('late'), 200);
  });
  try {
    await assert.rejects(getPage(urlFor(server), 'text/html', { attempts: 2, timeoutMs: 40, retryDelayMs: 5 }));
    assert.equal(hits, 2);
  } finally {
    await close(server);
  }
});

after(async () => {
  await pool.end();
});
