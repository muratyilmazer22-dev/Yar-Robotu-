const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../parser.js');
const optimizer = require('./coupon-optimizer.js');

const card = (venue, extra = '') => [
  `${venue} 14.12.2026`,
  extra,
  '1. Race 14.00 Handicap, 3yo, 1400 Tapeta',
  'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | Gny | AGF | St',
  '1 | TEST HORSE | 3y | 56 | J OCKEY | 55 | 123456 | 4.00 | 20 | 1',
  ''
].filter(Boolean).join('\n');

// Mirrors syncVenueFromBulletin + updateUnitPriceHint: the parser's country code is
// authoritative, the resolved venue text is next, and the raw bulletin is the fallback.
function unitPriceFor(text) {
  const metadata = parser.parseBulletinMetadata(text);
  const foreign = Boolean(metadata.countryCode && String(metadata.countryCode).toUpperCase() !== 'TR');
  const venueText = [metadata.city, metadata.country].filter(Boolean).join(' · ');
  const hintText = String(venueText || '').trim() || String(text || '').slice(0, 4000);
  return optimizer.recommendedUnitPrice(hintText, { foreign });
}

test('foreign bulletins cost 1.00 TL and domestic bulletins cost 1.25 TL', () => {
  const foreign = ['Wolverhampton', 'Lingfield', 'Mahoning Valley', 'Gulfstream Park', 'Kempton Park'];
  for (const venue of foreign) {
    const result = unitPriceFor(card(venue));
    assert.equal(result.price, 1.00, `${venue} must cost 1.00 TL`);
    assert.match(result.label, /TJK Yabancı 6'lı Ganyan/);
  }
  const domestic = ['İstanbul', 'Adana'];
  for (const venue of domestic) {
    const result = unitPriceFor(card(venue));
    assert.equal(result.price, 1.25, `${venue} must cost 1.25 TL`);
    assert.match(result.label, /TJK Yerli 6'lı Ganyan/);
  }
});

test('a domestic card that lists foreign meetings in its navigation tabs keeps 1.25 TL', () => {
  const text = [
    'İstanbul 14.12.2026 Pazartesi',
    'Gulfstream Park ABD',
    'Kempton Park İngiltere',
    '1. Koşu 14.00 Handikap 15, 3 Yaşlı İngilizler, 1400 Kum',
    'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | Gny | AGF | St',
    '1 | TEST ATI | 3y | 56 | J K | 55 | 123456 | 4.00 | 20 | 1',
    ''
  ].join('\n');
  assert.equal(unitPriceFor(text).price, 1.25);
});

test('the raw bulletin text is the fallback when the parser resolves no venue', () => {
  const unknown = [
    'Nowhere Downs 14.12.2026',
    'Ülke: Birleşik Krallık',
    '1. Race 14.00',
    '1 | TEST HORSE | 3y | 56 | J OCKEY | 55 | 123456 | 4.00 | 20 | 1',
    ''
  ].join('\n');
  const metadata = parser.parseBulletinMetadata(unknown);
  assert.equal(metadata.city, '', 'the course is not in the venue table');
  assert.equal(unitPriceFor(unknown).price, 1.00, 'the printed country still makes it foreign');
});

test('the unit price hint reads the raw bulletin and the workouts call skips foreign cards', () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');

  assert.match(script, /function updateUnitPriceHint\(\{ apply = false, venueText = "", foreign = false, rawText = "" \} = \{\}\)/);
  assert.match(script, /const hintText = String\(venueText \|\| ""\)\.trim\(\) \|\| String\(rawText \|\| ""\)\.slice\(0, 4000\)/);
  // v300: fiyat artık merkezi kural kitabından (config/rules.json) okunur; yabancılık kararı
  // parser ülke kodu + başlık metni + bülten satırları (ARG/USA/… veya $/£/€) ile verilir.
  assert.match(script, /RaceUnitPrice\?\.resolveUnitPrice\?\.\(\{ venueText: hintText, rawText, foreign \}\)/);
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.indexOf('/lib/unit-price.js') > 0 && html.indexOf('/lib/unit-price.js') < html.indexOf('/script.js'), 'unit-price.js script.js\'ten önce yüklenmeli');

  // Every syncVenueFromBulletin branch hands the raw text to the hint.
  const sync = script.slice(script.indexOf('function syncVenueFromBulletin(text) {'), script.indexOf('function resolveVenue('));
  const calls = sync.split('updateUnitPriceHint({').slice(1).map((chunk) => chunk.slice(0, chunk.indexOf(');')));
  assert.ok(calls.length >= 4, 'every hint call in syncVenueFromBulletin is checked');
  // v301: idman bloğu ayrıldıktan sonraki program metni verilir (fiyat kararı idman satırlarını görmez).
  for (const call of calls) assert.match(call, /rawText: (?:text|programText)/, `missing rawText: ${call}`);

  // A foreign card must never reach /api/workouts (TJK answers HTTP 400 for a foreign city).
  assert.match(script, /async function enrichWithWorkouts\(races, date, city, foreign = false\) \{[\s\S]*?if \(foreign\) return 0;/);
  assert.match(script, /if \(window\.RaceWorkout\.cityIdFor && !window\.RaceWorkout\.cityIdFor\(city\)\) return 0;/);
  assert.match(script, /await enrichWithWorkouts\(parsed\.races, couponDate, couponCity, venueIsForeign\(\{ countryCode: venue\.countryCode \}, \[\]\)\);/);
});
