// v324.0 — R19 SINIF VE GRUP GEÇİŞ ROBOTU regresyon testi.
// 20.12.2026 İzmir 7. Koşu (CALL ME FREE · H16 -> H15 iniş + mesafe/kilo avantajı) ve
// 6. Koşu (KLEIN vs sınıf atlayan KARA BERELİ) senaryoları SİMÜLASYONDUR: at adları ve
// sınıf geçişi kullanıcı bildiriminden, diğer alanlar kuralı sınamak için temsilîdir.
// Uydurma sonuç yoktur; yalnız deterministik modül çıktısı doğrulanır.
const test = require('node:test');
const assert = require('node:assert/strict');
const classDelta = require('../lib/autonomous-mesh/class-delta-bot');
const common = require('../lib/autonomous-mesh/common');

test('R19 CALL ME FREE: H16 -> H15 inişi SERT_GRUPTAN_GELİYOR +4.0 üretir', () => {
  const race = { no: 7, type: 'Handikap 15', raceType: 'Handikap 15', distance: 1900, surface: 'Kum', city: 'İzmir' };
  const callMeFree = {
    number: 1, name: 'CALL ME FREE', handicapPoints: 72, form: '765',
    previousRaceType: 'Handikap 16', previousFieldHp: 87,
    previousWeight: 59.5, weight: 55.5
  };
  const ranked = [
    callMeFree,
    { number: 2, name: 'RAKİP A', handicapPoints: 70, score: 62 },
    { number: 3, name: 'RAKİP B', handicapPoints: 68, score: 60 },
    { number: 4, name: 'RAKİP C', handicapPoints: 66, score: 58 }
  ];
  const result = classDelta.adjust(callMeFree, race, { ranked });
  assert.equal(result.delta, 4);
  assert.ok(result.labels.includes('SERT_GRUPTAN_GELİYOR'));
  assert.equal(result.preventSingle, undefined);
});

test('R19 kilo cezası yoksa Şartlı 4 hedefinde 1. DERECE BANKO ADAYI işaretlenir', () => {
  const race = { no: 2, type: 'Şartlı 4', raceType: 'Şartlı 4', distance: 1600, surface: 'Kum' };
  const horse = { number: 5, name: 'BANKO ADAYI', handicapPoints: 74, previousRaceType: 'Handikap 16', previousFieldHp: 92, weight: 56 };
  const ranked = [horse, { number: 1, handicapPoints: 58 }, { number: 2, handicapPoints: 56 }];
  const result = classDelta.adjust(horse, race, { ranked });
  assert.equal(result.delta, 4);
  assert.equal(result.bankoCandidate, true);
  assert.ok(result.labels.includes('1. DERECE BANKO ADAYI'));
});

test('R19 kilo cezası varsa banko adayı işaretlenmez', () => {
  const race = { no: 2, type: 'Şartlı 4', raceType: 'Şartlı 4', distance: 1600, surface: 'Kum' };
  const horse = { number: 5, name: 'CEZALI', handicapPoints: 74, previousRaceType: 'Handikap 16', previousFieldHp: 92, weightExtra: 2 };
  const ranked = [horse, { number: 1, handicapPoints: 58 }, { number: 2, handicapPoints: 56 }];
  const result = classDelta.adjust(horse, race, { ranked });
  assert.equal(result.delta, 4);
  assert.equal(result.bankoCandidate, undefined);
  assert.ok(!result.labels.includes('1. DERECE BANKO ADAYI'));
});

test('R19 KARA BERELİ: alt grupta 2 galibiyet + KV-7 çıkışı SINIF_ATLAMA_TUZAĞI -3.5 ve tek yasağı', () => {
  const race = { no: 6, type: 'KV-7', raceType: 'KV-7', distance: 1400, surface: 'Kum', city: 'İzmir' };
  const kara = {
    number: 8, name: 'KARA BERELİ', handicapPoints: 62, form: '11',
    previousRaceType: 'Maiden',
    recentRaces: [
      { finish: 1, raceType: 'Maiden', date: '2026-11-01' },
      { finish: 1, raceType: 'Satış 2', date: '2026-10-01' }
    ]
  };
  const ranked = [
    { number: 1, name: 'KLEIN', handicapPoints: 86, score: 70 },
    { number: 2, name: 'RAKİP A', handicapPoints: 84, score: 66 },
    { number: 3, name: 'RAKİP B', handicapPoints: 82, score: 64 },
    kara
  ];
  const result = classDelta.adjust(kara, race, { ranked });
  assert.equal(result.delta, -3.5);
  assert.equal(result.preventSingle, true);
  assert.ok(result.labels.includes('SINIF_ATLAMA_TUZAĞI'));
});

test('R19 KLEIN sınıf atlamıyorsa ceza almaz', () => {
  const race = { no: 6, type: 'KV-7', raceType: 'KV-7', distance: 1400, surface: 'Kum' };
  const klein = { number: 1, name: 'KLEIN', handicapPoints: 86, form: '123', previousRaceType: 'KV-7' };
  const ranked = [klein, { number: 2, handicapPoints: 84 }, { number: 3, handicapPoints: 82 }];
  const result = classDelta.adjust(klein, race, { ranked });
  assert.equal(result.delta, 0);
  assert.deepEqual(result.labels, []);
});

test('R19 veri yoksa uydurmaz: önceki sınıf/HP alanı yoksa sinyal yok', () => {
  const race = { no: 1, type: 'Handikap 15', raceType: 'Handikap 15', distance: 1400, surface: 'Kum' };
  const horse = { number: 1, name: 'VERİSİZ', handicapPoints: 70, form: '765' };
  const result = classDelta.adjust(horse, race, { ranked: [horse, { number: 2, handicapPoints: 65 }] });
  assert.equal(result.delta, 0);
  assert.deepEqual(result.labels, []);
  assert.equal(classDelta.previousClassOf(horse), null);
});

test('R19 deterministiktir ve girdiyi değiştirmez', () => {
  const race = { no: 7, type: 'Handikap 15', raceType: 'Handikap 15', distance: 1900, surface: 'Kum' };
  const horse = { number: 1, name: 'CALL ME FREE', handicapPoints: 72, previousRaceType: 'Handikap 16', previousFieldHp: 87, weight: 55.5 };
  const ranked = [horse, { number: 2, handicapPoints: 70 }];
  const before = JSON.stringify(ranked);
  const first = classDelta.adjust(horse, race, { ranked });
  const second = classDelta.adjust(horse, race, { ranked });
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(ranked), before);
  assert.equal(common.fold('SINIF'), 'sinif');
});
