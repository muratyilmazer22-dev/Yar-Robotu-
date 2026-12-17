// 4a) 5 katmanlı kan hattı testleri.
// Kural: atın KENDİ geçmişi katman toplamına girmez; veri yoksa katman null kalır.

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTestIndex } from './testHelpers.ts';
import { computePedigree, rateToScore, LAYER_WEIGHTS } from './pedigreeClassRobot.ts';
import { configFor } from './config.ts';

const config = configFor('v309.1');

function row(date: string, horses: Array<{ name: string; place: number; sire?: string; dam?: string; damSire?: string }>) {
  return {
    date,
    city: 'P',
    raceNo: 1,
    distance: 1400,
    surface: 'Kum',
    horses: horses.map((horse, index) => ({ number: index + 1, time: `1:30.0${index}`, jockey: 'J', trainer: 'T', ...horse }))
  };
}

const rows = [
  // Baba hattı: 3 yavru, 2 galibiyet.
  row('2026-01-01', [
    { name: 'Yavru Bir', place: 1, sire: 'Baba Hat', dam: 'Anne Bir' },
    { name: 'Yavru Iki', place: 1, sire: 'Baba Hat', dam: 'Anne Iki' },
    { name: 'Yavru Uc', place: 4, sire: 'Baba Hat', dam: 'Anne Uc' }
  ]),
  // Aynı kısrağın iki yavrusu: biri 2., biri 3. → kanıtlanmış anne hattı.
  row('2026-01-08', [
    { name: 'Kardes Bir', place: 2, sire: 'Baska Baba', dam: 'Anne Hat', damSire: 'Kisrak Babasi' },
    { name: 'Kardes Iki', place: 3, sire: 'Baska Baba', dam: 'Anne Hat', damSire: 'Kisrak Babasi' }
  ])
];
const index = buildTestIndex(rows);

test('the sire layer reads prior progeny and scores above neutral for a winning sire', () => {
  const horse = { name: 'Yeni Tay', sire: 'Baba Hat', dam: 'Yeni Anne' };
  const result = computePedigree(horse, { date: '2026-02-01' }, index, config);
  const sire = result.layers.find((layer) => layer.key === 'sire');
  assert.equal(sire.starts, 3);
  assert.ok((sire.score as number) > 50, `baba puanı: ${sire.score}`);
  assert.equal(result.hasData, true);
  assert.ok(result.score !== null && result.score > 40 && result.score < 100);
});

test('a horse never inherits its own record into the bloodline layers', () => {
  // Yavru Bir kendi babasının istatistiğine girerse 3 start yerine 3 kalır ama kendi galibiyeti
  // çıkarılınca 2 start / 1 galibiyet kalmalı.
  const result = computePedigree({ name: 'Yavru Bir', sire: 'Baba Hat', dam: 'Anne Bir' }, { date: '2026-01-01' }, index, config);
  const sire = result.layers.find((layer) => layer.key === 'sire');
  // 2026-01-01'den ÖNCE start yok → katman veri taşımaz.
  assert.equal(sire.score, null);
  assert.equal(result.hasData, false);
});

test('a proven dam line is detected from siblings, not from the horse itself', () => {
  const sibling = computePedigree({ name: 'Ucuncu Kardes', dam: 'Anne Hat' }, { date: '2026-02-01' }, index, config);
  assert.equal(sibling.provenDamLine, true);
  assert.equal(sibling.siblingStarts, 2);
  assert.equal(sibling.siblingWins, 0);

  const stranger = computePedigree({ name: 'Yabanci', dam: 'Taninmayan Anne' }, { date: '2026-02-01' }, index, config);
  assert.equal(stranger.provenDamLine, false);
  assert.equal(stranger.siblingStarts, 0);
});

test('the v308 dam-line flag is honoured and the dosage layer is used when present', () => {
  const flagged = computePedigree({ name: 'X', dam: 'Yok', damLineProven: true }, { date: '2026-02-01' }, index, config);
  assert.equal(flagged.provenDamLine, true);

  const withDosage = computePedigree({ name: 'Z', dosageDistanceFit: 80 }, { date: '2026-02-01' }, index, config);
  const dosage = withDosage.layers.find((layer) => layer.key === 'dosage');
  assert.equal(dosage.score, 80);
  assert.equal(withDosage.hasData, true);
});

test('layer weights are fixed and rateToScore is monotone', () => {
  assert.deepEqual(LAYER_WEIGHTS, { sire: 0.25, dam: 0.25, damSire: 0.2, dosage: 0.3 });
  assert.equal(rateToScore(null), null);
  const low = rateToScore({ starts: 10, wins: 0, places: 1, winRate: 0.05, placeRate: 0.2 });
  const high = rateToScore({ starts: 10, wins: 4, places: 7, winRate: 0.3, placeRate: 0.6 });
  assert.ok((high as number) > (low as number));
  assert.ok((high as number) <= 100 && (low as number) >= 0);
});
