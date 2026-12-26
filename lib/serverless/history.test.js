const test = require('node:test');
const assert = require('node:assert/strict');
const { createHistoryHandler } = require('./history');
const { response, race } = require('../../tests/helpers/fake-supabase');

const archiveOf = (rows, extra = {}) => async () => ({ rows: rows.map((row) => ({ ...row, race_date: row.raceDate, race_no: row.raceNo })), source: 'file+supabase', complete: true, fileLastDate: null, cloud: { configured: true, ok: true, races: rows.length, error: null }, ...extra });

test('GET returns the archive summary, scope counts and live quality counts', async () => {
  const res = response();
  const rows = [race('2026-11-13', 'Adana', 1), race('2026-11-20', 'İzmir', 1), race('2026-11-15', 'Ascot (GB)', 1, { countryCode: 'GB', country: 'Birleşik Krallık' })];
  await createHistoryHandler({ archive: archiveOf(rows) })({ method: 'GET', headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.raceCount, 3);
  assert.equal(res.body.firstDate, '2026-11-13');
  assert.equal(res.body.lastDate, '2026-11-20');
  assert.deepEqual(res.body.scopeCounts, { domestic: 2, foreign: 1 });
  assert.deepEqual(res.body.qualitySummary, { auditedCount: 3, needsReview: 0, analysisEligible: 3, issueCounts: {} });
  assert.equal(res.body.source, 'file+supabase');
  assert.equal(res.body.quality, 'complete');
});

test('writes are refused without reading the archive', async () => {
  let reads = 0;
  const res = response();
  await createHistoryHandler({ archive: async () => { reads += 1; } })({ method: 'POST', headers: {}, body: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, 'GET');
  assert.equal(reads, 0);
});

test('a completely unreadable archive names the Supabase error', async () => {
  const res = response();
  await createHistoryHandler({ archive: archiveOf([], { cloud: { error: 'cloud_auth_failed' } }) })({ method: 'GET' }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'cloud_auth_failed');
});
