// ============================================================================
// DO NOT MODIFY WITHOUT REGRESSION TEST
// Motor cephesi (lib/engine/index.js) — 3 bağımsız modülün tek giriş noktası.
// verify-engine.test.js yeşil olmadan değiştirilmez (lib/frozen-manifest.json).
// ============================================================================
//
//   Modül 1 · normalize        → eksik/0/maiden ayrımı, doğrulama
//   Modül 2 · scoring          → deterministik puanlama ve sıralama (bütçe görmez)
//   Modül 3 · coupon           → sıralama + bütçe → kurgu (Kural A ve Kural B)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./normalize'), require('./scoring-robot'), require('./coupon-budget-robot'));
  } else {
    root.RaceEngine = factory(root.RaceEngineNormalize, root.RaceEngineScoring, root.RaceEngineCoupon);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (normalize, scoring, coupon) {
  const ENGINE_VERSION = 'race-engine-1.0.0';
  return {
    version: ENGINE_VERSION,
    normalize,
    scoring,
    coupon,
    versions: {
      engine: ENGINE_VERSION,
      normalize: normalize.NORMALIZER_VERSION,
      scoring: scoring.SCORING_VERSION,
      coupon: coupon.PLANNER_VERSION
    }
  };
});
