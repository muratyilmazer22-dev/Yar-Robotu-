const test = require('node:test');
const assert = require('node:assert/strict');
const jockeyPair = require('./jockey-pair');

// Build archive rows in the same shape the app uses: program.runners carry name + jockey,
// results.runners carry the finish. A pair of runners keeps the row from looking like the
// old finish-order numbering pattern.
function startRow(date, jockey, place, name = 'BLUE REFLECTION') {
  const rivalPlace = place === 1 ? 2 : 1;
  return {
    race_date: date,
    city: 'İzmir',
    race_no: 1,
    program: { runners: [{ horseNumber: 7, name, jockey }, { horseNumber: 3, name: 'RIVAL HORSE', jockey: 'X.Y' }] },
    results: { runners: [{ horseNumber: 7, finishPosition: place }, { horseNumber: 3, finishPosition: rivalPlace }] }
  };
}

function recordFor(rows, horse, before = '2026-12-13') {
  return jockeyPair.record(jockeyPair.createIndex(rows), horse, before);
}

test('Turkish characters, initials and abbreviations are matched', () => {
  const matches = [
    ['M.ÇİÇEK', 'MUSTAFA ÇİÇEK'],
    ['GÖKH.GÖKÇE', 'GÖKHAN GÖKÇE'],
    ['Ö.F.ÖZEN AP', 'ÖMER FARUK ÖZEN'],
    ['M.A.SOLMAZ', 'MEHMET ALİ SOLMAZ'],
    ['B.M.MIRIK', 'BURAK MERT MIRIK'],
    ['ÇİÇEK', 'M.ÇİÇEK'],
    ['A.İNCİ', 'AHMET İNCİ']
  ];
  for (const [a, b] of matches) {
    assert.equal(jockeyPair.jockeyNamesMatch(a, b), true, `${a} ~ ${b}`);
    assert.equal(jockeyPair.jockeyNamesMatch(b, a), true, `${b} ~ ${a}`);
  }
});

test('different surnames never match, so the pair count cannot leak across jockeys', () => {
  assert.equal(jockeyPair.jockeyNamesMatch('M.ÇİÇEK', 'MUSTAFA YILMAZ'), false);
  assert.equal(jockeyPair.jockeyNamesMatch('ALİ YILMAZ', 'AHMET YILMAZ'), false);
  assert.equal(jockeyPair.jockeyNamesMatch('', 'B.M.MIRIK'), false);
});

test('the requested 5 starts / 3 wins pair is computed and labelled 5/3', () => {
  const rows = [
    startRow('2025-04-13', 'B.M.MIRIK', 1),
    startRow('2025-10-11', 'B.M.MIRIK', 8),
    startRow('2026-05-02', 'B.M.MIRIK', 1),
    startRow('2026-05-16', 'B.M.MIRIK', 6),
    startRow('2026-05-28', 'B.M.MIRIK', 1)
  ];
  const record = recordFor(rows, { name: 'BLUE REFLECTION', jockey: 'B.M.MIRIK' });
  assert.equal(record.starts, 5);
  assert.equal(record.wins, 3);
  assert.equal(record.label, '5/3');
  assert.equal(record.winRate, 0.6);
  assert.equal(record.bonus, jockeyPair.BONUS_POINTS, '5 starts and 60% wins earns the harmony bonus');
  assert.equal(record.strength, 'strong');
  assert.equal(jockeyPair.formatLabel(record), '5/3 · %60');
});

test('the real BLUE REFLECTION record with the current jockey is 3 starts / 3 wins', () => {
  const rows = [
    startRow('2025-04-13', 'N.AVCİ', 1),
    startRow('2025-10-11', 'Ö.F.ÖZEN AP', 2),
    startRow('2026-05-02', 'B.M.MIRIK', 1),
    startRow('2026-05-16', 'B.M.MIRIK', 1),
    startRow('2026-05-28', 'B.M.MIRIK', 1)
  ];
  const record = recordFor(rows, { name: 'BLUE REFLECTION', jockey: 'B.M.MIRIK' });
  assert.equal(record.starts, 3);
  assert.equal(record.wins, 3);
  assert.equal(record.label, '3/3');
  assert.equal(record.winRate, 1);
  assert.equal(record.bonus, jockeyPair.BONUS_POINTS);
});

test('a first-time jockey is reported as 0/0 without a score', () => {
  const rows = [startRow('2026-05-02', 'B.M.MIRIK', 1)];
  const record = recordFor(rows, { name: 'BLUE REFLECTION', jockey: 'YENİ JOKEY' });
  assert.equal(record.firstTime, true);
  assert.equal(record.starts, 0);
  assert.equal(record.label, '0/0');
  assert.equal(record.fitScore, null);
  assert.equal(record.bonus, 0);
  assert.equal(jockeyPair.formatLabel(record), '0/0 · İlk kez');
});

test('the harmony bonus needs at least two starts and a 40% win rate', () => {
  assert.equal(jockeyPair.pairBonus({ starts: 1, winRate: 1 }), 0, 'one start is not enough');
  assert.equal(jockeyPair.pairBonus({ starts: 4, winRate: 0.25 }), 0, '25% is below the threshold');
  assert.equal(jockeyPair.pairBonus({ starts: 2, winRate: 0.5 }), jockeyPair.BONUS_POINTS);
  assert.equal(jockeyPair.pairBonus({ starts: 4, winRate: 0.5 }), jockeyPair.BONUS_POINTS);
});

test('the fit score is monotone in the win rate and never rewards a first-time pair', () => {
  const strong = recordFor([1, 1, 1, 1].map((place, index) => startRow(`2026-0${index + 1}-01`, 'B.M.MIRIK', place)), { name: 'BLUE REFLECTION', jockey: 'B.M.MIRIK' });
  const good = recordFor([1, 1, 1, 8, 6].map((place, index) => startRow(`2026-0${index + 1}-01`, 'B.M.MIRIK', place)), { name: 'BLUE REFLECTION', jockey: 'B.M.MIRIK' });
  const weak = recordFor([5, 6, 7, 8].map((place, index) => startRow(`2026-0${index + 1}-01`, 'B.M.MIRIK', place)), { name: 'BLUE REFLECTION', jockey: 'B.M.MIRIK' });
  assert.ok(strong.fitScore > good.fitScore, '100% beats 60%');
  assert.ok(good.fitScore > weak.fitScore, '60% beats 0%');
  assert.ok(weak.fitScore < 50, 'a losing pair scores below neutral');
  assert.ok(strong.fitScore <= 100 && weak.fitScore >= 0);
});

test('starts on or after the race date are excluded', () => {
  const rows = [
    startRow('2026-12-12', 'B.M.MIRIK', 1),
    startRow('2026-12-13', 'B.M.MIRIK', 1),
    startRow('2026-12-14', 'B.M.MIRIK', 1)
  ];
  const record = recordFor(rows, { name: 'BLUE REFLECTION', jockey: 'B.M.MIRIK' }, '2026-12-13');
  assert.equal(record.starts, 1, 'only the start before the cutoff counts');
});
