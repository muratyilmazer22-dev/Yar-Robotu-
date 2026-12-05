const test = require('node:test');
const assert = require('node:assert/strict');
const { parseRacesDetailed } = require('./parser');
const { analyzeRace } = require('./scoring');
const { auditCouponPool } = require('./lib/bulletin-quality');
const { getFlexibleCouponPlan, isValidatedSingle } = require('./lib/coupon-optimizer');
const { evaluateCouponLegs } = require('./lib/coupon-results');
const { outcomeFromPrediction } = require('./lib/coupon-learning');

test('multi-race bulletin flows through parsing, audit, scoring, coupon building, and result learning', () => {
  const lines = [
    'TJK Günlük Yarış Programı',
    'İstanbul 29.11.2026 Pazar'
  ];
  for (let raceNo = 1; raceNo <= 6; raceNo += 1) {
    lines.push(`${raceNo}. Koşu 1${raceNo}:00 Handikap ${1400 + raceNo * 100} Kum`);
    lines.push('At No\tAt İsmi\tSıklet\tHP\tSon 6 Y.\tGny\tAGF');
    for (let horseNo = 1; horseNo <= 5; horseNo += 1) {
      lines.push(`${horseNo}\tAT ${raceNo}-${horseNo} KG\t${55 + horseNo}\t${60 + horseNo}\t${(horseNo * 11) % 7}${horseNo}${(horseNo * 3) % 9}${(horseNo * 5) % 9}\t${(2 + horseNo / 10).toFixed(2)}\t%${10 + horseNo * 3}`);
    }
  }

  const detailed = parseRacesDetailed(lines.join('\n'));
  assert.equal(detailed.races.length, 6);
  assert.deepEqual(detailed.warnings, []);
  assert.deepEqual(auditCouponPool(detailed.races), { ok: true });

  const scored = detailed.races.map((race) => analyzeRace(race, { disableDynamicWeights: true }));
  assert.ok(scored.every((ranked) => ranked.length === 5));
  assert.ok(scored.every((ranked) => ranked.every((horse, index) => index === 0 || ranked[index - 1].score >= horse.score)));

  const picks = scored.map((ranked) => ({ ranked, singleEligible: isValidatedSingle(ranked) }));
  const plan = getFlexibleCouponPlan(picks, 30, 1.25);
  assert.equal(plan.error, undefined);
  assert.equal(plan.counts.length, 6);
  assert.equal(plan.counts.reduce((total, count) => total * count, 1), plan.columns);
  assert.ok(plan.total <= 30);

  const legs = detailed.races.map((race, index) => ({
    raceNo: race.no,
    horses: scored[index].slice(0, plan.counts[index]).map((horse) => ({ number: horse.number, name: horse.name }))
  }));
  const legResults = detailed.races.map((race, index) => ({ raceNo: race.no, winnerNumber: scored[index][0].number }));
  const evaluation = evaluateCouponLegs(legs, legResults);
  assert.equal(evaluation.completed, 6);
  assert.equal(evaluation.total, 6);
  assert.equal(evaluation.hits, 6);

  const prediction = { ...detailed.races[0], horses: scored[0], date: detailed.races[0].date, city: detailed.races[0].city, no: detailed.races[0].no };
  const outcome = outcomeFromPrediction(prediction, scored[0][0].number);
  assert.equal(outcome.top1Hit, true);
  assert.equal(outcome.top3Hit, true);
  assert.equal(outcome.winnerName, scored[0][0].name);
});

test('TJK markdown result becomes a verified learning outcome after number and place mapping', () => {
  const text = [
    '04/12/2026 Cuma - Yarış Sonuçları',
    'Penn National ABD (YD 9)',
    '1. Koşu 01.45',
    '| Forma | S | At İsmi | Derece | Gny | AGF | St |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    '| [](silk.jpg) | 1 | [LIKEASTRAIGHTSHOT(8)](https://www.tjk.org/at/8) |  | 2,35 | %29 | 8 |',
    '| [](silk.jpg) | 2 | [MI AMOL(3)](https://www.tjk.org/at/3) |  | 3,10 | %14 | 3 |',
    '| [](silk.jpg) | 3 | [ZEPHYR\'S JEWEL(6)](https://www.tjk.org/at/6) |  | 4,85 | %18 | 6 |'
  ].join('\n');

  const parsed = parseRacesDetailed(text, { resultContext: true });
  const race = parsed.races[0];
  const comparisonRace = {
    ...race,
    horses: race.horses.map((horse) => ({
      ...horse,
      number: horse.horseNumber,
      place: Number(horse.rank) > 0 ? Number(horse.rank) : null
    }))
  };
  const validPlaces = comparisonRace.horses.map((horse) => horse.place).filter((place) => place === null || (Number.isSafeInteger(place) && place >= 1));
  const validNumbers = comparisonRace.horses.map((horse) => Number(horse.number)).filter((number) => Number.isSafeInteger(number) && number >= 1);
  const winners = comparisonRace.horses.filter((horse) => horse.place === 1);

  assert.equal(validPlaces.length, comparisonRace.horses.length);
  assert.equal(new Set(validNumbers).size, validNumbers.length);
  assert.deepEqual(winners.map((horse) => horse.number), [8]);

  const prediction = {
    ...comparisonRace,
    horses: comparisonRace.horses.map((horse, index) => ({
      ...horse,
      modelShare: index === 0 ? 0.6 : 0.2,
      score: 80 - index
    }))
  };
  const outcome = outcomeFromPrediction(prediction, winners[0].number);
  assert.equal(outcome.winner, 8);
  assert.equal(outcome.top1Hit, true);
  assert.equal(outcome.top3Hit, true);
});
