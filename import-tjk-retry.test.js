const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fetchCsv } = require('./import-tjk-history');

const fast = { timeoutMs: 40, retryDelayMs: 1 };
function sequence(...answers) {
  const calls = [];
  return { calls, fetchImpl: async (url, init) => { calls.push(url); return answers[Math.min(calls.length, answers.length) - 1](init); } };
}
const reply = (status, body = '') => async () => ({ status, ok: status < 300, text: async () => body });

test('fetchCsv retries transient server errors and rate limits', async () => {
  const { calls, fetchImpl } = sequence(reply(500), reply(429), reply(200, 'ok'));
  assert.equal(await fetchCsv('https://x', { ...fast, attempts: 3, fetchImpl }), 'ok');
  assert.equal(calls.length, 3);
});

test('a missing CSV means "no meeting that day": null, no retry', async () => {
  const { calls, fetchImpl } = sequence(reply(404));
  assert.equal(await fetchCsv('https://x', { ...fast, attempts: 3, fetchImpl }), null);
  assert.equal(calls.length, 1);
});

test('other client errors are not retried', async () => {
  const { calls, fetchImpl } = sequence(reply(403));
  await assert.rejects(fetchCsv('https://x', { ...fast, attempts: 3, fetchImpl }), /HTTP 403/);
  assert.equal(calls.length, 1);
});

test('timeouts are retried and then reported', async () => {
  const hang = ({ signal }) => new Promise((resolve, reject) => {
    const keepAlive = setTimeout(resolve, 5000);
    signal.addEventListener('abort', () => { clearTimeout(keepAlive); reject(signal.reason); });
  });
  const { calls, fetchImpl } = sequence(hang);
  await assert.rejects(fetchCsv('https://x', { ...fast, attempts: 2, fetchImpl }), { name: 'TimeoutError' });
  assert.equal(calls.length, 2);
});
