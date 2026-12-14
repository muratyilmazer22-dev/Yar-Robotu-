const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const scoring = require('./scoring-robot');
const parser = require('../../parser');

const root = path.join(__dirname, '..', '..');
const fixture = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');

test('the scoring robot is deterministic: five runs produce the same ranking', () => {
  const races = parser.parseRacesDetailed(fixture).races;
  const runs = [];
  for (let index = 0; index < 5; index += 1) {
    runs.push(races.map((race) => scoring.rankRace(race, [], {})));
  }
  for (let index = 1; index < runs.length; index += 1) {
    assert.deepEqual(runs[index], runs[0], `run ${index + 1} differs`);
  }
});

test('the scoring robot never looks at the budget (its API takes none)', () => {
  assert.equal(scoring.rankRace.length <= 3, true);
  const source = fs.readFileSync(path.join(__dirname, 'scoring-robot.js'), 'utf8');
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  assert.doesNotMatch(code, /\bbudget\b|maxColumns|planCoupon|getFlexibleCouponPlan/i, 'the scoring module must not read the budget or build coupons');
});

test('a horse with no data is neutral, not zero, and produces no NaN', () => {
  const race = { no: 1, distance: 1400, surface: 'Kum', horses: [
    { number: 1, name: 'FULL', weight: 56, handicapPoints: 50, agf: 30, odds: 3.2, form: '123', bestTime: '1.24.10' },
    { number: 2, name: 'MAIDEN' }
  ] };
  const ranking = scoring.rankRace(race, [], {});
  assert.equal(ranking.length, 2);
  assert.ok(ranking.every((horse) => Number.isFinite(horse.score) && Number.isFinite(horse.modelShare)));
  const maiden = ranking.find((horse) => horse.number === 2);
  assert.equal(maiden.score, 50, 'missing data must be neutral, not 0');
  assert.ok(maiden.modelShare > 0);
  const total = ranking.reduce((sum, horse) => sum + horse.modelShare, 0);
  assert.ok(Math.abs(total - 1) < 1e-9, 'model shares must sum to 1');
});

test('a non-finite score is repaired to neutral and reported', () => {
  const diagnostics = [];
  const { ranking } = scoring.sanitizeRanking([
    { number: 1, name: 'A', score: NaN, modelShare: NaN },
    { number: 2, name: 'B', score: 70, modelShare: 0.6 }
  ], diagnostics);
  assert.ok(ranking.every((horse) => Number.isFinite(horse.score) && Number.isFinite(horse.modelShare)));
  assert.ok(diagnostics.some((entry) => entry.message === 'score_non_finite'));
});

test('ranking ties are always broken deterministically (name, then number)', () => {
  const horses = [
    { number: 5, name: 'ZETA', score: 60, modelShare: 0.5, agf: 10 },
    { number: 3, name: 'ALFA', score: 60, modelShare: 0.5, agf: 10 },
    { number: 9, name: 'ALFA', score: 60, modelShare: 0.5, agf: 10 }
  ];
  const first = [...horses].sort(scoring.compareRankedHorses).map((horse) => horse.number);
  const second = [...horses].reverse().sort(scoring.compareRankedHorses).map((horse) => horse.number);
  assert.deepEqual(first, second);
  assert.deepEqual(first, [3, 9, 5]);
});
