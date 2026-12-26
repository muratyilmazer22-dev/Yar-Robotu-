// ============================================================================
// v322.0 — İZOLE ÖĞRENME TEŞHİS RAPORU (window.RaceArchiveLearningReport)
// ----------------------------------------------------------------------------
// Yerli ve yabancı arşivi AYRI AYRI değerlendirir; veriler birbirine karışmaz.
// En az 3 tam gerçek yarış olmadan "hazır" demez. Puanlama ağırlığı DEĞİŞTİRMEZ;
// yalnız istatistiksel teşhis üretir (piyasa favorisi / ilk-3 isabeti).
// Saf modül: DOM, ağ, depolama, Math.random, saat YOKTUR.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceArchiveLearningReport = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'archive-learning-report-1.0.0';
  const MIN_RACES = 3;

  function number(value) {
    // Eksik veri 0 değildir (Number(null) === 0).
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function scopeOf(row) {
    const code = String(row?.countryCode || row?.program?.countryCode || row?.country || row?.program?.country || '').toLocaleUpperCase('tr-TR');
    if (!code) return 'yerli';
    return code === 'TR' || code === 'TÜRKİYE' || code === 'TURKIYE' ? 'yerli' : 'yabanci';
  }

  function report({ rows = [], scope = 'yerli' } = {}) {
    const list = (Array.isArray(rows) ? rows : []).filter((row) => row && typeof row === 'object' && scopeOf(row) === scope);
    let horses = 0;
    let complete = 0;
    let agfKnown = 0;
    let favouriteWins = 0;
    let top3Hits = 0;
    let favouriteRaces = 0;
    for (const row of list) {
      const runners = Array.isArray(row?.program?.runners) ? row.program.runners : [];
      const results = Array.isArray(row?.results?.runners) ? row.results.runners : [];
      horses += runners.length;
      const winners = results.filter((runner) => Number(runner?.finishPosition) === 1);
      if (runners.length < 2 || winners.length !== 1) continue;
      complete += 1;
      const withAgf = runners.filter((runner) => number(runner?.agf) !== null && number(runner?.agf) > 0);
      agfKnown += withAgf.length;
      if (withAgf.length >= 2) {
        const order = withAgf.slice().sort((a, b) => Number(b.agf) - Number(a.agf));
        const winnerNo = Number(winners[0]?.horseNumber ?? winners[0]?.no);
        favouriteRaces += 1;
        if (Number(order[0]?.horseNumber ?? order[0]?.no) === winnerNo) favouriteWins += 1;
        if (order.slice(0, 3).some((runner) => Number(runner?.horseNumber ?? runner?.no) === winnerNo)) top3Hits += 1;
      }
    }
    const ready = complete >= MIN_RACES;
    const favouriteHitRate = favouriteRaces ? Math.round((favouriteWins / favouriteRaces) * 1000) / 10 : null;
    const top3HitRate = favouriteRaces ? Math.round((top3Hits / favouriteRaces) * 1000) / 10 : null;
    return {
      version: VERSION,
      scope,
      label: scope === 'yabanci' ? 'Yabancı arşiv' : 'Yerli arşiv',
      races: list.length,
      completeRaces: complete,
      horses,
      averageField: complete ? Math.round((horses / Math.max(1, list.length)) * 10) / 10 : null,
      agfCoverage: horses ? Math.round((agfKnown / horses) * 1000) / 10 : null,
      favouriteRaces,
      favouriteHitRate,
      top3HitRate,
      ready,
      note: ready
        ? `${complete} tam gerçek yarış üzerinden teşhis. Piyasa favorisi isabeti %${favouriteHitRate ?? '—'}, ilk-3 %${top3HitRate ?? '—'}. Ağırlıklar değiştirilmedi.`
        : `En az ${MIN_RACES} tam gerçek yarış gerekir; ${complete} var. Teşhis üretilmedi.`
    };
  }

  return { VERSION, MIN_RACES, scopeOf, report };
});
