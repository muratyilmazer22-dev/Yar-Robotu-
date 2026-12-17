// v303 son kapsam — yerli (altlı-üstlü İdman + Bülten) ve yabancı kart: kupon dağıtımı,
// en fazla iki banko, Türkçe yorum ve hız. Puanlama/kupon çekirdeği değiştirilmez.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const ekuri = require('./ekuri.js');
const protection = require('./coupon-protection.js');
const bankoCap = require('./banko-cap.js');
const workoutBulletin = require('./workout-bulletin.js');
const workout = require('./workout-bulletin.js');
const commentary = require('./race-commentary.js');

const ROOT = path.join(__dirname, '..');
const DOMESTIC = fs.readFileSync(path.join(ROOT, 'fixtures/tjk-all-select-v302.txt'), 'utf8');
const FOREIGN = fs.readFileSync(path.join(ROOT, 'fixtures/tampa-bay-downs-2026-12-16-sim.txt'), 'utf8');

function domesticRaces() {
  const split = workout.splitWorkout(DOMESTIC);
  const races = parser.parseRacesDetailed(split.bulletin).races
    .map((race) => ({ ...race, horses: (race.horses || []).filter((horse) => horse.scratched !== true) }))
    .filter((race) => race.horses.length);
  workout.attachToRaces(races, split.workoutText, { raceDate: '2026-12-17' });
  return races;
}
function foreignRaces() {
  return parser.parseRacesDetailed(FOREIGN).races
    .map((race) => ({ ...race, horses: (race.horses || []).filter((horse) => horse.scratched !== true) }))
    .filter((race) => race.horses.length);
}
function plan(races, budget, unit) {
  const rankings = races.map((race) => scoring.analyzeBulletinRace(race, []));
  const legs = races.map((race, index) => protection.buildLeg(race, ekuri.selectionUnits(rankings[index]), { marketFirst: true }));
  const picks = bankoCap.cap(protection.legsToPicks(legs));
  const planned = protection.planCoupon(picks, budget, unit, 'auto', {});
  assert.equal(planned.ok, true, planned.error);
  return { picks, plan: planned.plan };
}

test('v303 final: domestic stacked card builds a coupon at 180 TL with at most two bankos', () => {
  const races = domesticRaces().slice(0, 6);
  const { picks, plan: planned } = plan(races, 180, 1.25);
  assert.equal(planned.columns, planned.counts.reduce((a, b) => a * b, 1));
  assert.equal(planned.total, Math.round(planned.columns * 1.25 * 100) / 100);
  assert.ok(planned.total <= 180 + 1e-9);
  assert.ok(planned.total >= 150, '180 TL bütçe mümkün olduğunca dolmalı');
  const bankos = picks.filter((pick) => pick.bankoLocked === true);
  assert.ok(bankos.length >= 1 && bankos.length <= bankoCap.MAX_BANKO_LEGS, `banko=${bankos.length}`);
  assert.ok(planned.counts.every((count) => count >= 1 && count <= 5));
});

test('v303 final: domestic coupon commentary covers every leg and every pick', () => {
  const races = domesticRaces().slice(0, 6);
  const { picks } = plan(races, 180, 1.25);
  const result = commentary.couponCommentary({ picks, columns: 144, total: 180 }, races);
  assert.equal(result.legs.length, 6);
  assert.match(result.plainText, /KOŞU & KUPON YORUMU/);
  assert.match(result.plainText, /1\. AYAK · 1\. KOŞU/i);
  assert.doesNotMatch(result.plainText, /undefined|NaN/);
  result.legs.forEach((leg) => {
    assert.ok(leg.horses.length >= leg.count);
    assert.ok(leg.plainText.length > 20);
  });
});

test('v303 final: a prize line between the race header and the table keeps race distance/type', () => {
  const text = [
    'Tampa Bay Downs ABD 16.12.2026 Çarşamba',
    '1. Koşu 19.15 Maiden, 3yo, 1200 Dirt',
    'İkramiye: 24.000 $',
    'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | KGS | Gny | AGF | St',
    '1 | SUNSET PILOT (USA) | 3y | 55 | J.CASTELLANO | | 4532 | 21 | 6,80 | %12(3) | 1'
  ].join('\n');
  const split = workoutBulletin.splitWorkout(text);
  assert.match(split.bulletin, /^1\. Koşu 19\.15 Maiden/);
  const race = parser.parseRacesDetailed(split.bulletin).races[0];
  assert.equal(race.title, 'Maiden');
  assert.equal(race.distance, 1200);
});

test('v303 final: foreign card builds a coupon and uses only real market/form/jockey evidence', () => {
  const races = foreignRaces().slice(0, 6);
  const { picks, plan: planned } = plan(races, 180, 1.00);
  assert.ok(planned.total <= 180 + 1e-9);
  assert.ok(picks.filter((pick) => pick.bankoLocked === true).length <= bankoCap.MAX_BANKO_LEGS);
  const result = commentary.couponCommentary({ picks, columns: planned.columns, total: planned.total }, races, { foreign: true });
  assert.equal(result.legs.length, 6);
  assert.match(result.plainText, /Yabancı bülten/);
  assert.match(result.plainText, /AGF %/);
  assert.match(result.plainText, /Son 6:/);
  assert.match(result.plainText, /Jokey /);
  assert.doesNotMatch(result.plainText, /idman uyumu|idman hız endeksi/);
  assert.doesNotMatch(result.plainText, /undefined|NaN/);
});

test('v303 final: nine-race parse + score + plan stays under one second', () => {
  const start = performance.now();
  const races = domesticRaces();
  const rankings = races.map((race) => scoring.analyzeBulletinRace(race, []));
  const legs = races.slice(0, 6).map((race, index) => protection.buildLeg(race, ekuri.selectionUnits(rankings[index]), { marketFirst: true }));
  const picks = bankoCap.cap(protection.legsToPicks(legs));
  const planned = protection.planCoupon(picks, 180, 1.25, 'auto', {});
  const elapsed = performance.now() - start;
  assert.equal(planned.ok, true, planned.error);
  assert.ok(elapsed < 1000, `dokuz koşu ${elapsed.toFixed(1)} ms sürdü`);
});
