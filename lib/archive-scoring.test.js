const test = require('node:test');
const assert = require('node:assert/strict');
const { archiveFormScore, createArchiveIndexes, buildScoringRace } = require('./archive-scoring');

function row({ date, place, form = '', time = '1:25.00' }) {
  return {
    personalArchive: true,
    raceDate: date,
    city: 'Ankara',
    raceNo: 1,
    program: {
      distance: 1400,
      surface: 'Kum',
      raceType: 'Handikap',
      countryCode: 'TR',
      weather: 'Açık',
      runners: [{ no: 1, horseNumber: 1, name: 'KIR AT', jockey: 'JOKEY A', trainer: 'ANTRENÖR A', weight: 58, form }]
    },
    results: { runners: [{ horseNumber: 1, finishPosition: place, time }] }
  };
}

test('buildScoringRace derives archive context from earlier races only', () => {
  const rows = [
    row({ date: '2026-11-01', place: 1 }),
    row({ date: '2026-11-15', place: 2 })
  ];
  const indexes = createArchiveIndexes(rows);
  const first = buildScoringRace(rows[0], indexes);
  const second = buildScoringRace(rows[1], indexes);

  assert.equal(first.scoringRace.distance, 1400);
  assert.equal(first.scoringRace.surface, 'Kum');
  assert.equal(first.scoringRace.type, 'Handikap');
  assert.equal(first.scoringRace.city, 'Ankara');
  assert.equal(first.scoringRace.countryCode, 'TR');
  assert.equal(first.scoringRace.horses.length, 1);

  assert.equal(first.scoringRace.horses[0].formScore, null, 'the first start has no earlier form');
  assert.equal(first.scoringRace.horses[0].venueFit, null, 'the first start has no earlier venue history');
  assert.equal(second.scoringRace.horses[0].formScore, 90, 'the second start scores the earlier win');
  assert.equal(second.scoringRace.horses[0].venueFit, 60, 'the second start scores the earlier venue run');
});

test('buildScoringRace never mutates the archive row', () => {
  const rows = [row({ date: '2026-11-01', place: 1 }), row({ date: '2026-11-15', place: 2 })];
  const indexes = createArchiveIndexes(rows);
  buildScoringRace(rows[1], indexes);
  assert.equal(rows[1].program.runners[0].formScore, undefined);
  assert.equal(rows[1].program.runners[0].venueFit, undefined);
});

test('archiveFormScore ignores an explicit form string', () => {
  const rows = [row({ date: '2026-11-01', place: 1 }), row({ date: '2026-11-15', place: 2, form: '1234' })];
  const indexes = createArchiveIndexes(rows);
  assert.equal(archiveFormScore(indexes.contextIndex, rows[1].program.runners[0], '2026-11-15'), null);
});
