const test = require('node:test');
const assert = require('node:assert/strict');
const { classTypeLabel, raceTypeCategory, classRank, createIndex, scoreForHorse, classMovementForHorse, groupFitForHorse } = require('./class-history');

function archiveRow(date, raceType, place) {
  return {
    race_date: date,
    program: { raceType, runners: [{ horseNumber: 7, name: 'ŞAHİN KIZI' }] },
    results: { runners: [{ horseNumber: 7, finishPosition: place }] }
  };
}

test('class labels are converted into ordered approximate tiers', () => {
  assert.ok(classRank('Grup 1') > classRank('KV-8'));
  assert.ok(classRank('KV-8') > classRank('Handikap 15'));
  assert.ok(classRank('Handikap 15') > classRank('Maiden'));
  assert.equal(classRank('tanımsız'), null);
  assert.equal(classTypeLabel('KV-8'), 'Kısa Vade 8');
  assert.equal(classTypeLabel('Handikap 1400 Kum'), 'Handikap');
  assert.equal(classRank('Handikap 1400 Kum'), null);
  assert.equal(classRank('Şartlı 19'), null, 'sıralamada olmayan sınıf tahmin edilmez');
  assert.equal(classTypeLabel('Şartlı 3'), 'Şartlı 3');
  assert.equal(classTypeLabel('Satış 2'), 'Satış');
  assert.ok(classRank('Kısa Vade 8') > classRank('Handikap 15'));
  const tiers = ['Satış 1', 'Satış 2', 'Satış 3', 'Satış 4', 'Maiden', 'Handikap 13', 'Handikap 14', 'Handikap 15', 'Handikap 16', 'Handikap 17', 'Handikap 21', 'Handikap 22', 'Şartlı 2', 'Şartlı 3', 'Şartlı 4', 'Şartlı 5', 'KV-6', 'KV-7', 'KV-8', 'KV-9', 'A2', 'G3', 'G2', 'G1'];
  assert.ok(tiers.every((type, index) => index === 0 || classRank(type) > classRank(tiers[index - 1])));
  assert.equal(classTypeLabel('Açık-3 (G3)'), 'Açık-3 (G3)');
  assert.equal(raceTypeCategory('G3'), 'Açık-3 (G3)');
  assert.ok(classRank('G3') > classRank('KV-9'));
  assert.deepEqual([
    'Şartlı 1', 'Maiden', 'Satış', 'Handikap 15', 'Şartlı 3', 'Handikap 17',
    'Şartlı 5', 'KV-6', 'KV-7', 'Handikap 24', 'KV-8', 'KV-9',
    'Açık-3 (G3)', 'Açık-2 (G2)', 'Açık-1 (G1)'
  ].map(raceTypeCategory), [
    'Şartlı 1', 'Maiden', 'Satış', 'Handikap 13-15', 'Şartlı 2-3', 'Handikap 16-17',
    'Şartlı 4-5', 'KV-6', 'KV-7', 'Handikap 21-24', 'KV-8', 'KV-9',
    'Açık-3 (G3)', 'Açık-2 (G2)', 'Açık-1 (G1)'
  ]);
});

test('uses earlier class-transition results and normalizes Turkish horse names', () => {
  const history = [archiveRow('2026-11-01', 'KV-8', 2)];
  const currentClass = 'Handikap 15';
  const score = scoreForHorse(history, 'Sahin Kizi', currentClass, '2026-11-23');
  const poorRun = scoreForHorse([archiveRow('2026-11-01', 'KV-8', 8)], 'ŞAHİN KIZI', currentClass, '2026-11-23');

  assert.ok(score > 50);
  assert.ok(score > poorRun);
});

test('reports the last completed class transition without same-day or future leakage', () => {
  const history = createIndex([
    archiveRow('2026-11-01', 'Handikap 15', 2),
    archiveRow('2026-11-23', 'Grup 1', 1),
    archiveRow('2026-11-24', 'Grup 1', 1)
  ]);
  const movement = classMovementForHorse(history, 'ŞAHİN KIZI', 'Kısa Vade 8', '2026-11-23');

  assert.equal(movement.direction, 'yükseliş');
  assert.equal(movement.fromType, 'Handikap 15');
  assert.equal(movement.toType, 'KV-8');
  assert.equal(movement.steps, 11);
  assert.equal(movement.lastPlace, 2);
  assert.equal(movement.date, '2026-11-01');
  assert.equal(classMovementForHorse(history, 'ŞAHİN KIZI', 'Handikap 15', '2026-11-01'), null);
});

test('scores the prebuilt archive index used by automatic model refresh', () => {
  const history = [archiveRow('2026-11-01', 'KV-8', 2)];
  const index = createIndex(history);

  assert.equal(
    scoreForHorse(index, 'ŞAHİN KIZI', 'Handikap 15', '2026-11-23'),
    scoreForHorse(history, 'ŞAHİN KIZI', 'Handikap 15', '2026-11-23')
  );
});

test('excludes same-day and future results to prevent target-race leakage', () => {
  const history = [
    archiveRow('2026-11-23', 'Grup 1', 1),
    archiveRow('2026-11-24', 'Grup 1', 1)
  ];

  assert.equal(scoreForHorse(history, 'ŞAHİN KIZI', 'Handikap 15', '2026-11-23'), null);
});

test('returns no feature when either class or usable result history is absent', () => {
  assert.equal(scoreForHorse([archiveRow('2026-11-01', 'KV-8', 2)], 'ŞAHİN KIZI', 'belirsiz', '2026-11-23'), null);
  assert.equal(scoreForHorse([archiveRow('2026-11-01', 'KV-8', 0)], 'ŞAHİN KIZI', 'Handikap 15', '2026-11-23'), null);
});

test('group fit rewards competitive prior fields and uses only earlier results', () => {
  const race = (date, raceType, hp, place) => ({
    race_date: date,
    program: { raceType, runners: [
      { horseNumber: 7, name: 'ŞAHİN KIZI', handicapPoints: hp },
      { horseNumber: 8, name: 'RAKİP A', handicapPoints: hp },
      { horseNumber: 9, name: 'RAKİP B', handicapPoints: hp },
      { horseNumber: 10, name: 'RAKİP C', handicapPoints: hp }
    ] },
    results: { runners: [
      { horseNumber: 7, finishPosition: place },
      { horseNumber: 8, finishPosition: 1 },
      { horseNumber: 9, finishPosition: 2 },
      { horseNumber: 10, finishPosition: 3 }
    ] }
  });
  const strong = race('2026-11-01', 'Grup 1', 90, 2);
  const sameFieldDifferentFinish = race('2026-11-01', 'Grup 1', 90, 4);
  const weak = race('2026-11-02', 'Maiden', 20, 1);
  const strongFit = groupFitForHorse(createIndex([strong]), 'ŞAHİN KIZI', '2026-11-03');
  const weakFit = groupFitForHorse(createIndex([weak]), 'ŞAHİN KIZI', '2026-11-03');

  assert.ok(strongFit > 50);
  assert.ok(weakFit < 50);
  assert.equal(
    strongFit,
    groupFitForHorse(createIndex([sameFieldDifferentFinish]), 'ŞAHİN KIZI', '2026-11-03')
  );
  assert.equal(groupFitForHorse(createIndex([strong]), 'ŞAHİN KIZI', '2026-11-01'), null);
});
