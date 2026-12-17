// 2) Pist varyantı hız normalizasyonu testleri.
// Amaç: aynı mesafede AĞIR pistte koşan at, NORMAL pistte koşan atla karşılaştırılabilir tek
// evrensel figüre gelsin; zaman verisi yoksa hasData=false kalsın.

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTestIndex } from './testHelpers.ts';
import { computeSpeedFigures, horseKey } from './workoutSpeedRobot.ts';
import { configFor } from './config.ts';

const config = configFor('v309.1');

function meeting(date: string, condition: string, seconds: number, city: string) {
  const rows = [];
  for (let raceNo = 1; raceNo <= 4; raceNo += 1) {
    rows.push({
      date,
      city,
      raceNo,
      distance: 1400,
      surface: 'Kum',
      trackCondition: condition,
      horses: Array.from({ length: 4 }, (_value, index) => ({
        name: `${city} ${condition} ${raceNo} ${index}`,
        number: index + 1,
        place: index + 1,
        time: `1:${String(seconds).padStart(2, '0')}.00`,
        jockey: 'J',
        trainer: 'T'
      }))
    });
  }
  return rows;
}

const rows = [
  ...meeting('2026-01-01', 'Normal', 28, 'A'),
  ...meeting('2026-01-08', 'Ağır', 32, 'B')
];
const index = buildTestIndex(rows);

test('the universal speed figure removes the track-variant penalty', () => {
  const horses = [
    // Yalnızca NORMAL pistte koştu (hızlı görünen ham derece).
    { name: 'A Normal 1 0', number: 1, coverage: 60, features: {} },
    // Yalnızca AĞIR pistte koştu (yavaş görünen ham derece).
    { name: 'B Ağır 1 0', number: 2, coverage: 60, features: {} }
  ];
  const figures = computeSpeedFigures(horses, { date: '2026-01-15' }, index, config);
  const fast = figures.get(horseKey(horses[0]));
  const slow = figures.get(horseKey(horses[1]));
  assert.equal(fast.hasData, true);
  assert.equal(slow.hasData, true);
  // Ham fark 4 saniye (≈2,86 sn/km); varyant normalizasyonundan sonra fark küçük olmalı.
  assert.ok(Math.abs(fast.bestAdjusted - slow.bestAdjusted) < 1.0, `adjusted fark: ${fast.bestAdjusted} vs ${slow.bestAdjusted}`);
  assert.ok(Math.abs(fast.figure - slow.figure) < 6, `figür farkı çok büyük: ${fast.figure} vs ${slow.figure}`);
});

test('a horse with no timed start has hasData=false (no invented figure)', () => {
  const figures = computeSpeedFigures([{ name: 'Hiç Koşmadı', number: 9, coverage: 0, features: {} }], { date: '2026-01-15' }, index, config);
  const figure = figures.get(horseKey({ number: 9 }));
  assert.equal(figure.hasData, false);
  assert.equal(figure.figure, null);
  assert.equal(figure.timedStarts, 0);
});

test('starts on or after the race date are excluded (leak-free)', () => {
  const sameDay = computeSpeedFigures([{ name: 'A Normal 1 0', number: 1, coverage: 60, features: {} }], { date: '2026-01-01' }, index, config);
  assert.equal(sameDay.get(horseKey({ number: 1 })).hasData, false);
});

test('speedTypeDelta separates short-trip and long-trip types', () => {
  const mixed = [
    {
      date: '2026-01-01',
      city: 'C',
      raceNo: 1,
      distance: 1200,
      surface: 'Kum',
      trackCondition: 'Normal',
      horses: [
        { name: 'Sprint Tipi', number: 1, place: 1, time: '1:10.00', jockey: 'J', trainer: 'T' },
        { name: 'Diger A', number: 2, place: 2, time: '1:12.00', jockey: 'J', trainer: 'T' },
        { name: 'Diger B', number: 3, place: 3, time: '1:13.00', jockey: 'J', trainer: 'T' }
      ]
    },
    {
      date: '2026-01-01',
      city: 'C',
      raceNo: 2,
      distance: 2000,
      surface: 'Kum',
      trackCondition: 'Normal',
      horses: [
        { name: 'Sprint Tipi', number: 1, place: 5, time: '2:10.00', jockey: 'J', trainer: 'T' },
        { name: 'Diger C', number: 2, place: 1, time: '2:05.00', jockey: 'J', trainer: 'T' },
        { name: 'Diger D', number: 3, place: 2, time: '2:07.00', jockey: 'J', trainer: 'T' }
      ]
    }
  ];
  const mixedIndex = buildTestIndex(mixed);
  const figures = computeSpeedFigures([{ name: 'Sprint Tipi', number: 1, coverage: 60, features: {} }], { date: '2026-02-01' }, mixedIndex, config);
  const figure = figures.get(horseKey({ number: 1 }));
  assert.equal(figure.hasData, true);
  assert.ok(Number.isFinite(figure.speedTypeDelta), 'speedTypeDelta hesaplanmalı');
  // 1200 m saniye/km (58,3) 2000 m'den (65,0) düşük → pozitif delta (kısa mesafe tipi).
  assert.ok(figure.speedTypeDelta > 0, `delta: ${figure.speedTypeDelta}`);
});
