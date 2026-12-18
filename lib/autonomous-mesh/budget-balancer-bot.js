// v319 — Bütçeyi ayaklara dengeli dağıtır; bankosuz Maiden / kalabalık Handikap ayağını
// 2 seçime düşürmez. Puan üretmez; canlı planlayıcıya delege eder.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshBudget = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'budget-balancer';
  const VERSION = 'v319.2';
  const BANKO_AGF = 45;
  const RISK_MIN_PICKS = 3;
  const CROWDED_FIELD = 10;

  function planner() {
    if (typeof globalThis !== 'undefined' && globalThis.RaceCouponProtection) return globalThis.RaceCouponProtection;
    if (typeof require === 'function') { try { return require('../coupon-protection'); } catch { return null; } }
    return null;
  }

  function maxAgfOf(pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    return ranked.reduce((max, horse) => Math.max(max, common.agfOf(horse)), 0);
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

  // SLOT DEVRİ (v319.1): net bankosu (AGF >= %45) olan bir ayak, Maiden risk ayağına 1 slot
  // verebilir. Donor ayağı tek ata inebilir; böylece küçük bütçede (80-120 TL) bankosuz Maiden
  // ayağı 2 seçime düşmez ve 3. slot robot terfisi (#11 gibi) devreye girer.
  function isDonorLeg(pick, risk = false) {
    if (risk || pick?.noSingle === true) return false;
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    if (ranked.length <= 1) return false;
    const maxAgf = maxAgfOf(pick);
    if (maxAgf < BANKO_AGF) return false;
    // Net favori: listenin ilk atı AGF lideri olmalı (model #1 = piyasa #1).
    return common.agfOf(ranked[0]) >= maxAgf;
  }

  function withRiskFloor(picks) {
    const list = Array.isArray(picks) ? picks : [];
    const riskFlags = list.map((pick) => isRiskLeg(pick));
    const hasRisk = riskFlags.some(Boolean);
    let changed = 0;
    let donors = 0;
    const next = list.map((pick, index) => {
      if (riskFlags[index]) {
        const current = Number(pick?.minPicks) || 0;
        const capped = pick?.chaosLeg === true ? pick : { ...pick, maxPicks: RISK_MIN_PICKS };
        if (current >= RISK_MIN_PICKS && capped.riskFloor3 === true) return capped;
        changed += 1;
        return {
          ...capped,
          minPicks: RISK_MIN_PICKS,
          riskFloor3: true,
          riskLeg: true,
          riskLegReason: `${common.raceKind(pick?.race || pick) === 'maiden' ? 'Maiden' : 'Kalabalık Handikap'} · bankosuz ayak en az 3 seçim`
        };
      }
      if (hasRisk && isDonorLeg(pick, riskFlags[index])) {
        donors += 1;
        return {
          ...pick,
          riskDonor: true,
          riskDonorReason: `Net favori (AGF >= %${BANKO_AGF}) · Maiden ayağına 1 slot devri`
        };
      }
      return pick;
    });
    return { picks: next, changed, donors };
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
      // Başarısız planda da tabanlı seçimler döner: bütçe içi kurgu (economy) Maiden
      // ayağını 2 seçime düşürmesin diye çağıran bu listeyi kullanır.
      picks: audited?.ok ? audited.picks : floored.picks,
      ...(audited?.ok ? { plan: audited.plan, audit: audited } : {}),
      riskFloor: { applied: floored.changed, donors: floored.donors, minPicks: RISK_MIN_PICKS, relaxed: false }
    };
  }

  function run(context = {}) {
    const result = plan(context.picks, context.budget, context.unit, context.options || {});
    return { ...context, plan: result };
  }

  return { id: ID, version: VERSION, BANKO_AGF, RISK_MIN_PICKS, isRiskLeg, isDonorLeg, withRiskFloor, plan, balance: plan, run };
});
