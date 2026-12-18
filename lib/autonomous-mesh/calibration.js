// v319 — Kör test kalibrasyonu (scripts/blind-backtest.js · kronolojik %70/%30).
//
// Kör testte v314 çekirdeğinin gerisinde kalan robotların katsayısı otomatik yumuşatılır.
// 944 kalibrasyon / 405 kör koşu. Kazanan robotlar 1.00 katsayıyla çalışır.
// Bu dosya `node scripts/blind-backtest.js --write-calibration` ile yeniden üretilebilir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceMeshCalibration = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  return {
    version: 'v319',
    source: 'blind-backtest 70/30 · 944 calibration / 405 blind',
    soften: {
      "handicap": 0,
      "jockey-apprentice": 1,
      "maiden": 0,
      "track-weather": 0,
      "value-hunter": 0
    }
  };
});
