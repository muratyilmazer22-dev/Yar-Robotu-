// v301 — çapraz mesafe / eksik derece tahmini testleri.
const test = require('node:test');
const assert = require('node:assert/strict');
const estimate = require('./distance-time-estimate.js');
const parser = require('../parser.js');

const BULLETIN = [
  '1. Koşu 14.00 Maiden , 3 Yaşlı İngilizler, 1400 Kum',
  'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | Gny | AGF | St | KGS | s20 | En İyi D.',
  '1 | ARSIVLI AT | 3y d e | 56 | A.B | 60 | 231 | 3.20 | 30 | 2 | 20 | 15 |',
  '2 | SADECE HP | 3y d e | 56 | C.D | 50 | 456 | 5.10 | 20 | 5 | 25 | 10 |',
  '3 | DEREceli AT | 3y d e | 56 | E.F | 55 | 111 | 4.10 | 15 | 3 | 22 | 12 | 1.24.10'
].join('\n');

function parsedRace() {
  const parsed = parser.parseRacesDetailed(BULLETIN);
  assert.equal(parsed.races.length, 1);
  return parsed.races[0];
}

test('parseTimeToSeconds handles the bulletin formats', () => {
  assert.equal(estimate.parseTimeToSeconds('2.04.59'), 124.59);
  assert.equal(estimate.parseTimeToSeconds('1:02.15'), 62.15);
  assert.equal(estimate.parseTimeToSeconds('61,20'), 61.2);
  assert.equal(estimate.parseTimeToSeconds(''), null);
});

test('crossDistanceEstimate projects a pace from other distances and ignores the future', () => {
  const starts = [
    { date: '2026-11-01', distance: 1200, timePace: 61, surface: 'Kum' },
    { date: '2026-11-20', distance: 1600, timePace: 59, surface: 'Kum' },
    { date: '2026-12-30', distance: 1400, timePace: 40, surface: 'Kum' }
  ];
  const result = estimate.crossDistanceEstimate(starts, { distance: 1400, surface: 'Kum', date: '2026-12-17' });
  assert.ok(result);
  assert.equal(result.source, 'cross-distance');
  assert.equal(result.samples, 2);
  assert.ok(result.pace > 55 && result.pace < 63);
  assert.ok(result.confidence > 0 && result.confidence <= 1);
});

test('crossDistanceEstimate returns null without a usable record', () => {
  assert.equal(estimate.crossDistanceEstimate([], { distance: 1400, date: '2026-12-17' }), null);
  assert.equal(estimate.crossDistanceEstimate([{ date: '2026-12-30', distance: 1400, timePace: 60 }], { distance: 1400, date: '2026-12-17' }), null);
});

test('hpS20Estimate makes a high-HP horse faster than the field median', () => {
  const field = { hp: { median: 50, spread: 20 }, s20: { median: 15, spread: 10 } };
  const strong = estimate.hpS20Estimate({ hp: 70, s20: 25 }, 60, field);
  const weak = estimate.hpS20Estimate({ hp: 30, s20: 5 }, 60, field);
  assert.ok(strong.pace < 60);
  assert.ok(weak.pace > 60);
  assert.equal(strong.source, 'hp-s20');
  assert.equal(strong.confidence, 0.5);
});

test('hpS20Estimate returns null when neither HP nor s20 exists', () => {
  assert.equal(estimate.hpS20Estimate({}, 60, {}), null);
});

test('attachToRaces: archive record wins, HP/s20 fallback fills the rest, best-time horse is skipped', () => {
  const race = parsedRace();
  const starts = {
    'ARSIVLI AT': [{ date: '2026-11-01', distance: 1200, timePace: 58, surface: 'Kum' }]
  };
  const summary = estimate.attachToRaces([race], {
    raceDate: '2026-12-17',
    startsFor: (name) => starts[String(name).toUpperCase()] || []
  });
  assert.equal(summary.foreign, false);
  assert.equal(summary.crossDistance, 1);
  assert.ok(summary.hpS20 >= 1);
  const [archiveHorse, hpOnly, timed] = race.horses;
  assert.equal(archiveHorse.estimatedPaceSource, 'cross-distance');
  assert.equal(hpOnly.estimatedPaceSource, 'hp-s20');
  assert.equal(timed.estimatedTimePace, undefined, 'measured best time must not be replaced by an estimate');
  assert.ok(Number.isFinite(archiveHorse.estimatedTimeFit));
});

test('attachToRaces is a no-op for a foreign card', () => {
  const race = parsedRace();
  const summary = estimate.attachToRaces([race], { raceDate: '2026-12-17', foreign: true, startsFor: () => [] });
  assert.equal(summary.foreign, true);
  assert.equal(summary.horses, 0);
  assert.equal(race.horses[0].estimatedTimePace, undefined);
});

test('protectRanking returns the SAME array without estimates', () => {
  const race = parsedRace();
  const ranked = race.horses.map((horse, index) => ({ ...horse, score: 70 - index * 5, adjustedScore: 70 - index * 5, features: {}, coverage: 60 }));
  assert.equal(estimate.protectRanking(race, ranked, {}), ranked);
});

test('protectRanking applies a small delta only when timeFit is missing', () => {
  const race = parsedRace();
  const starts = {
    'ARSIVLI AT': [{ date: '2026-11-01', distance: 1200, timePace: 55, surface: 'Kum' }],
    'SADECE HP': [{ date: '2026-11-01', distance: 1200, timePace: 65, surface: 'Kum' }]
  };
  estimate.attachToRaces([race], { raceDate: '2026-12-17', startsFor: (name) => starts[String(name).toUpperCase()] || [] });
  const ranked = race.horses.map((horse, index) => ({
    ...horse,
    score: 60,
    adjustedScore: 60,
    features: { timeFit: index === 2 ? 80 : null },
    coverage: 60
  }));
  const result = estimate.protectRanking(race, ranked, {});
  assert.notEqual(result, ranked);
  const fast = result.find((horse) => horse.name === 'ARSIVLI AT');
  const slow = result.find((horse) => horse.name === 'SADECE HP');
  const measured = result.find((horse) => horse.name === 'DEREceli AT');
  assert.ok(fast.v301.estimatedTime.delta > 0);
  assert.ok(slow.v301.estimatedTime.delta < 0);
  assert.equal(measured.v301, undefined, 'a horse with a measured timeFit must not receive an estimate delta');
  assert.ok(Math.abs(result.reduce((sum, horse) => sum + horse.modelShare, 0) - 1) < 1e-9);
  assert.deepEqual(result.map((horse) => horse.name), estimate.protectRanking(race, ranked, {}).map((horse) => horse.name));
});

test('protectRanking can be disabled', () => {
  const race = parsedRace();
  estimate.attachToRaces([race], { raceDate: '2026-12-17', startsFor: () => [] });
  const ranked = race.horses.map((horse, index) => ({ ...horse, score: 60 - index, adjustedScore: 60 - index, features: {}, coverage: 60 }));
  assert.equal(estimate.protectRanking(race, ranked, { enabled: false }), ranked);
});
