const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../parser');
const activeTrack = require('./active-track');

const bursa = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'bursa-2026-12-14-excerpt.txt'), 'utf8');
const zia = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'zia-park-2026-12-14-excerpt.txt'), 'utf8');

test('the active block above the first race wins over the navigation menu (Bursa)', () => {
  const venues = parser.parseBulletinVenues(bursa);
  assert.ok(venues.length > 1, 'the fixture must print several meetings in the menu');
  const resolved = activeTrack.resolve(bursa, { venues });
  assert.equal(resolved.city, 'Bursa');
  assert.equal(resolved.countryCode, 'TR');
  assert.equal(activeTrack.detectCurrency(bursa), 'TL');
});

test('a foreign active block is resolved even when the track is not in FOREIGN_VENUES (Zia Park)', () => {
  const venues = parser.parseBulletinVenues(zia);
  const resolved = activeTrack.resolve(zia, { venues });
  assert.equal(resolved.city, 'Zia Park');
  assert.equal(resolved.countryCode, 'US');
  assert.equal(resolved.country, 'ABD');
  assert.equal(activeTrack.detectCurrency(zia), '$');
});

test('a menu-only copy stays unresolved instead of taking the first tab', () => {
  const menuOnly = ['Bursa (6. Y.G.)', 'Şanlıurfa (7. Y.G.)', 'Gulfstream Park ABD (YD 8)', '', '1. Koşu 15.00 Handikap, 1300 Kum'].join('\n');
  assert.equal(activeTrack.resolve(menuOnly, { venues: parser.parseBulletinVenues(menuOnly) }), null);
});

test('the active block wins even when the first menu entry is foreign', () => {
  const text = ['Gulfstream Park ABD (YD 8)', 'Bursa (6. Y.G.)', 'Bursa 14.12.2026 Pazar', 'İkramiye: 545.000 t', '1. Koşu 15.00 Handikap, 1300 Kum'].join('\n');
  const resolved = activeTrack.resolve(text, { venues: parser.parseBulletinVenues(text) });
  assert.equal(resolved.city, 'Bursa');
  assert.equal(resolved.countryCode, 'TR');
});

test('menu lines are recognised and never used as the active meeting', () => {
  assert.equal(activeTrack.isMenuLine('Bursa (6. Y.G.)'), true);
  assert.equal(activeTrack.isMenuLine('Gulfstream Park ABD (YD 8)'), true);
  assert.equal(activeTrack.isMenuLine('Bursa 14.12.2026 Pazar'), false);
});
