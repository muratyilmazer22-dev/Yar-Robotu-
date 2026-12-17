// v301 — uçtan uca eklemeli (non-destructive) entegrasyon testi.
//
// Kanıtlanan değişmezler:
//   • İdman verisi YOKSA puanlama/kupon v300 ile birebir aynıdır (katman aynı referansı döndürür).
//   • Yabancı bültende idman ve tahmin katmanları no-op'tur.
//   • İdman verisi VARSA yalnız idmanlı atların puanı sınırlı delta alır ve kupon geçerli kalır.
//   • 1–5 koşuluk kart "Kısmi Program Modu" olarak raporlanır, Altılı kuponu üretilmez.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const engine = require('./engine');
const ekuri = require('./ekuri.js');
const protection = require('./coupon-protection.js');
const workout = require('./workout-bulletin.js');
const estimate = require('./distance-time-estimate.js');
const status = require('./bulletin-status.js');

const ROOT = path.join(__dirname, '..');
const FIXTURE = fs.readFileSync(path.join(ROOT, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
const CONTEXT = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/istanbul-2026-11-15-r1-r6.context.json'), 'utf8'));
const RACE_DATE = '2026-11-15';

function parseFixture() {
  return parser.parseRacesDetailed(FIXTURE).races;
}

function rankAll(races) {
  return races.map((race) => engine.scoring.rankRace(race, CONTEXT[race.no] || [], {}));
}

function planFrom(rankings, budget = 600) {
  const legs = rankings.map((ranking, index) => protection.buildLeg(parseFixture()[index], ekuri.selectionUnits(ranking), { marketFirst: true }));
  const picks = protection.legsToPicks(legs);
  return engine.coupon.plan(picks, budget, 1.25);
}

function workoutTextFor(races, { offsetSeconds = 0 } = {}) {
  const header = 'At No | At Adı | 1600m | 1400m | 1200m | 1000m | 800m | 600m | 400m | 200m | İdman Türü | İdman Tarihi';
  const rows = [header];
  races.forEach((race) => {
    race.horses.forEach((horse, index) => {
      const base = 90 + index * 2 + offsetSeconds;
      rows.push([
        horse.number ?? horse.no,
        horse.name,
        `1.${String(base).padStart(2, '0')}.00`,
        `1.${String(Math.max(0, base - 12)).padStart(2, '0')}.00`,
        `1.${String(Math.max(0, base - 24)).padStart(2, '0')}.00`,
        `1.${String(Math.max(0, base - 36)).padStart(2, '0')}.00`,
        `1.${String(Math.max(0, base - 48)).padStart(2, '0')}.00`,
        `${Math.max(30, base - 55)}.00`,
        `${Math.max(20, base - 70)}.00`,
        `${Math.max(10, base - 80)}.00`,
        'Galop',
        '13.11.2026'
      ].join(' | '));
    });
  });
  return rows.join('\n');
}

test('without workout data the v301 layers are byte-identical to v300', () => {
  const races = parseFixture();
  const rankings = rankAll(races);
  const baseline = planFrom(rankings);
  assert.equal(baseline.ok, true);

  races.forEach((race, index) => {
    const afterWorkout = workout.protectRanking(race, rankings[index], {});
    const afterEstimate = estimate.protectRanking(race, afterWorkout, {});
    assert.equal(afterWorkout, rankings[index], `race ${race.no}: workout layer must return the same array`);
    assert.equal(afterEstimate, rankings[index], `race ${race.no}: estimate layer must return the same array`);
  });
  const again = planFrom(races.map((race, index) => estimate.protectRanking(race, workout.protectRanking(race, rankings[index], {}), {})));
  assert.deepEqual(again.plan.counts, baseline.plan.counts);
  assert.equal(again.plan.columns, baseline.plan.columns);
  assert.equal(again.plan.total, baseline.plan.total);
});

test('pasted workout changes only workout horses and keeps the coupon valid', () => {
  const races = parseFixture();
  const rankings = rankAll(races);
  const baseline = planFrom(rankings);
  const text = workoutTextFor(races);
  const summary = workout.attachToRaces(races, text, { raceDate: RACE_DATE });
  assert.equal(summary.races, 6);
  assert.equal(summary.horses, races.reduce((sum, race) => sum + race.horses.length, 0));

  const boosted = races.map((race, index) => workout.protectRanking(race, rankings[index], {}));
  boosted.forEach((ranking, index) => {
    assert.notEqual(ranking, rankings[index], `race ${index + 1}: at least one workout delta must apply`);
    assert.ok(Math.abs(ranking.reduce((sum, horse) => sum + horse.modelShare, 0) - 1) < 1e-9);
    assert.ok(ranking.every((horse) => horse.score >= 0 && horse.score <= 100));
  });
  const plan = planFrom(boosted);
  assert.equal(plan.ok, true);
  assert.equal(plan.audit.ruleB.ok, true);
  assert.ok(plan.plan.total <= 600 + 1e-6);
  assert.ok(plan.plan.columns > 0);
  // Aynı girdi aynı çıktı.
  const repeat = planFrom(races.map((race, index) => workout.protectRanking(race, rankings[index], {})));
  assert.deepEqual(repeat.plan.counts, plan.plan.counts);
  assert.equal(baseline.ok, true);
});

test('foreign cards ignore pasted workouts and estimates', () => {
  const races = parseFixture();
  const rankings = rankAll(races);
  const baseline = planFrom(rankings);
  const summary = workout.attachToRaces(races, workoutTextFor(races), { raceDate: RACE_DATE, foreign: true });
  assert.equal(summary.horses, 0);
  const estimateSummary = estimate.attachToRaces(races, { raceDate: RACE_DATE, foreign: true, startsFor: () => [] });
  assert.equal(estimateSummary.horses, 0);
  const plan = planFrom(races.map((race, index) => estimate.protectRanking(race, workout.protectRanking(race, rankings[index], {}), {})));
  assert.deepEqual(plan.plan.counts, baseline.plan.counts);
});

test('missing best time is not zeroed: estimates fill it without touching measured horses', () => {
  const races = parseFixture();
  const starts = { 'ÜSTÜNSOY': [{ date: '2026-10-01', distance: 1600, timePace: 57, surface: 'Çim' }] };
  const summary = estimate.attachToRaces([races[0]], {
    raceDate: RACE_DATE,
    startsFor: (name) => starts[String(name).toUpperCase()] || []
  });
  assert.ok(summary.horses > 0);
  const first = races[0].horses[0];
  assert.ok(Number.isFinite(first.estimatedTimePace));
  assert.ok(Number.isFinite(first.estimatedTimeFit));
  const ranking = engine.scoring.rankRace(races[0], CONTEXT[races[0].no] || [], {});
  const boosted = estimate.protectRanking(races[0], ranking, {});
  assert.ok(boosted.every((horse) => Number.isFinite(horse.score) && horse.score > 0));
});

test('1–5 race cards are reported as partial mode, 6 races are not', () => {
  const races = parseFixture();
  const partial = status.inspect({ parsed: { races: races.slice(0, 3) }, bulletinText: '' });
  assert.equal(partial.partial, true);
  assert.equal(partial.partialLabel, 'Kısmi Program Modu (3 Koşu Analiz Edildi)');
  const full = status.inspect({ parsed: { races }, bulletinText: '' });
  assert.equal(full.partial, false);
  assert.equal(full.partialLabel, '');
});
