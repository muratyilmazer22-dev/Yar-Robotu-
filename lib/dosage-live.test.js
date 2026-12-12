const test = require('node:test');
const assert = require('node:assert/strict');
const {
  hesaplaDozajVeCD,
  hesaplaAkrabalikKatsayisi,
  normalizeNullableMetric,
  normalizeEkstraAlanlar,
  birlestirCanliAnalizVerisi,
  genellestirAnalizVerisi
} = require('./dosage-live');

test('computes DI, CD and total from B/I/C/S/P points', () => {
  assert.deepEqual(hesaplaDozajVeCD({ B: 16, I: 8, C: 4, S: 2, P: 0 }), { di: 6.5, cd: 1.27, toplam: 30 });
  assert.deepEqual(hesaplaDozajVeCD({}), { di: 0, cd: 0, toplam: 0 });
  assert.equal(hesaplaDozajVeCD({ B: 2, I: 0, C: 0, S: 0, P: 0 }).di, Infinity);
});

test('computes Wright inbreeding coefficient and rounds to four decimals', () => {
  assert.equal(hesaplaAkrabalikKatsayisi([{ n1: 1, n2: 1 }]), 0.125);
  assert.equal(hesaplaAkrabalikKatsayisi([{ n1: 1, n2: 1, fa: 0.25 }]), 0.1563);
  assert.equal(hesaplaAkrabalikKatsayisi([]), 0);
});

test('keeps null and empty values null instead of turning them into zero', () => {
  assert.equal(normalizeNullableMetric(null), null);
  assert.equal(normalizeNullableMetric(undefined), null);
  assert.equal(normalizeNullableMetric(''), null);
  assert.equal(normalizeNullableMetric('0'), 0);
  assert.equal(normalizeNullableMetric('42.5'), 42.5);
  assert.equal(normalizeNullableMetric('abc'), null);
});

test('normalizes extra fields without losing unknown keys', () => {
  assert.deepEqual(normalizeEkstraAlanlar({ sayi: '42.5', bos: '', yok: null, metin: 'abc' }), { sayi: 42.5, bos: null, yok: null, metin: 'abc' });
  assert.deepEqual(normalizeEkstraAlanlar(null), {});
});

test('merges live pedigree, workout and metrics with the requested weights', () => {
  const result = birlestirCanliAnalizVerisi({
    puanlar: { B: 16, I: 8, C: 4, S: 2, P: 0 },
    pedigreeDosage: { pedigreeScore: 80, idealDistance: 1600 },
    workout: { workoutFit: 85, speed: 78, workoutTime: '1.02.15' },
    metrikler: { hp: null, dereceUyumu: 75, pistUyumu: 60, mesafeUyumu: 70, ekMetrik: '12' },
    ekstra: { yeniGelecekSaha: '42.5', eksikYeniSaha: '' }
  });
  assert.equal(result.dozaj.di, 6.5);
  assert.equal(result.dozaj.cd, 1.27);
  assert.equal(result.dosageDistanceFit, 81.35);
  assert.equal(result.workoutFit, 85);
  assert.equal(result.workoutSpeed, 78);
  assert.equal(result.detay.idealDistance, 1600);
  assert.equal(result.detay.metrikler.hp, null);
  assert.equal(result.detay.metrikler.dereceUyumu, 75);
  assert.equal(result.detay.ekAlanlar.yeniGelecekSaha, 42.5);
  assert.equal(result.detay.ekAlanlar.eksikYeniSaha, null);
  assert.equal(result.detay.ekAlanlar.ekMetrik, 12);
  assert.equal(result.detay.ekAlanlar.workoutTime, '1.02.15');
});

test('generalizes a raw horse object and preserves unknown fields', () => {
  const result = genellestirAnalizVerisi({
    B: 16, I: 8, C: 4, S: 2, P: 0,
    pedigreeScore: 80,
    idealDistance: 1600,
    workoutFit: 85,
    workoutSpeed: 78,
    hp: null,
    yeniGelecekSaha: '42.5',
    eksikYeniSaha: ''
  });
  assert.equal(result.dosageDistanceFit, 81.35);
  assert.equal(result.detay.metrikler.hp, null);
  assert.equal(result.detay.ekAlanlar.yeniGelecekSaha, 42.5);
  assert.equal(result.detay.ekAlanlar.eksikYeniSaha, null);
});

test('falls back to available components instead of turning missing ones into zero', () => {
  const result = birlestirCanliAnalizVerisi({
    pedigreeDosage: { pedigreeScore: null, idealDistance: null },
    workout: { workoutFit: 90, speed: null }
  });
  assert.equal(result.dosageDistanceFit, 90);
  assert.equal(result.detay.idealDistance, null);
});
