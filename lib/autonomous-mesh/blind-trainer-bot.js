// v319 — Kör kalibrasyon robotu.
//
// Node/CI tarafında çalışır; tarayıcıda yalnız "kullanılamıyor" döner. Tüm robotları
// kronolojik %70/%30 kör teste sokar ve geride kalanların katsayısını yazar.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceMeshBlindTrainer = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const ID = 'blind-trainer';
  const VERSION = 'v319';
  const unavailable = { ok: false, reason: 'blind calibration is Node/CI only' };

  function load() {
    if (typeof require !== 'function') return null;
    try { return require('../../scripts/blind-backtest'); } catch { return null; }
  }

  function run(options = {}) {
    const backtest = load();
    return backtest ? backtest.run({ ...options, bots: true }) : unavailable;
  }

  function calibrate(options = {}) {
    const backtest = load();
    if (!backtest) return unavailable;
    const report = backtest.run({ ...options, bots: true });
    if (report?.bots?.soften) backtest.writeCalibration(report.bots.soften, report.split);
    return report;
  }

  return { id: ID, version: VERSION, run, calibrate };
});
