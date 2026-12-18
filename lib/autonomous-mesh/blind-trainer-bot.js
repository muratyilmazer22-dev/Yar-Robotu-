// v319 — Kör kalibrasyon robotu.
//
// Node/CI tarafında çalışır; tarayıcıda yalnız "kullanılamıyor" döner. Tüm robotları
// kronolojik %70/%30 kör teste sokar ve geride kalanların katsayısını yazar.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceMeshBlindTrainer = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const ID = 'blind-trainer';
  const VERSION = 'v319.2';
  // KALİBRASYON TABAN KİLİDİ: kör test arşivi azaldığında sinyal/gelişim robotlarının katsayısı
  // 0.0'a düşüp sinyali tamamen kapatamaz. Handikap ve değer avcısı doğal kalibrasyona bırakılır
  // (kör testte top-1'i düşürdükleri ölçüldü).
  const MIN_SOFTEN = 0.6;
  const FLOOR_BOTS = new Set(['maiden', 'track-weather', 'equipment-pedigree', 'jockey-apprentice']);
  const unavailable = { ok: false, reason: 'blind calibration is Node/CI only' };

  function floorSoften(soften, floor = MIN_SOFTEN) {
    const out = {};
    for (const [botId, value] of Object.entries(soften || {})) {
      const number = Number(value);
      out[botId] = Number.isFinite(number)
        ? Math.min(1, Math.max(FLOOR_BOTS.has(botId) ? floor : 0, number))
        : 1;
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
      report.bots.floorBots = [...FLOOR_BOTS];
      backtest.writeCalibration(floored, report.split);
    }
    return report;
  }

  return { id: ID, version: VERSION, MIN_SOFTEN, FLOOR_BOTS, floorSoften, run, calibrate };
});
