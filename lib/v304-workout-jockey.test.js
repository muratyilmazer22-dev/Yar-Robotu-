// v304 — İdman Jokeyi = Yarış Jokeyi uyumu: isim normalizasyonu, idman eşleştirmesi,
// sınırlı sıralama katkısı ve Türkçe yorum kanıtı.
const test = require('node:test');
const assert = require('node:assert/strict');
const parser = require('../parser.js');
const scoring = require('../scoring.js');
const workout = require('./workout-bulletin.js');
const edge = require('./race-edge-protection.js');
const commentary = require('./race-commentary.js');

const BULLETIN = [
  '1. Koşu 14.00 --:-- Maiden , 1200 Çim',
  'N | At İsmi | Yaş | Orijin | Sıklet | Jokey | HP | Son 6 Y. | KGS | s20 | En İyi D. | Gny | AGF | St',
  '1 | TEST AT | 3y d e |  | 55 | B.M.MIRIK | 55 |  |  |  |  | 2.50 | 25 | 1',
  '2 | OTHER AT | 3y d e |  | 55 | H.AKYOL | 50 |  |  |  |  | 4.00 | 20 | 2',
  '3 | THIRD AT | 3y d e |  | 55 | GÖKH.GÖKÇE | 48 |  |  |  |  | 5.00 | 18 | 3',
  '4 | FOURTH AT | 3y d e |  | 55 | B.ÇETİN AP | 46 |  |  |  |  | 6.00 | 16 | 4'
].join('\n');

const WORKOUT = [
  'At No | At Adı | 1200m | 1000m | İdman Jokeyi | İdman Türü | İdman Tarihi',
  '1 | TEST AT | 1.12.00 | 1.00.00 | BEKİR MERT MIRIK | Galop | 15.12.2026',
  '2 | OTHER AT | 1.14.00 | 1.01.00 | HÜSEYİN ŞİMŞEK | Galop | 15.12.2026',
  '3 | THIRD AT | 1.15.00 | 1.02.00 | GÖKHAN GÖKÇE | Sprint | 15.12.2026',
  '4 | FOURTH AT | 1.16.00 | 1.03.00 | BARAN ÇETİN | Galop | 15.12.2026'
].join('\n');

function attachedRace() {
  const race = parser.parseRacesDetailed(BULLETIN).races[0];
  const summary = workout.attachToRaces([race], WORKOUT, { raceDate: '2026-12-17' });
  return { race, summary };
}

function ranked(race) {
  return scoring.analyzeBulletinRace(race, []);
}

test('v304: Turkish full names match abbreviated race jockeys and AP is ignored', () => {
  assert.equal(workout.jockeyNamesMatch('BEKİR MERT MIRIK', 'B.M.MIRIK'), true);
  assert.equal(workout.jockeyNamesMatch('GÖKHAN GÖKÇE', 'GÖKH.GÖKÇE'), true);
  assert.equal(workout.jockeyNamesMatch('HÜSEYİN AKYOL', 'H.AKYOL'), true);
  assert.equal(workout.jockeyNamesMatch('BARAN ÇETİN', 'B.ÇETİN AP'), true);
  assert.equal(workout.jockeyNamesMatch('E.AKPINAR', 'E.AKPINAR APApranti'), true);
  assert.equal(workout.jockeyNamesMatch('HÜSEYİN AKYOL', 'HÜSEYİN ŞİMŞEK'), false);
  assert.equal(workout.jockeyNamesMatch('HALİT GÖKÇE', 'GÖKHAN GÖKÇE'), false);
  assert.equal(workout.jockeyNamesMatch('', 'B.M.MIRIK'), false);
});

test('v304: attachToRaces records the idman jockey, type, distance, time and match flag', () => {
  const { race, summary } = attachedRace();
  assert.equal(summary.jockeyMatches, 3);
  const [testHorse, other, third, fourth] = race.horses;
  assert.equal(testHorse.workoutJockey, 'BEKİR MERT MIRIK');
  assert.equal(testHorse.jockeyWorkoutMatch, true);
  assert.equal(testHorse.workoutType, 'Galop');
  assert.equal(testHorse.workoutDistance, 1200);
  assert.equal(testHorse.workoutTime, '1.12.00');
  assert.equal(other.jockeyWorkoutMatch, false);
  assert.equal(third.jockeyWorkoutMatch, true);
  assert.equal(third.workoutType, 'Sprint');
  assert.equal(fourth.jockeyWorkoutMatch, true);
});

test('v304: matched Maiden horses get a capped, positive edge bonus; mismatches do not', () => {
  const { race } = attachedRace();
  const before = ranked(race);
  const after = edge.protectRanking(race, before, { weights: scoring.BASE_WEIGHTS });
  const byNumber = (list, number) => list.find((horse) => Number(horse.number) === number);
  const testAfter = byNumber(after, 1);
  const otherAfter = byNumber(after, 2);
  assert.ok(testAfter.score > byNumber(before, 1).score);
  assert.ok(testAfter.edgeProtection.jockeyWorkoutBonus > 0);
  assert.ok(testAfter.edgeProtection.jockeyWorkoutBonus <= workout.JOCKEY_BONUS_CAP.primary);
  assert.equal(testAfter.jockeyWorkoutMatch, true);
  assert.equal(otherAfter.score, byNumber(before, 2).score);
  assert.equal(otherAfter.edgeProtection.jockeyWorkoutBonus, undefined);
  assert.ok(after.edgeProtection.labels.some((label) => /idman-jokey uyumu/.test(label)));
});

test('v304: commentary prints the concrete jockey-workout evidence in race and coupon text', () => {
  const { race } = attachedRace();
  const after = edge.protectRanking(race, ranked(race), { weights: scoring.BASE_WEIGHTS });
  const summary = commentary.raceSummary(race, after);
  const horse = summary.horses.find((entry) => entry.number === 1);
  assert.match(horse.comment, /Son galobunu \(1200m 1\.12\.00\) yarış günü binecek jokeyi B\.M\.MIRIK bizzat yaptırmış/);
  assert.match(summary.plainText, /İdman-jokey uyumu: #1 TEST AT/);
  const coupon = { picks: [{ no: 1, count: 2, ranked: after }], columns: 2, total: 2.5 };
  const couponText = commentary.couponCommentary(coupon, [race]);
  assert.match(couponText.plainText, /Son galobunu \(1200m 1\.12\.00\)/);
});

test('v304: no workout block is a no-op and never invents a jockey match', () => {
  const race = parser.parseRacesDetailed(BULLETIN).races[0];
  const before = ranked(race);
  const after = edge.protectRanking(race, before, { weights: scoring.BASE_WEIGHTS });
  assert.deepEqual(after.map((horse) => horse.score), before.map((horse) => horse.score));
  assert.ok(after.every((horse) => horse.jockeyWorkoutMatch !== true));
  assert.equal(workout.protectRanking(race, before), before);
});

test('v304: stacked idman table matches all 94 active horses in the real v302 fixture', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const fixture = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'tjk-all-select-v302.txt'), 'utf8');
  const split = workout.splitWorkout(fixture);
  const races = parser.parseRacesDetailed(split.bulletin).races
    .map((race) => ({ ...race, horses: (race.horses || []).filter((horse) => horse.scratched !== true) }))
    .filter((race) => race.horses.length);
  const summary = workout.attachToRaces(races, split.workoutText, { raceDate: '2026-12-17' });
  assert.equal(summary.races, 9);
  assert.equal(summary.horses, 94);
  assert.equal(summary.jockeyMatches, 94);
  assert.ok(races.every((race) => race.horses.every((horse) => horse.jockeyWorkoutMatch === true)));
});
