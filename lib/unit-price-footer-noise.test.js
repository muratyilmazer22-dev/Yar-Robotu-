// v314 · Birim fiyat algılaması: TJK site menüsü/footer satırları ATILIR.
//
// Ölçülen iki para hatası:
//  1) Footer'daki "TJK AT HASTANELERİ" satırı `\btjk\b` yerli işareti üretiyordu; başlıksız
//     yapıştırılan YABANCI kart 1,00 TL yerine 1,25 TL'ye düşüyordu.
//  2) `programBulletinText` (idman bloğu ayrılırken) kartın "İZMİR 12.09.2026" başlığını
//     düşürüyordu; yerli kartın tek yerli işareti başlık olduğunda ithal aygır orijinleri
//     ("(USA)") baskın çıkıp YERLİ kart 1,00 TL'ye düşüyordu. Artık fiyat tespitine bültenin
//     TAMAMI (başlık korunur) verilir.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../parser.js');
const workoutBulletin = require('./workout-bulletin.js');
const unitPrice = require('./unit-price.js');
const rules = require('./rules-config.js');

const DOMESTIC_LABEL = "TJK Yerli 6'lı Ganyan (otomatik algılandı)";
const FOREIGN_LABEL = "TJK Yabancı 6'lı Ganyan (otomatik algılandı)";

// Gerçek TJK sayfa kopyasının en altındaki site menüsü/footer satırları.
const FOOTER = [
  'Uluslararası At Nakil Rehberi',
  'Beyaz Masa',
  'SOSYAL MEDYA',
  'TJK AT HASTANELERİ',
  'TJK ATLA TERAPİ',
  'TJK YAYINLARI',
  'PONY CLUB',
  'TJK | 2026'
].join('\n');

const fixture = (name) => fs.readFileSync(path.join(__dirname, '..', 'fixtures', name), 'utf8');
const IZMIR = fixture('izmir-2026-09-12-r1-r6.txt');
const ISTANBUL = fixture('istanbul-2026-11-15-r1-r6.txt');
const CRANBOURNE = fixture('cranbourne-2026-12-18-real.txt');
const TAMPA = fixture('tampa-bay-downs-2026-12-16-sim.txt');
const WORKOUT = fixture('tjk-all-select-v302.txt');

// script.js `syncVenueFromBulletin` + `updateUnitPriceHint` ile birebir aynı yol:
// hipodrom/ülke parser'dan (tam metin), yabancılık parser ülke kodu + tam metin taraması,
// fiyat `lib/unit-price.js` kararından.
function venueIsForeign(metadata, venues) {
  const code = String(metadata?.countryCode || '').toUpperCase();
  if (code) return code !== 'TR';
  const list = (Array.isArray(venues) ? venues : []).filter((venue) => venue?.countryCode);
  if (!list.length) return false;
  return list.every((venue) => String(venue.countryCode).toLocaleUpperCase('tr-TR') !== 'TR');
}
function unitPriceFor(text) {
  const metadata = parser.parseBulletinMetadata(text) || {};
  const venues = parser.parseBulletinVenues(text) || [];
  const venueText = [metadata.city, metadata.country].filter(Boolean).join(' · ');
  const foreign = venueIsForeign(metadata, venues) || unitPrice.looksForeignBulletin(text);
  const resolved = unitPrice.resolveUnitPrice({ venueText, rawText: text, foreign });
  const kindLabel = resolved.foreign ? 'Yabancı - Otomatik' : 'Yerli - Otomatik';
  return {
    ...resolved,
    metadata,
    hint: `Önerilen birim: ${resolved.price.toFixed(2)} TL · ${kindLabel} · ${resolved.label}`
  };
}

test('footer/menü satırları tanınır ve bülten metninden atılır', () => {
  for (const line of FOOTER.split('\n')) {
    assert.equal(unitPrice.isFooterNoise(line), true, `${line} footer sayılmalı`);
  }
  assert.equal(unitPrice.isFooterNoise('1 | FELIX PERLA | 4y | 63 | M.KAYA'), false, 'at satırı footer değil');
  assert.equal(unitPrice.isFooterNoise('İZMİR 12.09.2026 Cumartesi'), false, 'hipodrom başlığı footer değil');
  const cleaned = unitPrice.stripFooterNoise(`${IZMIR}\n${FOOTER}`);
  assert.ok(cleaned.includes('İZMİR 12.09.2026 Cumartesi'), 'hipodrom başlığı korunur');
  assert.ok(cleaned.includes('FELIX PERLA'), 'at satırları korunur');
  for (const line of FOOTER.split('\n')) assert.ok(!cleaned.includes(line), `${line} atılmalı`);
  // Footer yoksa metin AYNI referansla döner (ekleme yapılmadı, davranış değişmedi).
  assert.equal(unitPrice.stripFooterNoise(IZMIR), IZMIR);
});

test('senaryo a) sadece yerli bülten → 1.25 TL (tam ipucu metni)', () => {
  const result = unitPriceFor(IZMIR);
  assert.equal(result.price, rules.unitPrices().domestic);
  assert.equal(result.foreign, false);
  assert.equal(result.hint, 'Önerilen birim: 1.25 TL · Yerli - Otomatik · TJK Yerli 6\'lı Ganyan (otomatik algılandı)');
});

test('senaryo b) yerli bülten + İdman bülteni + TJK footer (iki sırada da) → 1.25 TL', () => {
  const stacked = [
    `${IZMIR}\n${WORKOUT}\n${FOOTER}`, // bülten üstte, idman altta, footer en sonda
    `${FOOTER}\n${WORKOUT}\n${IZMIR}` // ters sıra: footer + idman + bülten
  ];
  for (const text of stacked) {
    const result = unitPriceFor(text);
    assert.equal(result.price, rules.unitPrices().domestic, 'yerli + idman + footer 1,25 TL olmalı');
    assert.equal(result.foreign, false);
    assert.match(result.hint, /1\.25 TL · Yerli - Otomatik · TJK Yerli 6'lı Ganyan \(otomatik algılandı\)/);
  }
  // İstanbul fikstürü de aynı sonucu verir (başlıksız yerli kart).
  assert.equal(unitPriceFor(`${ISTANBUL}\n${WORKOUT}\n${FOOTER}`).price, rules.unitPrices().domestic);
});

test('senaryo c) sadece yabancı bülten (ve yabancı + İdman + footer) → 1.00 TL', () => {
  for (const text of [CRANBOURNE, `${CRANBOURNE}\n${FOOTER}`, `${CRANBOURNE}\n${WORKOUT}\n${FOOTER}`, TAMPA, `${TAMPA}\n${FOOTER}`]) {
    const result = unitPriceFor(text);
    assert.equal(result.price, rules.unitPrices().foreign, 'yabancı kart 1,00 TL olmalı');
    assert.equal(result.foreign, true);
    assert.match(result.hint, /1\.00 TL · Yabancı - Otomatik · TJK Yabancı 6'lı Ganyan \(otomatik algılandı\)/);
  }
});

test('footer, başlıksız yabancı kartı YERLİ yapmaz (1.00 TL)', () => {
  // Başlık ve döviz satırı olmayan yabancı kart: ülke kodları ("(AUS)") yabancı olduğunu söyler.
  const bodyOnly = CRANBOURNE.split('\n')
    .filter((line) => !/^Cranbourne\b/.test(line) && !/^İkramiye:/.test(line))
    .join('\n');
  assert.equal(unitPrice.looksForeignBulletin(`${bodyOnly}\n${FOOTER}`), true, 'footer yerli işareti üretmemeli');
  assert.equal(unitPriceFor(`${bodyOnly}\n${FOOTER}`).price, rules.unitPrices().foreign);
  // Aynı kart footer OLMADAN da yabancı (kontrol).
  assert.equal(unitPriceFor(bodyOnly).price, rules.unitPrices().foreign);
  // Footer tek başına bir kart değildir: yerli varsayılan (1,25 TL) ve "(varsayılan)" etiketi.
  const footerOnly = unitPriceFor(FOOTER);
  assert.equal(footerOnly.price, rules.unitPrices().domestic);
  assert.equal(footerOnly.label, "TJK Yerli 6'lı Ganyan (varsayılan)");
});

test('yerli kartın hipodrom başlığı fiyat tespitinde korunur (idman ayrımı başlığı düşürmez)', () => {
  // Ölçülen hata: `programBulletinText` (idman bloğu ayrılırken) "İZMİR 12.09.2026" satırını
  // düşürüyordu; yerli kartın tek yerli işareti başlık olunca ithal aygır orijinleri ("(USA)")
  // baskın çıkıp kart 1,00 TL'ye düşüyordu. Fiyat tespitine bültenin tamamı verilir.
  const programOnly = workoutBulletin.splitWorkout(IZMIR).bulletin;
  assert.ok(!/İZMİR/i.test(programOnly), 'program metni başlığı taşımıyor (regresyonun kaynağı)');
  assert.ok(/İZMİR/i.test(IZMIR), 'tam metin başlığı taşır');
  const script = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
  const sync = script.slice(script.indexOf('function syncVenueFromBulletin(text, options = {}) {'), script.indexOf('function resolveVenue('));
  const calls = sync.split('updateUnitPriceHint({').slice(1).map((chunk) => chunk.slice(0, chunk.indexOf(');')));
  assert.ok(calls.length >= 4, 'syncVenueFromBulletin çağrıları denetlenir');
  for (const call of calls) {
    assert.match(call, /rawText: priceText/, `tam bülten metni verilmeli: ${call}`);
    assert.doesNotMatch(call, /rawText: programText/, `idman ayrılmış metin fiyat kararına girmemeli: ${call}`);
  }
  assert.match(sync, /looksForeignBulletin\?\.\(priceText\)/, 'yabancılık taraması tam metinle yapılmalı');
  assert.match(script, /syncVenueFromBulletin\(bulletinText, \{ rawText: input \}\)/, 'analiz tam girdiyi fiyat tespitine vermeli');
});

test('yerli kart + İdman + footer: İdman bloğu "yabancı bülten" diye atılmaz', () => {
  // Aynı kök neden: idman bloğu ayrıldıktan sonra kalan metin "İZMİR" başlığını taşımıyor,
  // ithal aygır orijinleri ("(USA)") baskın çıkıyor ve İdman verisi "yabancı bültende
  // kullanılmaz" diye atılıyordu. Yabancılık kararı TAM metinden verilir.
  const text = `${IZMIR}\n${WORKOUT}\n${FOOTER}`;
  const split = workoutBulletin.splitWorkout(text);
  assert.ok(split.workoutText.trim(), 'İdman bloğu ayrılmalı');
  assert.ok(workoutBulletin.parseWorkoutTable(split.workoutText).rows.length > 0, 'İdman satırları okunmalı');
  assert.equal(unitPrice.looksForeignBulletin(text), false, 'tam metin yerli kalmalı');
  assert.equal(unitPrice.looksForeignBulletin(split.bulletin), true, 'bölünmüş metin başlığı kaybettiği için yanıltıcı');
  const script = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
  assert.match(script, /const foreign = Boolean\(window\.RaceUnitPrice\?\.looksForeignBulletin\?\.\(text\)\)/, 'İdman/yabancılık kararı tam metinden');
  assert.match(script, /bulletinIsForeign = isForeignCardText\(input, metadata, venueCandidates, venue\)/, 'analiz yabancılık yedeği tam girdiden');
  // v302 fikstürü (gerçek İstanbul satırları + 9 koşuluk İdman tablosu + TJK menüsü) yerli kalır.
  assert.equal(unitPrice.looksForeignBulletin(WORKOUT), false, 'TJK menülü yerli kart yerli kalmalı');
});

test('birim fiyat algılama sürümü ve sözleşmesi (tek kaynak)', () => {
  assert.equal(unitPrice.UNIT_PRICE_VERSION, 'unit-price-1.3.0');
  assert.equal(rules.unitPrices().domestic, 1.25);
  assert.equal(rules.unitPrices().foreign, 1.0);
  // Footer temizliği fiyat kararının tek kaynağında: `looksForeignBulletin` footer'ı atar.
  assert.equal(unitPrice.looksForeignBulletin(FOOTER), false);
  assert.equal(unitPrice.looksForeignBulletin(`${FOOTER}\n${CRANBOURNE}`), true);
});
