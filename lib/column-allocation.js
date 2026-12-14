// Tek kolon dağıtıcısı (v262).
//
// Önce iki algoritma vardı: `coupon-protection.optimizeCounts` monotondu (adım listesi
// bütçeden bağımsız), `coupon-optimizer.getBreakPlan` ise her adayı KOŞAN toplam kolona
// göre puanlıyordu (`nextColumns - columns` böleni). İkincisi yüzünden bütçe artarken bir
// ayaktan at düşebiliyordu. Artık tek algoritma burada; iki planlayıcı da bunu çağırır.
//
// KURAL A (monotonluk): adım listesi bütçeden bağımsızdır.
//   priority(k -> k+1) = log(cov(k+1)/cov(k)) / log((k+1)/k)
// Adımlar sabit sırada tüketilir ve bütçeye sığmayan İLK adımda durulur; atlama yapılmaz.
// Bu yüzden büyük bütçe küçük bütçenin önekini genişletir: sayaçlar bileşen bileşen monoton.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RaceColumnAllocation = factory();
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  // AGF kapsamı; AGF yoksa at sayısına göre düz kapsam.
  function coverageOf(ranked, count) {
    const values = (Array.isArray(ranked) ? ranked : []).map((unit) => Math.max(0, Number(unit.agf) || 0));
    const mass = values.reduce((sum, value) => sum + value, 0);
    if (mass > 0) return values.slice(0, count).reduce((sum, value) => sum + value, 0) / mass;
    return Math.min(1, count / Math.max(1, (ranked || []).length));
  }

  // Bütçeden bağımsız, sabit öncelikli adım listesi.
  function stepList(legs) {
    const steps = [];
    (Array.isArray(legs) ? legs : []).forEach((pick, index) => {
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      for (let k = 1; k < ranked.length; k += 1) {
        const before = coverageOf(ranked, k);
        const after = coverageOf(ranked, k + 1);
        if (!(before > 0) || !(after > 0)) continue;
        steps.push({ index, from: k, priority: (Math.log(after) - Math.log(before)) / Math.log((k + 1) / k) });
      }
    });
    steps.sort((a, b) => b.priority - a.priority || a.index - b.index || a.from - b.from);
    return steps;
  }

  function productOf(counts) {
    return counts.reduce((product, count) => product * count, 1);
  }

  // floors: her ayak için en az seçim sayısı (planlayıcı karar verir).
  // Bütçe tabanı karşılamıyorsa null döner; kararı çağıran verir.
  function allocate(legs, maxColumns, floors) {
    const list = Array.isArray(legs) ? legs : [];
    if (!list.length) return null;
    const counts = list.map((pick, index) => Math.min(
      Math.max(1, Number(floors?.[index]) || 1),
      Math.max(1, pick?.ranked?.length || 1)
    ));
    let columns = productOf(counts);
    if (!(columns <= maxColumns)) return null;
    for (const step of stepList(list)) {
      // Önkoşulu kurulmamış adım sıralama artefaktıdır; atlanması monotonluğu bozmaz.
      if (counts[step.index] !== step.from) continue;
      const nextColumns = (columns / counts[step.index]) * (counts[step.index] + 1);
      if (!(nextColumns <= maxColumns)) break;
      counts[step.index] += 1;
      columns = nextColumns;
    }
    return { counts, columns };
  }

  return { coverageOf, stepList, allocate, productOf };
});
