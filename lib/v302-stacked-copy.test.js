// v302 — TJK "Tümünü Seç" tek kutu: İdman tablosu + Standart Bülten altlı-üstlü.
//
// Fikstür: gerçek İstanbul 2026-11-15 bülten satırları (1–6) + aynı satırların 7–9 kopyası,
// TJK'nın 9 koşuluk İdman Bilgileri tablosu, menü/bahis gürültüsü ve En İyi D.→Gny satır kırılması.
// Kopya koşular yalnızca iki Altılı havuzunu (1–6 ve 4–9) aynı fikstürde sınamak içindir.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const ekuri = require('./ekuri.js');
const protection = require('./coupon-protection.js');
const workout = require('./workout-bulletin.js');
const status = require('./bulletin-status.js');

const ROOT = path.join(__dirname, '..');
const FIXTURE = fs.readFileSync(path.join(ROOT, 'fixtures/tjk-all-select-v302.txt'), 'utf8');
const RACE_DATE = '2026-12-17';
const UNIT = 1.25;

function activeRaces(races) {
  return races
    .map((race) => ({ ...race, horses: (race.horses || []).filter((horse) => horse.scratched !== true) }))
    .filter((race) => race.horses.length);
}
function planFor(races, budget) {
  const rankings = races.map((race) => scoring.analyzeBulletinRace(race, []));
  const legs = races.map((race, index) => protection.buildLeg(race, ekuri.selectionUnits(rankings[index]), { marketFirst: true }));
  const picks = protection.legsToPicks(legs);
  return { picks, planned: protection.planCoupon(picks, budget, UNIT, 'auto', {}) };
}

test('the + İdman Yapıştır button is gone; the single-box strip remains', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(ROOT, 'script.js'), 'utf8');
  assert.doesNotMatch(html, /pasteWorkoutButton/);
  assert.doesNotMatch(html, /\+ İdman Yapıştır/);
  assert.doesNotMatch(script, /pasteWorkoutButton/);
  assert.match(html, /id="bultenDogrulamaSeridi"/);
});

test('workout-first stacked copy is split by table signature, not by position', () => {
  const split = workout.splitWorkout(FIXTURE);
  assert.equal(split.detected, 'header');
  assert.equal(split.stacked, true);
  assert.equal(split.order, 'workout-first');
  assert.match(split.bulletin, /^1\. Koşu/);
  assert.match(split.bulletin, /\| Sıklet \| Jokey \| HP \|/);
  assert.doesNotMatch(split.bulletin, /At No \| At Adı \| 2200m/);
  assert.match(split.workoutText, /At No \| At Adı \| 2200m/);
  assert.doesNotMatch(split.workoutText, /\| Sıklet \| Jokey \|/);
  assert.doesNotMatch(split.bulletin, /KURUMSAL|YARIŞSEVER|SABİT İLK 2|Beyaz Masa/);
  assert.doesNotMatch(split.bulletin, /^GANYAN$/m);
  assert.doesNotMatch(split.workoutText, /KURUMSAL|YARIŞSEVER|GANYAN|SABİT İLK 2|Beyaz Masa/);
});

test('bulletin-first stacked copy gives the same tables', () => {
  const first = workout.splitWorkout(FIXTURE);
  const reverse = workout.splitWorkout(`${first.bulletin}\n${first.workoutText}`);
  assert.equal(reverse.stacked, true);
  assert.equal(reverse.order, 'bulletin-first');
  assert.equal(reverse.bulletin, first.bulletin);
  assert.equal(reverse.workoutText, first.workoutText);
});

test('Sıklet, HP, Son 6, KGS, s20, AGF, Gny and En İyi D. survive the split and line break', () => {
  const split = workout.splitWorkout(FIXTURE);
  const parsed = parser.parseRacesDetailed(split.bulletin);
  assert.equal(parsed.warnings.length, 0);
  assert.equal(parsed.races.length, 9);
  const first = parsed.races[0].horses[0];
  assert.equal(first.no, 10);
  assert.equal(first.name, 'ÜSTÜNSOY');
  assert.equal(first.weight, 56);
  assert.equal(first.handicapPoints, 55);
  assert.equal(first.form, '231');
  assert.equal(first.daysSinceLastRace, 20);
  assert.equal(first.s20, 15);
  assert.equal(first.bestTime, '1.39.29');
  assert.equal(first.odds, 1.65);
  assert.equal(first.agf, 12);
  assert.equal(first.programStartNumber, 3);
});

test('(Koşmaz) is flagged and excluded from the active field', () => {
  const split = workout.splitWorkout(FIXTURE);
  const parsed = parser.parseRacesDetailed(split.bulletin);
  const scratched = parsed.races.flatMap((race) => race.horses).filter((horse) => horse.scratched);
  assert.equal(scratched.length, 1);
  assert.equal(scratched[0].name, 'TEST AT');
  assert.equal(scratched[0].no, 99);
  const active = activeRaces(parsed.races);
  assert.equal(active.reduce((sum, race) => sum + race.horses.length, 0), 94);
  assert.ok(active.every((race) => race.horses.every((horse) => horse.name !== 'TEST AT')));
});

test('the workout table matches all nine races by name and never by number alone', () => {
  const split = workout.splitWorkout(FIXTURE);
  const parsed = parser.parseRacesDetailed(split.bulletin);
  const table = workout.parseWorkoutTable(split.workoutText);
  assert.equal(table.rows.length, 94);
  assert.equal(table.distances.length, 11);
  const active = activeRaces(parsed.races);
  const match = workout.matchRaces(active, table.rows, { raceDate: RACE_DATE });
  assert.deepEqual(match.matchedRaces, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(match.missingRaces, []);
  assert.equal([...match.matches.values()].reduce((sum, entries) => sum + entries.length, 0), 94);
  const summary = workout.attachToRaces(active, split.workoutText, { raceDate: RACE_DATE });
  assert.equal(summary.races, 9);
  assert.equal(summary.horses, 94);
  assert.equal(summary.missingRaces.length, 0);
  assert.ok(active[0].horses[0].workoutFit > 0);
});

test('the live status strip reports the stacked bulletin and workout in one line', () => {
  const split = workout.splitWorkout(FIXTURE);
  const parsed = parser.parseRacesDetailed(split.bulletin);
  const table = workout.parseWorkoutTable(split.workoutText);
  const active = activeRaces(parsed.races);
  const match = workout.matchRaces(active, table.rows, { raceDate: RACE_DATE });
  const inspection = status.inspect({
    parsed,
    bulletinText: split.bulletin,
    workoutText: split.workoutText,
    workoutSummary: {
      foreign: false,
      rows: table.rows.length,
      races: match.matchedRaces.length,
      horses: [...match.matches.values()].reduce((sum, entries) => sum + entries.length, 0),
      matchedRaces: match.matchedRaces,
      missingRaces: match.missingRaces
    }
  });
  assert.equal(inspection.raceCount, 9);
  assert.equal(inspection.horseCount, 94);
  assert.equal(inspection.workout.races, 9);
  assert.equal(inspection.workout.horses, 94);
  assert.deepEqual(inspection.workout.missingRaces, []);
  assert.deepEqual(inspection.workoutMissing, []);
  assert.deepEqual(inspection.truncations, []);
});

test('both Altılı coupons build from the same stacked text, without the scratched horse', () => {
  const split = workout.splitWorkout(FIXTURE);
  const races = activeRaces(parser.parseRacesDetailed(split.bulletin).races);
  for (const [label, slice] of [['1. Altılı', races.slice(0, 6)], ['2. Altılı', races.slice(3, 9)]]) {
    const { picks, planned } = planFor(slice, 300);
    assert.equal(picks.length, 6, `${label} altı ayak olmalı`);
    assert.equal(planned.ok, true, `${label}: ${planned.error || ''}`);
    assert.equal(planned.verification.ok, true, `${label} doğrulama`);
    assert.equal(planned.plan.columns, planned.plan.counts.reduce((product, count) => product * count, 1));
    assert.ok(Math.abs(planned.plan.columns * UNIT - planned.plan.total) < 0.011);
    assert.ok(planned.plan.total <= 300 + 1e-9);
    assert.ok(picks.every((pick) => pick.ranked.every((unitPick) => unitPick.name !== 'TEST AT')));
  }
});
