const test = require('node:test');
const assert = require('node:assert/strict');
const { createIndex, parseRaceTime, scoreForHorse, findHorseStarts } = require('./race-context');
const officialRows = (rows) => rows.map((row) => ({ ...row, sourceUrls: { tjk: 'https://www.tjk.org/TR/test' } }));

test('race times parse common TJK formats and reject malformed values', () => {
  assert.equal(parseRaceTime('1.24.32'), 84.32);
  assert.equal(parseRaceTime('1:24.32'), 84.32);
  assert.equal(parseRaceTime('1:24.5'), 84.5);
  assert.equal(parseRaceTime('1:24.05'), 84.05);
  assert.equal(parseRaceTime('58.40'), 58.4);
  assert.equal(parseRaceTime('1.65.20'), null);
  assert.equal(parseRaceTime('derecesiz'), null);
});

test('historical context ignores archive rows without a verified TJK source URL', () => {
  const index = createIndex([{
    race_date: '2026-11-01',
    city: 'Ankara',
    sourceUrls: { tjk: 'https://tjk.org.invalid/race' },
    program: { distance: 1400, surface: 'Kum', runners: [{ no: 1, name: 'KIR AT', jockey: 'Jokey A', weight: 58 }] },
    results: { runners: [{ no: 1, finishPosition: 1, time: '1.24.00' }] }
  }]);
  const scores = scoreForHorse(index, 'KIR AT', { city: 'Ankara', surface: 'Kum', distance: 1400, jockey: 'Jokey A', weight: 58 }, '2026-11-15');

  assert.equal(scores.venueFit, null);
  assert.equal(scores.jockeyFit, null);
  assert.equal(scores.distanceFit, null);
  assert.equal(scores.weightFit, null);
  assert.equal(scores.timePace, null);
});

test('historical time pace uses only prior same-surface races within 200 meters', () => {
  const archive = [
    { race_date: '2026-11-01', program: { distance: 1400, surface: 'Kum', runners: [{ no: 1, name: 'KIR AT' }] }, results: { runners: [{ no: 1, finishPosition: 1, time: '1.24.00' }] } },
    { race_date: '2026-11-05', program: { distance: 1500, surface: 'Kum', runners: [{ no: 1, name: 'KIR AT' }] }, results: { runners: [{ no: 1, finishPosition: 2, time: '1.30.00' }] } },
    { race_date: '2026-11-07', program: { distance: 1400, surface: 'Çim', runners: [{ no: 1, name: 'KIR AT' }] }, results: { runners: [{ no: 1, finishPosition: 1, time: '1.20.00' }] } },
    { race_date: '2026-11-20', program: { distance: 1400, surface: 'Kum', runners: [{ no: 1, name: 'KIR AT' }] }, results: { runners: [{ no: 1, finishPosition: 1, time: '1.10.00' }] } }
  ];
  const scores = scoreForHorse(createIndex(officialRows(archive)), 'KIR AT', { distance: 1400, surface: 'Kum' }, '2026-11-15');
  assert.equal(scores.timePace, 60);
  assert.deepEqual(scores.recentTime, { finishTime: '1.30.00', distance: 1500, date: '2026-11-05', surface: 'kum' });
});

test('context ratings use only earlier results and distinguish venue, weather, and track changes', () => {
  const archive = [
    { race_date: '2026-11-01', city: 'Ankara', program: { surface: 'Kum', weather: 'Yağmurlu', trackCondition: 'Islak', runners: [{ no: 1, name: 'KIR AT' }] }, results: { runners: [{ no: 1, finishPosition: 1 }] } },
    { race_date: '2026-11-02', city: 'Ankara', program: { surface: 'Kum', weather: 'Yağmurlu', trackCondition: 'Islak', surfaceChange: 'Çim yerine kum', runners: [{ no: 1, name: 'KIR AT' }] }, results: { runners: [{ no: 1, finishPosition: 2 }] } },
    { race_date: '2026-11-03', city: 'İzmir', program: { surface: 'Çim', weather: 'Güneşli', trackCondition: 'Normal', runners: [{ no: 1, name: 'KIR AT' }] }, results: { runners: [{ no: 1, finishPosition: 8 }] } }
  ];
  const index = createIndex(officialRows(archive));
  const scores = scoreForHorse(index, 'KIR AT', { city: 'Ankara', surface: 'Kum', weather: 'Yağmurlu', trackCondition: 'Islak' }, '2026-11-03');
  assert.ok(scores.venueFit > 50);
  assert.ok(scores.weatherFit > 50);
  assert.ok(scores.trackFit > 50);
  const noPriorScores = scoreForHorse(index, 'KIR AT', { city: 'Ankara', surface: 'Kum', weather: 'Yağmurlu', trackCondition: 'Islak' }, '2026-11-01');
  assert.equal(noPriorScores.venueFit, null);
  assert.equal(noPriorScores.jockeyFit, null);
  assert.equal(noPriorScores.distanceFit, null);
  assert.equal(noPriorScores.weightFit, null);
});

test('a first-time runner can use the jockeys earlier surface-and-distance record', () => {
  const archive = [
    { race_date: '2026-10-01', city: 'Ankara', program: { surface: 'Kum', distance: 1400, runners: [{ no: 1, name: 'OTHER HORSE', jockey: 'Jokey A' }] }, results: { runners: [{ no: 1, finishPosition: 1 }] } },
    { race_date: '2026-10-02', city: 'Ankara', program: { surface: 'Çim', distance: 1400, runners: [{ no: 1, name: 'OTHER HORSE 2', jockey: 'Jokey A' }] }, results: { runners: [{ no: 1, finishPosition: 1 }] } }
  ];
  const scores = scoreForHorse(createIndex(officialRows(archive)), 'FIRST TIMER', { city: 'Ankara', surface: 'Kum', distance: 1400, jockey: 'Jokey A' }, '2026-11-01');

  assert.ok(scores.jockeyFit > 50);
  assert.equal(scores.jockeyStarts, 1);
  assert.equal(scores.jockeyWins, 1);
  assert.equal(scores.jockeyHorsePairStarts, 0);
});

test('horse history learns jockey, distance, layoff, and carried-weight signals without future leakage', () => {
  const archive = [
    { race_date: '2026-10-01', city: 'Ankara', program: { distance: 1400, runners: [{ no: 1, name: 'KIR AT', jockey: 'Jokey A', weight: 58 }] }, results: { runners: [{ no: 1, finishPosition: 1 }] } },
    { race_date: '2026-10-29', city: 'Ankara', program: { distance: 1400, runners: [{ no: 1, name: 'KIR AT', jockey: 'Jokey A', weight: 57 }] }, results: { runners: [{ no: 1, finishPosition: 2 }] } },
    { race_date: '2026-11-20', city: 'Ankara', program: { distance: 1400, runners: [{ no: 1, name: 'KIR AT', jockey: 'Jokey A', weight: 58 }] }, results: { runners: [{ no: 1, finishPosition: 9 }] } }
  ];
  const scores = scoreForHorse(createIndex(officialRows(archive)), 'KIR AT', { jockey: 'Jokey A', distance: 1400, weight: 57, date: '2026-11-01' }, '2026-11-01');
  assert.ok(scores.jockeyFit > 50);
  assert.ok(scores.distanceFit > 50);
  assert.equal(scores.restDays, 3);
  // restFit tek yerde (scoring.restFitScore) hesaplanır; bağlam yalnızca gün sayısını verir.
  assert.equal(scores.restFit, undefined);
  assert.ok(scores.weightFit > 50);
});

test('experimental jockey-venue signal uses field-relative performance at the same track', () => {
  const archive = [
    { race_date: '2026-10-01', city: 'Ankara', program: { surface: 'Kum', runners: [{ no: 1, name: 'HORSE 1', jockey: 'Jokey A' }, { no: 2, name: 'RIVAL 1', jockey: 'Jokey B' }] }, results: { runners: [{ no: 1, finishPosition: 1 }, { no: 2, finishPosition: 2 }] } },
    { race_date: '2026-10-05', city: 'Ankara', program: { surface: 'Kum', runners: [{ no: 1, name: 'HORSE 2', jockey: 'Jokey A' }, { no: 2, name: 'RIVAL 2', jockey: 'Jokey B' }] }, results: { runners: [{ no: 1, finishPosition: 1 }, { no: 2, finishPosition: 2 }] } },
    { race_date: '2026-10-10', city: 'Ankara', program: { surface: 'Kum', runners: [{ no: 1, name: 'HORSE 3', jockey: 'Jokey A' }, { no: 2, name: 'RIVAL 3', jockey: 'Jokey B' }] }, results: { runners: [{ no: 1, finishPosition: 1 }, { no: 2, finishPosition: 2 }] } },
    { race_date: '2026-10-15', city: 'Ankara', program: { surface: 'Kum', runners: [{ no: 1, name: 'HORSE 4', jockey: 'Jokey A' }, { no: 2, name: 'RIVAL 4', jockey: 'Jokey B' }] }, results: { runners: [{ no: 1, finishPosition: 2 }, { no: 2, finishPosition: 1 }] } },
    { race_date: '2026-10-20', city: 'İzmir', program: { surface: 'Kum', runners: [{ no: 1, name: 'HORSE 5', jockey: 'Jokey A' }, { no: 2, name: 'RIVAL 5', jockey: 'Jokey B' }] }, results: { runners: [{ no: 1, finishPosition: 1 }, { no: 2, finishPosition: 2 }] } }
  ];
  const index = createIndex(officialRows(archive));
  const atAnkara = scoreForHorse(index, 'NEW HORSE', { city: 'Ankara', surface: 'Kum', jockey: 'Jokey A' }, '2026-11-01');
  const atBursa = scoreForHorse(index, 'NEW HORSE', { city: 'Bursa', surface: 'Kum', jockey: 'Jokey A' }, '2026-11-01');
  const atIzmir = scoreForHorse(index, 'NEW HORSE', { city: 'İzmir', surface: 'Kum', jockey: 'Jokey A' }, '2026-11-01');

  assert.equal(atAnkara.jockeyVenueStarts, 4);
  assert.equal(atAnkara.jockeyVenueWins, 3);
  assert.equal(atAnkara.jockeyVenueTop3, 4);
  assert.ok(atAnkara.jockeyVenueResidual > 0);
  assert.ok(atAnkara.jockeyVenueFit > 50);
  assert.equal(atAnkara.jockeyVenueStatus, 'venue-specific');
  assert.equal(atBursa.jockeyVenueFit, null);
  assert.equal(atBursa.jockeyVenueStatus, 'no-venue-sample');
  assert.ok(atIzmir.jockeyVenueResidual > 0);
  assert.ok(atIzmir.jockeyVenueFit > 50);
  assert.equal(atIzmir.jockeyVenueStatus, 'low-sample');
});

test('trainer record contributes when the jockey has no prior record', () => {
  const archive = officialRows([
    { race_date: '2026-10-01', city: 'Ankara', program: { surface: 'Kum', distance: 1400, runners: [{ no: 1, name: 'TRAINER HORSE A', trainer: 'ANT A' }] }, results: { runners: [{ no: 1, finishPosition: 1 }] } },
    { race_date: '2026-10-08', city: 'Ankara', program: { surface: 'Kum', distance: 1400, runners: [{ no: 1, name: 'TRAINER HORSE B', trainer: 'ANT A' }] }, results: { runners: [{ no: 1, finishPosition: 2 }] } },
    { race_date: '2026-10-15', city: 'Ankara', program: { surface: 'Kum', distance: 1400, runners: [{ no: 1, name: 'TRAINER HORSE C', trainer: 'ANT A' }] }, results: { runners: [{ no: 1, finishPosition: 1 }] } }
  ]);
  const scores = scoreForHorse(createIndex(archive), 'NEW HORSE', { city: 'Ankara', surface: 'Kum', distance: 1400, jockey: 'NEW JOCKEY', trainer: 'ANT A' }, '2026-11-01');

  assert.equal(scores.jockeyFit, scores.trainerFit);
  assert.ok(scores.trainerFit > 50);
  assert.equal(scores.trainerStarts, 3);
  assert.equal(scores.trainerWins, 2);
});

test('same-named venues do not mix horse performance across countries', () => {
  const archive = officialRows([
    { race_date: '2026-10-01', city: 'Springfield', country: 'Germany', program: { distance: 1400, surface: 'Turf', runners: [{ no: 1, name: 'TRAVELER' }] }, results: { runners: [{ no: 1, finishPosition: 1 }] } },
    { race_date: '2026-10-02', city: 'Springfield', countryCode: 'US', program: { distance: 1400, surface: 'Turf', runners: [{ no: 1, name: 'TRAVELER' }] }, results: { runners: [{ no: 1, finishPosition: 9 }] } }
  ]);
  const scores = scoreForHorse(createIndex(archive), 'TRAVELER', {
    city: 'Springfield', country: 'Almanya', countryCode: 'DE', surface: 'Turf', distance: 1400
  }, '2026-11-01');

  assert.ok(scores.venueFit > 55);
});

test('scores only verified prior starts with the exact tack and exposes horse history', () => {
  const archive = officialRows([
    { race_date: '2026-10-01', race_no: 4, city: 'Ankara', program: { distance: 1400, surface: 'Kum', runners: [{ no: 1, name: 'KIR AT', tack: ['KG', 'DB'], sire: 'SIRE ONE', origin: 'SIRE ONE - DAM ONE / BMS ONE' }, { no: 2, name: 'RIVAL A' }] }, results: { runners: [{ no: 1, finishPosition: 1, marginLengths: 0 }, { no: 2, finishPosition: 2, marginLengths: 1.5 }] } },
    { race_date: '2026-10-20', race_no: 2, city: 'Ankara', program: { distance: 1400, surface: 'Kum', runners: [{ no: 1, name: 'KIR AT', tack: ['SK'] }] }, results: { runners: [{ no: 1, finishPosition: 4, marginLengths: 3.5 }] } }
  ]);
  const index = createIndex(archive);
  const scores = scoreForHorse(index, 'KIR AT', { distance: 1400, surface: 'Kum', tack: ['KG', 'DB'] }, '2026-11-01');
  assert.equal(scores.tackStarts, 1);
  assert.ok(scores.tackFit > 50);
  assert.equal(scores.historicalStarts, 2);
  const history = findHorseStarts(index, 'KIR AT');
  assert.equal(history.length, 2);
  assert.equal(history[1].raceNo, 4);
  assert.equal(history[1].origin, 'SIRE ONE - DAM ONE / BMS ONE');
  assert.deepEqual(history[1].field.map((runner) => runner.name), ['KIR AT', 'RIVAL A']);
  assert.equal(scoreForHorse(index, 'NEW HORSE', { tack: ['KG'] }, '2026-11-01').tackFit, null);
});

test('a complete foreign racecard feeds horse history without a TJK source URL', () => {
  const foreignRow = {
    race_date: '2026-11-01',
    city: 'Ascot',
    race_no: 2,
    program: {
      countryCode: 'GB',
      country: 'United Kingdom',
      distance: 1600,
      surface: 'Turf',
      runners: [
        { no: 1, name: 'SEA BIRD', jockey: 'Jokey B', weight: 57 },
        { no: 2, name: 'NIGHT OWL', jockey: 'Jokey C', weight: 56 },
        { no: 3, name: 'GREY STONE', jockey: 'Jokey D', weight: 55 }
      ]
    },
    results: { runners: [{ no: 2, finishPosition: 1, time: '1.36.50' }, { no: 1, finishPosition: 2, time: '1.36.80' }, { no: 3, finishPosition: 3, time: '1.37.10' }] },
    sourceUrls: { source: 'https://www.racingpost.com/results/1' }
  };
  const index = createIndex([foreignRow]);
  const starts = findHorseStarts(index, 'NIGHT OWL', '2026-11-15');

  assert.equal(starts.length, 1);
  assert.equal(starts[0].place, 1);
  assert.equal(starts[0].country, 'gb', 'the start keeps its own country');
  assert.equal(starts[0].cityName, 'Ascot');
  const scores = scoreForHorse(index, 'NIGHT OWL', { city: 'Ascot', surface: 'Turf', distance: 1600 }, '2026-11-15');
  assert.equal(typeof scores.venueFit, 'number');
});

test('an incomplete foreign racecard is still refused', () => {
  const { trustedHistoricalSource } = require('./race-context');
  const base = {
    race_date: '2026-11-01',
    city: 'Ascot',
    program: { countryCode: 'GB', country: 'United Kingdom', runners: [{ no: 1, name: 'A' }, { no: 2, name: 'B' }] },
    results: { runners: [{ no: 2, finishPosition: 1 }, { no: 1, finishPosition: 2 }] },
    sourceUrls: {}
  };
  assert.equal(trustedHistoricalSource(base), true);
  assert.equal(trustedHistoricalSource({ ...base, results: { runners: [{ no: 2, finishPosition: 1 }] } }), false, 'a single finisher is not enough');
  assert.equal(trustedHistoricalSource({ ...base, results: { runners: [{ no: 2, finishPosition: 1 }, { no: 9, finishPosition: 2 }] } }), false, 'a result horse outside the program is refused');
  assert.equal(trustedHistoricalSource({ ...base, results: { runners: [{ no: 1, finishPosition: 1 }, { no: 2, finishPosition: 1 }] } }), false, 'two winners are refused');
  assert.equal(trustedHistoricalSource({ ...base, city: 'Ankara', program: { ...base.program, countryCode: '', country: '' } }), false, 'a Turkish race still needs a TJK source');
});

test('findHorseStarts never returns a same-day start', () => {
  const row = {
    race_date: '2026-11-15',
    race_no: 1,
    city: 'Ankara',
    countryCode: 'TR',
    program: { distance: 1400, surface: 'Kum', runners: [{ no: 1, name: 'SAME DAY', jockey: 'J' }] },
    results: { runners: [{ no: 1, finishPosition: 1, time: '1.25.00' }] },
    sourceUrls: { source: 'https://www.tjk.org/TR/yaris/Query/Data/AtKosu' }
  };
  const index = createIndex([row]);
  assert.equal(findHorseStarts(index, 'SAME DAY', '2026-11-15').length, 0);
  assert.equal(findHorseStarts(index, 'SAME DAY', '2026-11-16').length, 1);
});
