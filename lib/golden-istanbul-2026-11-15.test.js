const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../parser');
const pipeline = require('./pipeline');

const root = path.join(__dirname, '..');
const fixture = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
const golden = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.golden.json'), 'utf8'));
// Üretim yolu bağlam özellikleriyle puanlar (jokey, mesafe, sınıf, pist...). Altın testin de
// aynı yolu doğrulaması için bu bağlam gerçek arşivden bir kez üretilip donduruldu.
const context = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.context.json'), 'utf8'));

function assertNoBadNumbers(value, pathLabel = 'root') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${pathLabel} sonlu sayı olmalı`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoBadNumbers(item, `${pathLabel}[${index}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      assert.notEqual(item, undefined, `${pathLabel}.${key} undefined olmamalı`);
      assertNoBadNumbers(item, `${pathLabel}.${key}`);
    }
  }
}

test('golden snapshot: real Istanbul card parses, scores and builds a verified coupon without NaN', () => {
  const detailed = parser.parseRacesDetailed(fixture);
  assert.equal(detailed.races.length, golden.races);
  assert.equal(detailed.races.reduce((sum, race) => sum + race.horses.length, 0), golden.horses);
  assert.equal(detailed.warnings.length, golden.warnings);
  assert.equal((detailed.blockingWarnings || []).length, golden.blockingWarnings);
  assert.equal(detailed.races[2].no, 3);
  assert.equal(detailed.races[2].horses.length, golden.target.horses);
  assertNoBadNumbers(detailed.races);

  const run = pipeline.runAnalysisPipeline(fixture, { budget: 600, unit: 1.25, historicalSignals: context });
  assert.equal(run.ok, true);
  assert.deepEqual(run.plan.counts, golden.plan.counts);
  assert.equal(run.plan.columns, golden.plan.columns);
  assert.equal(run.plan.total, golden.plan.total);
  assert.equal(run.plan.budgetCoverageLimited, golden.plan.budgetCoverageLimited);
  assert.ok(Math.abs(run.plan.sixLegProbability - golden.plan.sixLegProbability) < 1e-12);
  assertNoBadNumbers(run.rankings);

  const race3 = run.rankings[2];
  assert.deepEqual(race3.slice(0, 3).map((horse) => horse.number), golden.target.top3);
  const winner = race3.find((horse) => horse.number === golden.target.winner);
  assert.ok(winner, 'gerçek kazanan sıralamada bulunmalı');
  assert.equal(winner.name, golden.target.winnerName);
  assert.equal(race3.findIndex((horse) => horse.number === golden.target.winner) + 1, golden.target.winnerRank);
  assert.deepEqual(
    race3.map((horse) => ({ number: horse.number, name: horse.name, score: horse.score, share: Number(horse.modelShare.toFixed(12)) })),
    golden.scores
  );
});

test('golden snapshot file records the real result and the verified plan', () => {
  assert.match(golden.note, /15\.11\.2026/);
  assert.equal(golden.target.winnerName, 'ALWAYS HARD');
  assert.equal(golden.plan.columns * golden.plan.unit, golden.plan.total);
});
