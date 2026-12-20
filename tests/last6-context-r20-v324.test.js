// v324.0 — R20 SON 6 YARIŞ BAĞLAM VE AFFETME ROBOTU regresyon testi.
// Bağlam alanları (pist/mesafe/yaş/şehir) verilmezse affetme yapılmaz; uydurma yoktur.
const test = require('node:test');
const assert = require('node:assert/strict');
const last6 = require('../lib/autonomous-mesh/last6-context-bot');

test('R20 bağlamlı form ağırlıkları son yarışı öne alır (1.0 / 0.85 / 0.70 / 0.50)', () => {
  assert.deepEqual(last6.WEIGHTS, [1, 0.85, 0.7, 0.5, 0.5, 0.5]);
  const horse = { form: '9991' };
  const race = { surface: 'Kum', distance: 1400, city: 'İzmir' };
  const report = last6.report(horse, race);
  assert.ok(report.contextualForm > 0);
});

test('R20 farklı pist/mesafe/şehirdeki kötü son 3 YANILTICI_FORM ile affedilir', () => {
  const race = { surface: 'Kum', distance: 1200, city: 'İzmir' };
  const horse = {
    form: '789',
    recentRaces: [
      { finish: 9, surface: 'Çim', distance: 2000, city: 'Ankara', date: '2026-11-01' },
      { finish: 8, surface: 'Çim', distance: 2000, city: 'Ankara', date: '2026-10-01' },
      { finish: 7, surface: 'Çim', distance: 2000, city: 'Ankara', date: '2026-09-01' }
    ]
  };
  const result = last6.adjust(horse, race, {});
  assert.ok(result.labels.includes('YANILTICI_FORM'));
  assert.ok(result.delta > 0, String(result.delta));
  const report = last6.report(horse, race);
  assert.equal(report.forgiven, 3);
});

test('R20 aynı pist/mesafede kötü form affedilmez', () => {
  const race = { surface: 'Kum', distance: 1200, city: 'İzmir' };
  const horse = {
    form: '789',
    recentRaces: [
      { finish: 9, surface: 'Kum', distance: 1200, city: 'İzmir', date: '2026-11-01' },
      { finish: 8, surface: 'Kum', distance: 1200, city: 'İzmir', date: '2026-10-01' },
      { finish: 7, surface: 'Kum', distance: 1200, city: 'İzmir', date: '2026-09-01' }
    ]
  };
  const result = last6.adjust(horse, race, {});
  assert.ok(!result.labels.includes('YANILTICI_FORM'));
  assert.equal(last6.report(horse, race).forgiven, 0);
});

test('R20 bağlam verisi yoksa affetme yapmaz', () => {
  const race = { surface: 'Kum', distance: 1200 };
  const horse = { form: '789' };
  const result = last6.adjust(horse, race, {});
  assert.ok(!result.labels.includes('YANILTICI_FORM'));
});

test('R20 önceki yarışına göre 3+ kg düşen ata KİLO_AVANTAJI +2.5', () => {
  const race = { type: 'Handikap 15', surface: 'Kum', distance: 1400 };
  const horse = { form: '123', weight: 56, previousWeight: 60 };
  const result = last6.adjust(horse, race, { weightMedian: 58 });
  assert.ok(result.delta >= 2.3, String(result.delta));
  assert.ok(result.labels.includes('KİLO_AVANTAJI'));
});

test('R20 Handikap saha medyanından 3+ kg hafif ve formda at KİLO_AVANTAJI alır', () => {
  const race = { type: 'Handikap 15', surface: 'Kum', distance: 1400 };
  const horse = { form: '132', weight: 54 };
  const result = last6.adjust(horse, race, { weightMedian: 58 });
  assert.ok(result.delta >= 2.3, String(result.delta));
  assert.ok(result.labels.includes('KİLO_AVANTAJI'));
});

test('R20 formda olmayan hafif at medyan avantajı almaz', () => {
  const race = { type: 'Handikap 15', surface: 'Kum', distance: 1400 };
  const horse = { form: '789', weight: 54 };
  const result = last6.adjust(horse, race, { weightMedian: 58 });
  assert.ok(!result.labels.includes('KİLO_AVANTAJI'));
});

test('R20 deterministiktir ve girdiyi değiştirmez', () => {
  const race = { type: 'Handikap 15', surface: 'Kum', distance: 1400 };
  const horse = { form: '789', weight: 56, previousWeight: 60, recentRaces: [{ finish: 9, surface: 'Çim', distance: 2000 }] };
  const before = JSON.stringify(horse);
  const first = last6.adjust(horse, race, { weightMedian: 58 });
  const second = last6.adjust(horse, race, { weightMedian: 58 });
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(horse), before);
});
