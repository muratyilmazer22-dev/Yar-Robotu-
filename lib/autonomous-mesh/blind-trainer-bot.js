// v319 — Kör kalibrasyon robotu.
//
// Node/CI tarafında çalışır; tarayıcıda yalnız "kullanılamıyor" döner. Tüm robotları
// kronolojik %70/%30 kör teste sokar ve geride kalanların katsayısını yazar.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceMeshBlindTrainer = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const ID = 'blind-trainer';
  const VERSION = 'v319.1';
  // KALİBRASYON TABAN KİLİDİ: kör test arşivi azaldığında hiçbir uzman robotun katsayısı
  // 0.0'a düşüp sinyali tamamen kapatamaz. Her aktif robot en az 0.60 katsayıyla çalışır;
  // böylece "Yükselen Maiden Tay (+4.5)" ve KGS/pist sinyalleri canlıda açık kalır.
  const MIN_SOFTEN = 0.6;
  const unavailable = { ok: false, reason: 'blind calibration is Node/CI only' };

  function floorSoften(soften, floor = MIN_SOFTEN) {
    const out = {};
    for (const [botId, value] of Object.entries(soften || {})) {
      const number = Number(value);
      out[botId] = Number.isFinite(number) ? Math.min(1, Math.max(floor, number)) : 1;
    }
    return out;
  }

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
    if (report?.bots?.soften) {
      const floored = floorSoften(report.bots.soften);
      report.bots.soften = floored;
      report.bots.minSoften = MIN_SOFTEN;
      backtest.writeCalibration(floored, report.split);
    }
    return report;
  }

  return { id: ID, version: VERSION, MIN_SOFTEN, floorSoften, run, calibrate };
});
