const test = require('node:test');
const assert = require('node:assert/strict');
const opinion = require('./second-opinion.js');

const horse = (number, name, finalRank, marketFreeRank, marketRank = null) => ({
  number,
  name,
  marketRank,
  reasoning: { withoutMarketRank: marketFreeRank },
  _finalRank: finalRank
});

test('puan ölçeği Puanlı Bülten gibi 100-95-90 diye iner', () => {
  assert.equal(opinion.puanForRank(1), 100);
  assert.equal(opinion.puanForRank(2), 95);
  assert.equal(opinion.puanForRank(3), 90);
  assert.equal(opinion.puanForRank(4), 85);
  assert.equal(opinion.puanForRank(21), 0);
  assert.equal(opinion.puanForRank(0), null);
  assert.equal(opinion.puanForRank(null), null);
});

test('piyasa hariç sıra puana çevrilir ve sıralanır', () => {
  const ranked = [
    horse(1, 'A', 1, 3),
    horse(2, 'B', 2, 1),
    horse(3, 'C', 3, 2)
  ];
  const result = opinion.build(ranked);
  assert.deepEqual(result.horses.map((h) => h.number), [2, 3, 1]);
  assert.deepEqual(result.horses.map((h) => h.puan), [100, 95, 90]);
  assert.deepEqual(result.horses.map((h) => h.marketFreeRank), [1, 2, 3]);
});

test('piyasanın öne taşıdığı ve geriye attığı atlar ayrılır', () => {
  // Dizi sırası final sıralamadır; piyasa hariç sıra ayrı gelir.
  const ranked = [
    horse(1, 'PIYASA', 1, 8),
    horse(2, 'B', 2, 3),
    horse(3, 'C', 3, 4),
    horse(4, 'D', 4, 5),
    horse(5, 'E', 5, 3),
    horse(6, 'MODEL', 6, 1)
  ];
  const result = opinion.build(ranked);
  assert.deepEqual(result.liftedByMarket.map((h) => h.number), [1]);
  assert.deepEqual(result.sunkByMarket.map((h) => h.number), [6]);
  assert.equal(result.hasDivergence, true);
  assert.equal(result.horses.find((h) => h.number === 1).shift, -7);
  assert.equal(result.horses.find((h) => h.number === 6).shift, 5);
});

test('fark eşiğin altındaysa ayrışma sayılmaz', () => {
  const ranked = [horse(1, 'A', 1, 3), horse(2, 'B', 2, 1)];
  const result = opinion.build(ranked);
  assert.equal(result.hasDivergence, false);
  assert.deepEqual(result.liftedByMarket, []);
  assert.deepEqual(result.sunkByMarket, []);
});

test('piyasa hariç sırası olmayan at listeye girmez', () => {
  const ranked = [
    horse(1, 'VAR', 1, 1),
    { number: 2, name: 'YOK', reasoning: {} },
    { number: 3, name: 'REASONING YOK' }
  ];
  const result = opinion.build(ranked);
  assert.deepEqual(result.horses.map((h) => h.number), [1]);
});

test('boş veya bozuk girdi çökmez', () => {
  for (const input of [null, undefined, [], 'metin', {}]) {
    const result = opinion.build(input);
    assert.deepEqual(result.horses, []);
    assert.equal(result.hasDivergence, false);
  }
});

test('aynı piyasa hariç sırada eşitlik final sıraya göre çözülür', () => {
  const ranked = [horse(6, 'B', 1, 1), horse(5, 'A', 2, 1)];
  const result = opinion.build(ranked);
  assert.deepEqual(result.horses.map((h) => h.number), [6, 5]);
});

test('mesafe bandı hızı en iyi iki dereceyi 2:1 ağırlıkla birleştirir', () => {
  const starts = [
    { distance: 1400, surface: 'KUM', timePace: 66.0 },
    { distance: 1400, surface: 'KUM', timePace: 68.0 },
    { distance: 1200, surface: 'KUM', timePace: 64.0 }
  ];
  const result = opinion.bestBandPace(starts, 1400, 'KUM');
  assert.equal(result.band, 3);
  assert.equal(Math.round(result.pace * 100) / 100, 64.67);
});

test('bant dışındaki koşular hesaba katılmaz', () => {
  const starts = [
    { distance: 1000, surface: 'KUM', timePace: 60.0 },
    { distance: 1400, surface: 'KUM', timePace: 70.0 }
  ];
  const result = opinion.bestBandPace(starts, 1400, 'KUM');
  assert.equal(result.band, 1);
  assert.equal(result.pace, 70.0);
});

test('farklı pistteki koşular aynı pist verisi varsa kullanılmaz', () => {
  const starts = [
    { distance: 1400, surface: 'ÇİM', timePace: 60.0 },
    { distance: 1400, surface: 'KUM', timePace: 72.0 }
  ];
  const result = opinion.bestBandPace(starts, 1400, 'KUM');
  assert.equal(result.pace, 72.0);
});

test('hız sıralaması puan üretir ve veri olmayanı ayırır', () => {
  const ranked = [{ number: 1, name: 'HIZLI' }, { number: 2, name: 'YAVAS' }, { number: 3, name: 'VERISIZ' }];
  const starts = {
    HIZLI: [{ distance: 1400, surface: 'KUM', timePace: 64.0 }],
    YAVAS: [{ distance: 1400, surface: 'KUM', timePace: 72.0 }],
    VERISIZ: []
  };
  const result = opinion.speedRanking(ranked, {
    distance: 1400,
    surface: 'KUM',
    startsFor: (name) => starts[name] || []
  });
  assert.deepEqual(result.horses.map((h) => h.number), [1, 2]);
  assert.deepEqual(result.horses.map((h) => h.puan), [100, 95]);
  assert.deepEqual(result.missing.map((h) => h.number), [3]);
  assert.equal(result.covered, 2);
  assert.equal(result.total, 3);
});

test('hız sıralaması bozuk girdide çökmez', () => {
  for (const input of [null, undefined, [], {}]) {
    const result = opinion.speedRanking(input, { distance: 1400 });
    assert.deepEqual(result.horses, []);
    assert.deepEqual(result.missing, []);
  }
});

test('ikinci görüş modülü sayfaya bağlı ve önbelleğe alınmış', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
  const worker = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
  assert.ok(html.includes('/lib/second-opinion.js'), 'index.html modülü yüklemiyor');
  assert.ok(worker.includes('./lib/second-opinion.js'), 'service worker modülü önbelleğe almıyor');
  assert.ok(script.includes('secondOpinionMarkup(ranked, race)'), 'analiz ekranı ikinci görüşü basmıyor');
  assert.ok(script.includes('findHorseStarts'), 'ikinci görüş arşiv başlangıçlarını okumuyor');
});

test('ikinci görüş puanlamayı değiştirmez', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const script = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
  const start = script.indexOf('function secondOpinionMarkup');
  const end = script.indexOf('const MARKET_SNAPSHOT_KEY');
  const block = script.slice(start, end);
  assert.ok(block.length > 0, 'ikinci görüş bloğu bulunamadı');
  for (const forbidden of ['analyzeRace', 'scoreRace', 'planCoupon', 'buildCoupon']) {
    assert.ok(!block.includes(forbidden), `ikinci görüş ${forbidden} çağırmamalı`);
  }
});

test('mesafe galibi bayrağı ucuz atı işaretler', () => {
  const ranked = [
    { number: 1, name: 'PAHALI', agf: 25 },
    { number: 14, name: 'BERRUNAZ', agf: 2 },
    { number: 9, name: 'IKINCI', agf: 5 }
  ];
  const starts = {
    PAHALI: [{ distance: 1400, surface: 'Kum', place: 1 }],
    BERRUNAZ: [{ distance: 1400, surface: 'Kum', place: 1 }, { distance: 1200, surface: 'Kum', place: 2 }],
    IKINCI: [{ distance: 1400, surface: 'Kum', place: 2 }]
  };
  const list = opinion.distanceWinners(ranked, {
    distance: 1400,
    surface: 'Kum',
    startsFor: (name) => starts[name] || []
  });
  assert.deepEqual(list.map((h) => h.name), ['BERRUNAZ']);
  assert.equal(list[0].agf, 2);
  assert.equal(list[0].wins, 1);
});

test('mesafe galibi bayrağı AGF sınırını ve pist filtresini uygular', () => {
  const ranked = [{ number: 3, name: 'A', agf: 9 }, { number: 4, name: 'B', agf: 4 }];
  const starts = {
    A: [{ distance: 1400, surface: 'Kum', place: 1 }],
    B: [{ distance: 1400, surface: 'Çim', place: 1 }]
  };
  const list = opinion.distanceWinners(ranked, { distance: 1400, surface: 'Kum', startsFor: (name) => starts[name] || [] });
  assert.deepEqual(list, []);
});

test('mesafe galibi bayrağı bozuk girdide çökmez', () => {
  for (const input of [null, undefined, [], {}]) {
    assert.deepEqual(opinion.distanceWinners(input, { distance: 1400 }), []);
    assert.deepEqual(opinion.distanceWinners(input, {}), []);
  }
});

test('değer bayrağı analiz ekranına bağlı', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const script = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
  assert.ok(script.includes('valueFlagMarkup(ranked, race)'), 'değer bayrağı render edilmiyor');
  assert.ok(script.includes('distanceWinners'), 'değer bayrağı modülü çağırmıyor');
});
