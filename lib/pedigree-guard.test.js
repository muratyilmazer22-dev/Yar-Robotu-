const test = require('node:test');
const assert = require('node:assert/strict');

const pedigreeHistory = require('./pedigree-history');
const guard = require('./pedigree-guard');

function row(date, raceType, names, places, extra = {}) {
  return {
    race_date: date,
    sourceUrls: { tjk: 'https://www.tjk.org/TR/test' },
    program: {
      surface: 'Kum',
      distance: 1200,
      raceType,
      runners: names.map((name, index) => ({
        horseNumber: index + 1,
        name,
        sire: index === 0 ? 'YOUNG SIRE' : 'OTHER SIRE',
        dam: index === 0 ? 'MARE LINE' : 'OTHER DAM',
        damSire: index === 0 ? 'LUXOR' : 'OTHER DAM SIRE',
        handicapPoints: index === 0 ? (extra.hp ?? 40) : 35
      }))
    },
    results: { runners: places.map((place, index) => ({ horseNumber: index + 1, finishPosition: place })) }
  };
}

function manyFoals(count) {
  return Array.from({ length: count }, (_, index) => `YOUNG FOAL ${index + 1}`);
}

test('a sire with fewer than 15 local progeny is skipped and the dam line carries the score', () => {
  const archive = [
    row('2026-10-01', 'Maiden', ['YOUNG FOAL A', 'X1', 'Y1'], [1, 2, 3]),
    row('2026-10-04', 'Maiden', ['YOUNG FOAL B', 'X2', 'Y2'], [1, 2, 3]),
    row('2026-10-07', 'Maiden', ['YOUNG FOAL C', 'X3', 'Y3'], [1, 2, 3])
  ];
  const index = pedigreeHistory.createIndex(archive);
  const result = guard.youngSireScore(pedigreeHistory, index, {
    sire: 'YOUNG SIRE', dam: 'MARE LINE', damSire: 'LUXOR'
  }, { surface: 'Kum', distance: 1200 }, '2026-11-01');
  assert.equal(result.sireSkipped, true);
  assert.equal(result.sireProgeny, 3);
  assert.equal(result.source, 'dam-line');
  assert.ok(Number.isFinite(result.score));
});

test('a sire with 15+ progeny is used normally', () => {
  const archive = manyFoals(16).map((name, index) => row(
    `2026-10-${String(index + 1).padStart(2, '0')}`,
    'Maiden',
    [name, `X${index}`, `Y${index}`],
    [1, 2, 3]
  ));
  const index = pedigreeHistory.createIndex(archive);
  const result = guard.youngSireScore(pedigreeHistory, index, {
    sire: 'YOUNG SIRE', dam: 'MARE LINE', damSire: 'LUXOR'
  }, { surface: 'Kum', distance: 1200 }, '2026-11-01');
  assert.equal(result.sireSkipped, false);
  assert.equal(result.sireProgeny, 16);
  assert.equal(result.source, 'line');
});

test('a young sire with no dam line falls back to null (dosage/profile downstream)', () => {
  const archive = [
    row('2026-10-01', 'Maiden', ['YOUNG FOAL A', 'X1', 'Y1'], [1, 2, 3]),
    row('2026-10-04', 'Maiden', ['YOUNG FOAL B', 'X2', 'Y2'], [1, 2, 3]),
    row('2026-10-07', 'Maiden', ['YOUNG FOAL C', 'X3', 'Y3'], [1, 2, 3])
  ];
  const index = pedigreeHistory.createIndex(archive);
  const result = guard.youngSireScore(pedigreeHistory, index, { sire: 'YOUNG SIRE' }, { surface: 'Kum', distance: 1200 }, '2026-11-01');
  assert.equal(result.sireSkipped, true);
  assert.equal(result.score, null);
  assert.equal(result.source, 'young-sire-no-dam');
});

test('a dam-line sibling with HP >= 65 proves the dam line', () => {
  const archive = [
    row('2026-10-01', 'Maiden', ['PROVEN SIBLING', 'X1', 'Y1'], [1, 2, 3], { hp: 70 }),
    row('2026-10-04', 'Maiden', ['TODAY HORSE', 'X2', 'Y2'], [1, 2, 3], { hp: 40 })
  ];
  const index = guard.createDamLineIndex(archive);
  const result = guard.damLineProven(index, { name: 'TODAY HORSE', dam: 'MARE LINE' }, '2026-11-01');
  assert.equal(result.proven, true);
  assert.equal(result.sibling.name, 'PROVEN SIBLING');
});

test('a group-placed dam-line sibling proves the dam line without HP', () => {
  const archive = [
    row('2026-10-01', 'Grup 2', ['GROUP SIBLING', 'X1', 'Y1'], [3, 1, 2], { hp: 40 }),
    row('2026-10-04', 'Maiden', ['TODAY HORSE', 'X2', 'Y2'], [1, 2, 3], { hp: 40 })
  ];
  const index = guard.createDamLineIndex(archive);
  const result = guard.damLineProven(index, { name: 'TODAY HORSE', dam: 'MARE LINE' }, '2026-11-01');
  assert.equal(result.proven, true);
  assert.equal(result.sibling.finish, 3);
});

test('the dam line ignores same-day, future and scratched siblings', () => {
  const archive = [
    row('2026-10-01', 'Maiden', ['FUTURE SIBLING', 'X1', 'Y1'], [1, 2, 3], { hp: 90 }),
    row('2026-10-04', 'Maiden', ['TODAY HORSE', 'X2', 'Y2'], [1, 2, 3], { hp: 40 })
  ];
  archive[0].program.runners[0].scratched = true;
  const index = guard.createDamLineIndex(archive);
  assert.equal(guard.damLineProven(index, { name: 'TODAY HORSE', dam: 'MARE LINE' }, '2026-10-01').proven, false);
  assert.equal(guard.damLineProven(index, { name: 'TODAY HORSE', dam: 'MARE LINE' }, '2026-11-01').proven, false);
});

test('the guard is deterministic and never mutates the archive', () => {
  const archive = [row('2026-10-01', 'Maiden', ['YOUNG FOAL A', 'X1', 'Y1'], [1, 2, 3])];
  const snapshot = JSON.stringify(archive);
  const index = pedigreeHistory.createIndex(archive);
  const first = guard.youngSireScore(pedigreeHistory, index, { sire: 'YOUNG SIRE', dam: 'MARE LINE' }, { surface: 'Kum', distance: 1200 }, '2026-11-01');
  const second = guard.youngSireScore(pedigreeHistory, index, { sire: 'YOUNG SIRE', dam: 'MARE LINE' }, { surface: 'Kum', distance: 1200 }, '2026-11-01');
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(archive), snapshot);
});
