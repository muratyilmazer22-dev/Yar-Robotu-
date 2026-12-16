const test = require('node:test');
const assert = require('node:assert/strict');
const allocation = require('./column-allocation');

// Deterministik test kartı: 6 ayak, her ayakta azalan AGF. Banko (1 at) + geniş (3 at) karışımı,
// v282 öncesi 120 TL'de 72 kolonda (90 TL) takılan senaryoyu birebir üretir.
const AGF = [
  [40, 30, 20, 10, 5, 3, 2, 1],
  [40, 30, 20, 10, 5, 3, 2, 1],
  [25, 20, 18, 15, 10, 8, 4, 3],
  [25, 20, 18, 15, 10, 8, 4, 3],
  [45, 30, 15, 6, 4, 2, 1, 1],
  [45, 30, 15, 6, 4, 2, 1, 1]
];

function card() {
  return AGF.map((values, leg) => ({
    no: leg + 1,
    ranked: values.map((agf, index) => ({
      number: index + 1,
      name: `L${leg + 1}H${index + 1}`,
      agf,
      score: 100 - index
    }))
  }));
}

const FLOORS = [1, 2, 3, 3, 2, 2];

test('120 TL / 1.25 TL bütçede kupon 72 kolonda takılmaz, 96 kolonu doldurur', () => {
  const maxColumns = Math.floor(120 / 1.25); // 96
  assert.equal(maxColumns, 96);
  const plan = allocation.allocate(card(), maxColumns, FLOORS);
  assert.ok(plan, 'plan üretilmeli');
  assert.equal(plan.columns, 96, `bütçe sınırına kadar dolmalı, ${plan.columns} kolonda kalmamalı`);
  assert.deepEqual(plan.counts, [1, 2, 4, 3, 2, 2]);
  // 96 kolon × 1.25 TL = 120.00 TL: bütçenin tamamı kullanılır, taşma yok.
  assert.equal(plan.columns * 1.25, 120);
  assert.ok(plan.columns <= maxColumns);
});

test('bütçe asla aşılmaz (her adım kolon çarpımı sınırın altında kalır)', () => {
  const legs = card();
  for (let budget = 80; budget <= 1200; budget += 5) {
    const maxColumns = Math.floor(budget / 1.25 + 1e-9);
    const plan = allocation.allocate(legs, maxColumns, FLOORS);
    if (!plan) continue;
    const product = plan.counts.reduce((value, count) => value * count, 1);
    assert.equal(plan.columns, product, `${budget} TL kolon çarpımı tutarsız`);
    assert.ok(plan.columns <= maxColumns, `${budget} TL bütçe aşıldı: ${plan.columns} > ${maxColumns}`);
    plan.counts.forEach((count, index) => {
      assert.ok(count >= FLOORS[index], `${budget} TL ${index + 1}. ayak tabanın altında`);
      assert.ok(count <= legs[index].ranked.length, `${budget} TL ${index + 1}. ayak sahadan fazla at`);
    });
  }
});

test('monotonluk: bütçe artınca hiçbir ayaktan at düşmez (KURAL A)', () => {
  const legs = card();
  let previous = null;
  let violations = 0;
  for (let maxColumns = 72; maxColumns <= 500; maxColumns += 1) {
    const plan = allocation.allocate(legs, maxColumns, FLOORS);
    if (!plan) continue;
    if (previous) {
      plan.counts.forEach((count, index) => {
        if (count < previous[index]) violations += 1;
      });
    }
    previous = plan.counts;
  }
  assert.equal(violations, 0, 'bütçe artışında sayaç düşmemeli');
});

test('birim fiyat farklı olsa da (yabancı 1.00 TL) kolon dağıtımı bütçeye göre doğru', () => {
  const legs = card();
  // 96 TL / 1.00 TL = 96 kolon: aynı sınıra ulaşmalı.
  const plan = allocation.allocate(legs, Math.floor(96 / 1.0), FLOORS);
  assert.ok(plan);
  assert.equal(plan.columns, 96);
});

test('deterministik: aynı girdi her çağrıda aynı dağıtımı verir', () => {
  const legs = card();
  const first = allocation.allocate(legs, 96, FLOORS);
  const second = allocation.allocate(card(), 96, FLOORS);
  assert.deepEqual(first.counts, second.counts);
  assert.equal(first.columns, second.columns);
});

test('adım listesi bütçeden bağımsızdır (aynı ayak/from sırası)', () => {
  const legs = card();
  const list = allocation.stepList(legs);
  // İlk adım her zaman bir ayağın 1. atını eklemek DEĞİL; ucuz (yüksek `from`) adımlar öne gelir.
  assert.ok(list.length > 0);
  const priorityOrder = list.every((step, index) => index === 0 || list[index - 1].priority >= step.priority);
  assert.ok(priorityOrder, 'adım listesi öncelik sırasına göre dizilmeli');
  // Liste bütçeye bağlı değildir: bütçe argümanı yoktur, her çağrıda aynıdır.
  assert.deepEqual(list, allocation.stepList(legs));
});
