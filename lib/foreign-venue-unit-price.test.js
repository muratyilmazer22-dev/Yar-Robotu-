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
  const sync = script.slice(script.indexOf('function syncVenueFromBulletin(text, options = {}) {'), script.indexOf('function resolveVenue('));
  const calls = sync.split('updateUnitPriceHint({').slice(1).map((chunk) => chunk.slice(0, chunk.indexOf(');')));
  assert.ok(calls.length >= 4, 'every hint call in syncVenueFromBulletin is checked');
  // v319.2: fiyat kararı idman ayrılmadan önceki tam metinden (priceText) verilir; başlık düşmez.
  assert.match(sync, /const priceText = String\(options\.rawText \|\| text \|\| ""\)/);
  for (const call of calls) assert.match(call, /rawText: priceText/, `missing rawText: ${call}`);

  // A foreign card must never reach /api/workouts (TJK answers HTTP 400 for a foreign city).
  assert.match(script, /async function enrichWithWorkouts\(races, date, city, foreign = false\) \{[\s\S]*?if \(foreign\) return 0;/);
  assert.match(script, /if \(window\.RaceWorkout\.cityIdFor && !window\.RaceWorkout\.cityIdFor\(city\)\) return 0;/);
  assert.match(script, /await enrichWithWorkouts\(parsed\.races, couponDate, couponCity, venueIsForeign\(\{ countryCode: venue\.countryCode \}, \[\]\)\);/);
});

// v307 onarımı: TJK pist adını BÜYÜK harfle basar ("İZMİR 12.09.2026") ve JS `/i` bayrağı
// "İ" (U+0130) harfini "i" ile eşleştirmez. Yerli işaret ASCII'ye katlanmazsa gerçek yerli kart
// (İZMİR + çoğunlukla (USA) aygır orijini, ikramiye satırı yok) yabancı sanılıp 1,00 TL'ye
// düşüyordu. Bu test hem düzeltmeyi hem de gerçek yabancı kartın 1,00 TL kaldığını pinler.
test('uppercase Turkish venue headers stay domestic (1.25 TL) despite foreign sire origins', () => {
  const unitPrice = require('./unit-price.js');
  const rows = [
    'At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Son 6 Yarış;KGS;s20;EnİyiDerece',
    '1;ALFA;4;KANEKO;COPY CAT;63;M.KAYA;SAHIP;T.BARDAKCI;3;%27.82;90;;;;',
    '2;BETA;4;TIZWAY (USA);FINANCIAL CRISIS (USA);56;M.ÇİÇEK;SAHIP;B.GÜL;4;%11.73;88;;;;',
    '3;GAMA;4;VOODOO SONG (USA);AMANOS;60;B.M.MIRIK;SAHIP;FAH.CEYLAN;5;%13.65;85;;;;',
    '4;DELTA;7;MENDIP (USA);WHITESOX;58;M.KEÇECİ;SAHIP;Y.AKKILIÇ;2;%11.91;90;;;;',
    '5;EPSILON;3;MARCAVELLY (USA);KEYSE TUGEN;56,5;O.ATMACA;SAHIP;S.ŞAHYAZICI;7;%30.68;61;;;;'
  ];
  for (const venue of ['İZMİR', 'İSTANBUL', 'ŞANLIURFA', 'ELAZIĞ', 'DİYARBAKIR']) {
    const text = [`${venue} 17.12.2026 Cuma`, '1. Koşu 14.00ŞARTLI 1 , 1400 Kum', ...rows].join('\n');
    const result = unitPrice.resolveUnitPrice({ rawText: text });
    assert.equal(result.price, 1.25, `${venue} yerli kart 1,25 TL olmalı`);
    assert.equal(result.foreign, false, `${venue} yabancı sayılmamalı`);
  }
  // Gerçek yabancı kart (yalnız (ARG) orijinleri, Türkçe pist işareti yok) 1,00 TL kalır.
  const foreign = [
    'SAN ISIDRO 16.12.2026',
    '1. Koşu 14.00 Handicap, 1400 Kum',
    '1;AT ONE (ARG);4;SIRE;DAM;56;J;O;T;3;%20;80;;;;',
    '2;AT TWO (ARG);4;SIRE;DAM;56;J;O;T;4;%18;78;;;;',
    '3;AT THREE (ARG);4;SIRE;DAM;56;J;O;T;5;%16;76;;;;'
  ].join('\n');
  const foreignResult = unitPrice.resolveUnitPrice({ rawText: foreign });
  assert.equal(foreignResult.price, 1.00, 'yabancı kart 1,00 TL kalmalı');
  assert.equal(foreignResult.foreign, true);
});

test('the real İzmir archive fixture resolves to the domestic 1.25 TL tariff', () => {
  const unitPrice = require('./unit-price.js');
  const text = fs.readFileSync(path.join(__dirname, '..', 'fixtures/izmir-2026-09-12-r1-r6.txt'), 'utf8');
  const result = unitPrice.resolveUnitPrice({ rawText: text });
  assert.equal(result.price, 1.25);
  assert.equal(result.foreign, false);
  assert.match(result.label, /Yerli/);
});
