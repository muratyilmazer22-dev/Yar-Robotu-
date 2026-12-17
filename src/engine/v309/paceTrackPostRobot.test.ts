// 3) Tempo fiziği / kaçak çarpışması testleri.

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPaceField, quantile } from './paceTrackPostRobot.ts';
import { configFor } from './config.ts';

const config = configFor('v309.1');

function figures(deltas: Array<[string, number | null]>) {
  const map = new Map();
  for (const [key, delta] of deltas) {
    map.set(key, { hasData: delta !== null, figure: delta === null ? null : 55, bestAdjusted: null, timedStarts: delta === null ? 0 : 3, speedTypeDelta: delta });
  }
  return map;
}

test('three or more front-runner proxies raise EARLY_PACE_MELTDOWN', () => {
  const field = buildPaceField(figures([['a', 4], ['b', 3.5], ['c', 3], ['d', -3], ['e', -2.5], ['f', 0]]), config);
  assert.equal(field.frontRunnerCount, 3);
  assert.equal(field.earlyPaceMeltdown, true);
  assert.deepEqual(field.frontRunnerKeys, ['a', 'b', 'c']);
  assert.equal(field.profiles.get('a').frontRunner, true);
  assert.equal(field.profiles.get('d').closer, true);
});

test('two front-runners do not melt down the race', () => {
  const field = buildPaceField(figures([['a', 4], ['b', 3.5], ['c', 0], ['d', -3], ['e', -2.5], ['f', 0.2]]), config);
  assert.equal(field.frontRunnerCount, 2);
  assert.equal(field.earlyPaceMeltdown, false);
});

test('without style data nothing is classified (no invented tempo)', () => {
  const field = buildPaceField(figures([['a', null], ['b', null], ['c', null]]), config);
  assert.equal(field.styleDataHorses, 0);
  assert.equal(field.frontRunnerCount, 0);
  assert.equal(field.earlyPaceMeltdown, false);
  assert.equal(field.profiles.get('a').hasStyleData, false);
  assert.equal(field.profiles.get('a').frontRunner, false);
});

test('quantile is deterministic and clamped to the data', () => {
  assert.equal(quantile([], 0.5), null);
  assert.equal(quantile([1, 2, 3], 0), 1);
  assert.equal(quantile([1, 2, 3], 1), 3);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
});
