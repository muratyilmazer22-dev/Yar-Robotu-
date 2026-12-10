const test = require('node:test');
const assert = require('node:assert/strict');
const { createBulletinHandler, programPageUrl, looksLikeProgramCsv } = require('./bulletin');

function responseRecorder() {
  return {
    statusCode: null,
    body: null,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

const CSV_URL = 'https://medya-cdn.tjk.org/raporftp/TJKPDF/2026/2026-12-11/CSV/GunlukYarisProgrami/11.12.2026-Bursa-GunlukYarisProgrami-TR.csv';
const PAGE_HTML = `<html><body><a href="${CSV_URL}">CSV Program</a></body></html>`;
const PROGRAM_CSV = [
  'Bursa;(6. Yarış Günü);11/12/2026',
  '1. Kosu :   14.00;Handikap 15/DHÖ /H2; 4 Yaşlı Araplar; kg; 1900m; Kum',
  'At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Son 6 Yarış;KGS;s20;EnİyiDerece',
  '1;ERSELEFE KG DB SK;4y k  a;ARASLI;ILIMLI;59,5;E.AKPINAR AP;KEMAL ALTIN;KEM.ALTIN;1;;53;K6K0K5K5K5K1;7;20;2:16.31'
].join('\n');

test('builds the TJK city program URL with the slash date TJK expects', () => {
  const url = programPageUrl('2026-12-11', 'Bursa', 4);
  assert.match(url, /^https:\/\/www\.tjk\.org\/TR\/YarisSever\/Info\/Sehir\/GunlukYarisProgrami\?/);
  assert.match(url, /SehirId=4/);
  assert.match(url, /QueryParameter_Tarih=11%2F12%2F2026/);
  assert.match(url, /SehirAdi=Bursa/);
  assert.match(programPageUrl('2026-12-10', 'İzmir', 2), /SehirAdi=%C4%B0zmir/);
});

test('recognises the official program CSV and rejects HTML', () => {
  assert.equal(looksLikeProgramCsv(PROGRAM_CSV), true);
  assert.equal(looksLikeProgramCsv('<html>404</html>'), false);
  assert.equal(looksLikeProgramCsv(''), false);
});

test('returns the CSV the TJK program page links to', async () => {
  const calls = [];
  const fetchText = async (url) => {
    calls.push(url);
    return url === CSV_URL ? PROGRAM_CSV : PAGE_HTML;
  };
  const response = responseRecorder();
  await createBulletinHandler({ fetchText })({ method: 'GET', query: { date: '2026-12-11', city: 'Bursa' } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.bulletin, PROGRAM_CSV);
  assert.equal(response.body.sourceUrl, CSV_URL);
  assert.equal(response.body.city, 'Bursa');
  assert.equal(response.body.date, '2026-12-11');
  assert.match(response.headers['Cache-Control'], /s-maxage=1800/);
  assert.equal(calls.length, 2);
  assert.match(calls[0], /SehirId=4/);
  assert.equal(calls[1], CSV_URL);
});

test('reports a date without a published program instead of returning an empty bulletin', async () => {
  const response = responseRecorder();
  await createBulletinHandler({ fetchText: async () => '<html>no program</html>' })(
    { method: 'GET', query: { date: '2026-12-09', city: 'Bursa' } }, response
  );
  assert.equal(response.statusCode, 404);
  assert.equal(response.body.code, 'tjk_no_program');
});

test('rejects a CSV link that does not return a program file', async () => {
  const fetchText = async (url) => (url === CSV_URL ? '<html>login</html>' : PAGE_HTML);
  const response = responseRecorder();
  await createBulletinHandler({ fetchText })({ method: 'GET', query: { date: '2026-12-11', city: 'Bursa' } }, response);
  assert.equal(response.statusCode, 502);
  assert.equal(response.body.code, 'tjk_invalid_csv');
});

test('maps a TJK outage to 502 with a stable code', async () => {
  const error = new Error('TJK returned HTTP 429.');
  error.code = 'tjk_http_error';
  const response = responseRecorder();
  await createBulletinHandler({ fetchText: async () => { throw error; } })(
    { method: 'GET', query: { date: '2026-12-11', city: 'Bursa' } }, response
  );
  assert.equal(response.statusCode, 502);
  assert.equal(response.body.code, 'tjk_http_error');
  assert.match(response.body.error, /CSV/);
});

test('validates method, date and racecourse before any network call', async () => {
  let called = false;
  const handler = createBulletinHandler({ fetchText: async () => { called = true; return ''; } });

  const post = responseRecorder();
  await handler({ method: 'POST', query: {} }, post);
  assert.equal(post.statusCode, 405);

  const badDate = responseRecorder();
  await handler({ method: 'GET', query: { date: '11.12.2026', city: 'Bursa' } }, badDate);
  assert.equal(badDate.statusCode, 400);

  const unknownCity = responseRecorder();
  await handler({ method: 'GET', query: { date: '2026-12-11', city: 'Konya' } }, unknownCity);
  assert.equal(unknownCity.statusCode, 400);

  assert.equal(called, false);
});
