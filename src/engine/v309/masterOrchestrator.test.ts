// Baş Orkestratör testleri: softmax/MC simülasyonu olasılık, Overlay, tempo erimesi,
// maiden profili ve GOLDEN_DEBUT sinerjisi.

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTestIndex } from './testHelpers.ts';
import { orchestrateRace, softmax, simulateWins, compareV309, MAIDEN_WEIGHTS } from './masterOrchestrator.ts';
import { configFor } from './config.ts';

const full = configFor('v309.1');
const fast = { ...full, simulationDraws: 400 };
const baseline = configFor('v309-baseline');

const fmt = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds - Math.floor(seconds / 60) * 60).toFixed(2).padStart(5, '0')}`;

function buildFixture() {
  const rows: any[] = [];
  const names = ['F1', 'F2', 'F3', 'C1', 'C2'];
  names.forEach((name, index) => {
    rows.push({
      date: '2026-01-01', city: 'T', raceNo: index + 1, distance: 1200, surface: 'Kum', trackCondition: 'Normal',
      horses: [
        { name, number: 1, place: 1 + index, time: fmt(70 + index), jockey: 'J', trainer: 'T' },
        { name: `D${index}`, number: 2, place: 1, time: fmt(72 + index * 0.2), jockey: 'J', trainer: 'T' }
      ]
    });
    rows.push({
      date: '2026-01-08', city: 'T', raceNo: index + 1, distance: 2000, surface: 'Kum', trackCondition: 'Normal',
      horses: [
        { name, number: 1, place: 1 + index, time: fmt(132 - index * 2), jockey: 'J', trainer: 'T' },
        { name: `E${index}`, number: 2, place: 1, time: fmt(124 + index * 0.2), jockey: 'J', trainer: 'T' }
      ]
    });
  });
  // Kanıtlanmış anne hattı: iki kardeş 2. ve 3.
  rows.push({
    date: '2026-01-12', city: 'P', raceNo: 1, distance: 1400, surface: 'Kum', trackCondition: 'Normal',
    horses: [
      { name: 'Kardes Bir', number: 1, place: 2, time: fmt(90), dam: 'Anne Hat', sire: 'Baska' },
      { name: 'Kardes Iki', number: 2, place: 3, time: fmt(91), dam: 'Anne Hat', sire: 'Baska' }
    ]
  });
  // Elit jokey: 24 start, 6 galibiyet.
  for (let index = 0; index < 24; index += 1) {
    rows.push({
      date: `2026-01-${String((index % 18) + 1).padStart(2, '0')}`, city: 'J', raceNo: 100 + index, distance: 1400, surface: 'Kum',
      horses: [
        { name: `At ${index}`, number: 1, place: index % 4 === 0 ? 1 : 4, time: fmt(90), jockey: 'Usta Jokey', trainer: 'Ahir' },
        { name: `Rakip ${index}`, number: 2, place: 2, time: fmt(90.5), jockey: 'Baska', trainer: 'Baska Ahir' }
      ]
    });
  }
  return buildTestIndex(rows);
}

const index = buildFixture();

function race(horses: Array<Record<string, any>>) {
  return { date: '2026-03-01', city: 'T', raceNo: 1, distance: 2000, surface: 'Kum', trackCondition: 'Normal' };
}

function field(jockey = 'Usta Jokey') {
  return [
    { number: 1, name: 'F1', score: 62, modelShare: 0.25, agf: 18, coverage: 70, features: { market: 55, form: 50 } },
    { number: 2, name: 'F2', score: 58, modelShare: 0.2, agf: 22, coverage: 70, features: { market: 52, form: 50 } },
    { number: 3, name: 'F3', score: 56, modelShare: 0.18, agf: 20, coverage: 70, features: { market: 50, form: 50 } },
    { number: 4, name: 'C1', score: 54, modelShare: 0.15, agf: 25, coverage: 70, features: { market: 48, form: 50 } },
    { number: 5, name: 'C2', score: 52, modelShare: 0.12, agf: 15, coverage: 70, features: { market: 46, form: 50 } },
    { number: 6, name: 'Yeni Tay', score: 50, modelShare: 0.1, agf: 10, coverage: 40, historicalStarts: 0, jockey, dam: 'Anne Hat', features: { market: 40 } }
  ];
}

test('softmax produces a probability distribution', () => {
  const probabilities = softmax([60, 55, 50, 40], 7);
  assert.equal(probabilities.length, 4);
  assert.ok(Math.abs(probabilities.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
  for (let index = 1; index < probabilities.length; index += 1) assert.ok(probabilities[index] < probabilities[index - 1]);
  const tied = softmax([50, 50], 7);
  assert.deepEqual(tied.map((value) => Math.round(value * 1e6)), [500000, 500000]);
  assert.equal(softmax([], 7).length, 0);
});

test('MC simülasyonu frequencies are deterministic and sum to one', () => {
  const entries = [
    { score: 60, sigma: 7, delta: 0 },
    { score: 55, sigma: 7, delta: 0 },
    { score: 50, sigma: 7, delta: 0 }
  ];
  const first = simulateWins(entries, 2000, 'seed');
  const second = simulateWins(entries, 2000, 'seed');
  assert.deepEqual(first, second);
  assert.ok(Math.abs(first.reduce((sum, value) => sum + value, 0) - 1) < 1e-9);
  const other = simulateWins(entries, 2000, 'other');
  assert.notDeepEqual(first, other);
});

test('EARLY_PACE_MELTDOWN lowers the front-runner share and lifts the closer', () => {
  const neutral = simulateWins([{ score: 55, sigma: 7, delta: 0 }, { score: 55, sigma: 7, delta: 0 }], 4000, 'r');
  // Erime: kaçak −2,5, kapanışçı +1,5 puan (config.meltdownFrontPenalty / meltdownCloserBonus).
  const melted = simulateWins(
    [{ score: 55, sigma: 7, delta: -full.meltdownFrontPenalty }, { score: 55, sigma: 7, delta: full.meltdownCloserBonus }],
    4000,
    'r'
  );
  assert.ok(melted[0] < neutral[0], `kaçak payı düşmeli: ${melted[0]} < ${neutral[0]}`);
  assert.ok(melted[1] > neutral[1], `kapanışçı payı artmalı: ${melted[1]} > ${neutral[1]}`);
});

test('the orchestrator returns a coherent, sorted, deterministic distribution', () => {
  const first = orchestrateRace({ horses: field(), race: race([]), index, config: fast });
  const second = orchestrateRace({ horses: field(), race: race([]), index, config: fast });
  assert.deepEqual(first.horses.map((horse) => horse.modelShare), second.horses.map((horse) => horse.modelShare));
  const total = first.horses.reduce((sum, horse) => sum + horse.modelShare, 0);
  assert.ok(Math.abs(total - 1) < 1e-9, `olasılık toplamı: ${total}`);
  for (const horse of first.horses) {
    assert.ok(Number.isFinite(horse.v309.finalScore));
    assert.ok(horse.modelShare >= 0 && horse.modelShare <= 1);
    assert.ok(Math.abs(horse.v309.pSoftmax + horse.v309.pSimulation - 2) < 2);
  }
  for (let index = 1; index < first.horses.length; index += 1) {
    assert.ok(first.horses[index - 1].modelShare >= first.horses[index].modelShare, 'sıra olasılığa göre azalmalı');
    assert.ok(Math.abs(first.horses[index].v309.pModel - first.horses[index].modelShare) < 1e-6);
  }
});

test('three front-runners raise the meltdown flag end to end', () => {
  const result = orchestrateRace({ horses: field(), race: race([]), index, config: fast });
  assert.equal(result.flags.styleDataHorses, 5);
  assert.equal(result.flags.frontRunnerCount, 3);
  assert.equal(result.flags.earlyPaceMeltdown, true);
  assert.equal(result.diagnostics.meltdownApplied, true);
  const off = orchestrateRace({ horses: field(), race: race([]), index, config: { ...fast, flags: { ...fast.flags, paceMeltdown: false } } });
  assert.equal(off.flags.earlyPaceMeltdown, false);
  assert.notDeepEqual(result.horses.map((horse) => horse.v309.pSimulation), off.horses.map((horse) => horse.v309.pSimulation));
});

test('a debut horse with proven dam line and elite jockey gets GOLDEN_DEBUT and the x1.35 synergy', () => {
  const result = orchestrateRace({ horses: field('Usta Jokey'), race: race([]), index, config: fast });
  const debut = result.horses.find((horse) => horse.number === 6);
  assert.ok(debut.v309.flags.includes('PROVEN_DAM_LINE'));
  assert.ok(debut.v309.flags.includes('DEBUT_JOCKEY_INTENT'));
  assert.ok(debut.v309.flags.includes('GOLDEN_DEBUT'));
  assert.equal(result.flags.goldenDebutHorses.includes(6), true);

  const plain = orchestrateRace({ horses: field('Hic Gormedim'), race: race([]), index, config: fast });
  const plainDebut = plain.horses.find((horse) => horse.number === 6);
  assert.equal(plainDebut.v309.flags.includes('GOLDEN_DEBUT'), false);
  assert.ok(debut.v309.lineScore > plainDebut.v309.lineScore, 'sinerji kan hattı + jokey bloğunu yükseltmeli');
});

test('a debut horse is scored with the maiden profile, not with form and speed', () => {
  const result = orchestrateRace({ horses: field(), race: race([]), index, config: fast });
  const debut = result.horses.find((horse) => horse.number === 6);
  assert.ok(debut.v309.flags.includes('MAIDEN_PROFILE'));
  assert.equal(result.diagnostics.maidenProfileHorses >= 1, true);
  const sum = MAIDEN_WEIGHTS.pedigree + MAIDEN_WEIGHTS.jockeyFit;
  assert.ok(sum >= 0.55 && sum <= 0.65, `kan hattı + jokey payı bandı: ${sum}`);
  assert.equal(MAIDEN_WEIGHTS.form || 0, 0);
  assert.equal(MAIDEN_WEIGHTS.timeFit || 0, 0);
});

test('the overlay bonus rewards a horse the market underrates', () => {
  const result = orchestrateRace({ horses: field(), race: race([]), index, config: fast });
  const withBonus = result.horses.filter((horse) => horse.v309.overlayBonus > 0);
  assert.ok(withBonus.length >= 1, 'en az bir değer adayı olmalı');
  for (const horse of withBonus) {
    assert.ok(horse.v309.overlay >= full.overlayThreshold, `${horse.v309.overlay} >= ${full.overlayThreshold}`);
    assert.ok(horse.v309.overlayBonus <= full.overlayBonusCap);
    assert.ok(horse.v309.flags.includes('OVERLAY_VALUE'));
  }
  // Overlay kapalıyken hiçbir at bonus almaz.
  const off = orchestrateRace({ horses: field(), race: race([]), index, config: { ...fast, flags: { ...fast.flags, benterSoftmax: false } } });
  assert.equal(off.horses.every((horse) => horse.v309.overlayBonus === 0), true);
  assert.equal(off.horses.every((horse) => !horse.v309.flags.includes('OVERLAY_VALUE')), true);
});

test('the v309 skeleton reproduces the v308 core scores exactly', () => {
  const result = orchestrateRace({
    horses: field(),
    race: race([]),
    index,
    config: { ...baseline, flags: { ...baseline.flags, benterSoftmax: false } }
  });
  const scores = field().map((horse) => horse.score);
  const ranked = result.horses.map((horse) => horse.v309.coreScore);
  assert.deepEqual([...ranked].sort((a, b) => b - a), [...scores].sort((a, b) => b - a));
  assert.equal(result.diagnostics.maidenProfileHorses, 0);
  assert.equal(result.flags.earlyPaceMeltdown, false);
});

test('compareV309 orders by probability, then score, then horse number', () => {
  const list = [
    { number: 3, modelShare: 0.2, agf: 10, name: 'C' },
    { number: 1, modelShare: 0.2, agf: 10, name: 'A' },
    { number: 2, modelShare: 0.25, agf: 5, name: 'B' }
  ];
  assert.deepEqual([...list].sort(compareV309).map((horse) => horse.number), [2, 1, 3]);
});
