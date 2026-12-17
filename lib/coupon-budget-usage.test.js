const test = require('node:test');
const assert = require('node:assert/strict');
const protection = require('./coupon-protection');

// P0-1: bütçe kullanım şeffaflığı (unusedBudget + nextStep) ve OPSİYONEL tam dolgu.
// Varsayılan plan `column-allocation` (KURAL A) olarak kalır; tam dolgu yalnız `fullFill:true`.
const UNIT = 1.25;

function leg(no, { size = 6, agf = [40, 20, 10, 5, 3, 2], share = [0.4, 0.2, 0.1, 0.05, 0.03, 0.02] } = {}) {
  return {
    no,
    ranked: Array.from({ length: size }, (_, index) => ({
      number: no * 10 + index + 1,
      name: `AT ${no}-${index + 1}`,
      agf: agf[index] ?? 1,
      modelShare: share[index] ?? 0.01,
      score: 90 - index * 10
    })),
    marketFavoriteIndex: 0,
    marketContenderIndex: 1,
    singleEligible: false
  };
}

function picks() {
  return [1, 2, 3, 4, 5, 6].map((no) => leg(no));
}

test('the plan reports the unused budget and the next expansion step (KURAL A stop point)', () => {
  const planned = protection.planCoupon(picks(), 300, UNIT, 'auto', {});
  assert.equal(planned.ok, true, planned.error);
  const plan = planned.plan;
  assert.ok(Number.isFinite(plan.unusedBudget), 'unusedBudget must be reported');
  assert.equal(Math.round((plan.total + plan.unusedBudget) * 100) / 100, 300, 'total + unused must equal the budget');
  assert.ok(plan.nextStep, 'the walk stopped before the end of the sequence, so a next step must exist');
  assert.equal(plan.nextStep.leg, plan.nextStep.from === plan.nextStep.to - 1 ? plan.nextStep.leg : plan.nextStep.leg);
  assert.ok(plan.nextStep.cost > 300, 'the next step must not fit the budget');
  // Maliyet, sayaç artırımından sonraki kolon çarpımıyla birebir aynı olmalı.
  const projected = (plan.columns / plan.nextStep.from) * plan.nextStep.to;
  assert.equal(plan.nextStep.columns, projected);
  assert.equal(plan.nextStep.cost, Math.round(projected * UNIT * 100) / 100);
});

test('a fully used budget reports no unused amount', () => {
  const planned = protection.planCoupon(picks(), 120, UNIT, 'auto', {});
  assert.equal(planned.ok, true, planned.error);
  assert.equal(planned.plan.unusedBudget, 0);
  assert.ok(planned.plan.nextStep, 'a next step still exists even when the budget is exactly used');
});

test('the opt-in full fill uses the budget without exceeding it and keeps the label lock', () => {
  for (const budget of [120, 300, 600, 900]) {
    const off = protection.planCoupon(picks(), budget, UNIT, 'auto', {});
    const onPicks = picks();
    const on = protection.planCoupon(onPicks, budget, UNIT, 'auto', { fullFill: true });
    assert.equal(on.ok, true, on.error);
    assert.equal(on.plan.fullFill, true);
    assert.equal(on.selectedMode, 'fullfill');
    assert.ok(on.plan.total <= budget + 1e-9, `full fill must not exceed the budget (${on.plan.total} > ${budget})`);
    assert.ok(on.plan.columns >= off.plan.columns, 'full fill must not shrink coverage');
    // Tam dolgu, varsayılandan DAHA FAZLA boşluk bırakamaz (ulaşılabilir maksimum kolon).
    assert.ok(on.plan.unusedBudget <= off.plan.unusedBudget + 1e-9, `${budget}: tam dolgu daha fazla boşluk bıraktı`);
    assert.equal(on.verification.ok, true, on.verification.error);
    // Etiket ↔ at sayısı kilidi tam dolguda da geçerli (v290.labelForCount).
    on.plan.counts.forEach((count, index) => {
      const pick = onPicks[index];
      assert.ok(pick.difficulty?.label, `${index + 1}. ayak etiketi yazılmadı`);
      if (count >= 4) assert.notEqual(pick.difficulty.label, 'Banko ayak');
      if (count === 1) assert.equal(pick.ranked.length, 1);
    });
  }
});

test('full fill fills more than the default where the default stops short', () => {
  const budget = 600;
  const off = protection.planCoupon(picks(), budget, UNIT, 'auto', {});
  const on = protection.planCoupon(picks(), budget, UNIT, 'auto', { fullFill: true });
  assert.ok(off.plan.unusedBudget > 0, 'fixture must leave budget unused in the default plan');
  assert.ok(on.plan.total > off.plan.total, 'full fill must spend more than the default');
  assert.ok(on.plan.unusedBudget < off.plan.unusedBudget, 'full fill must leave less unused than the default');
  // 600 TL / 1.25 TL = 480 kolon; ulaşılabilir en yüksek çarpım 432 (540 TL) — sığmayan adım atlanır,
  // ama 432'den tek adım 648 kolon olduğu için daha ileri gidilemez.
  assert.equal(on.plan.columns, 432);
  assert.equal(on.plan.total, 540);
});

test('the default plan stays the monotone KURAL A allocator when the toggle is off', () => {
  const ladder = [120, 180, 240, 300, 360, 480, 600, 900];
  let previous = null;
  for (const budget of ladder) {
    const planned = protection.planCoupon(picks(), budget, UNIT, 'auto', { fullFill: false });
    assert.equal(planned.ok, true, planned.error);
    const counts = planned.plan.counts;
    if (previous) {
      counts.forEach((count, index) => {
        assert.ok(count >= previous[index], `budget ${budget}: ${index + 1}. ayak ${previous[index]} -> ${count} düştü (KURAL A)`);
      });
    }
    previous = counts;
  }
  // `fullFill` verilmemesi ile `fullFill:false` birebir aynı planı üretir.
  const withoutOption = protection.planCoupon(picks(), 300, UNIT, 'auto', {});
  const explicitOff = protection.planCoupon(picks(), 300, UNIT, 'auto', { fullFill: false });
  assert.deepEqual(explicitOff.plan.counts, withoutOption.plan.counts);
  assert.equal(explicitOff.plan.fullFill, undefined);
});

test('full fill falls back to the default plan when the budget cannot reach the safe floor', () => {
  const planned = protection.planCoupon(picks(), 10, UNIT, 'auto', { fullFill: true });
  assert.equal(planned.ok, false, 'below the safe floor the planner must refuse, not silently shrink');
  assert.match(planned.error, /güvenli tabanı karşılamıyor/);
});
