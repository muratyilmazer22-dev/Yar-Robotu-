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

  // Tarayıcı kör testi: kayıtlı sonuçların yarış ÖNCESİ puanları (score) ile kazananı,
  // kronolojik %70 eğitim / %30 test ayrımıyla kıyaslar. Yeni puan üretmez; yalnızca mevcut
  // tahmin kayıtlarını değerlendirir. Node'daki `run/calibrate` yolunu DEĞİŞTİRMEZ.
  function evaluateOutcomes({ outcomes = [], trainRatio = 0.7 } = {}) {
    const usable = (Array.isArray(outcomes) ? outcomes : [])
      .filter((outcome) => Array.isArray(outcome?.horses) && outcome.horses.length > 1
        && Number.isSafeInteger(Number(outcome?.winner))
        && outcome.horses.some((horse) => Number(horse?.number) === Number(outcome.winner)))
      .slice()
      .sort((a, b) => String(a?.at || '').localeCompare(String(b?.at || '')));
    if (usable.length < 4) {
      return { ok: false, reason: 'blind test needs at least 4 completed races', races: usable.length, label: 'Kör test için yeterli sonuç yok' };
    }
    const cut = Math.min(usable.length - 1, Math.max(1, Math.floor(usable.length * trainRatio)));
    const test = usable.slice(cut);
    let top1 = 0;
    let top3 = 0;
    let marketTop1 = 0;
    let pricedRaces = 0;
    for (const outcome of test) {
      const winner = Number(outcome.winner);
      const byScore = outcome.horses.slice().sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0)
        || Number(a.number) - Number(b.number));
      if (Number(byScore[0]?.number) === winner) top1 += 1;
      if (byScore.slice(0, 3).some((horse) => Number(horse.number) === winner)) top3 += 1;
      const priced = outcome.horses.filter((horse) => horse.marketScore !== null && horse.marketScore !== undefined && Number.isFinite(Number(horse.marketScore)));
      if (priced.length) {
        pricedRaces += 1;
        const favorite = priced.slice().sort((a, b) => Number(b.marketScore) - Number(a.marketScore)
          || Number(a.number) - Number(b.number))[0];
        if (Number(favorite?.number) === winner) marketTop1 += 1;
      }
    }
    const pct = (value, total = test.length) => (total ? Number((value / total * 100).toFixed(1)) : null);
    // Piyasa oranı yalnız AGF/oran yayınlanmış koşulara bölünür; fiyat yoksa oran uydurulmaz.
    const marketLabel = pricedRaces ? `piyasa top-1 %${pct(marketTop1, pricedRaces)} (${pricedRaces} koşu)` : 'piyasa verisi yok';
    return {
      ok: true,
      mode: 'browser-blind',
      races: usable.length,
      trainRaces: cut,
      testRaces: test.length,
      top1,
      top3,
      marketTop1,
      top1Rate: pct(top1),
      top3Rate: pct(top3),
      pricedRaces,
      marketTop1Rate: pct(marketTop1, pricedRaces),
      minSoften: MIN_SOFTEN,
      label: `Kör test: ${test.length} test yarışı · model top-1 %${pct(top1)} · top-3 %${pct(top3)} · ${marketLabel}`
    };
  }

  return { id: ID, version: VERSION, MIN_SOFTEN, FLOOR_BOTS, floorSoften, run, calibrate, evaluateOutcomes };
});
