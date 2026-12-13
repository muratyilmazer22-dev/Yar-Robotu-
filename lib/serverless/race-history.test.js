const test = require('node:test');
const assert = require('node:assert/strict');
const { PgDialect } = require('drizzle-orm/pg-core');
const { and, sql } = require('drizzle-orm');
const raceHistoryApi = require('./race-history');
const { parseArchiveQuery, buildArchiveConditions, createRaceHistoryHandler } = raceHistoryApi;

const today = '2026-12-08';
const dialect = new PgDialect();
const render = (query) => {
  const conditions = buildArchiveConditions(parseArchiveQuery(query, today));
  return dialect.sqlToQuery(conditions.length ? and(...conditions) : sql`true`);
};

function createResponse() {
  return {
    headers: {},
    statusCode: 200,
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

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
  const dialectQuery = (country) => render({ country });
  assert.equal(parseArchiveQuery({ country: 'gb' }, today).country.code, 'GB');
  assert.equal(parseArchiveQuery({ country: 'Birleşik Krallık' }, today).country.code, 'GB');
  assert.equal(parseArchiveQuery({ country: 'UK' }, today).country.code, 'GB');
  const turkey = parseArchiveQuery({ country: 'Türkiye' }, today).country;
  assert.equal(turkey.code, 'TR');
  assert.ok(turkey.names.includes('turkiye'));
  const sqlText = dialectQuery('GB').sql;
  assert.match(sqlText, /upper\(coalesce\("race_history"\."program"->>'countryCode', ''\)\) = \$1/);
  assert.match(sqlText, /in \(\$2, \$3, \$4/, 'an explicit IN list, not an any() row cast');
  assert.ok(dialectQuery('GB').params.includes('GB'));
});

test('each scope becomes a SQL condition and all means no country condition', () => {
  assert.equal(buildArchiveConditions(parseArchiveQuery({ scope: 'all' }, today)).length, 0);
  const domestic = render({ scope: 'domestic' });
  assert.match(domestic.sql, /\) = 'TR' or/);
  assert.match(domestic.sql, /race_history"\."city" in \(/);
  assert.ok(domestic.params.includes('İstanbul'));
  const foreign = render({ scope: 'foreign' });
  assert.match(foreign.sql, /^not \(/);
  assert.ok(foreign.params.includes('Şanlıurfa'));
});

// A drizzle sql template spreads an array parameter into one placeholder per item, so an
// `= any(($1, $2))::text[]` filter renders a row cast Postgres rejects. Every filter the handler
// can build must render an explicit IN list instead.
test('no archive condition renders an any() row cast', () => {
  const variants = [
    { scope: 'all' }, { scope: 'domestic' }, { scope: 'foreign' },
    { country: 'GB' }, { country: 'Türkiye' }, { country: 'Atlantis' },
    { scope: 'foreign', country: 'US', date: '2026-12-01', city: 'Charles Town' }
  ];
  for (const query of variants) {
    const rendered = render(query);
    assert.doesNotMatch(rendered.sql, /any\(/, `${JSON.stringify(query)} must not use any()`);
    assert.doesNotMatch(rendered.sql, /::text\[\]/, `${JSON.stringify(query)} must not cast a row to text[]`);
    for (const param of rendered.params) {
      assert.ok(!Array.isArray(param), 'array parameters must be spread into the IN list, not bound as one value');
    }
  }
});

test('scope and country filters combine with a date and a racecourse', () => {
  const parsed = parseArchiveQuery({ scope: 'foreign', country: 'US', date: '2026-12-01', city: 'Charles Town' }, today);
  assert.equal(parsed.status, 200);
  const conditions = buildArchiveConditions(parsed);
  assert.equal(conditions.length, 4);
  const sqlText = render({ scope: 'foreign', country: 'US', date: '2026-12-01', city: 'Charles Town' }).sql;
  assert.match(sqlText, /race_date" = \$1/);
  assert.match(sqlText, /lower\("race_history"\."city"\) = lower\(\$2\)/);
});

test('the handler answers 405, 400 and 503 without opening a database', async () => {
  const handler = createRaceHistoryHandler({ connect: async () => { throw new Error('connect must not run'); } });
  const notAllowed = createResponse();
  await handler({ method: 'POST', query: {} }, notAllowed);
  assert.equal(notAllowed.statusCode, 405);
  assert.equal(notAllowed.headers.Allow, 'GET');

  const badScope = createResponse();
  await handler({ method: 'GET', query: { scope: 'uzay' } }, badScope);
  assert.equal(badScope.statusCode, 400);

  const saved = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  delete process.env.NEON_DATABASE_URL;
  delete process.env.SUPABASE_POSTGRES_URL;
  delete process.env.SUPABASE_POSTGRES_URL_NON_POOLING;
  try {
    const unconfigured = createResponse();
    await handler({ method: 'GET', query: {} }, unconfigured);
    assert.equal(unconfigured.statusCode, 503);
  } finally {
    if (saved !== undefined) process.env.DATABASE_URL = saved;
  }
});

test('the handler returns normalized foreign rows and always closes the connection', async () => {
  const saved = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://user:pass@example.test:5432/db';
  let closed = 0;
  const rows = [{
    city: 'Charles Town',
    race_date: '2026-12-01',
    race_no: 3,
    program: { countryCode: 'us', country: 'United States', surface: 'dirt', runners: [{ no: 1, name: 'A' }] },
    results: { runners: [{ no: 1, finishPosition: 1 }] },
    sourceUrls: { source: 'https://www.equibase.com/race/1' }
  }];
  const handler = createRaceHistoryHandler({
    connect: async () => ({
      db: {
        select() {
          const query = {
            from() { return this; },
            where() { return this; },
            orderBy() { return this; },
            limit() { return this; },
            offset() { return Promise.resolve(rows); }
          };
          return query;
        }
      },
      close: async () => { closed += 1; }
    })
  });
  try {
    const response = createResponse();
    await handler({ method: 'GET', query: { scope: 'foreign', country: 'US', source: 'neon' } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.length, 1);
    assert.equal(response.body[0].program.countryCode, 'US');
    assert.deepEqual(response.body[0].sourceUrls, {}, 'a non-TJK source is not published as a TJK link');
    assert.equal(response.headers['Cache-Control'], 'public, max-age=300, s-maxage=300');
    assert.equal(closed, 1);
  } finally {
    if (saved === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = saved;
  }
});

test('a bare racecourse name also finds the foreign "<Venue> (<CC>)" rows', () => {
  const sqlText = render({ city: 'Lingfield' }).sql;
  assert.match(sqlText, /lower\("race_history"\."city"\) like lower\(\$2\) \|\| ' \(%'/);
  assert.ok(!/%/.test(render({ city: 'Ling%' }).params.at(-1)), 'a wildcard typed by the user is not passed to LIKE');
});

test('a default request reads domestic and foreign rows together', async () => {
  const saved = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://user:pass@example.test:5432/db';
  let whereClause;
  const rows = [
    { city: 'Adana', race_date: '2026-12-06', race_no: 1, program: { countryCode: 'TR', country: 'Türkiye' }, results: { runners: [] }, sourceUrls: {} },
    { city: 'Ascot (GB)', race_date: '2026-12-01', race_no: 3, program: { countryCode: 'GB', country: 'Birleşik Krallık' }, results: { runners: [] }, sourceUrls: {} }
  ];
  const handler = createRaceHistoryHandler({
    connect: async () => ({
      db: {
        select() {
          return {
            from() { return this; },
            where(condition) { whereClause = condition; return this; },
            orderBy() { return this; },
            limit() { return this; },
            offset() { return Promise.resolve(rows); }
          };
        }
      },
      close: async () => {}
    })
  });
  try {
    const response = createResponse();
    await handler({ method: 'GET', query: { source: 'neon' } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(whereClause, undefined, 'scope=all must not filter the archive by country');
    assert.deepEqual(response.body.map((row) => row.city), ['Adana', 'Ascot (GB)']);
    assert.equal(response.body[1].program.countryCode, 'GB');
  } finally {
    if (saved === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = saved;
  }
});

test('summary=1 answers counts per country and venue without loading rows', async () => {
  const saved = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://user:pass@example.test:5432/db';
  let closed = 0;
  const handler = createRaceHistoryHandler({
    connect: async () => ({
      db: {
        select(fields) {
          const keys = Object.keys(fields);
          const query = {
            from() { return this; },
            where() { return this; },
            groupBy() { return this; },
            orderBy() { return this; },
            limit() { return this; },
            then(resolve) {
              if (keys.includes('total')) return resolve([{ total: 9, firstDate: '2025-12-02', lastDate: '2026-12-08' }]);
              if (keys.includes('key')) return resolve([{ key: 'US', races: 6 }, { key: 'ABD', races: 2 }, { key: 'GB', races: 1 }]);
              return resolve([{ city: 'GULFSTREAM PARK (US)', races: 4 }, { city: 'LINGFIELD (GB)', races: 3 }]);
            }
          };
          return query;
        }
      },
      close: async () => { closed += 1; }
    })
  });
  try {
    const response = createResponse();
    await handler({ method: 'GET', query: { scope: 'foreign', summary: '1', source: 'neon' } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.total, 9);
    assert.equal(response.body.firstDate, '2025-12-02');
    assert.deepEqual(response.body.countries, [
      { code: 'US', name: 'ABD', races: 8 },
      { code: 'GB', name: 'Birleşik Krallık', races: 1 }
    ]);
    assert.equal(response.body.venues[0].city, 'GULFSTREAM PARK (US)');
    assert.equal(closed, 1);

    const bad = createResponse();
    await handler({ method: 'GET', query: { summary: 'maybe' } }, bad);
    assert.equal(bad.statusCode, 400);
  } finally {
    if (saved === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = saved;
  }
});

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

const NEON_FOREIGN_RACE = {
  city: 'ASCOT (GB)',
  race_date: '2026-12-01',
  race_no: 3,
  program: {
    country: 'Birleşik Krallık',
    countryCode: 'GB',
    runners: [
      { horseNumber: 1, name: 'ALPHA' },
      { horseNumber: 2, name: 'BETA' }
    ]
  },
  results: {
    runners: [
      { horseNumber: 2, name: 'BETA', finishPosition: 1 },
      { horseNumber: 1, name: 'ALPHA', finishPosition: 2 }
    ]
  },
  sourceUrls: {}
};

function fakeDatabase({ rows = [], summary = {} } = {}) {
  return {
    select(fields) {
      const keys = Object.keys(fields);
      return {
        from() { return this; },
        where() { return this; },
        groupBy() { return this; },
        orderBy() { return this; },
        limit() { return this; },
        offset() { return Promise.resolve(rows); },
        then(resolve) {
          if (keys.includes('program')) return resolve(rows);
          if (keys.includes('total')) return resolve([summary]);
          if (keys.includes('key')) return resolve(summary.countries || []);
          if (keys.includes('city')) return resolve(summary.venues || []);
          return resolve([]);
        }
      };
    }
  };
}

async function withDatabaseUrl(value, run) {
  const saved = process.env.DATABASE_URL;
  if (value === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = value;
  try {
    return await run();
  } finally {
    if (saved === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = saved;
  }
}

test('the archive source accepts auto, neon and bridge and bounds the bridge page cap', () => {
  assert.equal(parseArchiveQuery({}, today).source, 'auto');
  assert.equal(parseArchiveQuery({ source: 'neon' }, today).source, 'neon');
  assert.equal(parseArchiveQuery({ source: 'bridge' }, today).source, 'bridge');
  assert.equal(parseArchiveQuery({ source: 'mars' }, today).status, 400);
  assert.equal(parseArchiveQuery({ maxBulletins: '9999' }, today).maxBulletins, 2000);
  assert.equal(parseArchiveQuery({ maxBulletins: '0' }, today).maxBulletins, 200);
});

test('a foreign request falls back to the AI Studio bridge when Neon has no foreign row', async () => {
  await withDatabaseUrl('postgres://example.test/archive', async () => {
    let calls = 0;
    const handler = createRaceHistoryHandler({
      connect: async () => ({ db: fakeDatabase({ rows: [] }), close: async () => {} }),
      bridgeArchive: async (options) => {
        calls += 1;
        assert.equal(options.scope, 'foreign');
        return { rows: [BRIDGE_RACE], bulletinsRead: 1, total: 1, truncated: false, errors: {} };
      }
    });
    const response = createResponse();
    await handler({ method: 'GET', query: { scope: 'foreign' } }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.map((row) => row.city), ['MAHONING VALLEY (US)']);
    assert.equal(response.headers['X-Archive-Source'], 'bridge');
    assert.equal(calls, 1);
  });
});

test('source=neon never calls the bridge and domestic scope stays bridge-free', async () => {
  await withDatabaseUrl('postgres://example.test/archive', async () => {
    let calls = 0;
    const handler = createRaceHistoryHandler({
      connect: async () => ({ db: fakeDatabase({ rows: [NEON_FOREIGN_RACE] }), close: async () => {} }),
      bridgeArchive: async () => {
        calls += 1;
        return { rows: [BRIDGE_RACE], bulletinsRead: 1, total: 1, truncated: false, errors: {} };
      }
    });
    const foreign = createResponse();
    await handler({ method: 'GET', query: { scope: 'foreign', source: 'neon' } }, foreign);
    assert.equal(foreign.statusCode, 200);
    assert.deepEqual(foreign.body.map((row) => row.city), ['ASCOT (GB)']);
    assert.equal(calls, 0);

    const domestic = createResponse();
    await handler({ method: 'GET', query: { scope: 'domestic' } }, domestic);
    assert.equal(domestic.statusCode, 200);
    assert.equal(calls, 0);
  });
});

test('summary=1 counts bridge foreign rows when Neon has none and reports both sources', async () => {
  await withDatabaseUrl('postgres://example.test/archive', async () => {
    const handler = createRaceHistoryHandler({
      connect: async () => ({
        db: fakeDatabase({ summary: { total: 0, firstDate: null, lastDate: null, domesticCount: 0, foreignCount: 0, countries: [], venues: [] } }),
        close: async () => {}
      }),
      bridgeArchive: async () => ({ rows: [BRIDGE_RACE], bulletinsRead: 1, total: 1, truncated: false, errors: {} })
    });
    const response = createResponse();
    await handler({ method: 'GET', query: { scope: 'foreign', summary: '1' } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.total, 1);
    assert.equal(response.body.bridgeTotal, 1);
    assert.deepEqual(response.body.countries, [{ code: 'US', name: 'ABD', races: 1 }]);
    assert.equal(response.body.sources.bridge.ok, true);
    assert.equal(typeof response.body.sources.bridge.configured, 'boolean');
    assert.equal(response.body.sources.neon.ok, true);
  });
});

test('an unconfigured bridge is reported without a network call', async () => {
  const savedUrl = process.env.OPENHANDS_BRIDGE_URL;
  const savedToken = process.env.OPENHANDS_BRIDGE_TOKEN;
  delete process.env.OPENHANDS_BRIDGE_URL;
  delete process.env.OPENHANDS_BRIDGE_TOKEN;
  try {
    await withDatabaseUrl('postgres://example.test/archive', async () => {
      const handler = createRaceHistoryHandler({
        connect: async () => ({
          db: fakeDatabase({ summary: { total: 2, firstDate: '2026-12-01', lastDate: '2026-12-08', domesticCount: 2, foreignCount: 0, countries: [], venues: [] } }),
          close: async () => {}
        })
      });
      const response = createResponse();
      await handler({ method: 'GET', query: { scope: 'foreign', summary: '1' } }, response);
      assert.equal(response.statusCode, 200);
      assert.equal(response.body.sources.bridge.configured, false);
      assert.equal(response.body.sources.bridge.error, 'bridge_not_configured');
      assert.equal(response.body.total, 0);
    });
  } finally {
    if (savedUrl === undefined) delete process.env.OPENHANDS_BRIDGE_URL; else process.env.OPENHANDS_BRIDGE_URL = savedUrl;
    if (savedToken === undefined) delete process.env.OPENHANDS_BRIDGE_TOKEN; else process.env.OPENHANDS_BRIDGE_TOKEN = savedToken;
  }
});

test('a bridge failure keeps the Neon rows and names the bridge error', async () => {
  await withDatabaseUrl('postgres://example.test/archive', async () => {
    const handler = createRaceHistoryHandler({
      connect: async () => ({ db: fakeDatabase({ rows: [NEON_FOREIGN_RACE] }), close: async () => {} }),
      bridgeArchive: async () => {
        throw Object.assign(new Error('down'), { code: 'bridge_timeout' });
      }
    });
    const response = createResponse();
    await handler({ method: 'GET', query: { scope: 'foreign' } }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.map((row) => row.city), ['ASCOT (GB)']);
    assert.equal(response.headers['X-Archive-Bridge-Error'], 'bridge_timeout');

    const explicit = createResponse();
    await handler({ method: 'GET', query: { scope: 'foreign', source: 'bridge' } }, explicit);
    assert.equal(explicit.statusCode, 503);
    assert.equal(explicit.body.code, 'bridge_timeout');
  });
});

test('source=bridge answers without a Neon connection', async () => {
  await withDatabaseUrl(undefined, async () => {
    let opened = 0;
    const handler = createRaceHistoryHandler({
      connect: async () => {
        opened += 1;
        return { db: fakeDatabase({}), close: async () => {} };
      },
      bridgeArchive: async () => ({ rows: [BRIDGE_RACE], bulletinsRead: 1, total: 1, truncated: false, errors: {} })
    });
    const response = createResponse();
    await handler({ method: 'GET', query: { scope: 'foreign', source: 'bridge' } }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.map((row) => row.city), ['MAHONING VALLEY (US)']);
    assert.equal(opened, 0);
  });
});

test('a dated scope=all request merges the Neon and bridge rows', async () => {
  await withDatabaseUrl('postgres://example.test/archive', async () => {
    const handler = createRaceHistoryHandler({
      connect: async () => ({ db: fakeDatabase({ rows: [NEON_FOREIGN_RACE] }), close: async () => {} }),
      bridgeArchive: async () => ({ rows: [BRIDGE_RACE], bulletinsRead: 1, total: 1, truncated: false, errors: {} })
    });
    const response = createResponse();
    await handler({ method: 'GET', query: { scope: 'all', date: '2026-12-08' } }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.map((row) => row.city).sort(), ['ASCOT (GB)', 'MAHONING VALLEY (US)']);
    assert.equal(response.headers['X-Archive-Source'], 'neon+bridge');
  });
});

test('database errors are classified so the operator can tell quota from outage', () => {
  assert.equal(raceHistoryApi.classifyDatabaseError({ code: '53000' }), 'neon_quota_exceeded');
  assert.equal(raceHistoryApi.classifyDatabaseError(new Error('Your account or project has exceeded the quota.')), 'neon_quota_exceeded');
  assert.equal(raceHistoryApi.classifyDatabaseError(new Error('connect ECONNREFUSED 1.2.3.4:5432')), 'neon_unavailable');
  assert.equal(raceHistoryApi.classifyDatabaseError(undefined), 'neon_unavailable');
});

test('a Neon quota error returns 503 with code neon_quota_exceeded', async () => {
  await withDatabaseUrl('postgres://example.test/archive', async () => {
    const handler = createRaceHistoryHandler({
      connect: async () => { throw Object.assign(new Error('Your account or project has exceeded the quota.'), { code: '53000' }); }
    });
    const response = createResponse();
    await handler({ method: 'GET', query: { scope: 'domestic' } }, response);
    assert.equal(response.statusCode, 503);
    assert.equal(response.body.code, 'neon_quota_exceeded');
  });
});

test('a plain database outage returns 503 with code neon_unavailable', async () => {
  await withDatabaseUrl('postgres://example.test/archive', async () => {
    const handler = createRaceHistoryHandler({
      connect: async () => { throw new Error('connect ECONNREFUSED 1.2.3.4:5432'); }
    });
    const response = createResponse();
    await handler({ method: 'GET', query: { scope: 'domestic' } }, response);
    assert.equal(response.statusCode, 503);
    assert.equal(response.body.code, 'neon_unavailable');
  });
});

test('a database outage serves the committed snapshot in 500-row pages', async () => {
  await withDatabaseUrl('postgres://example.test/archive', async () => {
    const handler = createRaceHistoryHandler({
      connect: async () => { throw new Error('connect ECONNREFUSED 1.2.3.4:5432'); }
    });

    const page = createResponse();
    await handler({ method: 'GET', query: { scope: 'domestic', limit: '500' } }, page);
    assert.equal(page.statusCode, 200);
    assert.equal(page.headers['X-Archive-Source'], 'file');
    // v253: onarılmış export tam dosya; geri test artık dosyadan çalışabilir.
    assert.equal(page.headers['X-Archive-File-Quality'], 'complete');
    assert.equal(page.body.length, 500);
    assert.equal(page.body[0].raceDate, page.body[0].race_date);
    assert.ok(page.body.every((row) => row.program && row.results));

    const summary = createResponse();
    await handler({ method: 'GET', query: { scope: 'domestic', summary: '1' } }, summary);
    assert.equal(summary.statusCode, 200);
    assert.ok(summary.body.total >= 1000);
    assert.equal(summary.body.sources.file.ok, true);
    assert.equal(summary.body.sources.file.quality, 'complete');
    assert.equal(summary.body.sources.neon.ok, false);

    const wide = createResponse();
    await handler({ method: 'GET', query: { scope: 'domestic', limit: '5000' } }, wide);
    assert.equal(wide.statusCode, 503, 'a wide page is refused instead of returning a partial archive');
    assert.equal(wide.body.code, 'neon_unavailable');

    const explicit = createResponse();
    await handler({ method: 'GET', query: { scope: 'domestic', source: 'neon', limit: '500' } }, explicit);
    assert.equal(explicit.statusCode, 503, 'source=neon never falls back to the file');
    assert.equal(explicit.body.code, 'neon_unavailable');

    const foreign = createResponse();
    await handler({ method: 'GET', query: { scope: 'foreign', summary: '1' } }, foreign);
    assert.equal(foreign.statusCode, 503, 'the domestic snapshot never answers a foreign request');
  });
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
  assert.equal(compact.program.runners[0].owner, undefined);
  assert.equal(compact.program.runners[0].time, undefined);
  assert.equal(compact.results.runners[0].finishPosition, 1);
  assert.equal(compact.results.runners[0].time, '1:20.00');
  assert.equal(compact.results.runners[0].odds, undefined);
  assert.deepEqual(compact.sourceUrls, { tjk: 'https://www.tjk.org/' });
});

test('the handler honours compact=1 and advertises it in the response header', async () => {
  await withDatabaseUrl('postgres://user:pass@example.test:5432/db', async () => {
    const rows = [{
      city: 'Adana', race_date: '2026-12-06', race_no: 1,
      program: { title: 'Maiden', distance: 1400, runners: [{ no: 1, name: 'AT', owner: 'sahip', time: '1:20.00' }] },
      results: { runners: [{ no: 1, finishPosition: 1, time: '1:20.00', odds: 4.5 }] },
      sourceUrls: { tjk: 'https://www.tjk.org/' }
    }];
    const handler = createRaceHistoryHandler({
      connect: async () => ({
        db: { select() { return { from() { return this; }, where() { return this; }, orderBy() { return this; }, limit() { return this; }, offset() { return Promise.resolve(rows); } }; } },
        close: async () => {}
      })
    });
    const response = createResponse();
    await handler({ method: 'GET', query: { source: 'neon', compact: '1' } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['X-Archive-Compact'], '1');
    assert.equal(response.body[0].program.runners[0].owner, undefined);
    assert.equal(response.body[0].program.runners[0].time, undefined);
    assert.equal(response.body[0].results.runners[0].odds, undefined);
    assert.equal(response.body[0].program.distance, 1400);
  });
});

test('a date inside the committed snapshot range is answered from the file (no Neon)', async () => {
  await withDatabaseUrl('postgres://example.test/archive', async () => {
    const handler = createRaceHistoryHandler({ connect: async () => { throw new Error('connect ECONNREFUSED'); } });
    const page = createResponse();
    await handler({ method: 'GET', query: { scope: 'domestic', date: '2026-11-01', limit: '50' } }, page);
    assert.equal(page.statusCode, 200);
    assert.equal(page.headers['X-Archive-Source'], 'file');
    assert.ok(page.body.length > 0, 'o tarihte koşu olmalı');
    assert.ok(page.body.every((row) => row.race_date === '2026-11-01'));
  });
});

test('a date outside the snapshot range keeps the honest 503 instead of an empty answer', async () => {
  await withDatabaseUrl('postgres://example.test/archive', async () => {
    const handler = createRaceHistoryHandler({ connect: async () => { throw new Error('connect ECONNREFUSED'); } });
    const page = createResponse();
    await handler({ method: 'GET', query: { scope: 'domestic', date: '2025-01-01', limit: '50' } }, page);
    assert.equal(page.statusCode, 503);
    assert.equal(page.body.code, 'neon_unavailable');
  });
});

test('a foreign country filter is never answered from the domestic snapshot', async () => {
  await withDatabaseUrl('postgres://example.test/archive', async () => {
    const handler = createRaceHistoryHandler({ connect: async () => { throw new Error('connect ECONNREFUSED'); } });
    const page = createResponse();
    await handler({ method: 'GET', query: { scope: 'domestic', country: 'US', limit: '50' } }, page);
    assert.equal(page.statusCode, 503);
  });
});
