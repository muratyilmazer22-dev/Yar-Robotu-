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
  //
  // v282 — BÜTÇE DOLDURMA: öncelik artık `log(kapsam kazancı) * mevcut at sayısı`.
  // Eski öncelik `log(kazanç)/log((k+1)/k)` yalnızca GÖRELİ kolon maliyetini görüyordu; bu yüzden
  // bir ayağa 2. atı eklemek (×1,5) ile zaten 3 atlık ayağa 4. atı eklemek (×1,33) neredeyse eşit
  // puan alıyor, sıralamada 2→3 öne geçiyor ve bütçe 96 kolona yetse bile plan 72 kolonda
  // duruyordu (120 TL'de 90 TL harcanıp 30 TL boşta kalıyordu). `from` (k) çarpanı, MUTLAK kolon
  // maliyetini (bir ayağa at eklemek toplamı ×(k+1)/k yapar; ek kolon ≈ toplam/k) yaklaşık
  // dengeler: yüksek `k` = daha ucuz ek kolon. Böylece ucuz adım (3→4) pahalı adımdan (2→3) önce
  // değerlendirilir ve bütçe en verimli kolona kadar dolar.
  //
  // v291 — AYAK PROFİLİ: veri eksik (yurt dışı) kartlarda `race-edge-protection` her ayağa
  // `bankoCandidate` / `riskLeg` bayrağı yazar. Banko adayı (AGF lideri >= %45) ayağa 3. atı
  // eklemek 0,25 katsayısıyla geri plana düşer ve en fazla 3 at yazılır; yüksek riskli ayak
  // (satış/handikap/ilk-4 AGF %12-26 bandı) 1,5 katsayısıyla ekstra at haklarını alır. Her iki
  // ayar da bütçeden bağımsızdır, bu yüzden KURAL A (monotonluk) bozulmaz.
  //
  // KURAL A (monotonluk) KORUNUR: adım listesi hâlâ bütçeden bağımsızdır ve sığmayan İLK adımda
  // durulur (atlama yok). Sadece adımların SIRASI değişti; bu, "büyük bütçe küçük bütçenin
  // önekini genişletir" garantisini bozmaz (sabit liste + break ⇒ sayaçlar bileşen bileşen
  // monoton). Atlama (skip) tabanlı doldurma 290 arşiv havuzunda monotonluğu bozduğu için
  // bilinçli olarak YAPILMAZ.
  const BANKO_PRIORITY = 0.25;
  const RISK_PRIORITY = 1.5;
  const BANKO_MAX_PICKS = 3;

  function priorityWeight(pick) {
    if (pick?.bankoCandidate) return BANKO_PRIORITY;
    if (pick?.riskLeg) return RISK_PRIORITY;
    return 1;
  }
  function maxPicksOf(pick) {
    return pick?.bankoCandidate ? BANKO_MAX_PICKS : Infinity;
  }

  function stepList(legs) {
    const steps = [];
    (Array.isArray(legs) ? legs : []).forEach((pick, index) => {
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      const weight = priorityWeight(pick);
      for (let k = 1; k < ranked.length; k += 1) {
        const before = coverageOf(ranked, k);
        const after = coverageOf(ranked, k + 1);
        if (!(before > 0) || !(after > 0)) continue;
        steps.push({ index, from: k, priority: (Math.log(after) - Math.log(before)) * k * weight });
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
      // Banko adayı ayak en fazla BANKO_MAX_PICKS at taşır (bütçe oraya eritilmez).
      if (counts[step.index] >= maxPicksOf(list[step.index])) continue;
      const nextColumns = (columns / counts[step.index]) * (counts[step.index] + 1);
      if (!(nextColumns <= maxColumns)) break;
      counts[step.index] += 1;
      columns = nextColumns;
    }
    return { counts, columns };
  }

  return { coverageOf, stepList, allocate, productOf, priorityWeight, maxPicksOf, BANKO_PRIORITY, RISK_PRIORITY, BANKO_MAX_PICKS };
});
