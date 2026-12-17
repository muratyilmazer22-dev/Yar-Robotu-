const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const pipeline = require('./pipeline');
const protection = require('./coupon-protection');
const coupon = require('./coupon-optimizer');

const root = path.join(__dirname, '..');
const fixture = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
const context = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.context.json'), 'utf8'));
const BUDGETS = [80, 120, 200, 300, 400, 600, 900, 1200];

function plan(budget) {
  return pipeline.runAnalysisPipeline(fixture, { budget, unit: 1.25, historicalSignals: context });
}

test('(a) a leg without the validated banko threshold never gets a single horse', () => {
  for (const budget of BUDGETS) {
    const run = plan(budget);
    assert.equal(run.ok, true, `${budget} TL: ${run.error}`);
    run.plan.counts.forEach((count, index) => {
      if (count === 1) {
        const pick = run.picks[index];
        assert.equal(protection.isValidatedSingle(pick), true, `${budget} TL: ${index + 1}. ayak bankosuz tek at`);
        // Kilit bayrağı kanıtsız olamaz: piyasa lideri >= %45 veya model farkı >= 25 (ve >= %40 pay).
        if (pick.bankoLocked === true) {
          const evidence = protection.bankoLockOf(pick);
          assert.equal(evidence.locked, true, `${budget} TL: ${index + 1}. ayak kilit kanıtı yok`);
          assert.ok(evidence.leaderShare >= 40, `${budget} TL: ${index + 1}. ayak lider payı ${evidence.leaderShare}`);
        }
      }
    });
  }
});

test('(b) the counts never shrink when the budget grows (KURAL A)', () => {
  let previous = null;
  for (const budget of BUDGETS) {
    const run = plan(budget);
    assert.equal(run.ok, true, `${budget} TL: ${run.error}`);
    if (previous) {
      run.plan.counts.forEach((count, index) => {
        assert.ok(count >= previous[index], `${budget} TL: ${index + 1}. ayak ${previous[index]} -> ${count}`);
      });
    }
    previous = run.plan.counts;
  }
  // Güvenli tabanın altındaki bütçeler tek atlı plan üretmez; açık hata döner.
  for (const budget of [5, 9, 10]) {
    const run = plan(budget);
    assert.equal(run.ok, false, `${budget} TL: güvenli tabanın altında plan üretildi`);
    assert.match(run.error, /güvenli taban/);
  }
  // 60 TL artık plan üretebilir: banko kilidi güvenli tabanı 1 ata indirdiği için daha az kolon
  // yeterli olabilir. Buradaki tek atların HEPSİ doğrulanmış olmak zorundadır (ucuz kupon
  // gerekçesiz tek at üretmez).
  const cheap = plan(60);
  if (cheap.ok) {
    cheap.plan.counts.forEach((count, index) => {
      if (count === 1) assert.equal(protection.isValidatedSingle(cheap.picks[index]), true, `60 TL: ${index + 1}. ayak doğrulanmamış tek at`);
    });
    assert.ok(cheap.plan.total <= 60 + 1e-9, `60 TL bütçesi aşıldı: ${cheap.plan.total}`);
  }
});

test('(c) the model rank-1 horse is never dropped, economy path included', () => {
  for (const budget of BUDGETS) {
    const run = plan(budget);
    assert.equal(run.ok, true, `${budget} TL: ${run.error}`);
    run.plan.counts.forEach((count, index) => {
      const leader = run.picks[index].ranked[0];
      const covered = run.picks[index].ranked.slice(0, count)
        .flatMap((unit) => (unit.members?.length ? unit.members : [unit]))
        .map((horse) => Number(horse.number));
      assert.ok(covered.includes(Number(leader.number)), `${budget} TL: ${index + 1}. ayak model #1 kuponda yok`);
    });
  }
  // Ekonomik yol (breakMode) de model #1'i korur.
  const run = plan(600);
  const breakPlan = coupon.getBreakPlan(run.picks, 600, 1.25);
  assert.equal(breakPlan.breakMode, true);
  breakPlan.counts.forEach((count, index) => {
    const leader = Number(run.picks[index].ranked[0].number);
    const covered = run.picks[index].ranked.slice(0, count)
      .flatMap((unit) => (unit.members?.length ? unit.members : [unit]))
      .map((horse) => Number(horse.number));
    assert.ok(covered.includes(leader), `breakMode ${index + 1}. ayak model #1 kuponda yok`);
  });
});

test('(d) no chaos leg is ever reduced to a single horse, low budgets included', () => {
  const run = plan(600);
  const flags = protection.chaosFlagsFor(run.picks).flags;
  assert.ok(flags.some(Boolean), 'fikstürde en az bir kaos ayak olmalı');
  for (const budget of BUDGETS) {
    const planned = plan(budget);
    assert.equal(planned.ok, true, `${budget} TL: ${planned.error}`);
    planned.plan.counts.forEach((count, index) => {
      if (flags[index]) assert.ok(count >= 2, `${budget} TL: kaos ayak ${index + 1} tek at`);
    });
  }
  // Ekonomik yolda da kaos ayağı tek ata inmez.
  const breakPlan = coupon.getBreakPlan(run.picks, 600, 1.25);
  breakPlan.counts.forEach((count, index) => {
    if (flags[index]) assert.ok(count >= 2, `breakMode: kaos ayak ${index + 1} tek at`);
    if (count === 1) assert.equal(run.picks[index].singleEligible, true, `breakMode: ${index + 1}. ayak bankosuz tek at`);
  });
});
