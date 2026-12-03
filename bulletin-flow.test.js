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
