// ============================================================================
// DO NOT MODIFY WITHOUT REGRESSION TEST
// Modül 3/3 · Kurgu ve Bütçe Optimizasyon Robotu (lib/engine/coupon-budget-robot.js)
// verify-engine.test.js + lib/engine/coupon-budget-robot.test.js yeşil olmadan değiştirilmez.
// ============================================================================
//
// Sorumluluk: yalnızca Modül 2'nin kesin sıralamasını ve bütçeyi alır.
//   KURAL A: bütçe arttığında hiçbir ayaktan at DÜŞMEZ; yalnızca alt sıradan at eklenir.
//   KURAL B: kaos/sürpriz olarak işaretlenen ayağa tek at (banko) yazılmaz.
// Tek algoritma: kolon dağıtımı `lib/coupon-protection.js` içindedir (planProtected). Bu modül
// ikinci bir planlayıcı yaratmaz; onu sarar, ön/son koşulları denetler ve sonucu raporlar.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../coupon-protection'), require('./normalize'));
  } else {
    root.RaceEngineCoupon = factory(root.RaceCouponProtection, root.RaceEngineNormalize);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (protection, normalize) {
  const PLANNER_VERSION = 'coupon-budget-robot-1.0.0';

  function emptyAudit() {
    return { ok: false, ruleA: null, ruleB: null, chaosLegs: [], bankoLegs: [], reason: '' };
  }

  // KURAL B denetimi: kaos işaretli her ayakta en az 2 seçim var mı?
  function auditRuleB(picks, plan) {
    const flags = Array.isArray(plan?.chaosFlags) ? plan.chaosFlags : [];
    const counts = Array.isArray(plan?.counts) ? plan.counts : [];
    const violations = [];
    counts.forEach((count, index) => {
      if (flags[index] && count < 2 && (picks[index]?.ranked?.length || 0) > 1) violations.push(index + 1);
    });
    return { ok: violations.length === 0, violations };
  }

  // KURAL A denetimi: iki bütçenin planları arasında hiçbir ayak küçülmemeli.
  function auditRuleA(previousCounts, nextCounts) {
    const violations = protection.budgetScalingViolations(previousCounts, nextCounts);
    return { ok: violations.length === 0, violations };
  }

  function plan(picks, budget, unit, options = {}) {
    const legs = Array.isArray(picks) ? picks : [];
    try {
      const planned = protection.planCoupon(legs, budget, unit, options.mode || 'auto', options);
      if (!planned || !planned.ok) {
        return {
          ...(planned || { ok: false, error: 'Kupon planı oluşturulamadı.' }),
          audit: { ...emptyAudit(), reason: planned?.error || '' }
        };
      }
      const ruleB = auditRuleB(legs, planned.plan);
      const audit = {
        ok: ruleB.ok,
        ruleA: options.previousCounts ? auditRuleA(options.previousCounts, planned.plan.counts) : null,
        ruleB,
        chaosLegs: Array.isArray(planned.plan.chaosLegs) ? planned.plan.chaosLegs : [],
        bankoLegs: Array.isArray(planned.plan.bankoLegs) ? planned.plan.bankoLegs : [],
        reason: ruleB.ok ? '' : `Kaos ayağında tek at: ${ruleB.violations.join(', ')}`
      };
      return { ...planned, audit };
    } catch (error) {
      return { ok: false, error: `Kurgu robotu hesaplayamadı: ${error?.message || String(error)}`, audit: { ...emptyAudit(), reason: 'exception' } };
    }
  }

  // Bütçe merdiveni: Kural A'yı uçtan uca doğrulamak için (test ve teşhis).
  function planLadder(picks, budgets, unit, options = {}) {
    const steps = [];
    let previousCounts = null;
    for (const budget of Array.isArray(budgets) ? budgets : []) {
      const planned = plan(picks, budget, unit, { ...options, previousCounts });
      if (!planned.ok) { steps.push({ budget, ok: false, error: planned.error }); continue; }
      const ruleA = previousCounts ? auditRuleA(previousCounts, planned.plan.counts) : { ok: true, violations: [] };
      steps.push({ budget, ok: true, counts: planned.plan.counts.slice(), columns: planned.plan.columns, ruleA });
      previousCounts = planned.plan.counts;
    }
    return { ok: steps.every((step) => !step.ok || step.ruleA.ok), steps };
  }

  function coverageSummary(picks, plan) {
    const legs = Array.isArray(picks) ? picks : [];
    return normalize.coverageOf(legs.map((pick) => ({ horses: pick?.ranked || [] })));
  }

  return { PLANNER_VERSION, plan, planLadder, auditRuleA, auditRuleB, coverageSummary };
});
