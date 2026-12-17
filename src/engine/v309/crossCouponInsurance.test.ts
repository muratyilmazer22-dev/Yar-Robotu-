// Çapraz kupon sigortası testleri: ortak ayak tespiti, zincir koruması, görev paylaşımı.

import test from 'node:test';
import assert from 'node:assert/strict';
import { hedgeCrossCoupon, legConfidence, isSurpriseCandidate } from './crossCouponInsurance.ts';
import { configFor } from './config.ts';

const config = configFor('v309.1');

function unit(number: number, share: number, extra: Record<string, any> = {}) {
  return { number, name: `At ${number}`, modelShare: share, score: 50 + share * 100, agf: 20, v309: { flags: [] }, ...extra };
}

function leg(no: number, units: any[], count = 1, extra: Record<string, any> = {}) {
  return { no, ranked: units, count, ...extra };
}

test('shared legs are the races both coupons cover', () => {
  const first = [1, 2, 3, 4, 5, 6].map((no) => leg(no, [unit(no * 10, 0.5), unit(no * 10 + 1, 0.2)]));
  const second = [3, 4, 5, 6, 7, 8].map((no) => leg(no, [unit(no * 10, 0.5), unit(no * 10 + 1, 0.2)]));
  const result = hedgeCrossCoupon(first, second, { config });
  assert.deepEqual(result.sharedLegs, [3, 4, 5, 6]);
  assert.equal(result.actions.length >= 4, true);
  assert.equal(result.notes[0].includes('3, 4, 5, 6'), true);
});

test('a low-confidence single is never left single in both coupons', () => {
  // 0,34 / (0,34+0,33+0,33) = %34 güven < %85
  const units = [unit(1, 0.34), unit(2, 0.33), unit(3, 0.33)];
  const first = [leg(1, units, 1, { minPicks: 1 })];
  const second = [leg(1, units, 1, { minPicks: 1 })];
  const result = hedgeCrossCoupon(first, second, { config });
  assert.ok(legConfidence(first[0]) < config.chainConfidenceFloor);
  assert.equal(result.second[0].minPicks, 2, '2. Altılı ayağı en az 2 seçime çıkarılmalı');
  assert.equal(result.actions.some((action) => action.type === 'chain-protect'), true);
  assert.equal(result.first[0].minPicks, 1, '1. Altılı favori bloğu korunur');
});

test('a confident single is left alone', () => {
  const units = [unit(1, 0.9), unit(2, 0.06), unit(3, 0.04)];
  const first = [leg(1, units, 1, { minPicks: 1 })];
  const second = [leg(1, units, 1, { minPicks: 1 })];
  const result = hedgeCrossCoupon(first, second, { config });
  assert.ok(legConfidence(first[0]) >= config.chainConfidenceFloor);
  assert.equal(result.second[0].minPicks, 1);
  assert.equal(result.actions.some((action) => action.type === 'chain-protect'), false);
});

test('split-ticket hedging keeps the core and swaps favourites for surprise candidates', () => {
  const core = unit(1, 0.30);
  const favoriteB = unit(2, 0.22, { agf: 18 });
  const favoriteC = unit(3, 0.18, { agf: 16 });
  const ambush = unit(4, 0.12, { agf: 9, v309: { flags: ['AMBUSH_CANDIDATE'] } });
  const smart = unit(5, 0.10, { agf: 7, v309: { flags: ['SMART_MONEY'] } });
  const units = [core, favoriteB, favoriteC, ambush, smart];
  const first = [leg(3, units, 3, { minPicks: 3 })];
  const second = [leg(3, units, 3, { minPicks: 3 })];
  const result = hedgeCrossCoupon(first, second, { config });
  const hedged = result.second[0].ranked.slice(0, 3).map((item) => item.number);
  assert.equal(hedged[0], 1, 'çekirdek #1 korunur');
  assert.deepEqual(hedged.slice(1).sort(), [4, 5], '2./3. sıraya sürpriz adayları girer');
  assert.deepEqual(result.first[0].ranked.slice(0, 3).map((item) => item.number), [1, 2, 3], '1. Altılı favori bloğu değişmez');
  assert.equal(result.actions.some((action) => action.type === 'split-surprise'), true);
  // Sayaçlar (kolon/bütçe) değişmez.
  assert.equal(result.second[0].count, 3);
});

test('surprise detection uses AGF and the engine flags', () => {
  assert.equal(isSurpriseCandidate({ agf: 9 }, config), true);
  assert.equal(isSurpriseCandidate({ agf: 22 }, config), false);
  assert.equal(isSurpriseCandidate({ agf: 30, v309: { flags: ['AMBUSH_CANDIDATE'] } }, config), true);
  assert.equal(isSurpriseCandidate({ agf: 30, v309: { flags: ['SMART_MONEY'] } }, config), true);
});

test('eküri units are compared by their member numbers', () => {
  const coupled = { number: 4, members: [{ number: 4 }, { number: 8 }], modelShare: 0.3, agf: 20, v309: { flags: [] } };
  const other = unit(5, 0.2);
  const first = [leg(2, [coupled, other], 2)];
  const second = [leg(2, [coupled, other], 2)];
  const result = hedgeCrossCoupon(first, second, { config });
  assert.deepEqual(result.sharedLegs, [2]);
  assert.equal(legConfidence(first[0]) > 0, true);
});

test('no shared legs means no insurance and the picks are untouched', () => {
  const first = [leg(1, [unit(1, 0.6), unit(2, 0.4)], 2)];
  const second = [leg(7, [unit(1, 0.6), unit(2, 0.4)], 2)];
  const result = hedgeCrossCoupon(first, second, { config });
  assert.deepEqual(result.sharedLegs, []);
  assert.deepEqual(result.actions, []);
  assert.deepEqual(result.second[0].ranked.map((item) => item.number), [1, 2]);
  assert.equal(result.notes[0].includes('ortak ayak yok'), true);
});

test('the hedge is deterministic and does not mutate its inputs', () => {
  const units = [unit(1, 0.3), unit(2, 0.25, { agf: 18 }), unit(3, 0.2, { agf: 17 }), unit(4, 0.15, { agf: 8 })];
  const first = [leg(4, units, 3)];
  const second = [leg(4, units, 3)];
  const before = JSON.stringify(second);
  const a = hedgeCrossCoupon(first, second, { config });
  const b = hedgeCrossCoupon(first, second, { config });
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(second), before, 'girdi mutasyona uğramamalı');
});
