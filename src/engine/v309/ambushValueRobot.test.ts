// 5a) Arşiv pusu robotu testleri: Son 6 farklı biçimlerde gelir, veri yoksa uydurma yok.

import test from 'node:test';
import assert from 'node:assert/strict';
import { ambushBonus, computeAmbush, parseFormPlaces, placesToQuality, rankAmbush } from './ambushValueRobot.ts';
import { configFor } from './config.ts';

const full = configFor('v309.1');
const baseline = configFor('v309-baseline');

test('bulletin form strings are read in every shape TJK prints them', () => {
  assert.deepEqual(parseFormPlaces('9-99062'), [9, 9, 9, 6, 2]);
  assert.deepEqual(parseFormPlaces('0'), []);
  assert.deepEqual(parseFormPlaces('000000'), []);
  assert.deepEqual(parseFormPlaces('Ç6K6K1'), [6, 6, 1]);
  assert.deepEqual(parseFormPlaces('1 2 3'), [1, 2, 3]);
  assert.deepEqual(parseFormPlaces('1/2/3'), [1, 2, 3]);
  assert.deepEqual(parseFormPlaces(''), []);
  assert.deepEqual(parseFormPlaces(null), []);
  // "0" koşmadı demektir, 10. sıra değildir: kaliteyi düşürmez.
  assert.equal(placesToQuality([1]), 90);
  assert.equal(placesToQuality([9, 9, 9, 6, 2]), 30);
});

test('the archive fix reads the derived form when the bulletin column is empty', () => {
  const withFix = computeAmbush({ form: '', formScore: 62 }, null, null, full);
  assert.equal(withFix.hasData, true);
  assert.equal(withFix.source, 'derived-form');
  assert.equal(withFix.formQuality, 62);

  const withoutFix = computeAmbush({ form: '', formScore: 62 }, null, null, baseline);
  assert.equal(withoutFix.hasData, false, 'arşiv onarımı kapalıyken türetilmiş form okunmaz');
  assert.equal(withoutFix.source, 'none');
});

test('history is the last fallback and still beats an invented number', () => {
  const fromHistory = computeAmbush({ form: '', priorPlaces: [1, 2, 4] }, null, null, full);
  assert.equal(fromHistory.hasData, true);
  assert.equal(fromHistory.source, 'history');
  assert.equal(fromHistory.formQuality, placesToQuality([1, 2, 4]));

  const nothing = computeAmbush({ form: '', priorPlaces: [] }, null, null, full);
  assert.equal(nothing.hasData, false);
  assert.equal(nothing.score, null);
});

test('speed and pedigree are blended only when they carry data', () => {
  const speed = { hasData: true, figure: 90, bestAdjusted: 0, timedStarts: 4, speedTypeDelta: 1 };
  const noSpeed = { hasData: false, figure: null, bestAdjusted: null, timedStarts: 0, speedTypeDelta: null };
  // Zayıf form (5-6 → 45) + güçlü hız (90) + güçlü kan hattı (90) → harman yukarı çeker.
  const blended = computeAmbush({ form: '5-6' }, speed, 90, full);
  const formOnly = computeAmbush({ form: '5-6' }, noSpeed, null, full);
  assert.equal(formOnly.score, 45);
  assert.ok((blended.score as number) > (formOnly.score as number), `${blended.score} > ${formOnly.score}`);
  // 0.45*45 + 0.30*90 + 0.25*90 = 69.75
  assert.equal(blended.score, 69.8);
  assert.ok((blended.score as number) <= 100);
});

test('ranking assigns valueRank and returns the top candidates deterministically', () => {
  const entries = [
    { key: 'a', result: computeAmbush({ form: '1-1' }, null, null, full) },
    { key: 'b', result: computeAmbush({ form: '3-4' }, null, null, full) },
    { key: 'c', result: computeAmbush({ form: '' }, null, null, full) },
    { key: 'd', result: computeAmbush({ form: '2-2' }, null, null, full) }
  ];
  const top = rankAmbush(entries, full);
  assert.deepEqual(top, ['a', 'd', 'b']);
  assert.equal(entries[0].result.valueRank, 1);
  assert.equal(entries[2].result.valueRank, null, 'verisi olmayan at sıralamaya girmez');
});

test('the ambush bonus only fires for a strong candidate the market underrates', () => {
  const strong = computeAmbush({ form: '1-1-1' }, null, null, full);
  assert.ok(ambushBonus(strong, 6, full) > 0, 'AGF sırası kötü + güçlü form → bonus');
  assert.equal(ambushBonus(strong, 1, full), 0, 'piyasa favorisine pusu bonusu verilmez');
  const weak = computeAmbush({ form: '8-9' }, null, null, full);
  assert.equal(ambushBonus(weak, 6, full), 0, 'zayıf forma bonus yok');
  assert.equal(ambushBonus({ hasData: false, score: null, source: 'none', formQuality: null, valueRank: null }, 6, full), 0);
});
