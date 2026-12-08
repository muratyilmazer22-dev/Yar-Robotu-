const test = require('node:test');
const assert = require('node:assert/strict');
const { PgDialect } = require('drizzle-orm/pg-core');
const { and } = require('drizzle-orm');
const raceHistoryApi = require('./race-history');
const { parseArchiveQuery, buildArchiveConditions, createRaceHistoryHandler } = raceHistoryApi;

const today = '2026-12-08';
const dialect = new PgDialect();
const render = (query) => dialect.sqlToQuery(and(...buildArchiveConditions(parseArchiveQuery(query, today))));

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
  assert.match(sqlText, /any\(\(\$\d+/);
  assert.ok(dialectQuery('GB').params.includes('GB'));
});

test('each scope becomes a SQL condition and all means no country condition', () => {
  assert.equal(buildArchiveConditions(parseArchiveQuery({ scope: 'all' }, today)).length, 0);
  const domestic = render({ scope: 'domestic' });
  assert.match(domestic.sql, /\) = 'TR' or/);
  assert.match(domestic.sql, /race_history"\."city" = any/);
  assert.ok(domestic.params.includes('İstanbul'));
  const foreign = render({ scope: 'foreign' });
  assert.match(foreign.sql, /^not \(/);
  assert.ok(foreign.params.includes('Şanlıurfa'));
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
    await handler({ method: 'GET', query: { scope: 'foreign', country: 'US' } }, response);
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
