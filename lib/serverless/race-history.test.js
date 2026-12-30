const test = require('node:test');
const assert = require('node:assert/strict');
const raceHistoryApi = require('./race-history');
const { loadArchive } = require('../archive-store');
const { fakeSupabase, response, race } = require('../../tests/helpers/fake-supabase');
const { parseArchiveQuery, createRaceHistoryHandler } = raceHistoryApi;

const today = '2026-12-08';
const ASCOT = race('2026-12-01', 'Ascot (GB)', 3, { countryCode: 'GB', country: 'Birleşik Krallık' });
const CHARLES_TOWN = race('2026-12-02', 'Charles Town', 1, { countryCode: 'us', country: 'United States' });
const ADANA = { ...race('2026-12-06', 'Adana', 1), sourceUrls: { csv: 'https://evil.example/x' } };

// Gerçek okuma yolu: yerleşik dosya yerine verilen satırlar + bellek içi Supabase.
function handlerWith({ fileRows = [], cloudRows = [], cloud = fakeSupabase(), lastDate = null, bridgeArchive } = {}) {
  cloudRows.forEach((row) => cloud.set(`archive:${row.raceDate}:${row.city}`, { races: [row] }));
  const file = () => (fileRows.length ? { rows: fileRows, meta: { complete: true, lastDate } } : null);
  return createRaceHistoryHandler({ archive: () => loadArchive({ store: cloud.store, file, maxAgeMs: 0 }), bridgeArchive });
}
async function get(handler, query = {}) {
  const res = response();
  await handler({ method: 'GET', query }, res);
  return res;
}
const cities = (res) => res.body.map((row) => row.city);
const bridgeWith = (rows) => async () => ({ rows, bulletinsRead: 1, total: 1, truncated: false });

const BRIDGE_RACE = {
  city: 'MAHONING VALLEY (US)',
  race_date: '2026-12-08',
  race_no: 1,
  program: {
    country: 'ABD',
    countryCode: 'US',
    runners: [
      { horseNumber: 2, name: 'CODE NAME MAISIE' },
      { horseNumber: 1, name: "DON'TMINDIFIDO" }
    ]
  },
  results: {
    runners: [
      { horseNumber: 2, name: 'CODE NAME MAISIE', finishPosition: 1 },
      { horseNumber: 1, name: "DON'TMINDIFIDO", finishPosition: 2 }
    ]
  },
  sourceUrls: {}
};

test('the archive query accepts every scope and refuses an unknown one', () => {
  assert.equal(parseArchiveQuery({}, today).scope, 'all');
  assert.equal(parseArchiveQuery({ scope: 'domestic' }, today).scope, 'domestic');
  assert.equal(parseArchiveQuery({ scope: 'foreign' }, today).scope, 'foreign');
  assert.equal(parseArchiveQuery({ scope: 'yabancı' }, today).scope, 'foreign');
  assert.equal(parseArchiveQuery({ scope: 'yerli' }, today).scope, 'domestic');
  assert.equal(parseArchiveQuery({ scope: 'uzay' }, today).status, 400);
});

test('a racecourse filter works without a date and keeps the date validation', () => {
  assert.equal(parseArchiveQuery({ city: 'Ascot' }, today).city, 'Ascot');
  assert.equal(parseArchiveQuery({ city: 'Ascot', date: '2026-12-01' }, today).date, '2026-12-01');
  assert.equal(parseArchiveQuery({ city: 'Ascot', date: '2030-01-01' }, today).status, 400);
  assert.equal(parseArchiveQuery({ date: '2026-13-01' }, today).status, 400);
});

test('a country filter resolves codes, Turkish names and English aliases', () => {
  for (const country of ['gb', 'Birleşik Krallık', 'UK']) assert.equal(parseArchiveQuery({ country }, today).country.code, 'GB');
  assert.equal(parseArchiveQuery({ country: 'Türkiye' }, today).country.code, 'TR');
});

test('the source accepts auto, archive and bridge and bounds the bridge page cap', () => {
  assert.equal(parseArchiveQuery({}, today).source, 'auto');
  assert.equal(parseArchiveQuery({ source: 'archive' }, today).source, 'archive');
  assert.equal(parseArchiveQuery({ source: 'bridge' }, today).source, 'bridge');
  assert.equal(parseArchiveQuery({ source: 'mars' }, today).status, 400);
  assert.equal(parseArchiveQuery({ maxBulletins: '9999' }, today).maxBulletins, 2000);
});

test('wrong methods and wrong filters are refused before the archive is read', async () => {
  const handler = createRaceHistoryHandler({ archive: async () => { throw new Error('okunmamalı'); } });
  const res = response();
  await handler({ method: 'POST', query: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, 'GET');
  assert.equal((await get(handler, { scope: 'uzay' })).statusCode, 400);
});

test('scope, country and racecourse filters work on the merged archive', async () => {
  const handler = handlerWith({ fileRows: [ADANA], cloudRows: [ASCOT, CHARLES_TOWN] });
  assert.deepEqual(cities(await get(handler)), ['Adana', 'Charles Town', 'Ascot (GB)']);
  assert.deepEqual(cities(await get(handler, { scope: 'domestic' })), ['Adana']);
  assert.deepEqual(cities(await get(handler, { scope: 'foreign' })), ['Charles Town', 'Ascot (GB)']);
  assert.deepEqual(cities(await get(handler, { country: 'US' })), ['Charles Town']);
  assert.deepEqual(cities(await get(handler, { city: 'Ascot' })), ['Ascot (GB)'], 'ülke eki yazılmadan da bulunur');
  assert.deepEqual(cities(await get(handler, { date: '2026-12-06' })), ['Adana']);
});

test('rows are normalized, unverified source links are hidden and the source is named', async () => {
  const res = await get(handlerWith({ fileRows: [ADANA], cloudRows: [CHARLES_TOWN] }), { source: 'archive' });
  assert.equal(res.headers['X-Archive-Source'], 'file+supabase');
  assert.equal(res.headers['X-Archive-Total'], '2');
  assert.equal(res.headers['Cache-Control'], 'public, max-age=300, s-maxage=300');
  assert.equal(res.body[1].program.countryCode, 'US');
  assert.deepEqual(res.body[0].sourceUrls, {});
  assert.equal(res.body[0].race_date, res.body[0].raceDate);
  assert.equal(res.body[0].race_no, res.body[0].raceNo);
});

test('the committed file answers in 500-row pages when Supabase is down, and the error is named', async () => {
  const cloud = fakeSupabase();
  cloud.fail(new Error('ağ'));
  const handler = createRaceHistoryHandler({ archive: () => loadArchive({ store: cloud.store, maxAgeMs: 0 }) });
  const page = await get(handler, { scope: 'domestic', limit: '5000' });
  assert.equal(page.statusCode, 200);
  assert.equal(page.body.length, 500);
  assert.ok(Number(page.headers['X-Archive-Total']) >= 2000);
  assert.equal(page.headers['X-Archive-Source'], 'file');
  assert.equal(page.headers['X-Archive-File-Quality'], 'complete');
  assert.equal(page.headers['X-Archive-Cloud-Error'], 'cloud_unavailable');
  const last = await get(handler, { scope: 'domestic', limit: '500', offset: '2000' });
  assert.ok(last.body.length < 500, 'son sayfa kısa gelir');
});

test('"no race" is never claimed for a day the file cannot know while Supabase is down', async () => {
  const cloud = fakeSupabase();
  cloud.fail({ status: 500 });
  const handler = handlerWith({ fileRows: [ADANA], lastDate: '2026-12-06', cloud });
  assert.equal((await get(handler, { date: '2026-12-07' })).body.code, 'supabase_500');
  assert.equal((await get(handler, { date: '2026-12-07' })).statusCode, 503);
  assert.deepEqual((await get(handler, { date: '2026-12-05' })).body, [], 'dosyanın kapsadığı gün için cevap kesindir');
});

test('nothing readable at all is a 503, not an empty archive', async () => {
  const cloud = fakeSupabase();
  cloud.fail({ status: 401 });
  const res = await get(handlerWith({ cloud }), { source: 'archive' });
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'cloud_auth_failed');
});

test('the bridge only fills foreign meetings the archive does not hold', async () => {
  let calls = 0;
  const bridgeArchive = async (options) => { calls += 1; return bridgeWith([BRIDGE_RACE])(options); };
  const empty = handlerWith({ fileRows: [ADANA], bridgeArchive });
  const foreign = await get(empty, { scope: 'foreign' });
  assert.deepEqual(cities(foreign), ['MAHONING VALLEY (US)']);
  assert.equal(foreign.headers['X-Archive-Source'], 'file+bridge');
  assert.equal(calls, 1);
  await get(empty, { scope: 'domestic' });
  await get(empty, { scope: 'foreign', source: 'archive' });
  assert.equal(calls, 1, 'yerli ve source=archive köprüye gitmez');

  const dated = await get(handlerWith({ cloudRows: [ASCOT], bridgeArchive }), { date: '2026-12-08' });
  assert.deepEqual(cities(dated), ['MAHONING VALLEY (US)']);
});

test('a bridge failure keeps the archive rows; only source=bridge turns it into a 503', async () => {
  const bridgeArchive = async () => { throw Object.assign(new Error('down'), { code: 'bridge_timeout' }); };
  const handler = handlerWith({ cloudRows: [ASCOT], bridgeArchive });
  const kept = await get(handler, { scope: 'foreign' });
  assert.deepEqual(cities(kept), ['Ascot (GB)']);
  assert.equal(kept.headers['X-Archive-Bridge-Error'], 'bridge_timeout');
  const explicit = await get(handler, { source: 'bridge' });
  assert.equal(explicit.statusCode, 503);
  assert.equal(explicit.body.code, 'bridge_timeout');
});

test('summary=1 counts countries, venues and both sources', async () => {
  const own = await get(handlerWith({ fileRows: [ADANA], cloudRows: [ASCOT, CHARLES_TOWN], bridgeArchive: bridgeWith([BRIDGE_RACE]) }), { summary: '1' });
  assert.equal(own.body.total, 3, 'arşivdeki yabancı kayıt köprününkine tercih edilir');
  assert.deepEqual(own.body.countries.map((country) => country.code).sort(), ['GB', 'TR', 'US']);
  assert.equal(own.body.sources.archive.foreign, 2);
  assert.equal(own.body.bridgeTotal, 1);

  const bridged = await get(handlerWith({ fileRows: [ADANA], bridgeArchive: bridgeWith([BRIDGE_RACE]) }), { scope: 'foreign', summary: '1' });
  assert.equal(bridged.body.total, 1);
  assert.deepEqual(bridged.body.countries, [{ code: 'US', name: 'ABD', races: 1 }]);
  assert.equal(bridged.body.sources.bridge.ok, true);
});

test('an unconfigured bridge is reported without a network call', async (t) => {
  for (const name of ['OPENHANDS_BRIDGE_URL', 'OPENHANDS_BRIDGE_TOKEN']) {
    const saved = process.env[name];
    delete process.env[name];
    t.after(() => { if (saved !== undefined) process.env[name] = saved; });
  }
  const res = await get(handlerWith({ fileRows: [ADANA] }), { scope: 'foreign', summary: '1' });
  assert.equal(res.body.sources.bridge.configured, false);
  assert.equal(res.body.sources.bridge.error, 'bridge_not_configured');
  assert.equal(res.body.total, 0);
});

test('compact=1 is parsed strictly and keeps only the fields the browser consumes', () => {
  assert.equal(parseArchiveQuery({ compact: '1' }, today).compact, true);
  assert.equal(parseArchiveQuery({ compact: 'true' }, today).compact, true);
  assert.equal(parseArchiveQuery({ compact: '0' }, today).compact, false);
  assert.equal(parseArchiveQuery({ compact: 'yes' }, today).status, 400);

  const compact = raceHistoryApi.compactArchiveRow({
    city: 'Adana',
    race_date: '2026-12-06',
    race_no: 1,
    sourceUrls: { tjk: 'https://www.tjk.org/' },
    program: {
      title: 'Maiden 1400 Kum', country: 'Türkiye', countryCode: 'TR', distance: 1400,
      surface: 'Kum', weather: 'Açık', trackCondition: 'Normal', ownerPrize: '1.000.000 TL',
      runners: [{
        no: 1, horseNumber: 1, name: 'AT', jockey: 'J', trainer: 'T', sire: 'S', dam: 'D', damSire: 'DS',
        origin: 'S - D', weight: 57, tack: ['KG'], handicapPoints: 40, agf: 20, odds: 4.5, form: '123',
        couplingGroup: '', scratched: false, owner: 'sahip', margin: '1 boy', time: '1:20.00', bestTime: '1:19.00'
      }]
    },
    results: { runners: [{ horseNumber: 1, no: 1, finishPosition: 1, time: '1:20.00', marginLengths: 0, odds: 4.5, agf: 20 }] }
  });
  assert.equal(compact.program.title, 'Maiden 1400 Kum');
  assert.equal(compact.program.distance, 1400);
  assert.equal(compact.program.ownerPrize, undefined);
  assert.equal(compact.program.runners[0].name, 'AT');
  assert.equal(compact.program.runners[0].handicapPoints, 40);
  assert.equal(compact.program.runners[0].owner, 'sahip', 'sahip geçmişi olasılık modelinin girdisidir');
  assert.equal(compact.program.runners[0].time, undefined);
  assert.equal(compact.results.runners[0].finishPosition, 1);
  assert.equal(compact.results.runners[0].time, '1:20.00');
  assert.equal(compact.results.runners[0].odds, undefined);
  assert.deepEqual(compact.sourceUrls, { tjk: 'https://www.tjk.org/' });
});

test('the handler honours compact=1 and advertises it in the response header', async () => {
  const row = structuredClone(ADANA);
  Object.assign(row.program.runners[0], { owner: 'sahip', time: '1:20.00' });
  row.results.runners[0].odds = 4.5;
  const res = await get(handlerWith({ fileRows: [row] }), { compact: '1' });
  assert.equal(res.headers['X-Archive-Compact'], '1');
  assert.equal(res.body[0].program.runners[0].owner, 'sahip');
  assert.equal(res.body[0].program.runners[0].time, undefined);
  assert.equal(res.body[0].results.runners[0].odds, undefined);
  assert.equal(res.body[0].program.distance, 1400);
});
