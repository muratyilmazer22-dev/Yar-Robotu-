// ============================================================================
// v300 REGRESYON KİLİDİ — `npm test` bu dosyayı da çalıştırır; kırılırsa build durur.
//
// Kapsam (denetim raporundaki 6 hatanın kalıcı bekçisi):
//   1) Birim fiyat + hipodromsuz (başlıksız) yabancı kart algılama
//   2) Yabancı parser: "3 AMAIA MASK (ARG)(1)" satırı 2 haneli Son 6 ("18") ve KGS ("28") ile
//   3) San Isidro 1. Koşu: düşük AGF'li (%7) az koşulu at #3 AMAIA MASK 64 ve 96 TL kuponlarda
//   4) 5 at tavanı (6./7. at ulaşılabilir) + tek start sayacı ("000000" → 0 start) + KURAL A
//
// Kural kitabı: config/rules.json. Testler kitabı OKUR, kendi sabitini yazmaz.
// ============================================================================
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const maiden = require('../lib/maiden-protection.js');
const edge = require('../lib/race-edge-protection.js');
const ekuri = require('../lib/ekuri.js');
const couponProtection = require('../lib/coupon-protection.js');
const v290 = require('../lib/v290-locks.js');
const allocation = require('../lib/column-allocation.js');
const startExperience = require('../lib/start-experience.js');
const startClass = require('../lib/intelligence/start-class.js');
const unitPrice = require('../lib/unit-price.js');
const rules = require('../config/rules.json');

const SAN_ISIDRO_HEADER = [
  'N', 'At İsmi', 'Yaş', 'Orijin', 'Sıklet', 'Jokey', 'Sahip', 'Antrenör',
  'St', 'HP', 'Son 6 Y.', 'KGS', 's20', 'En İyi D.', 'Gny', 'AGF'
].join('\t');

// 16.12.2026 San Isidro 1. Koşu · gerçek satırlar (kullanıcı bülteni).
const SAN_ISIDRO_ROWS = [
  ['1', 'AL ATARDECER (ARG)(6)', '4y a k', 'COSMIC TRIGGER (ARG) - DAMA ROMANA (ARG) (ROMAN RULER)', '57', 'IVAN MONASTEROLO', 'WANDA Y RODRIGO', 'EMANUEL CAYETANO BUSTOS', '1', '0', '502622', '17', '', '', '3,20', '%22(3)'],
  ['2', 'DOS RISAS (ARG)(3)', '4y y k', 'HAT NINJA (ARG) - FARALLONA (ARG) (EXCHANGE RATE)', '57', 'PABLO DAMIAN CARRIZO', 'LA REINA', 'ELIAS IVAN TRABA', '2', '0', '21832', '21', '', '', '3,30', '%23(2)'],
  ['3', 'AMAIA MASK (ARG)(1)', '4y y k', 'MASK - VIEJA MARIA (ARG) (SEMILLERO (ARG))', '57', 'BRIAN RODRIGO ENRIQUE', 'JAVI', 'JUAN MANUEL MONCADA', '3', '0', '18', '28', '', '', '12,00', '%7(6)'],
  ['4', 'MASK SECRET (ARG)(4)', '4y y k', 'MASK - TAW SECRETA (ARG) (TAWQEET)', '57', 'LEO NICOLAS ACUNA', 'LA SOBERBIA', 'PABLO MIGUEL GARCILAZO', '4', '0', '281626', '28', '', '', '14,30', '%8(5)'],
  ['5', 'ALMYRUS (ARG)(5)', '4y y k', 'LIZARD ISLAND - ANACONETTA (ARG) (VIOLENCE)', '57', 'SANTINO GIL', 'DON GLAMOUR', 'MARCELO SEBASTIAN SUELDO', '5', '0', '845526', '27', '', '', '5,35', '%11(4)'],
  ['6', 'QUE LINDA NINA (ARG)(6)', '4y d k', 'GLORY SEATTLE (ARG) - QUE LINDA EMPER (ARG) (EMPEROR JONES (USA))', '57', 'RODRIGUEZ MAXIM ASERITO', 'LAS MORENAS', 'MARIA ANTONELLA CABALLERO', '6', '0', '636391', '126', '', '', '6,90', '%5(7)'],
  ['7', 'RUBIA COMPADRONA (ARG)(2)', '4y a k', 'WINNING PRIZE (ARG) - INMENSELY (ARG) (SUNRAY SPIRIT)', '57', 'FRANCISCO LEANDRO FERNANDES GONCALVES', 'ALBAFED', 'FACUNDO MANUEL PANIZZA', '7', '0', '145253', '21', '', '', '2,95', '%24(1)']
];

const SAN_ISIDRO_RACE_LINE = '1. Koşu 22.45 Şartlı/Dişi , 4 ve Yukarı İngilizler, kg, 1200 Kum';

function sanIsidroText({ header = false } = {}) {
  const lines = [SAN_ISIDRO_RACE_LINE];
  if (header) lines.push(SAN_ISIDRO_HEADER);
  SAN_ISIDRO_ROWS.forEach((row) => lines.push(row.join('\t')));
  return lines.join('\n');
}

// Üretim yolu: skor → maiden → kenar → v290 → eküri → ayak → seçim → plan.
function protectedPlan(text, { budget, unit, legs = 6, foreignContext = true } = {}) {
  const detailed = parser.parseRacesDetailed(text);
  assert.equal(detailed.warnings.length, 0, `parser uyarısı: ${detailed.warnings.join(' | ')}`);
  const base = detailed.races[0];
  const built = [];
  for (let index = 0; index < legs; index += 1) {
    // Tek koşuluk kart 6 ayaklı havuza açılır (deterministik simülasyon: aynı koşu 6 kez).
    const race = { ...base, no: index + 1 };
    const scored = scoring.analyzeBulletinRace(race, [], { modelWeights: scoring.BASE_WEIGHTS });
    const guarded = v290.protectRanking(
      race,
      edge.protectRanking(race, maiden.protectRanking(race, scored, { weights: scoring.BASE_WEIGHTS }), { weights: scoring.BASE_WEIGHTS }),
      { weights: scoring.BASE_WEIGHTS }
    );
    let leg = couponProtection.buildLeg(race, ekuri.selectionUnits(guarded), { foreignContext, marketFirst: true });
    leg = maiden.protectLeg(race, leg);
    leg = edge.protectLeg(race, leg, { foreignContext, marketFirst: true });
    built.push(leg);
  }
  let picks = couponProtection.legsToPicks(built);
  picks = maiden.applyToPicks(built, picks);
  picks = edge.applyToPicks(built, picks);
  return { detailed, picks, planned: couponProtection.planCoupon(picks, budget, unit) };
}

function firstLegNumbers(picks) {
  const pick = picks[0];
  return pick.ranked.slice(0, pick.count).map((unit) => unit.number);
}

test('TEST 1 · birim fiyat: yerli kart 1.25 TL, başlıksız (ARG) yabancı kart 1.00 TL', () => {
  const domestic = unitPrice.resolveUnitPrice({ venueText: 'Bursa · Türkiye' });
  assert.equal(domestic.price, rules.unitPrices.domestic);
  assert.equal(domestic.foreign, false);

  // Hipodrom başlığı YOK; yalnız satırlardaki (ARG) ülke kodları var.
  const foreign = unitPrice.resolveUnitPrice({ rawText: sanIsidroText() });
  assert.equal(foreign.price, rules.unitPrices.foreign);
  assert.equal(foreign.foreign, true);
  assert.match(foreign.label, /Yabancı/);

  // Yerli kartta orijin ülkesi (USA) tek başına kartı yabancı yapmaz.
  const domesticWithForeignOrigin = unitPrice.resolveUnitPrice({
    rawText: '11/12/2026 Cuma Bursa 1. Koşu 14.00 1900 Kum Handikap 15\n1\tERSELEFE (7) KG\t4y k a\tKARAÜZÜM (USA) - MENDERES / ONURKAAN\t59,5\tE.AKPINAR\t1\t53\t605551\t3,70\t%6(2)'
  });
  assert.equal(domesticWithForeignOrigin.price, rules.unitPrices.domestic);

  // Döviz işareti de yabancı sinyali.
  assert.equal(unitPrice.resolveUnitPrice({ rawText: 'Gulfstream Park 1. Koşu 20.00 1200 Kum $ 20.000' }).price, rules.unitPrices.foreign);
});

test('TEST 1b · başlıksız kartta TEK (USA) işareti kartı yabancı yapmaz (1.25 TL)', () => {
  // Tek orijin ülkesi yeterli değil: döviz, ≥2 ülke kodu veya bir pist adı satırı gerekir.
  const singleToken = unitPrice.resolveUnitPrice({ rawText: '1 | HORSE ONE (USA) | 3y | 56 | J OCKEY | 55' });
  assert.equal(singleToken.price, rules.unitPrices.domestic, 'tek (USA) yerli fiyatta kalmalı');
  assert.equal(singleToken.foreign, false);
  assert.match(singleToken.label, /Yerli/);
  // İki ülke kodu artık yabancı sayılır (aynı kural, tek kaynak).
  const twoTokens = unitPrice.resolveUnitPrice({ rawText: '1 | A (ARG) | 3y | 56\n2 | B (ARG) | 3y | 54' });
  assert.equal(twoTokens.price, rules.unitPrices.foreign);
  // Pist adı satırı (tablo satırı değil) de yabancı sayılır.
  const venueHeader = unitPrice.resolveUnitPrice({ rawText: 'Gulfstream Park 16.12.2026\n1. Koşu 20.00\n1 | A | 3y | 56' });
  assert.equal(venueHeader.price, rules.unitPrices.foreign);
});

test('TEST 1c · yabancı bülten YERLİ MENÜ ile gelirse de 1.00 TL (menü satırı fiyat kararına girmez)', () => {
  // Gerçek TJK kopyası: ilk satır tüm günün pistlerini basan menüdür ("Bursa (6. Y.G.) … Zia Park ABD (YD 8)").
  // Menüdeki yerli pist adı KARTIN pisti değildir; önce bu satır yüzünden kart 1,25 TL'de kalıyordu.
  const menuLine = 'Bursa (6. Y.G.) Şanlıurfa (7. Y.G.) Zia Park ABD (YD 8) Gulfstream Park ABD (YD 9)';
  const meeting = 'Zia Park ABD 14.12.2026 Pazar';
  const body = [
    '1. Koşu 19.00 Maiden, 3yo, 1200 Dirt',
    'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | KGS | Gny | AGF | St',
    '1 | HONOR THE GIANTS (USA) | 4y | 55 | | | | 294 | | | 4',
    '2 | KISS FOR LULU (USA) | 3y | 54 | | 65 | 234 | | 29,55 | %4(4) | 5'
  ].join('\n');

  // (a) menü + toplantı satırı (en yaygın kopya)
  assert.equal(unitPrice.resolveUnitPrice({ rawText: `${menuLine}\n${meeting}\n${body}` }).price, rules.unitPrices.foreign);
  // (b) menü var, toplantı satırı YOK (kullanıcı yalnız kartı kopyaladı)
  assert.equal(unitPrice.resolveUnitPrice({ rawText: `${menuLine}\n${body}` }).price, rules.unitPrices.foreign);
  // (c) menü var, ikramiye satırı dövizle
  assert.equal(unitPrice.resolveUnitPrice({ rawText: `${menuLine}\n${meeting}\nİkramiye: 19.845 $\n${body}` }).price, rules.unitPrices.foreign);
  // (d) ülke eki olmayan ama tanınan yabancı pist adı (menü dışı satır)
  assert.equal(unitPrice.resolveUnitPrice({ rawText: `${menuLine}\nGulfstream Park 16.12.2026\n${body}` }).price, rules.unitPrices.foreign);
  // (e) ülke kodu parantezle: "Randwick (AUS)"
  assert.equal(unitPrice.resolveUnitPrice({ rawText: `${menuLine}\nRandwick (AUS) 14.12.2026\n${body}` }).price, rules.unitPrices.foreign);
  // (f) aynı menü + YERLİ kart → 1,25 TL (menü dışı satırda Bursa var)
  assert.equal(unitPrice.resolveUnitPrice({ rawText: `${menuLine}\nBursa 14.12.2026 Pazar\n${body}` }).price, rules.unitPrices.domestic);
});

test('TEST 1d · yerli kartta KARIŞIK ithal orijinler ((USA)+(IRE)) kartı yabancı YAPMAZ (1.25 TL)', () => {
  // Ölçülen gerçek hata: başlıksız yerli kartta iki farklı orijin ülkesi (ithal aygırlar) vardı ve
  // kart 1,00 TL'ye düşüyordu (64 kolon 64 TL yerine 80 TL olması gerekiyordu).
  const mixed = [
    '1. Koşu 14.00 Handikap 15, 1900 Kum',
    'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | Gny | AGF | St',
    '1 | ERSELEFE | 4y k a | 59,5 | E.AKPINAR | 53 | 605551 | 3,70 | %6(2) | 1',
    '2 | KARAÜZÜM (USA) - MENDERES / ONURKAAN | 5y d k | 57 | M.KAYA | 41 | 3214 | 8,10 | %4(7) | 2',
    '3 | GÖKSU (IRE) - DAMLATAŞ / ŞAHBAZ | 4y k e | 55 | A.ÇELİK | 38 | 5321 | 12,40 | %3(9) | 3'
  ].join('\n');
  const result = unitPrice.resolveUnitPrice({ rawText: mixed });
  assert.equal(result.price, rules.unitPrices.domestic, 'karışık orijin ülkesi yerli fiyatta kalmalı');
  assert.equal(result.foreign, false);
  // TL ikramiyesi olan kart da kesin yerli (döviz yok).
  assert.equal(
    unitPrice.resolveUnitPrice({ rawText: `${mixed}\nİkramiye: 1.)545.000 t2.)218.000 t` }).price,
    rules.unitPrices.domestic
  );
  // Buna karşılık TEK ülkeden gelen atlar (tümü "(ARG)") yabancı kalır (başlıksız yabancı kart).
  assert.equal(unitPrice.resolveUnitPrice({ rawText: sanIsidroText() }).price, rules.unitPrices.foreign);
});

test('TEST 1e · yerli → yabancı → yerli geçişinde birim fiyat her seferinde otomatik değişir', () => {
  const istanbul = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'istanbul-2026-11-15-r1-r6.txt'), 'utf8');
  const zia = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'zia-park-2026-12-14-excerpt.txt'), 'utf8');
  const sequence = [
    { text: istanbul, price: rules.unitPrices.domestic },
    { text: zia, price: rules.unitPrices.foreign },
    { text: istanbul, price: rules.unitPrices.domestic },
    { text: zia, price: rules.unitPrices.foreign }
  ];
  for (const step of sequence) {
    const metadata = parser.parseBulletinMetadata(step.text) || {};
    const venues = parser.parseBulletinVenues(step.text) || [];
    const venueText = [metadata.city, metadata.country].filter(Boolean).join(' · ');
    const foreign = (metadata.countryCode && String(metadata.countryCode).toUpperCase() !== 'TR')
      || unitPrice.looksForeignBulletin(step.text);
    const resolved = unitPrice.resolveUnitPrice({ venueText, rawText: step.text, foreign });
    assert.equal(resolved.price, step.price, `${venueText || 'başlıksız'} kartı ${step.price} TL olmalı`);
  }
});

test('TEST 2 · yabancı parser: "3 AMAIA MASK (ARG)(1)" → form "18", 2 start (başlıklı ve başlıksız)', () => {
  for (const header of [true, false]) {
    const detailed = parser.parseRacesDetailed(sanIsidroText({ header }));
    assert.equal(detailed.races.length, 1, `başlık ${header}: koşu okunmadı`);
    const horses = detailed.races[0].horses;
    assert.equal(horses.length, 7, `başlık ${header}: at sayısı`);
    const amaia = horses.find((horse) => scoring.horseNumber(horse) === 3);
    assert.ok(amaia, `başlık ${header}: #3 bulunamadı`);
    assert.equal(amaia.name, 'AMAIA MASK (ARG)');
    assert.equal(amaia.parentheticalHorseNumber, 1, 'parantez kapı numarası olarak kalmalı');
    assert.equal(amaia.form, '18', '2 haneli Son 6 düşmemeli');
    assert.equal(amaia.daysSinceLastRace, 28, 'KGS (Son 6 ardından) düşmemeli');
    assert.equal(startExperience.careerStarts(amaia.form).starts, 2);
    assert.equal(detailed.warnings.length, 0, `başlık ${header}: uyarı olmamalı`);
  }
});

test('TEST 3 · San Isidro 1. Koşu: AGF %7 az koşulu #3 AMAIA MASK 64 ve 96 TL kuponlarda', () => {
  for (const budget of [64, 96]) {
    const { picks, planned } = protectedPlan(sanIsidroText(), { budget, unit: rules.unitPrices.foreign });
    assert.equal(planned.ok, true, `${budget} TL: ${planned.error}`);
    const numbers = firstLegNumbers(picks);
    assert.ok(numbers.includes(3), `${budget} TL: 1. ayak ${numbers.join(',')} — AMAIA MASK yok`);
    // Bütçe ve kolon matematiği bozulmaz.
    assert.equal(Math.round(planned.plan.columns * rules.unitPrices.foreign * 100) / 100, planned.plan.total);
    assert.ok(planned.plan.total <= budget + 1e-9, `${budget} TL: bütçe aşıldı (${planned.plan.total})`);
  }
  // Koruma işareti kaynağı: az koşulu kazanan/plase (form "18" = 2 start, 1.lik).
  const { detailed } = protectedPlan(sanIsidroText(), { budget: 96, unit: rules.unitPrices.foreign });
  const scored = scoring.analyzeBulletinRace(detailed.races[0], []);
  const protectedHorse = maiden.protectRanking(detailed.races[0], scored, { weights: scoring.BASE_WEIGHTS })
    .find((horse) => horse.number === 3);
  assert.equal(protectedHorse.mustInclude, true);
  assert.ok(protectedHorse.protection.applied.includes('shortForm'));
  assert.equal(protectedHorse.protection.shortForm.starts, 2);
  assert.equal(protectedHorse.protection.shortForm.bonus, rules.shortFormProtection.freshWinnerBonus);
});

test('TEST 4 · 5 at tavanı, tek start sayacı ve KURAL A (bütçe artınca favoriler korunur)', () => {
  // (a) 7 atlı tek ayak yüksek bütçede 6. ve 7. ata ulaşır (eski tek geçiş 5'te takılıyordu).
  const oneLeg = [{ no: 1, ranked: [24, 23, 22, 11, 8, 5, 7].map((agf, index) => ({ number: index + 1, name: `H${index + 1}`, agf, score: 100 - index })) }];
  assert.deepEqual(allocation.allocate(oneLeg, 5, [2]).counts, [5]);
  assert.deepEqual(allocation.allocate(oneLeg, 6, [2]).counts, [6]);
  assert.deepEqual(allocation.allocate(oneLeg, 7, [2]).counts, [7]);

  // (b) PUAN yolunda "000000" start sayılmaz (kör kapı onayına dek); bütün katmanlar aynı sayacı kullanır.
  assert.equal(startExperience.careerStarts('000000').starts, 0);
  assert.equal(startExperience.careerStarts('000000').known, true);
  assert.equal(startClass.careerStarts('000000', { hasFormColumn: true }).starts, 0);
  assert.equal(maiden.hasNoStarts({ form: '000000' }), true);
  assert.equal(maiden.hasNoStarts({ form: '005' }), false);

  // (c) KURAL A: bütçe artınca hiçbir ayaktan at düşmez, favori (model #1) hep ilk seçimdir.
  const text = sanIsidroText();
  let previous = null;
  for (const budget of [64, 80, 96, 120, 160, 240, 320, 480]) {
    const { picks, planned } = protectedPlan(text, { budget, unit: rules.unitPrices.foreign });
    assert.equal(planned.ok, true, `${budget} TL: ${planned.error}`);
    assert.ok(planned.plan.total <= budget + 1e-9, `${budget} TL: bütçe aşıldı`);
    if (previous) {
      planned.plan.counts.forEach((count, index) => {
        assert.ok(count >= previous[index], `${budget} TL: ${index + 1}. ayak ${previous[index]} → ${count} düştü`);
      });
    }
    previous = planned.plan.counts;
    assert.equal(picks[0].ranked[0].number, 7, `${budget} TL: model #1 (RUBIA COMPADRONA) korunmalı`);
  }
});
