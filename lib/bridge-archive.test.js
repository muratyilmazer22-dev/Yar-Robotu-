const test = require('node:test');
const assert = require('node:assert/strict');
const { archiveScopeOf, resolveCountryFilter } = require('./archive-normalization');
const {
  bridgeBulletinColumns,
  bridgeMaxBulletins,
  bulletinsToRecords,
  cityMatches,
  countryMatches,
  loadBridgeRaces,
  summarizeBridgeRows
} = require('./bridge-archive');

const MAHONING = [
  'MAHONING VALLEY ABD SONUÇLU BÜLTEN - 08/12/2026',
  '',
  '1. Koşu 20.15 Maiden/Dişi 1200m Kum',
  "2. CODE NAME MAISIE (USA)(1) | 55kg | JEFFERSON SKERRETT | HOPPERTUNITY - CODE NAME TAURUS | Gny: 8,95 | AGF: %8.94(4)  %0(0)",
  "1. DON'TMINDIFIDO (USA)(2) | 56,5kg | ELIJAH GREENIDGE | RUNHAPPY - TRUST IN HOPE | Gny: 3,45 | AGF: %33.07(1)  %0(0)",
  "3. SHE'S A GODDESS (USA)(3) | 56,5kg | JOE STOKES | JIMMY CREED - HERA (URU) | Gny: 9,45 | AGF: %24.55(3)  %0(0)",
  '4. BLONDIENESS (USA)(4) | 56,5kg | ANGEL I. DIAZ | CATALINA CRUISER - BEARSATLANTICMIST | Gny: 43,40 | AGF: %5.19(5)  %0(0)',
  '5. VADORA (USA)(5) | 56,5kg | LUIS ANTONIO GONZALEZ | YOSHIDA (JPN) - AMADORA | Gny: 1,10 | AGF: %27.37(2)  %0(0)',
  '6. MARY MCGEE (USA)(Koşmaz) | 56,5kg | CHARLE OLIVEROS | TOUGH SUNDAY - STASH | AGF: %0.88(6)  %0(0)',
  '',
  '2. Koşu 20.43 Şartlı 1600m Kum',
  '4. TROPHY HUSBAND (USA)(1) | 56kg | DESHAWN L. PARKER | TWIRLING CANDY - TROPHY WIFE | Gny: 2,00 | AGF: %57.38(1)  %0(0)',
  '1. BISCOTTI (USA)(2) | 56kg | BRANDON TAPARA | BERNARDINI - WITH SUGAR ON TOP | Gny: 2,10 | AGF: %12.54(3)  %0(0)',
  '5. AUDUBON BAY (USA)(3) | 56kg | ANDRES P. ULLOA | AUDIBLE - DREAMIN OF SUMMER | Gny: 2,75 | AGF: %21.46(2)  %0(0)'
].join('\n');

const MAHONING_BULLETIN = {
  bulletinKey: 'mahoning-2026-12-08',
  hipodrom: 'MAHONING VALLEY ABD',
  raceDate: '2026-12-08',
  canonicalText: MAHONING,
  isDomestic: false
};

function fakeClient(bulletins, total = bulletins.length) {
  const calls = [];
  return {
    calls,
    async listBulletins(params) {
      calls.push(params);
      const start = Number(params.offset) || 0;
      const limit = Number(params.limit) || bulletins.length;
      return { bulletins: bulletins.slice(start, start + limit), total };
    }
  };
}

test('bridge bulletins become foreign archive rows and never domestic ones', () => {
  const { records, errors } = bulletinsToRecords([MAHONING_BULLETIN]);
  assert.equal(records.length, 2);
  assert.equal(records[0].city, 'MAHONING VALLEY (US)');
  assert.equal(records[0].program.countryCode, 'US');
  assert.equal(records[0].raceNo, 1);
  assert.equal(records[0].results.runners[0].horseNumber, 2);
  for (const record of records) assert.equal(archiveScopeOf(record), 'foreign');
  assert.deepEqual(errors, {});
});

test('a bridge row summary keeps the country and the venue apart', () => {
  const { records } = bulletinsToRecords([MAHONING_BULLETIN]);
  const summary = summarizeBridgeRows(records);
  assert.equal(summary.total, 2);
  assert.deepEqual(summary.countries, [{ code: 'US', name: 'ABD', races: 2 }]);
  assert.deepEqual(summary.venues, [{ city: 'MAHONING VALLEY (US)', races: 2 }]);
  assert.equal(summary.firstDate, '2026-12-08');
  assert.equal(summary.lastDate, '2026-12-08');
});

test('the bridge loader paginates, filters and reports truncation', async () => {
  const client = fakeClient([MAHONING_BULLETIN], 3);
  const result = await loadBridgeRaces({ client, maxBulletins: 1, useCache: false });
  assert.equal(client.calls[0].isDomestic, false);
  assert.equal(client.calls[0].from, undefined, 'no date means no bridge date filter');
  assert.equal(result.bulletinsRead, 1);
  assert.equal(result.total, 3);
  assert.equal(result.truncated, true);
  assert.equal(result.rows.length, 2);

  const byDate = await loadBridgeRaces({ client, date: '2026-12-08', maxBulletins: 5, useCache: false });
  assert.equal(client.calls.at(-1).from, '2026-12-08');
  assert.equal(byDate.rows.length, 2);

  const otherDate = await loadBridgeRaces({ client, date: '2026-12-07', maxBulletins: 5, useCache: false });
  assert.equal(otherDate.rows.length, 0);

  const byCity = await loadBridgeRaces({ client, city: 'Mahoning Valley', maxBulletins: 5, useCache: false });
  assert.equal(byCity.rows.length, 2);
  const otherCity = await loadBridgeRaces({ client, city: 'Lingfield', maxBulletins: 5, useCache: false });
  assert.equal(otherCity.rows.length, 0);

  const byCountry = await loadBridgeRaces({ client, country: resolveCountryFilter('US'), maxBulletins: 5, useCache: false });
  assert.equal(byCountry.rows.length, 2);
  const otherCountry = await loadBridgeRaces({ client, country: resolveCountryFilter('GB'), maxBulletins: 5, useCache: false });
  assert.equal(otherCountry.rows.length, 0);
});

test('a domestic request never calls the bridge', async () => {
  let calls = 0;
  const result = await loadBridgeRaces({
    scope: 'domestic',
    useCache: false,
    client: { async listBulletins() { calls += 1; return { bulletins: [], total: 0 }; } }
  });
  assert.equal(calls, 0);
  assert.deepEqual(result.rows, []);
});

test('city and country matching accept the bare foreign venue name', () => {
  assert.equal(cityMatches('MAHONING VALLEY (US)', 'Mahoning Valley'), true);
  assert.equal(cityMatches('MAHONING VALLEY (US)', 'mahoning  valley'), true);
  assert.equal(cityMatches('LINGFIELD (GB)', 'Mahoning Valley'), false);
  const row = { city: 'MAHONING VALLEY (US)', program: { country: 'ABD', countryCode: 'US' } };
  assert.equal(countryMatches(row, resolveCountryFilter('US')), true);
  assert.equal(countryMatches(row, resolveCountryFilter('ABD')), true);
  assert.equal(countryMatches(row, resolveCountryFilter('GB')), false);
  assert.equal(countryMatches(row, null), true);
});

test('the bridge page cap is bounded by the environment', () => {
  assert.equal(bridgeMaxBulletins({}), 200);
  assert.equal(bridgeMaxBulletins({ OPENHANDS_BRIDGE_MAX_BULLETINS: '50' }), 50);
  assert.equal(bridgeMaxBulletins({ OPENHANDS_BRIDGE_MAX_BULLETINS: '99999' }), 2000);
  assert.equal(bridgeMaxBulletins({ OPENHANDS_BRIDGE_MAX_BULLETINS: 'nope' }), 200);
});

test('bridge bulletins map to the stored bulletin columns', () => {
  const columns = bridgeBulletinColumns(MAHONING_BULLETIN);
  assert.equal(columns.bulletin_key, 'mahoning-2026-12-08');
  assert.equal(columns.hipodrom, 'MAHONING VALLEY ABD');
  assert.equal(columns.race_date, '2026-12-08');
  assert.equal(columns.canonical_text, MAHONING);
  const { records } = bulletinsToRecords([columns]);
  assert.equal(records.length, 2);
  assert.equal(records[0].city, 'MAHONING VALLEY (US)');
});

test('a list entry without the printed text is fetched by bulletin key', async () => {
  const calls = [];
  const client = {
    async listBulletins() {
      return { bulletins: [{ bulletinKey: 'mahoning-2026-12-08', hipodrom: 'MAHONING VALLEY ABD', raceDate: '2026-12-08' }], total: 1 };
    },
    async getBulletin(key) {
      calls.push(key);
      return MAHONING_BULLETIN;
    }
  };
  const result = await loadBridgeRaces({ client, maxBulletins: 5, useCache: false });
  assert.deepEqual(calls, ['mahoning-2026-12-08']);
  assert.equal(result.rows.length, 2);
  assert.equal(result.rows[0].city, 'MAHONING VALLEY (US)');
});
