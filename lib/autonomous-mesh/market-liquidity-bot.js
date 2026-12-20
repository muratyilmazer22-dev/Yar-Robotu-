// v325.0 — R24 · PİYASA DERİŞİKLİĞİ VE KIRILGAN FAVORİ KALKANI (MarketLiquidityBot).
//
// • İlk-2 AGF payı >= %60 ("piyasa derişik") ise en kırılgan favoriyi işaretler:
//   ağır kilo, sınıf atlama, 0-7 gün sık koşu veya DS dış start.
// • Yanına AGF %4-8 bandından orta-sürpriz koruma atı önerir (`mustInclude` danışma).
//
// Sinyal yalnız kanıt varsa üretilir. Saf modül: DOM/ağ/depolama/rastgelelik/saat yok.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshMarketLiquidity = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'market-liquidity';
  const VERSION = 'v325.0';
  const analyses = new WeakMap();

  function fragileReason(horse) {
    const reasons = [];
    const weight = common.weightOf(horse);
    if (weight !== null && weight >= 59) reasons.push('ağır kilo');
    const extra = common.num(horse?.weightExtra);
    if (extra !== null && extra >= 1.5) reasons.push('jokey fazla kilosu');
    if (horse?.previousLowGradeWin === true) reasons.push('sınıf atlama');
    const kgs = common.num(horse?.daysSinceLastRace ?? horse?.kgs);
    if (kgs !== null && kgs >= 0 && kgs <= 7) reasons.push('sık koşu');
    if (common.tackCodes(horse).includes('DS')) reasons.push('DS dış start');
    return reasons;
  }

  function raceAnalysis(race, ranked) {
    const key = Array.isArray(ranked) && ranked.length ? ranked : race;
    if (key && analyses.has(key)) return analyses.get(key);
    const list = Array.isArray(ranked) ? ranked : (race?.horses || []);
    const priced = list
      .map((horse) => ({ horse, agf: common.agfOf(horse) }))
      .filter((entry) => entry.agf !== null && entry.agf > 0)
      .sort((a, b) => b.agf - a.agf);
    const topTwo = priced.slice(0, 2).reduce((sum, entry) => sum + entry.agf, 0);
    const concentrated = topTwo >= 60;
    let fragile = null;
    if (concentrated) {
      for (const entry of priced.slice(0, 2)) {
        const reasons = fragileReason(entry.horse);
        if (reasons.length) {
          fragile = { horse: entry.horse, reasons };
          break;
        }
      }
    }
    const protect = concentrated
      ? priced.find((entry) => entry.agf >= 4 && entry.agf <= 8 && entry.horse !== fragile?.horse)?.horse || null
      : null;
    const result = { concentrated, topTwo, fragile, protect };
    if (key) analyses.set(key, result);
    return result;
  }

  function adjust(horse, race, ctx = {}) {
    const analysis = raceAnalysis(race, ctx?.ranked);
    if (!analysis.concentrated) return { delta: 0, labels: [] };
    if (analysis.fragile?.horse === horse) {
      return { delta: 0, labels: [`KIRILGAN_FAVORİ (${analysis.fragile.reasons.join(', ')})`], advisory: true };
    }
    if (analysis.protect === horse) {
      return { delta: 0, labels: ['ORTA_SÜRPRİZ_KORUMA'], mustInclude: ctx?.omni === true, advisory: true };
    }
    return { delta: 0, labels: [] };
  }

  return { id: ID, version: VERSION, adjust, raceAnalysis, fragileReason };
});
