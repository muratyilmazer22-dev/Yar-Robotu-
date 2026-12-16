// ============================================================================
// v290 ANA ORKESTRATÖR (window.RaceV290Orchestrator)
// ----------------------------------------------------------------------------
// Tek giriş noktası: 6 bağımsız deterministik motoru tek sözleşme altında toplar.
// Motorlar YENİDEN YAZILMAZ; var olan doğrulanmış modüller delege edilir (kopya yok).
// Bu katman yalnızca puanlama/piyasa/tempo adımını (v290-locks) ve motor envanterini
// yönetir; ağ/DB erişimi yoktur, Math.random yoktur, çıktı deterministiktir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./v290-locks'));
  else root.RaceV290Orchestrator = factory(root.RaceV290Locks);
})(typeof globalThis === 'undefined' ? this : globalThis, function (v290) {
  const VERSION = 'v290';

  // 6 bağımsız deterministik motor + dosya/fonksiyon haritası (makine-okunur, testli).
  const ENGINES = Object.freeze([
    Object.freeze({ id: 'parser-price', name: 'Bülten & Fiyat Motoru', files: ['parser.js', 'lib/ekuri.js', 'lib/coupon-optimizer.js'], entry: 'parser.parseRacesDetailed · ekuri.selectionUnits · coupon.recommendedUnitPrice' }),
    Object.freeze({ id: 'form-track', name: 'Form & Performans Motoru', files: ['scoring.js', 'lib/race-context.js'], entry: 'scoring.analyzeBulletinRace (form/timeFit/distanceFit/trackFit/weightFit/restFit)' }),
    Object.freeze({ id: 'pedigree', name: 'Pedigri & Kan Hattı Motoru', files: ['lib/pedigree-history.js', 'lib/pedigree-dosage.js', 'lib/pedigree-guard.js', 'lib/maiden-protection.js'], entry: 'pedigree-dosage.evaluateHorse · maiden-protection.applyToPicks' }),
    Object.freeze({ id: 'tempo', name: 'Tempo & Koşu Senaryosu Motoru', files: ['lib/v290-locks.js', 'lib/tempo-proxy.js', 'lib/chaos-legs.js'], entry: 'v290.tempoClash · v290.raceTempo · chaos-legs' }),
    Object.freeze({ id: 'market-value', name: 'Piyasa & Değer (Value) Motoru', files: ['scoring.js', 'lib/v290-locks.js', 'lib/pool-confidence.js'], entry: 'scoring market · v290.valueBonus · v290.fakeFavoritePenalty' }),
    Object.freeze({ id: 'coupon', name: 'Ana Orkestratör & Kurgu Motoru', files: ['lib/pipeline.js', 'lib/coupon-protection.js', 'lib/column-allocation.js', 'lib/coupon-optimizer.js'], entry: 'coupon-protection.buildLeg/legsToPicks/planProtected · column-allocation.allocate' })
  ]);

  function describeEngines() {
    return ENGINES.map((engine) => ({ ...engine, files: engine.files.slice() }));
  }

  // Tek motor erişimi: ilan edilen motoru (dosya/fonksiyon haritasıyla) döndürür. Bilinmeyen
  // kimlik için null döner; hiçbir durumda fırlatmaz. Motorlar yeniden yazılmaz, delege edilir.
  function engine(id) {
    const declared = ENGINES.find((entry) => entry.id === id);
    return declared ? { ...declared, files: declared.files.slice() } : null;
  }

  // Puanlama adımı: piyasa/değer/sahte-favori + tempo motorlarını uygular.
  // v290 yoksa veya hata olursa girdiyi DEĞİŞTİRMEDEN döndürür (bayt-eşit güvenli yol).
  function applyScoring(race, ranked, options = {}) {
    if (!v290 || typeof v290.protectRanking !== 'function') return ranked;
    return v290.protectRanking(race, ranked, options);
  }

  function signalBadges(horse) {
    return v290 && typeof v290.signalBadges === 'function' ? v290.signalBadges(horse) : [];
  }

  function raceTempo(ranked) {
    return v290 && typeof v290.raceTempo === 'function'
      ? v290.raceTempo(ranked)
      : { active: false, fronts: 0, closers: 0 };
  }

  // Koşu özeti: tempo durumu + her birimin kısa rozetleri. Saf fonksiyon; kart tasarımını
  // değiştirmez, yalnızca motor çıktılarını tek nesnede toplar.
  function summarizeRace(ranked) {
    const units = Array.isArray(ranked) ? ranked : [];
    return {
      tempo: raceTempo(units),
      badges: units.map((unit) => ({
        number: unit?.number ?? null,
        name: unit?.name || '',
        labels: signalBadges(unit).map((badge) => badge.label)
      }))
    };
  }

  return {
    VERSION,
    ENGINES,
    describeEngines,
    engine,
    applyScoring,
    signalBadges,
    raceTempo,
    summarizeRace
  };
});
