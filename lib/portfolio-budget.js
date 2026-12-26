// ============================================================================
// v322.0 — PORTFÖY BÜTÇE MUHAFIZI (window.RacePortfolioBudget)
// ----------------------------------------------------------------------------
// 1. ve 2. Altılı birlikte üretildiğinde her havuz aynı kullanıcı bütçesini
// AYRI AYRI kullanır (300 TL -> 300 + 300 = 600 TL). Bu modül toplam portföy
// maliyetini denetler ve bütçe aşımını görünür kılar. Kupon matematiğine,
// kolon sayısına veya seçimlere DOKUNMAZ; yalnız ölçer ve raporlar.
// Saf modül: DOM, ağ, depolama, Math.random ve saat YOKTUR.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RacePortfolioBudget = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'portfolio-budget-1.0.0';

  function num(value) {
    // Eksik veri 0 değildir (Number(null) === 0).
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function round2(value) {
    return Math.round(Number(value) * 100) / 100;
  }

  // Havuz başlangıçlarından ortak ayakları üretir (coupon-optimizer.getPoolOverlaps
  // ile aynı kural: altı ayaklı pencerelerin kesişimi). Girdi değiştirilmez.
  function overlapsOf(starts, legCount = 6) {
    const sorted = [...new Set((Array.isArray(starts) ? starts : [])
      .map(Number)
      .filter((start) => Number.isSafeInteger(start) && start > 0))].sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const first = sorted[i];
        const second = sorted[j];
        const shared = [];
        for (let no = Math.max(first, second); no <= Math.min(first + legCount - 1, second + legCount - 1); no += 1) shared.push(no);
        if (shared.length) out.push({ firstStart: first, secondStart: second, sharedNos: shared });
      }
    }
    return out;
  }

  // coupons: [{ key, ordinal, title, total, columns, budget }]
  function summarize({ coupons = [], budget = null, overlaps = null } = {}) {
    const list = Array.isArray(coupons) ? coupons.filter((entry) => entry && num(entry.total) !== null) : [];
    const perPool = list.map((entry) => ({
      key: entry.key || '',
      ordinal: num(entry.ordinal),
      title: entry.title || '',
      total: round2(entry.total),
      columns: num(entry.columns),
      budget: num(entry.budget)
    }));
    const total = round2(perPool.reduce((sum, entry) => sum + entry.total, 0));
    const limit = num(budget);
    const exceeded = limit !== null && limit > 0 && total > limit + 1e-9;
    const overBy = exceeded ? round2(total - limit) : 0;
    const overlapList = Array.isArray(overlaps) ? overlaps : overlapsOf(perPool.map((entry) => (entry.ordinal ? entry.ordinal : null)).filter(Boolean));
    const overlapText = overlapList.length
      ? overlapList.map((entry) => `${entry.firstStart}–${entry.firstStart + 5} ile ${entry.secondStart}–${entry.secondStart + 5} ortak ayak: ${entry.sharedNos.join(', ')}`).join(' · ')
      : '';
    let message = '';
    if (exceeded) {
      message = `Portföy bütçesi aşıldı: iki Altılı toplam ${total.toFixed(2)} TL (girilen bütçe ${limit.toFixed(2)} TL). Havuz başına aynı bütçe uygulanıyor; toplam harcamayı kontrol edin.`;
    } else if (perPool.length >= 2 && limit !== null && limit > 0) {
      message = `Portföy: ${perPool.length} kupon toplam ${total.toFixed(2)} TL / ${limit.toFixed(2)} TL bütçe.`;
    }
    return {
      version: VERSION,
      budget: limit,
      total,
      exceeded,
      overBy,
      perPool,
      overlaps: overlapList,
      overlapText,
      message
    };
  }

  return { VERSION, overlapsOf, summarize };
});
