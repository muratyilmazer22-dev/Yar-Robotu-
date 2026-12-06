const test = require('node:test');
const assert = require('node:assert/strict');
const { createIndex, horseInsights, headToHeadAgainstField, scoreHorseJockeyPair, scoreAgainstField, repeatedJockeysAcrossLegs, canonicalRaceClass } = require('./race-relations');

function row(date, runners, places) {
  return {
    race_date: date,
    program: { runners },
    results: { runners: runners.map((runner, index) => ({ horseNumber: runner.horseNumber, finishPosition: places[index] })) }
  };
}

test('reads both archive row shapes so server training does not lose every prior start', () => {
  const camelRow = {
    raceDate: '2026-10-01',
    program: { runners: [{ name: 'AT A', horseNumber: 1 }, { name: 'AT B', horseNumber: 2 }] },
    results: { runners: [{ horseNumber: 1, finishPosition: 1 }, { horseNumber: 2, finishPosition: 2 }] }
  };
  const race = { date: '2026-11-01', horses: [{ name: 'AT A' }, { name: 'AT B' }] };

  assert.ok(scoreAgainstField(race, race.horses[0], createIndex([camelRow]), race.date) > 50);
  assert.ok(scoreAgainstField(race, race.horses[1], createIndex([camelRow]), race.date) < 50);
});

test('does not read race distance as a class level', () => {
  assert.equal(canonicalRaceClass('Handikap 1400 Kum'), 'handikap-');
  assert.equal(canonicalRaceClass('Handikap 15 1400 Kum'), 'handikap-13-15');
});

test('counts only earlier starts for the same horse-jockey pairing and head-to-head rival', () => {
  const archive = [
    row('2026-10-01', [
      { name: 'ŞAHİN KIZI', horseNumber: 1, jockey: 'AYŞE JOKEY' },
      { name: 'KARA YEL', horseNumber: 2, jockey: 'BAŞKA JOKEY' }
    ], [1, 2]),
    row('2026-11-20', [
      { name: 'ŞAHİN KIZI', horseNumber: 4, jockey: 'AYŞE JOKEY' },
      { name: 'KARA YEL', horseNumber: 5, jockey: 'BAŞKA JOKEY' }
    ], [2, 1])
  ];
  const race = { no: 1, horses: [{ name: 'Sahin Kizi', jockey: 'Ayşe Jokey' }, { name: 'Kara Yel' }] };
  const insights = horseInsights(race, race.horses[0], archive, '2026-11-23');

  assert.deepEqual(insights.jockey, { available: true, starts: 2, wins: 1, topThree: 2 });
  assert.deepEqual(insights.headToHead, { name: 'KARA YEL', meetings: 2, ahead: 1 });
});

test('scores prior horse-jockey pairing by the same race class without future leakage', () => {
  const archive = [
    { ...row('2026-10-01', [
      { name: 'AT A', horseNumber: 1, jockey: 'JOKEY A' },
      { name: 'AT B', horseNumber: 2, jockey: 'JOKEY B' }
    ], [1, 2]), program: { raceType: 'Açık-3 (G3)', runners: [
      { name: 'AT A', horseNumber: 1, jockey: 'JOKEY A' },
      { name: 'AT B', horseNumber: 2, jockey: 'JOKEY B' }
    ] } },
    { ...row('2026-10-02', [{ name: 'AT A', horseNumber: 3, jockey: 'JOKEY A' }], [1]), program: { raceType: 'Maiden', runners: [{ name: 'AT A', horseNumber: 3, jockey: 'JOKEY A' }] } },
    { ...row('2026-11-23', [{ name: 'AT A', horseNumber: 4, jockey: 'JOKEY A' }], [1]), program: { raceType: 'KV-8', runners: [{ name: 'AT A', horseNumber: 4, jockey: 'JOKEY A' }] } }
  ];
  const pair = scoreHorseJockeyPair(archive, { name: 'AT A', jockey: 'JOKEY A' }, 'Açık-3 (G3)', '2026-11-23');

  assert.deepEqual(pair, { score: 62.5, starts: 1, wins: 1, topThree: 1 });
  assert.equal(scoreHorseJockeyPair(archive, { name: 'AT A', jockey: 'JOKEY A' }, 'Maiden', '2026-11-23').starts, 1);
  assert.equal(scoreHorseJockeyPair(archive, { name: 'AT A', jockey: 'JOKEY A' }, 'KV-8', '2026-11-23'), null);
});

test('scores prior head-to-head finishes against the current field without future leakage', () => {
  const archive = [
    row('2026-10-01', [
      { name: 'AT A', horseNumber: 1, jockey: 'JOKEY A' },
      { name: 'AT B', horseNumber: 2, jockey: 'JOKEY B' }
    ], [1, 2]),
    row('2026-10-02', [
      { name: 'AT A', horseNumber: 3, jockey: 'JOKEY A' },
      { name: 'AT B', horseNumber: 4, jockey: 'JOKEY B' }
    ], [1, 2]),
    row('2026-11-23', [
      { name: 'AT A', horseNumber: 5, jockey: 'JOKEY A' },
      { name: 'AT B', horseNumber: 6, jockey: 'JOKEY B' }
    ], [2, 1])
  ];
  const race = { date: '2026-11-23', horses: [{ name: 'AT A' }, { name: 'AT B' }] };
  const index = createIndex(archive);

  assert.ok(scoreAgainstField(race, race.horses[0], index, race.date) > 50);
  assert.ok(scoreAgainstField(race, race.horses[1], index, race.date) < 50);
  assert.equal(scoreAgainstField({ horses: [{ name: 'AT A' }] }, race.horses[0], index, race.date), null);
});

test('reports measured head-to-head beaten-margin advantage and detected tack changes', () => {
  const archive = [
    {
      race_date: '2026-10-01',
      program: { runners: [
        { name: 'AT A', horseNumber: 1, tack: ['KG'] },
        { name: 'AT B', horseNumber: 2, tack: ['SK'] }
      ] },
      results: { runners: [
        { horseNumber: 1, finishPosition: 1, marginLengths: 0 },
        { horseNumber: 2, finishPosition: 2, marginLengths: 2 }
      ] }
    }
  ];
  const race = { horses: [{ name: 'AT A', tack: ['DB'] }, { name: 'AT B' }] };
  const insight = horseInsights(race, race.horses[0], createIndex(archive), '2026-11-01');
  assert.equal(insight.headToHead.averageMarginAdvantage, 2);
  assert.ok(scoreAgainstField(race, race.horses[0], createIndex(archive), '2026-11-01') > 50);
  assert.ok(scoreAgainstField(race, race.horses[1], createIndex(archive), '2026-11-01') < 50);
  assert.equal(insight.tack.changesSinceLastStart, true);
  assert.equal(insight.tack.lastRecorded, 'kg');
});

test('excludes same-day results and counts recurring jockeys by distinct legs', () => {
  const race = { no: 1, horses: [{ name: 'AT', jockey: 'Jokey' }] };
  const sameDay = row('2026-11-23', [{ name: 'AT', horseNumber: 1, jockey: 'Jokey' }], [1]);
  assert.equal(horseInsights(race, race.horses[0], [sameDay], '2026-11-23').jockey.starts, 0);
  assert.equal(repeatedJockeysAcrossLegs([
    { no: 1, horses: [{ jockey: 'Jokey' }, { jockey: '' }] },
    { no: 2, horses: [{ jockey: 'JOKEY' }] },
    { no: 3, horses: [{ jockey: 'Başka' }] }
  ]), 1);
});

test('lists every current rival with rematch record, last meeting, and measured margin', () => {
  const archive = [
    {
      race_date: '2026-10-01',
      program: { runners: [
        { name: 'AT A', horseNumber: 1 },
        { name: 'AT B', horseNumber: 2 },
        { name: 'AT C', horseNumber: 3 }
      ] },
      results: { runners: [
        { horseNumber: 1, finishPosition: 1, marginLengths: 0 },
        { horseNumber: 2, finishPosition: 2, marginLengths: 2 },
        { horseNumber: 3, finishPosition: 3, marginLengths: 4 }
      ] }
    },
    {
      race_date: '2026-10-15',
      program: { runners: [
        { name: 'AT A', horseNumber: 4 },
        { name: 'AT B', horseNumber: 5 }
      ] },
      results: { runners: [
        { horseNumber: 4, finishPosition: 2, marginLengths: 1 },
        { horseNumber: 5, finishPosition: 1, marginLengths: 0 }
      ] }
    }
  ];
  const race = { date: '2026-11-23', horses: [{ name: 'AT A' }, { name: 'AT B' }, { name: 'AT C' }] };
  const rivals = headToHeadAgainstField(race, race.horses[0], createIndex(archive), race.date);

  assert.deepEqual(rivals.map(({ name, meetings, ahead, behind, rematch, lastMeeting }) => ({ name, meetings, ahead, behind, rematch, lastMeeting })), [
    {
      name: 'AT B', meetings: 2, ahead: 1, behind: 1, rematch: true,
      lastMeeting: { date: '2026-10-15', selfPlace: 2, rivalPlace: 1, selfMargin: 1, rivalMargin: 0 }
    },
    {
      name: 'AT C', meetings: 1, ahead: 1, behind: 0, rematch: true,
      lastMeeting: { date: '2026-10-01', selfPlace: 1, rivalPlace: 3, selfMargin: 0, rivalMargin: 4 }
    }
  ]);
  assert.equal(rivals[0].averageMarginAdvantage, 0.5);
  assert.equal(rivals[1].averageMarginAdvantage, 4);
  assert.deepEqual(headToHeadAgainstField({ horses: [{ name: 'AT A' }] }, { name: 'AT A' }, createIndex(archive), '2026-11-23'), []);
});

test('reports absent jockeys and historical evidence without inventing results', () => {
  const race = { no: 1, horses: [{ name: 'Yeni At', jockey: '' }] };
  assert.deepEqual(horseInsights(race, race.horses[0], [], '2026-11-23'), {
    jockey: { available: false, starts: 0, wins: 0, topThree: 0 },
    headToHead: null
  });
});
