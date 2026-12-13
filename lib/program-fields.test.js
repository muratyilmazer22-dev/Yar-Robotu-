const test = require('node:test');
const assert = require('node:assert');
const fields = require('./program-fields');

function row(overrides = {}) {
  return {
    race_date: '2026-12-13',
    city: 'İzmir',
    race_no: 1,
    program: {
      runners: [
        { horseNumber: 1, name: 'A', agf: 20, weight: 55 },
        { horseNumber: 2, name: 'B', agf: 30, weight: 56 }
      ]
    },
    results: { runners: [{ horseNumber: 2, finishPosition: 1 }] },
    ...overrides
  };
}

test('coverageOf counts KGS and best time only when the value is real', () => {
  const rows = [row({
    program: {
      runners: [
        { horseNumber: 1, daysSinceLastRace: 14, bestTime: '1:26.42', form: 'K1K2', s20: 18 },
        { horseNumber: 2, daysSinceLastRace: null, bestTime: '', form: '', s20: null }
      ]
    }
  })];
  const coverage = fields.coverageOf(rows);
  assert.equal(coverage.total, 2);
  assert.equal(coverage.kgs, 1);
  assert.equal(coverage.bestTime, 1);
  assert.equal(coverage.form, 1);
  assert.equal(coverage.s20, 1);
  assert.equal(coverage.kgsPct, 50);
});

test('mergeIntoArchive restores KGS, best time and form by race number', () => {
  const rows = [row()];
  const before = fields.coverageOf(rows);
  assert.equal(before.kgs, 0);
  assert.equal(before.bestTime, 0);
  const programRaces = [{ no: 1, horses: [
    { no: 1, name: 'A', daysSinceLastRace: 7, bestTime: '1:28.70', form: 'K5', s20: 12, weightExtra: 2 },
    { no: 2, name: 'B', daysSinceLastRace: 127, bestTime: '1:26.42', form: 'K1K2', s20: 18 }
  ] }];
  const result = fields.mergeIntoArchive(rows, programRaces, { date: '2026-12-13', city: 'İzmir' });
  assert.equal(result.matchedRunners, 2);
  assert.equal(result.touchedRaces, 1);
  const after = fields.coverageOf(rows);
  assert.equal(after.kgs, 2);
  assert.equal(after.bestTime, 2);
  assert.equal(rows[0].program.runners[0].daysSinceLastRace, 7);
  assert.equal(rows[0].program.runners[1].bestTime, '1:26.42');
});

test('mergeIntoArchive honours the date and city filters', () => {
  const rows = [row()];
  const programRaces = [{ no: 1, horses: [{ no: 1, daysSinceLastRace: 7 }] }];
  assert.equal(fields.mergeIntoArchive(rows, programRaces, { date: '2026-12-12' }).matchedRunners, 0);
  assert.equal(fields.mergeIntoArchive(rows, programRaces, { date: '2026-12-13', city: 'Ankara' }).matchedRunners, 0);
  assert.equal(fields.mergeIntoArchive(rows, programRaces, { date: '2026-12-13', city: 'İzmir' }).matchedRunners, 1);
});

test('mergeIntoArchive refuses to run without a date, so a card cannot spill into other days', () => {
  // Ölçülen kusur: tarih verilmezse 62 atlık tek gün kartı 8.799 atı "eşleştiriyordu".
  const rows = [row(), row({ race_date: '2026-12-06' }), row({ race_date: '2026-11-15' })];
  const programRaces = [{ no: 1, horses: [{ no: 1, daysSinceLastRace: 7 }] }];
  assert.throws(() => fields.mergeIntoArchive(rows, programRaces), /tarih zorunlu/);
  assert.throws(() => fields.mergeIntoArchive(rows, programRaces, { city: 'İzmir' }), /tarih zorunlu/);
  const scoped = fields.mergeIntoArchive(rows, programRaces, { date: '2026-12-13', city: 'İzmir' });
  assert.equal(scoped.matchedRunners, 1, 'yalnız o günün koşusu yazılmalı');
  assert.equal(rows[1].program.runners[0].daysSinceLastRace, undefined, 'başka gün dokunulmamalı');
  assert.equal(rows[2].program.runners[0].daysSinceLastRace, undefined, 'başka gün dokunulmamalı');
});

test('mergeIntoArchive skips a race whose distance or surface does not match the archive row', () => {
  const rows = [row({ program: { distance: 1400, surface: 'Kum', runners: [{ horseNumber: 1, name: 'A' }] } })];
  const programRaces = [{ no: 1, distance: 1900, surface: 'Kum', horses: [{ no: 1, name: 'A', daysSinceLastRace: 7 }] }];
  const result = fields.mergeIntoArchive(rows, programRaces, { date: '2026-12-13', city: 'İzmir' });
  assert.equal(result.matchedRunners, 0);
  assert.equal(result.skippedByCondition, 1);
  assert.equal(rows[0].program.runners[0].daysSinceLastRace, undefined);

  const sameDistance = [{ no: 1, distance: 1400, surface: 'Kum', horses: [{ no: 1, name: 'A', daysSinceLastRace: 7 }] }];
  assert.equal(fields.mergeIntoArchive(rows, sameDistance, { date: '2026-12-13', city: 'İzmir' }).matchedRunners, 1);
});

test('parseRaceTime reads mm:ss.xx and hh:mm:ss.xx', () => {
  assert.equal(fields.parseRaceTime('1:26.42'), 86.42);
  assert.equal(fields.parseRaceTime('2:08.48'), 128.48);
  assert.equal(fields.parseRaceTime('1:02:15'), 3735);
  assert.equal(fields.parseRaceTime(''), null);
});

test('restBands returns win rate versus the market expectation per KGS band', () => {
  const rows = [
    row({ program: { runners: [
      { horseNumber: 1, daysSinceLastRace: 7, agf: 40 },
      { horseNumber: 2, daysSinceLastRace: 90, agf: 60 }
    ] }, results: { runners: [{ horseNumber: 1, finishPosition: 1 }] } })
  ];
  const bands = fields.restBands(rows);
  const short = bands.find((band) => band.label === '<=15');
  const long = bands.find((band) => band.label === '61-120');
  assert.equal(short.n, 1);
  assert.equal(short.wins, 1);
  assert.equal(long.n, 1);
  assert.equal(long.wins, 0);
});

test('bestTimeAuc is 1 when the winner always has the fastest time', () => {
  const rows = [
    row({ program: { runners: [
      { horseNumber: 1, bestTime: '1:30.00' },
      { horseNumber: 2, bestTime: '1:28.00' }
    ] }, results: { runners: [{ horseNumber: 2, finishPosition: 1 }] } }),
    row({ race_no: 2, program: { runners: [
      { horseNumber: 1, bestTime: '1:27.00' },
      { horseNumber: 2, bestTime: '1:29.00' }
    ] }, results: { runners: [{ horseNumber: 1, finishPosition: 1 }] } })
  ];
  const result = fields.bestTimeAuc(rows);
  assert.equal(result.pairs, 2);
  assert.equal(result.auc, 1);
});
