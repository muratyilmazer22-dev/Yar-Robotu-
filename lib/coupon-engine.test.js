// v311 — Modül 3: bağımsız kupon mühendisliği robotu. Kasıtlı hatalı senaryolar:
// çift eküri, KGS 191 dar ayak, %1-3 sürpriz, bütçe aşımı ve bütçe alt kullanımı.
const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('./coupon-engine.js');

function unit(number, score, extra = {}) {
  return {
    number,
    name: `AT${number}`,
    score,
    adjustedScore: score,
    modelShare: score / 100,
    agf: 10,
    modelRank: number,
    form: '123456',
    features: { jockeyFit: 60, form: 60 },
    ...extra
  };
}

function pick(ranked, extra = {}) {
  return { no: 1, raceType: 'Handikap', ranked, ...extra };
}

test('leg entropy: banko / ikili / kaos / sigortali', () => {
  const banko = engine.classifyLeg(pick([
    unit(1, 80, { agf: 50 }), unit(2, 50, { agf: 20 }), unit(3, 40, { agf: 15 }), unit(4, 30, { agf: 15 })
  ]));
  assert.equal(banko.key, 'banko');
  assert.equal(banko.target, 1);

  const kaos = engine.classifyLeg(pick([
    unit(1, 70, { agf: 20 }), unit(2, 68, { agf: 20 }), unit(3, 66, { agf: 20 }), unit(4, 64, { agf: 20 })
  ]));
  assert.equal(kaos.key, 'kaos');
  assert.equal(kaos.target, 4);

  const ikili = engine.classifyLeg(pick([
    unit(1, 60, { agf: 35 }), unit(2, 55, { agf: 30 }), unit(3, 40, { agf: 20 }), unit(4, 30, { agf: 15 })
  ]));
  assert.equal(ikili.key, 'ikili');
  assert.equal(ikili.target, 2);

  const sigortali = engine.classifyLeg(pick([
    unit(1, 55, { agf: 30 }), unit(2, 52, { agf: 20 }), unit(3, 45, { agf: 20 }), unit(4, 40, { agf: 15 }), unit(5, 35, { agf: 15 })
  ]));
  assert.equal(sigortali.key, 'sigortali');
});

test('slot architecture picks a reliable 2nd horse and never a KGS >= 120 / AGF < 25 horse', () => {
  const ranked = [
    unit(1, 80, { agf: 40, features: { jockeyFit: 50, form: 50 } }),
    unit(2, 70, { agf: 20, daysSinceLastRace: 191, features: { jockeyFit: 90, form: 90 } }),
    unit(3, 60, { agf: 18, features: { jockeyFit: 70, form: 70 } }),
    unit(4, 50, { agf: 10, features: { jockeyFit: 40, form: 40 } })
  ];
  const slots = engine.slotHorses(pick(ranked), 2);
  assert.equal(slots.selected.length, 2);
  assert.ok(!slots.selected.some((horse) => horse.number === 2), 'KGS risk horse must not enter a 2-horse leg');
  assert.equal(slots.selected[1].number, 3);
});

test('local guard removes a double ekuri from the same leg', () => {
  const picks = [pick([
    unit(1, 80, { couplingGroup: 'G1' }),
    unit(2, 70, { couplingGroup: 'G1' }),
    unit(3, 60, { couplingGroup: 'G2' })
  ])];
  const result = engine.audit(picks, { counts: [2], columns: 2, total: 2.5 }, 300, 1.25);
  const selected = result.picks[0].ranked.slice(0, 2);
  const groups = selected.map((horse) => horse.couplingGroup);
  assert.equal(new Set(groups).size, groups.length, 'same ekuri group may not appear twice');
  assert.ok(result.repairs.some((repair) => /çift eküri/.test(repair)));
});

test('local guard replaces a KGS 191 / AGF < 25 horse in a narrow leg', () => {
  const picks = [pick([
    unit(1, 80, { agf: 20, daysSinceLastRace: 191 }),
    unit(2, 70, { agf: 30 }),
    unit(3, 60, { agf: 25 })
  ])];
  const result = engine.audit(picks, { counts: [2], columns: 2, total: 2.5 }, 300, 1.25);
  const selected = result.picks[0].ranked.slice(0, 2);
  assert.ok(!selected.some((horse) => horse.number === 1), 'KGS risk horse is removed');
  assert.ok(result.repairs.some((repair) => /KGS >= 120/.test(repair)));
});

test('local guard replaces a %1-3 surprise in a narrow leg', () => {
  const picks = [pick([
    unit(1, 80, { agf: 2 }),
    unit(2, 70, { agf: 30 }),
    unit(3, 60, { agf: 25 })
  ])];
  const result = engine.audit(picks, { counts: [2], columns: 2, total: 2.5 }, 300, 1.25);
  const selected = result.picks[0].ranked.slice(0, 2);
  assert.ok(!selected.some((horse) => horse.number === 1), '%1-3 surprise is removed from a 2-horse leg');
  assert.ok(result.repairs.some((repair) => /sürpriz|AGF < %10/.test(repair)));
});

test('local guard reduces the combination when the budget is exceeded', () => {
  const picks = Array.from({ length: 6 }, (_, index) => pick([
    unit(1, 80), unit(2, 70), unit(3, 60), unit(4, 50), unit(5, 40)
  ], { no: index + 1 }));
  const plan = { counts: [5, 5, 5, 5, 5, 5], columns: 15625, total: 19531.25 };
  const result = engine.audit(picks, plan, 300, 1.25);
  assert.equal(result.ok, true);
  assert.ok(result.plan.total <= 300 + 1e-9, `total ${result.plan.total} must fit the budget`);
  assert.ok(result.repairs.some((repair) => /bütçe/.test(repair)));
});

test('local guard expands a plan that uses less than 70% of the budget', () => {
  const picks = Array.from({ length: 6 }, (_, index) => pick([
    unit(1, 80), unit(2, 70), unit(3, 60), unit(4, 50), unit(5, 40), unit(6, 30)
  ], { no: index + 1 }));
  const result = engine.audit(picks, { counts: [1, 1, 1, 1, 1, 1], columns: 1, total: 1.25 }, 300, 1.25);
  assert.equal(result.ok, true);
  assert.ok(result.plan.total >= 300 * 0.7 - 1e-9, `total ${result.plan.total} must reach 70% of budget`);
});

test('safe fallback planner produces one horse per leg within the budget', () => {
  const picks = Array.from({ length: 6 }, (_, index) => pick([
    unit(1, 80), unit(2, 70), unit(3, 60), unit(4, 50)
  ], { no: index + 1 }));
  const result = engine.plan(picks, 300, 1.25, { safe: true });
  assert.equal(result.ok, true);
  assert.deepEqual(result.plan.counts, [1, 1, 1, 1, 1, 1]);
  assert.equal(result.plan.total, 1.25);
  assert.ok(result.labels.every((label) => typeof label === 'string' && label.length > 0));
});

test('audit and plan do not mutate their inputs', () => {
  const picks = Array.from({ length: 6 }, (_, index) => pick([
    unit(1, 80), unit(2, 70), unit(3, 60)
  ], { no: index + 1 }));
  const snapshot = JSON.stringify(picks);
  engine.audit(picks, { counts: [2, 2, 2, 2, 2, 2], columns: 64, total: 80 }, 300, 1.25);
  engine.plan(picks, 300, 1.25);
  assert.equal(JSON.stringify(picks), snapshot);
});
