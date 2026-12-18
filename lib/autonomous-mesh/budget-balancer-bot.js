// v319 — Bütçeyi ayaklara dengeli dağıtır; bankosuz Maiden / kalabalık Handikap ayağını
// 2 seçime düşürmez. Puan üretmez; canlı planlayıcıya delege eder.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshBudget = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'budget-balancer';
  const VERSION = 'v319';
  const BANKO_AGF = 45;
  const RISK_MIN_PICKS = 3;
  const CROWDED_FIELD = 10;

  function planner() {
    if (typeof globalThis !== 'undefined' && globalThis.RaceCouponProtection) return globalThis.RaceCouponProtection;
    if (typeof require === 'function') { try { return require('../coupon-protection'); } catch { return null; } }
    return null;
  }

  function isRiskLeg(pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    if (ranked.length < RISK_MIN_PICKS) return false;
    const kind = common.raceKind(pick?.race || pick);
    const maxAgf = Math.max(0, ...ranked.map((horse) => common.agfOf(horse)));
    if (maxAgf >= BANKO_AGF) return false;
    if (kind === 'maiden') return true;
    return kind === 'handicap' && ranked.length >= CROWDED_FIELD;
  }

  function withRiskFloor(picks) {
    let changed = 0;
    const next = (Array.isArray(picks) ? picks : []).map((pick) => {
      if (!isRiskLeg(pick)) return pick;
      const current = Number(pick?.minPicks) || 0;
      if (current >= RISK_MIN_PICKS) return pick;
      changed += 1;
      return {
        ...pick,
        minPicks: RISK_MIN_PICKS,
        riskLeg: true,
        riskLegReason: `${common.raceKind(pick?.race || pick) === 'maiden' ? 'Maiden' : 'Kalabalık Handikap'} · bankosuz ayak en az 3 seçim`
      };
    });
    return { picks: next, changed };
  }

  function plan(picks, budget, unit, options = {}) {
    const source = planner();
    if (!source || typeof source.planCoupon !== 'function') return { ok: false, reason: 'planner unavailable' };
    const floored = withRiskFloor(picks);
    const result = source.planCoupon(floored.picks, budget, unit, options.mode || 'auto', options);
    if (!result?.ok && options.allowRelax === true && floored.changed > 0) {
      return source.planCoupon(picks, budget, unit, options.mode || 'auto', options);
    }
    let audited = null;
    try {
      const engine = (typeof globalThis !== 'undefined' && globalThis.RaceCouponEngine)
        || (typeof require === 'function' ? require('../coupon-engine') : null);
      if (engine?.audit && result?.ok) audited = engine.audit(floored.picks, result.plan, budget, unit, { requireBudgetUse: false });
    } catch { audited = null; }
    return {
      ...result,
      ...(audited?.ok ? { picks: audited.picks, plan: audited.plan, audit: audited } : {}),
      riskFloor: { applied: floored.changed, minPicks: RISK_MIN_PICKS, relaxed: false }
    };
  }

  function run(context = {}) {
    const result = plan(context.picks, context.budget, context.unit, context.options || {});
    return { ...context, plan: result };
  }

  return { id: ID, version: VERSION, BANKO_AGF, RISK_MIN_PICKS, isRiskLeg, withRiskFloor, plan, balance: plan, run };
});
