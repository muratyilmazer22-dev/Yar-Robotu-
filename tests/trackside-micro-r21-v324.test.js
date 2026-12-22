// v324.0 — R21 SAHA VE MİKRO SİNYAL ROBOTU regresyon testi.
// Her sinyal yalnız gerçek alan varsa üretilir; veri yoksa sessiz kalır.
const test = require('node:test');
const assert = require('node:assert/strict');
const trackside = require('../lib/autonomous-mesh/trackside-micro-signal-bot');

// v330 — DÜZELTME: 1./2. Altılı AGF sütunları (agfValues) ve aynı satırdaki üst AGF
// (agfPrevious) HAREKET DEĞİLDİR. Yalnız aynı atın iki ayrı okuma anı hareket sayılır.
test('R21 AGF hareketi yalnız iki ayrı okuma anından gelir (havuz payı hareket sayılmaz)', () => {
  const poolColumns = trackside.adjust({ number: 1, agfValues: [10, 14] }, { distance: 1600 }, { ranked: [] });
  assert.equal(poolColumns.delta, 0, '1./2. Altılı payı farkı puan üretmemeli');
  assert.ok(!poolColumns.labels.includes('AGF_YÜKSELİŞİ'));
  const stacked = trackside.adjust({ number: 2, agf: 18, agfPrevious: 12 }, { distance: 1600 }, { ranked: [] });
  assert.equal(stacked.delta, 0, 'aynı satırdaki üst AGF hareket sayılmamalı');
  const realMove = trackside.adjust({ number: 3, agf: 18, marketMovement: { agfBefore: 12, agfAfter: 18 } }, { distance: 1600 }, { ranked: [] });
  assert.equal(realMove.delta, 1.5);
  assert.ok(realMove.labels.includes('AGF_YÜKSELİŞİ'));
});

test('R21 takı değişikliği (KG/K/DB/SK/GKR/ÖG) +1.5', () => {
  const result = trackside.adjust({ number: 1, tack: ['KG', 'DB'], previousTack: ['KG'] }, { distance: 1600 }, { ranked: [] });
  assert.equal(result.delta, 1.5);
  assert.ok(result.labels.includes('TAKI_DEĞİŞİKLİĞİ'));
  const noChange = trackside.adjust({ number: 2, tack: ['KG'], previousTack: ['KG'] }, { distance: 1600 }, { ranked: [] });
  assert.ok(!noChange.labels.includes('TAKI_DEĞİŞİKLİĞİ'));
});

test('R21 aprantiden 1. sınıf jokeye geçiş HEDEF_YARIŞ +2.0', () => {
  const result = trackside.adjust({ number: 1, jockey: 'A.YILDIZ', previousJockey: 'B.KAYA APApranti' }, { distance: 1600 }, { ranked: [] });
  assert.equal(result.delta, 2);
  assert.ok(result.labels.includes('HEDEF_YARIŞ'));
  const stillApprentice = trackside.adjust({ number: 2, jockey: 'B.KAYA AP', previousJockey: 'C.DEMİR AP' }, { distance: 1600 }, { ranked: [] });
  assert.ok(!stillApprentice.labels.includes('HEDEF_YARIŞ'));
});

test('R21 aynı antrenör/sahip grubunun en güçlü atı EKÜRİ_HEDEF_AT etiketi alır', () => {
  const strong = { number: 1, name: 'GÜÇLÜ', trainer: 'T.ÇEKİCİ', score: 70, agf: 30 };
  const weak = { number: 2, name: 'ZAYIF', trainer: 'T.ÇEKİCİ', score: 50, agf: 10 };
  const ranked = [strong, weak];
  const strongResult = trackside.adjust(strong, { distance: 1600 }, { ranked });
  const weakResult = trackside.adjust(weak, { distance: 1600 }, { ranked });
  assert.ok(strongResult.labels.includes('EKÜRİ_HEDEF_AT'));
  assert.ok(!weakResult.labels.includes('EKÜRİ_HEDEF_AT'));
  assert.equal(strongResult.delta, 0);
  assert.equal(strongResult.advisory, true);
});

test('R21 KGS bantları: 0-7 gün tek yasak, 60-150 gün + galop dinçlik, 180+ gün tek yasak', () => {
  const short = trackside.adjust({ number: 1, daysSinceLastRace: 5 }, { distance: 1600 }, { ranked: [] });
  assert.equal(short.preventSingle, true);
  assert.ok(short.labels.includes('SIK_KOŞU_YIPRANMASI'));
  const fresh = trackside.adjust({ number: 2, daysSinceLastRace: 90, workoutFit: 75 }, { distance: 1600 }, { ranked: [] });
  assert.equal(fresh.delta, 1.5);
  assert.ok(fresh.labels.includes('DİNÇ_SINIF_ATI'));
  const long = trackside.adjust({ number: 3, daysSinceLastRace: 200 }, { distance: 1600 }, { ranked: [] });
  assert.equal(long.preventSingle, true);
  assert.ok(long.labels.includes('UZUN_ARA_180'));
});

test('R21 1400 m ve altı kulvar: St 1-3 +1.5, St 12+ -1.5, DS tek yasak', () => {
  const inside = trackside.adjust({ number: 1, startStall: 2 }, { distance: 1200 }, { ranked: [] });
  assert.equal(inside.delta, 1.5);
  assert.ok(inside.labels.includes('İÇ_KULVAR_AVANTAJI'));
  const outside = trackside.adjust({ number: 2, startStall: 13 }, { distance: 1200 }, { ranked: [] });
  assert.equal(outside.delta, -1.5);
  assert.ok(outside.labels.includes('DIŞ_KULVAR_CEZASI'));
  const ds = trackside.adjust({ number: 3, tack: ['DS'] }, { distance: 1200 }, { ranked: [] });
  assert.equal(ds.preventSingle, true);
  assert.ok(ds.labels.includes('DIŞ_START_DS'));
  const long = trackside.adjust({ number: 4, startStall: 2 }, { distance: 1900 }, { ranked: [] });
  assert.equal(long.delta, 0);
});

test('R21 jokey fazla kilosu ve (Satılık) ibaresi tek yasağı', () => {
  const extra = trackside.adjust({ number: 1, weightExtra: 2 }, { distance: 1600 }, { ranked: [] });
  assert.equal(extra.preventSingle, true);
  assert.ok(extra.labels.includes('JOKEY_FAZLA_KİLOSU'));
  const sold = trackside.adjust({ number: 2, name: 'SATILIK AT (Satılık)' }, { distance: 1600 }, { ranked: [] });
  assert.equal(sold.preventSingle, true);
  assert.ok(sold.labels.includes('SATILIK_AT'));
});

test('R21 (Koşmaz) atı savunma katmanında da izole edilir', () => {
  const result = trackside.adjust({ number: 1, name: 'SİYAH SANCAK (Koşmaz)' }, { distance: 1600 }, { ranked: [] });
  assert.equal(result.preventSingle, true);
  assert.equal(result.scratched, true);
});

test('R21 deterministiktir ve girdiyi değiştirmez', () => {
  const horse = { number: 1, agfValues: [10, 14], tack: ['KG', 'DB'], previousTack: ['KG'], daysSinceLastRace: 5, startStall: 2 };
  const race = { distance: 1200 };
  const before = JSON.stringify(horse);
  const first = trackside.adjust(horse, race, { ranked: [horse] });
  const second = trackside.adjust(horse, race, { ranked: [horse] });
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(horse), before);
});
