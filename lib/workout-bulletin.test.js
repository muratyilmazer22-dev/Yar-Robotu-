// v301 — yapıştırılan idman (galop) verisi: ayrıştırma, hız endeksi ve eklemeli puan katmanı.
const test = require('node:test');
const assert = require('node:assert/strict');
const workout = require('./workout-bulletin.js');
const parser = require('../parser.js');

const BULLETIN = [
  '1. Koşu 14.00 Maiden , 3 Yaşlı İngilizler, 1400 Kum',
  'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | Gny | AGF | St | KGS | s20 | En İyi D.',
  '1 | HIZLI AT | 3y d e | 56 | A.B | 60 | 231 | 3.20 | 30 | 2 | 20 | 15 |',
  '2 | YAVAS AT | 3y d e | 56 | C.D | 50 | 456 | 5.10 | 20 | 5 | 25 | 10 |'
].join('\n');

const WORKOUT = [
  'At No | At Adı | 1400m | 1200m | 1000m | 800m | 600m | 400m | 200m | İdman Türü | İdman Tarihi',
  '1 | HIZLI AT | 1.24.10 | 1.11.20 | 59.10 | 47.20 | 35.10 | 23.10 | 11.20 | Galop | 15.12.2026',
  '2 | YAVAS AT | 1.30.50 | 1.17.40 | 1.04.10 | 51.30 | 38.20 | 25.10 | 12.20 | Galop | 15.12.2026'
].join('\n');

function parsedRace() {
  const parsed = parser.parseRacesDetailed(BULLETIN);
  assert.equal(parsed.races.length, 1);
  return parsed.races[0];
}

function rankedFrom(race) {
  return race.horses.map((horse, index) => ({
    ...horse,
    score: 70 - index * 5,
    adjustedScore: 70 - index * 5,
    features: {},
    coverage: 60,
    marketAgreement: 80
  }));
}

test('splitWorkout: explicit marker wins and keeps the bulletin intact', () => {
  const split = workout.splitWorkout(`${BULLETIN}${workout.MARKER}${WORKOUT}`);
  assert.equal(split.detected, 'marker');
  assert.equal(split.bulletin, BULLETIN);
  assert.match(split.workoutText, /^At No \| At Adı/);
});

test('splitWorkout: a pasted workout header is detected without the marker', () => {
  const split = workout.splitWorkout(`${BULLETIN}\n${WORKOUT}`);
  assert.equal(split.detected, 'header');
  assert.equal(split.bulletin, BULLETIN);
  assert.match(split.workoutText, /1400m/);
});

test('splitWorkout: a normal bulletin is never mistaken for a workout block', () => {
  const split = workout.splitWorkout(BULLETIN);
  assert.equal(split.detected, '');
  assert.equal(split.workoutText, '');
  assert.equal(split.bulletin, BULLETIN);
});

test('parseTime reads TJK workout formats and rejects placeholders', () => {
  assert.equal(workout.parseTime('2.04.59'), 124.59);
  assert.equal(workout.parseTime('2:04.59'), 124.59);
  assert.equal(workout.parseTime('1.02.15'), 62.15);
  assert.equal(workout.parseTime('61,20'), 61.2);
  assert.equal(workout.parseTime('1.02'), 62);
  assert.equal(workout.parseTime('-'), null);
  assert.equal(workout.parseTime(''), null);
});

test('parseWorkoutTable reads number, name, distances, type and date', () => {
  const table = workout.parseWorkoutTable(WORKOUT);
  assert.equal(table.rows.length, 2);
  const first = table.rows[0];
  assert.equal(first.no, 1);
  assert.equal(first.name, 'HIZLI AT');
  assert.equal(first.date, '2026-12-15');
  assert.equal(first.type, 'Galop');
  assert.equal(first.times[1400], 84.1);
  assert.equal(first.times[200], 11.2);
});

test('attachToRaces marks only matched horses and normalizes the speed index', () => {
  const race = parsedRace();
  const summary = workout.attachToRaces([race], WORKOUT, { raceDate: '2026-12-17' });
  assert.equal(summary.rows, 2);
  assert.equal(summary.races, 1);
  assert.equal(summary.horses, 2);
  assert.deepEqual(summary.matchedRaces, [1]);
  assert.deepEqual(summary.missingRaces, []);
  const [fast, slow] = race.horses;
  assert.equal(fast.workoutSource, 'paste');
  assert.equal(slow.workoutSource, 'paste');
  assert.ok(fast.workoutFit > slow.workoutFit);
  assert.equal(fast.workoutComparable, true);
  assert.equal(fast.workoutType, 'Galop');
  assert.equal(fast.workoutRecencyDays, 2);
});

test('attachToRaces is a no-op for a foreign card', () => {
  const race = parsedRace();
  const summary = workout.attachToRaces([race], WORKOUT, { raceDate: '2026-12-17', foreign: true });
  assert.equal(summary.foreign, true);
  assert.equal(summary.horses, 0);
  assert.equal(race.horses[0].workoutFit, undefined);
});

test('attachToRaces leaves unmatched horses untouched (no invented data)', () => {
  const race = parsedRace();
  const partialWorkout = [
    'At No | At Adı | 1400m | İdman Tarihi',
    '1 | HIZLI AT | 1.24.10 | 15.12.2026'
  ].join('\n');
  const summary = workout.attachToRaces([race], partialWorkout, { raceDate: '2026-12-17' });
  assert.equal(summary.horses, 1);
  assert.equal(race.horses[0].workoutFit, 50);
  assert.equal(race.horses[1].workoutFit, undefined);
  // Tek at eşleştiğinde saha karşılaştırması yok: nötr 50 ve bonus yok.
  assert.equal(race.horses[0].workoutComparable, false);
  assert.equal(workout.workoutBonus(race.horses[0], race).points, 0);
});

test('workoutBonus: Maiden/Şartlı 1 with missing best time uses the primary cap', () => {
  const race = parsedRace();
  workout.attachToRaces([race], WORKOUT, { raceDate: '2026-12-17' });
  const bonus = workout.workoutBonus(race.horses[0], race);
  assert.equal(bonus.profile, 'primary');
  assert.ok(bonus.points > 0);
  assert.ok(bonus.points <= workout.BONUS_CAP.primary);
});

test('workoutBonus: a non-maiden race uses the smaller secondary cap', () => {
  const race = parsedRace();
  race.type = 'Handikap';
  race.raceType = 'Handikap 15';
  race.title = 'Handikap 15';
  workout.attachToRaces([race], WORKOUT, { raceDate: '2026-12-17' });
  const bonus = workout.workoutBonus(race.horses[0], race);
  assert.equal(bonus.profile, 'secondary');
  assert.ok(bonus.points <= workout.BONUS_CAP.secondary);
});

test('protectRanking returns the SAME array when no horse has pasted workout data', () => {
  const race = parsedRace();
  const ranked = rankedFrom(race);
  const result = workout.protectRanking(race, ranked, {});
  assert.equal(result, ranked);
});

test('protectRanking applies a bounded delta, recomputes modelShare and stays deterministic', () => {
  const race = parsedRace();
  workout.attachToRaces([race], WORKOUT, { raceDate: '2026-12-17' });
  const ranked = rankedFrom(race);
  const first = workout.protectRanking(race, ranked, {});
  const second = workout.protectRanking(race, ranked, {});
  assert.notEqual(first, ranked);
  assert.deepEqual(first.map((horse) => horse.name), second.map((horse) => horse.name));
  assert.equal(first[0].name, 'HIZLI AT');
  assert.ok(first[0].score > ranked[0].score);
  assert.ok(first[0].v301.workout.delta > 0);
  const shareTotal = first.reduce((sum, horse) => sum + horse.modelShare, 0);
  assert.ok(Math.abs(shareTotal - 1) < 1e-9);
  assert.ok(first.every((horse) => horse.score >= 0 && horse.score <= 100));
});

test('protectRanking can be disabled and leaves the ranking byte-identical', () => {
  const race = parsedRace();
  workout.attachToRaces([race], WORKOUT, { raceDate: '2026-12-17' });
  const ranked = rankedFrom(race);
  assert.equal(workout.protectRanking(race, ranked, { enabled: false }), ranked);
});

test('workout rows with a future date are ignored (no leakage)', () => {
  const race = parsedRace();
  const future = [
    'At No | At Adı | 1400m | İdman Tarihi',
    '1 | HIZLI AT | 1.20.00 | 20.12.2026',
    '2 | YAVAS AT | 1.30.00 | 20.12.2026'
  ].join('\n');
  const summary = workout.attachToRaces([race], future, { raceDate: '2026-12-17' });
  assert.equal(summary.horses, 0);
  assert.equal(race.horses[0].workoutFit, undefined);
});

test('a workout row never matches another race by number alone', () => {
  const races = [
    { no: 1, distance: 1400, horses: [{ number: 1, name: 'HIZLI AT' }] },
    { no: 2, distance: 1400, horses: [{ number: 1, name: 'BASKA AT' }] }
  ];
  const table = workout.parseWorkoutTable([
    'At No | At Adı | 1400m | İdman Tarihi',
    '1 | HIZLI AT | 1.28.10 | 15.12.2026'
  ].join('\n'));
  const match = workout.matchRaces(races, table.rows, { raceDate: '2026-12-17' });
  assert.deepEqual(match.matchedRaces, [1]);
  assert.deepEqual(match.missingRaces, [2]);
});

test('attachToRaces matches by name only and leaves a same-number other horse untouched', () => {
  const races = [
    { no: 1, distance: 1400, horses: [{ number: 1, name: 'HIZLI AT' }, { number: 2, name: 'YAVAS AT' }] },
    { no: 2, distance: 1400, horses: [{ number: 1, name: 'BASKA AT' }] }
  ];
  const summary = workout.attachToRaces(races, [
    'At No | At Adı | 1400m | İdman Tarihi',
    '1 | HIZLI AT | 1.28.10 | 15.12.2026'
  ].join('\n'), { raceDate: '2026-12-17' });
  assert.equal(summary.horses, 1);
  assert.equal(races[1].horses[0].workoutFit, undefined);
  assert.equal(races[0].horses[0].workoutSource, 'paste');
});
