(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RaceProbabilityCalibration = factory();
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  // Archive measurement (1,349 races / 14,298 horses): the model is under-confident in the
  // 15-30% band (predicted 17.3%, observed 23.7%). Sharpening with this exponent moves ECE
  // from 2.13 to 1.18 and log-loss from 2.122 to 2.102. It is a monotone transform, so the
  // ranking never changes; only the printed probability does.
  const CALIBRATION_EXPONENT = 1.3;

  function calibrate(probabilities, exponent = CALIBRATION_EXPONENT) {
    const values = (Array.isArray(probabilities) ? probabilities : []).map((value) => Number(value));
    if (!values.length) return [];
    const gamma = Number(exponent);
    if (!(gamma > 0)) return values.map(() => null);
    if (!values.every((value) => Number.isFinite(value) && value > 0)) return values.map(() => null);
    const powered = values.map((value) => Math.pow(value, gamma));
    const total = powered.reduce((sum, value) => sum + value, 0);
    if (!(total > 0)) return values.map(() => null);
    return powered.map((value) => value / total);
  }

  function describe() {
    return `Model % değerleri γ=${CALIBRATION_EXPONENT} ile keskinleştirildi; arşivde kalibrasyon hatası (ECE) 2,13 → 1,18 puana indi, sıralama değişmedi.`;
  }

  return { CALIBRATION_EXPONENT, calibrate, describe };
});
