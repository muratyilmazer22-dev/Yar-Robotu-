(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RaceCouponSelfAudit = factory();
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  function normalize(value) {
    return String(value || '').trim().toLocaleUpperCase('tr-TR');
  }

  function selectedNumbers(pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    const count = Number.isInteger(pick?.count) && pick.count > 0 ? pick.count : 0;
    return [...new Set(ranked.slice(0, count)
      .flatMap((unit) => (Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit]))
      .map((horse) => Number(horse?.number))
      .filter((number) => Number.isSafeInteger(number) && number > 0))];
  }

  function evaluate({ rankings, coupons, results, date, city } = {}) {
    const rankingByRace = new Map((Array.isArray(rankings) ? rankings : []).map((race) => [Number(race.no), race]));
    const resultByRace = new Map((Array.isArray(results) ? results : []).map((race) => [Number(race.no), race]));
    const matchingCoupons = (Array.isArray(coupons) ? coupons : []).filter((coupon) => {
      if (!Array.isArray(coupon?.picks) || coupon.picks.length !== 6) return false;
      if (date && String(coupon.date || '') !== String(date)) return false;
      return !city || normalize(coupon.city) === normalize(city);
    });
    const legs = [];
    for (const coupon of matchingCoupons) {
      for (const pick of coupon.picks) {
        const raceNo = Number(pick?.no);
        const result = resultByRace.get(raceNo);
        const ranking = rankingByRace.get(raceNo);
        if (!result || !ranking || !Number.isSafeInteger(Number(result.winner))) continue;
        const horses = Array.isArray(ranking.horses) ? ranking.horses : [];
        const modelRank = horses.findIndex((horse) => Number(horse.number) === Number(result.winner)) + 1;
        const selected = selectedNumbers(pick);
        const couponHit = selected.includes(Number(result.winner));
        const rawTop1Hit = modelRank === 1;
        const rawTop3Hit = modelRank >= 1 && modelRank <= 3;
        legs.push({
          couponId: coupon.id || coupon.runId || '',
          poolType: coupon.poolType || '',
          raceNo,
          winner: Number(result.winner),
          winnerName: result.winnerName || '',
          modelRank,
          selected,
          couponHit,
          rawTop1Hit,
          rawTop3Hit,
          structuralMiss: rawTop3Hit && !couponHit,
          modelMiss: !rawTop3Hit && !couponHit
        });
      }
    }
    const summary = {
      coupons: matchingCoupons.length,
      legs: legs.length,
      rawTop1Hits: legs.filter((leg) => leg.rawTop1Hit).length,
      rawTop3Hits: legs.filter((leg) => leg.rawTop3Hit).length,
      couponHits: legs.filter((leg) => leg.couponHit).length,
      structuralMisses: legs.filter((leg) => leg.structuralMiss).length,
      modelMisses: legs.filter((leg) => leg.modelMiss).length
    };
    const logLines = legs
      .filter((leg) => leg.structuralMiss)
      .map((leg) => `${leg.raceNo}. koşu: kazanan #${leg.winner} ${leg.winnerName} model sırası ${leg.modelRank}; kupon seçimi #${leg.selected.join(',#')} — kurgu kaynaklı kayıp.`);
    return { summary, legs, logLines };
  }

  function formatMarkup(report) {
    const summary = report?.summary;
    if (!summary || !summary.legs) return '';
    const structural = (report.legs || []).filter((leg) => leg.structuralMiss);
    const list = structural.length
      ? `<ul>${structural.slice(0, 8).map((leg) => `<li>${leg.raceNo}. koşu · kazanan <strong>#${leg.winner} ${leg.winnerName}</strong> model sırası ${leg.modelRank}; kupon ${leg.selected.length ? `#${leg.selected.join(', #')}` : 'boş'} — <strong>kurgu kaynaklı kayıp</strong>.</li>`).join('')}</ul>`
      : '<p class="sub">Kurgu kaynaklı kayıp yok; kaçan ayaklar model/veri sıralamasının dışında kaldı.</p>';
    return `<details class="result-comparison-details"><summary>Kupon öz-eleştirisi · ham analiz ile kurgu karşılaştırması</summary><section class="card"><h3>Kupon kurgu öz-eleştirisi</h3><p class="sub">${summary.coupons} kupon · ${summary.legs} ayak değerlendirildi. Ham analiz: ilk-1 ${summary.rawTop1Hits}/${summary.legs}, ilk-3 ${summary.rawTop3Hits}/${summary.legs}. Kupon kurgusu: ${summary.couponHits}/${summary.legs} ayak. Kurgu kaynaklı kayıp: <strong>${summary.structuralMisses}</strong> · model/veri kaynaklı: ${summary.modelMisses}.</p>${list}</section></details>`;
  }

  return { evaluate, formatMarkup, selectedNumbers };
});
