(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RaceSystemSpec = factory();
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  // Machine-readable form of docs/SISTEM-SARTNAMESI.md. The numbers below are the contract the
  // deterministic core must keep; `verify` checks the live modules against it so a silent
  // drift in weights, calibration or coupon rules fails a test instead of a bet.
  const SPEC_VERSION = '1.0.0';
  const CONTRACT = Object.freeze({
    coreModules: ['parser.js', 'scoring.js', 'lib/coupon-optimizer.js', 'lib/pipeline.js'],
    featureCount: 22,
    marketWeights: Object.freeze({ agf: 0.35, odds: 0.65 }),
    probabilityShrink: 0.75,
    calibrationExponent: 1.3,
    coverageExponent: 0.5,
    sigmaBase: 7,
    sigmaCoverageSlope: 0.08,
    stakeTakeout: 0.525,
    marketCalibration: 0.75,
    singleGapThreshold: 12.5,
    singleMinCoverage: 50,
    singleMinAgf: 35,
    singleMinMarketProbability: 0.4,
    breakModeDefault: true,
    listOrderDefault: true
  });

  function verify(modules = {}) {
    const scoring = modules.scoring || {};
    const coupon = modules.coupon || {};
    const calibration = modules.calibration || {};
    const pipeline = modules.pipeline || {};
    const checks = [];
    const add = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });
    const near = (a, b) => Number.isFinite(Number(a)) && Math.abs(Number(a) - b) < 1e-9;

    add('22 ağırlıklı özellik', Object.keys(scoring.BASE_WEIGHTS || {}).length === CONTRACT.featureCount);
    add('piyasa = AGF 0,35 + oran 0,65',
      near(scoring.MARKET_AGF_WEIGHT, CONTRACT.marketWeights.agf) && near(scoring.MARKET_ODDS_WEIGHT, CONTRACT.marketWeights.odds));
    add('olasılık büzüştürme 0,75', near(scoring.PROBABILITY_SHRINK, CONTRACT.probabilityShrink));
    add('gösterim kalibrasyonu γ=1,3', near(calibration.CALIBRATION_EXPONENT, CONTRACT.calibrationExponent));
    add('TJK kesintisi 0,525', near(coupon.STAKE_TAKEOUT, CONTRACT.stakeTakeout));
    add('tek at minimum bağımsız kapsam 50', near(coupon.MIN_SINGLE_COVERAGE, CONTRACT.singleMinCoverage));
    add('kupon planlayıcıları yüklü',
      ['getBreakPlan', 'getFlexibleCouponPlan', 'getSixHunterPlan', 'verifyCouponPlan', 'selectCouponMode']
        .every((name) => typeof coupon[name] === 'function'));
    add('pipeline tek kompozisyon noktası',
      ['buildCouponLeg', 'legsToPicks', 'planCoupon'].every((name) => typeof pipeline[name] === 'function'));

    return { ok: checks.every((check) => check.ok), checks };
  }

  function describe() {
    return `Sistem şartnamesi v${SPEC_VERSION}: deterministik çekirdek, 22 özellik, piyasa AGF 0,35 + oran 0,65, büzüştürme 0,75, kalibrasyon γ=1,3, TJK kesintisi 0,525.`;
  }

  return { SPEC_VERSION, CONTRACT, verify, describe };
});
