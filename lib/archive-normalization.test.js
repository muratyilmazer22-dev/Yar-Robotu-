const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeArchiveRow, normalizeArchiveRows, normalizeSurface } = require('./archive-normalization');

test('archive normalization infers Turkish country and canonicalizes surface casing', () => {
  const row = {
    city: 'İzmir',
    program: { surface: 'kum', runners: [{ no: 1, name: 'AT' }] }
  };
  const normalized = normalizeArchiveRow(row);

  assert.equal(normalized.program.countryCode, 'TR');
  assert.equal(normalized.program.country, 'Türkiye');
  assert.equal(normalized.program.surface, 'Kum');
  assert.equal(normalized.program.runners, row.program.runners);
  assert.equal(row.program.surface, 'kum');
  assert.equal(row.program.countryCode, undefined);
});

test('archive normalization keeps explicit foreign country metadata', () => {
  const normalized = normalizeArchiveRow({
    city: 'Charles Town',
    program: { countryCode: 'us', country: 'United States', surface: 'dirt' }
  });

  assert.equal(normalized.program.countryCode, 'US');
  assert.equal(normalized.program.country, 'United States');
  assert.equal(normalized.program.surface, 'dirt');
});

test('archive normalization does not invent a country for an unknown venue', () => {
  const normalized = normalizeArchiveRow({
    city: 'Bilinmeyen',
    program: { countryCode: '?', country: '?', surface: 'Sentetik' }
  });

  assert.equal(normalized.program.countryCode, '?');
  assert.equal(normalized.program.country, '');
  assert.equal(normalized.program.surface, 'Sentetik');
});

test('archive normalization handles Turkish surface aliases and row lists', () => {
  assert.equal(normalizeSurface('çim'), 'Çim');
  assert.equal(normalizeSurface('CIM'), 'Çim');
  assert.equal(normalizeSurface('sentetik'), 'Sentetik');
  assert.equal(normalizeSurface(''), '');
  assert.deepEqual(normalizeArchiveRows(null), []);
  assert.equal(normalizeArchiveRows([{ city: 'Adana', program: { surface: 'kum' } }])[0].program.countryCode, 'TR');
});

test('a country stored as its own code is shown with its display name', () => {
  const normalized = normalizeArchiveRow({ city: 'Bursa', program: { countryCode: 'TR', country: 'tr', surface: 'Kum' } });
  assert.equal(normalized.program.country, 'Türkiye');
  assert.equal(normalizeArchiveRow({ city: 'Bursa', program: { countryCode: 'TR', country: 'Türkiye' } }).program.country, 'Türkiye');
  assert.equal(normalizeArchiveRow({ city: 'Bursa', program: { countryCode: 'TR', country: 'İrlanda' } }).program.country, 'İrlanda');
});

test('the archive scope separates domestic TJK rows from foreign racecards', () => {
  const { archiveScopeOf, archiveCountry } = require('./archive-normalization');
  const domestic = normalizeArchiveRow({ city: 'İzmir', program: { countryCode: 'TR', country: 'Türkiye' } });
  const legacy = normalizeArchiveRow({ city: 'Bursa', program: { surface: 'Kum' } });
  const foreign = normalizeArchiveRow({ city: 'Ascot', program: { countryCode: 'gb', country: 'United Kingdom' } });
  const unknown = normalizeArchiveRow({ city: 'Bilinmeyen', program: { countryCode: '?', country: '?' } });

  assert.equal(archiveScopeOf(domestic), 'domestic');
  assert.equal(archiveScopeOf(legacy), 'domestic', 'a Turkish racecourse without country data stays domestic');
  assert.equal(archiveScopeOf(foreign), 'foreign');
  assert.equal(archiveScopeOf(unknown), 'foreign');
  assert.deepEqual(archiveCountry(foreign), { code: 'GB', name: 'United Kingdom' });
  assert.deepEqual(archiveCountry(domestic), { code: 'TR', name: 'Türkiye' });
});

test('the country filter uses the same country catalogue as the bulletin parser', () => {
  const { resolveCountryFilter } = require('./archive-normalization');
  const { COUNTRIES } = require('../parser');
  for (const entry of COUNTRIES) {
    const resolved = resolveCountryFilter(entry.code.toLowerCase());
    assert.equal(resolved.code, entry.code, `${entry.code} code resolves`);
    assert.ok(resolved.names.includes(entry.name.toLocaleLowerCase('tr-TR')), `${entry.code} name resolves`);
  }
  assert.equal(resolveCountryFilter('yeni zelanda').code, 'NZ');
  assert.equal(resolveCountryFilter('Türkiye').code, 'TR');
  assert.ok(resolveCountryFilter('Türkiye').names.includes('turkey'));
  assert.deepEqual(resolveCountryFilter(''), null, 'an empty value means no country filter');
  assert.equal(resolveCountryFilter('Atlantis').names.length, 1, 'an unknown name is matched verbatim');
});
