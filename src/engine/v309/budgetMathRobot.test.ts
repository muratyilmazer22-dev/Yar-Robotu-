// 5b) Bütçe kapasite düzeltmesi testleri.
// Kural: v308 planı TABAN; hiçbir ayak küçülmez, kilitli banko büyümez, bütçe aşılmaz,
// 300 TL'de doluluk %90'ın altına inmez (ulaşılabilirse).

import test from 'node:test';
import assert from 'node:assert/strict';
import { fillBudget, product } from './budgetMathRobot.ts';
import { configFor } from './config.ts';

const config = configFor('v309.1');

function picks(counts: number[]) {
  return counts.map((count, leg) => ({
    ranked: Array.from({ length: 9 }, (_value, index) => ({ number: index + 1, modelShare: 0.3 / (index + 1) * (leg + 1) })),
    count
  }));
}

const valueOf = (leg: number, next: number) => 0.2 / (next * (leg + 1));

test('300 TL plan is filled to at least 90% without exceeding the budget', () => {
  const base = [2, 2, 3, 3, 2, 3]; // 216 kolon = 270 TL (v308 ortalama davranışı)
  const result = fillBudget(picks(base), base, 300, 1.25, valueOf, config);
  assert.ok(result.columns >= 216, 'taban küçülmemeli');
  assert.ok(result.total <= 300 + 1e-9, `bütçe aşıldı: ${result.total}`);
  assert.ok(result.filledRatio >= 0.9, `doluluk düşük: ${result.filledRatio}`);
  assert.equal(result.overBudget, false);
  assert.equal(result.columns, product(result.counts));
  for (let index = 0; index < base.length; index += 1) {
    assert.ok(result.counts[index] >= base[index], `${index + 1}. ayak küçüldü`);
  }
});

test('a locked banko leg stays at one horse (LOCKED_NO_BANKO preserved)', () => {
  const list = picks([1, 2, 2, 3, 3, 3]);
  list[0].bankoCandidate = true;
  const result = fillBudget(list, [1, 2, 2, 3, 3, 3], 300, 1.25, valueOf, config);
  assert.equal(result.counts[0], 1, 'kilitli banko büyütülmemeli');
  assert.ok(result.total <= 300 + 1e-9);
});

test('a budget that cannot fit any expansion keeps the base plan', () => {
  const base = [2, 2, 2, 2, 2, 2]; // 64 kolon
  const result = fillBudget(picks(base), base, 96, 1.25, valueOf, config); // 76 kolon
  assert.deepEqual(result.counts, base);
  assert.equal(result.columns, 64);
  assert.equal(result.reachedTarget, false);
  assert.equal(result.overBudget, false);
});

test('the fill prefers the highest expected value and is deterministic', () => {
  const base = [2, 2, 2, 2, 2, 2];
  const biased = (leg: number, next: number) => (leg === 4 ? 0.9 : 0.01) / next;
  const first = fillBudget(picks(base), base, 300, 1.25, biased, config);
  const second = fillBudget(picks(base), base, 300, 1.25, biased, config);
  assert.deepEqual(first.counts, second.counts);
  assert.ok(first.counts[4] > 2, 'yüksek EVli ayak genişlemeli');
  assert.ok(first.total <= 300 + 1e-9);
});

test('the fill never exceeds the number of ranked horses in a leg', () => {
  const base = [2, 2, 2, 2, 2, 2];
  const list = base.map((count) => ({ ranked: Array.from({ length: 2 }, (_value, index) => ({ number: index + 1 })), count }));
  const result = fillBudget(list, base, 600, 1.25, valueOf, config);
  assert.deepEqual(result.counts, base);
  assert.equal(result.columns, 64);
});
