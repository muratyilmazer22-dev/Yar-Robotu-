// Yerli/yabancı kolon birim fiyatı otomatik algılama regresyonu.
// Kural: TJK yerli kartında kolon 1.25 TL, yabancı kartta 1.00 TL. Fiyat yalnızca parayı
// değiştirir; seçimler, kolon sayısı ve model sırası birim fiyattan bağımsızdır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../parser');
const optimizer = require('./coupon-optimizer');
const scoring = require('../scoring');
const ekuri = require('./ekuri');
const protection = require('./coupon-protection');

const { recommendedUnitPrice, isForeignVenueText, DOMESTIC_UNIT_PRICE, FOREIGN_UNIT_PRICE } = optimizer;
const DOMESTIC_LABEL = "TJK Yerli 6'lı Ganyan (otomatik algılandı)";
const FOREIGN_LABEL = "TJK Yabancı 6'lı Ganyan (otomatik algılandı)";

const DOMESTIC_VENUES = [
  'İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Adana', 'Kocaeli', 'Şanlıurfa', 'Elazığ', 'Diyarbakır', 'Antalya',
  'İstanbul · Türkiye', 'TJK', 'Türkiye'
];
const FOREIGN_VENUES = [
  'Gulfstream Park · ABD', 'Kempton Park · Birleşik Krallık', 'Chantilly · Fransa', 'Kenilworth · Güney Afrika',
  'Ascot · Birleşik Krallık', 'Meydan · Birleşik Arap Emirlikleri', 'Sha Tin · Hong Kong', 'Santa Anita · ABD',
  'Deauville · Fransa', 'Palermo · Arjantin', 'Hipódromo Chile · Şili',
  'Flemington · Avustralya', 'Churchill Downs · ABD'
];

function bulletin({ header, race = '1. Koşu 14.00 Handikap 15, 3 Yaşlı Araplar, 1900 Çim' }) {
  return [
    header,
    race,
    'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | Gny | AGF | St',
    '1 | TEST ATI | 3y a e | 56 | A.KURŞUN | 55 | 123456 | 5.85 | 11 | 2',
    '2 | İKİNCİ AT | 3y a e | 55 | E.AKTUĞ | 48 | 213456 | 8.10 | 9 | 4',
    ''
  ].join('\n');
}

function unitForBulletin(text) {
  const metadata = parser.parseBulletinMetadata(text);
  const venues = parser.parseBulletinVenues(text);
  const foreign = Boolean(metadata.countryCode && String(metadata.countryCode).toUpperCase() !== 'TR');
  const venueText = [metadata.city, metadata.country].filter(Boolean).join(' · ');
  return { metadata, venues, foreign, unit: recommendedUnitPrice(venueText, { foreign }) };
}

test('the two unit prices are the documented 1.25 TL domestic and 1.00 TL foreign values', () => {
  assert.equal(DOMESTIC_UNIT_PRICE, 1.25);
  assert.equal(FOREIGN_UNIT_PRICE, 1.00);
});

test('every TJK domestic venue recommends 1.25 TL with the automatic-detection label', () => {
  for (const venue of DOMESTIC_VENUES) {
    assert.deepEqual(recommendedUnitPrice(venue), { price: 1.25, label: DOMESTIC_LABEL }, venue);
    assert.equal(isForeignVenueText(venue), false, venue);
  }
});

test('every listed foreign venue recommends 1.00 TL even without a parser country code', () => {
  for (const venue of FOREIGN_VENUES) {
    assert.deepEqual(recommendedUnitPrice(venue), { price: 1.00, label: FOREIGN_LABEL }, venue);
    assert.equal(isForeignVenueText(venue), true, venue);
  }
});

test('an unknown venue keeps the safe 1.25 TL default, and a named pool keeps its own price', () => {
  assert.deepEqual(recommendedUnitPrice('Bilinmeyen Hipodrom'), { price: 1.25, label: "TJK Yerli 6'lı Ganyan (varsayılan)" });
  assert.deepEqual(recommendedUnitPrice(''), { price: 1.25, label: "TJK Yerli 6'lı Ganyan (varsayılan)" });
  assert.deepEqual(recommendedUnitPrice('Finger Lakes · ABD'), { price: 1.75, label: "Finger Lakes 4'lü Ganyan" });
  assert.deepEqual(recommendedUnitPrice('San Isidro · Arjantin'), { price: 1.00, label: "San Isidro 6'lı Ganyan" });
});

test('a pasted domestic card resolves İstanbul and 1.25 TL end to end', () => {
  const detected = unitForBulletin(bulletin({ header: 'İstanbul 14.12.2026 Pazar' }));
  assert.equal(detected.metadata.city, 'İstanbul');
  assert.equal(detected.metadata.countryCode, 'TR');
  assert.equal(detected.foreign, false);
  assert.deepEqual(detected.unit, { price: 1.25, label: DOMESTIC_LABEL });
});

test('a pasted foreign card resolves the course and 1.00 TL end to end', () => {
  for (const [header, city, code] of [
    ['Gulfstream Park 14.12.2026', 'Gulfstream Park', 'US'],
    ['Kempton Park 14.12.2026 Pazartesi', 'Kempton Park', 'GB'],
    ['Chantilly 14.12.2026', 'Chantilly', 'FR'],
    ['Kenilworth 14.12.2026', 'Kenilworth', 'ZA']
  ]) {
    const detected = unitForBulletin(bulletin({ header, race: '1. Race 14.00 Allowance, 3yo, 1600 Dirt' }));
    assert.equal(detected.metadata.city, city, header);
    assert.equal(detected.metadata.countryCode, code, header);
    assert.equal(detected.foreign, true, header);
    assert.deepEqual(detected.unit, { price: 1.00, label: FOREIGN_LABEL }, header);
  }
});

test('a labelled foreign header without a known course still detects 1.00 TL', () => {
  const detected = unitForBulletin(bulletin({
    header: 'Hipodrom: Kempton\nÜlke: Birleşik Krallık\n14.12.2026',
    race: '1. Race 14.00'
  }));
  assert.equal(detected.metadata.countryCode, 'GB');
  assert.equal(detected.foreign, true);
  assert.deepEqual(detected.unit, { price: 1.00, label: FOREIGN_LABEL });
});

test('a mixed (Karma) header is not treated as foreign', () => {
  const detected = unitForBulletin(bulletin({
    header: 'Karma 14.12.2026\nİstanbul\nGulfstream Park\nŞanlıurfa',
    race: '1. Koşu 14.00 Handikap 15, 3 Yaşlı Araplar, 1900 Çim'
  }));
  // A mixed header resolves no single venue, so the safe domestic default applies.
  assert.equal(detected.metadata.city, '');
  assert.equal(detected.foreign, false);
  assert.equal(detected.unit.price, 1.25);
});

test('the live coupon charges columns x unit at both 1.25 TL and 1.00 TL', () => {
  const root = path.join(__dirname, '..');
  const fixture = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
  const context = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.context.json'), 'utf8'));
  const build = (budget, unit) => {
    const detailed = parser.parseRacesDetailed(fixture);
    const picks = protection.legsToPicks(detailed.races.map((race, index) => protection.buildLeg(
      race,
      ekuri.selectionUnits(scoring.analyzeBulletinRace(race, context[race.no] || [])),
      { marketFirst: true }
    )));
    return protection.planCoupon(picks, budget, unit, 'auto', {});
  };
  for (const budget of [80, 120, 300, 600]) {
    const domestic = build(budget, DOMESTIC_UNIT_PRICE);
    const foreign = build(budget, FOREIGN_UNIT_PRICE);
    assert.equal(domestic.ok, true, `${budget} TL yerli: ${domestic.error || ''}`);
    assert.equal(foreign.ok, true, `${budget} TL yabancı: ${foreign.error || ''}`);
    assert.ok(Math.abs(domestic.plan.columns * 1.25 - domestic.plan.total) < 0.011, `${budget} TL yerli tutar`);
    assert.ok(Math.abs(foreign.plan.columns * 1.00 - foreign.plan.total) < 0.011, `${budget} TL yabancı tutar`);
    assert.ok(domestic.plan.total <= budget + 1e-9, `${budget} TL yerli bütçe`);
    assert.ok(foreign.plan.total <= budget + 1e-9, `${budget} TL yabancı bütçe`);
  }
  // The unit price is only money: at the same column limit the picks and counts are identical.
  for (const [domesticBudget, foreignBudget] of [[80, 64], [160, 128], [300, 240], [600, 480]]) {
    const domestic = build(domesticBudget, DOMESTIC_UNIT_PRICE);
    const foreign = build(foreignBudget, FOREIGN_UNIT_PRICE);
    assert.equal(domestic.ok, true, `${domesticBudget} TL yerli: ${domestic.error || ''}`);
    assert.equal(foreign.ok, true, `${foreignBudget} TL yabancı: ${foreign.error || ''}`);
    assert.equal(domestic.plan.maxColumns, foreign.plan.maxColumns, `${domesticBudget}/${foreignBudget} kolon sınırı`);
    assert.deepEqual(foreign.plan.counts, domestic.plan.counts, `${domesticBudget}/${foreignBudget} aynı kolon sınırında dağıtım`);
    assert.equal(foreign.plan.columns, domestic.plan.columns);
  }
});

test('a foreign 1.00 TL budget buys more columns than the same domestic budget', () => {
  const root = path.join(__dirname, '..');
  const fixture = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
  const context = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.context.json'), 'utf8'));
  const build = (budget, unit) => {
    const detailed = parser.parseRacesDetailed(fixture);
    const picks = protection.legsToPicks(detailed.races.map((race, index) => protection.buildLeg(
      race,
      ekuri.selectionUnits(scoring.analyzeBulletinRace(race, context[race.no] || [])),
      { marketFirst: true }
    )));
    return protection.planCoupon(picks, budget, unit, 'auto', {});
  };
  // 100 TL: 1.25 TL -> 80 kolon sınırı, 1.00 TL -> 100 kolon sınırı. Yabancı plan daha geniş.
  const domestic = build(100, DOMESTIC_UNIT_PRICE);
  const foreign = build(100, FOREIGN_UNIT_PRICE);
  assert.equal(domestic.ok, true);
  assert.equal(foreign.ok, true);
  assert.ok(foreign.plan.columns >= domestic.plan.columns, `yabancı ${foreign.plan.columns} < yerli ${domestic.plan.columns}`);
  assert.ok(foreign.plan.total <= 100 + 1e-9);
  assert.ok(domestic.plan.total <= 100 + 1e-9);
});
