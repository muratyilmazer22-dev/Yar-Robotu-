const test = require('node:test');
const assert = require('node:assert/strict');
const { tjkRowsToArchiveRaces, mergeArchiveRaces } = require('./tjk-archive');
const { assessRaceQuality } = require('./archive-quality');

function tjkRow(overrides = {}) {
  return {
    race_id: 1,
    race_date: '2026-11-20',
    hipodrom: 'ADANA',
    race_no: 1,
    race_title: '',
    condition: 'Handikap 14/DHÖW/Dişi',
    age_group: '3 Yaşlı Araplar',
    distance: 1500,
    surface: 'Sentetik',
    saddle_or_row_no: '1',
    horse_name: 'BODRUM GÜLÜ',
    finish_position: 1,
    hp: 54,
    agf: '12.5',
    sire: 'BAŞ HÜKÜMDAR',
    dam: 'YAĞMURGÖZLÜM',
    jockey: 'A JOKEY',
    equipments_json: ['KG', 'K'],
    is_scratched: false,
    ...overrides
  };
}

test('converts grouped TJK rows into an archive race with program and results', () => {
  const races = tjkRowsToArchiveRaces([
    tjkRow(),
    tjkRow({ saddle_or_row_no: '2', horse_name: 'SECOND', finish_position: 2, agf: '8' }),
    tjkRow({ saddle_or_row_no: '3', horse_name: 'OUT', finish_position: null, is_scratched: true })
  ]);
  assert.equal(races.length, 1);
  const [race] = races;
  assert.equal(race.city, 'ADANA');
  assert.equal(race.raceDate, '2026-11-20');
  assert.equal(race.raceNo, 1);
  assert.equal(race.program.raceType, 'Handikap 14/DHÖW/Dişi');
  assert.equal(race.program.runners.length, 3);
  assert.equal(race.program.runners[0].agf, 12.5);
  assert.deepEqual(race.program.runners[0].tack, ['KG', 'K']);
  assert.deepEqual(race.results.runners.map((runner) => runner.finishPosition), [1, 2]);
  assert.equal(assessRaceQuality(race).status, 'complete');
});

test('flags a race whose winner is missing as needing review', () => {
  const [race] = tjkRowsToArchiveRaces([
    tjkRow({ finish_position: 2 }),
    tjkRow({ saddle_or_row_no: '2', horse_name: 'SECOND', finish_position: 3 })
  ]);
  assert.equal(assessRaceQuality(race).status, 'needs_review');
});

test('keeps archive races and adds only TJK races with a new date, venue and number', () => {
  const archive = [{ raceDate: '2026-11-20', city: 'Adana', raceNo: 1, marker: 'archive' }];
  const tjk = [
    { raceDate: '2026-11-20', city: 'ADANA', raceNo: 1, marker: 'tjk-duplicate' },
    { raceDate: '2026-11-20', city: 'ADANA', raceNo: 2, marker: 'tjk-new' }
  ];
  const merged = mergeArchiveRaces(archive, tjk);
  assert.deepEqual(merged.map((race) => race.marker), ['archive', 'tjk-new']);
});
