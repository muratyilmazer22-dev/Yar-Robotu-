// 4b) Jokey / antrenör niyeti testleri.
// "Elit jokey" isim listesi değildir: arşiv kazanma oranı eşiğinden türetilir.

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTestIndex } from './testHelpers.ts';
import { computeJockeyTrainer } from './jockeyTrainerRobot.ts';
import { configFor } from './config.ts';

const config = configFor('v309.1');

function meeting(date: string, jockey: string, place: number, raceNo: number) {
  return {
    date,
    city: 'J',
    raceNo,
    distance: 1400,
    surface: 'Kum',
    horses: [
      { name: `At ${raceNo}`, number: 1, place, time: '1:30.00', jockey, trainer: 'Antrenor' },
      { name: `Rakip ${raceNo}`, number: 2, place: place === 1 ? 2 : 1, time: '1:30.50', jockey: 'Baska', trainer: 'Baska A' }
    ]
  };
}

// Elit jokey: 24 startın 6'sı galibiyet (%25).
const eliteRows = Array.from({ length: 24 }, (_value, index) => meeting(`2026-01-${String((index % 20) + 1).padStart(2, '0')}`, 'Usta Jokey', index % 4 === 0 ? 1 : 3, index + 1));
// Acemi jokey: 12 startın 0'ı galibiyet.
const rookieRows = Array.from({ length: 12 }, (_value, index) => meeting(`2026-01-${String((index % 20) + 1).padStart(2, '0')}`, 'Acemi Jokey', 6, index + 1));
const index = buildTestIndex([...eliteRows, ...rookieRows]);

test('a debut horse with an elite jockey raises DEBUT_JOCKEY_INTENT', () => {
  const result = computeJockeyTrainer({ name: 'Yeni Tay', jockey: 'Usta Jokey', trainer: 'Antrenor' }, { date: '2026-03-01' }, index, config, 0, 60);
  assert.equal(result.elite, true);
  assert.equal(result.debutJockeyIntent, true);
  assert.equal(result.rookie, false);
  assert.ok(result.jockeyStarts >= 20);
  assert.ok(result.hasData);
});

test('an experienced horse with the same jockey gets no debut intent', () => {
  const result = computeJockeyTrainer({ name: 'Tecrubeli', jockey: 'Usta Jokey', trainer: 'Antrenor' }, { date: '2026-03-01' }, index, config, 8, 60);
  assert.equal(result.debutJockeyIntent, false);
});

test('a well-bred horse with a rookie jockey is treated as a training run', () => {
  const result = computeJockeyTrainer({ name: 'Iyı Orijinli Tay', jockey: 'Acemi Jokey', trainer: 'Baska A' }, { date: '2026-03-01' }, index, config, 1, 65);
  assert.equal(result.rookie, true);
  assert.equal(result.trainingRun, true);
});

test('a rookie jockey on a weak pedigree is not punished twice', () => {
  const result = computeJockeyTrainer({ name: 'Zayif Tay', jockey: 'Acemi Jokey' }, { date: '2026-03-01' }, index, config, 1, 40);
  assert.equal(result.rookie, true);
  assert.equal(result.trainingRun, false);
});

test('no jockey history yields hasData=false and no flags', () => {
  const result = computeJockeyTrainer({ name: 'Bilinmeyen', jockey: 'Hic Gormedim' }, { date: '2026-03-01' }, index, config, 0, 70);
  assert.equal(result.hasData, false);
  assert.equal(result.score, null);
  assert.equal(result.debutJockeyIntent, false);
  assert.equal(result.trainingRun, false);
});
