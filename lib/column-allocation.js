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
  //
  // v300 — ÇOK GEÇİŞLİ TÜKETİM (5 at tavanı hatası): eski kod adım listesini TEK geçişte
  // tüketiyordu; önkoşulu (counts[idx] === step.from) henüz kurulmamış bir adım ziyaret edildiğinde
  // kalıcı olarak atlanıyordu. Bu yüzden bir ayak 4-5 atta takılıp 6. ve 7. sıradaki atlara hiç
  // ulaşamıyordu (ölçüldü: San Isidro 7 atlı ayakta tavan 5). Artık adım listesi BÜTÇEDEN BAĞIMSIZ
  // bir genişleme dizisine (pass 1 + pass 2 + …) açılır; her geçişte yalnız önkoşulu kurulmuş
  // adımlar alınır. Dizi bütçeyle kesildiği için monotonluk korunur: büyük bütçe küçük bütçenin
  // önekini genişletir. Ölçüm: 80-1200 TL planları birebir aynı kaldı; 3000+ TL'de 6./7. at
  // ulaşılabilir hâle geldi (İstanbul 10.000 TL [6,5,3,5,3,5]); 393 bütçede 0 monotonluk ihlali.
  const BANKO_PRIORITY = 0.25;
  const RISK_PRIORITY = 2.5;
  const BANKO_MAX_PICKS = 3;

  function priorityWeight(pick) {
    if (pick?.bankoCandidate) return BANKO_PRIORITY;
    if (pick?.riskLeg) return RISK_PRIORITY;
    return 1;
  }
  function maxPicksOf(pick) {
    if (pick?.bankoCandidate) return BANKO_MAX_PICKS;
    // v319.1 — SLOT DEVRİ: bankosuz Maiden risk ayağı 3 seçimde tutulur ki 3. slot robot
    // terfisi (maiden galop/yükseliş adayı) her bütçede devreye girsin. Kaos ayaklara üst
    // sınır konmaz (KURAL B genişletmeyi gerektirir).
    const cap = Number(pick?.maxPicks);
    if (Number.isFinite(cap) && cap > 0) return Math.max(1, Math.floor(cap));
    return Infinity;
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

  // Adım listesini BÜTÇEDEN BAĞIMSIZ bir genişleme dizisine açar: her geçişte önkoşulu kurulmuş
  // adımlar sırayla alınır, önkoşulu kurulmamış olan bir sonraki geçişe kalır. Dizi bittiğinde
  // (hiçbir adım alınamıyorsa) durur. Bu, eski tek geçişin birebir devamıdır: pass 1 eski
  // davranışla aynı sırayı üretir, sonra ertelenen adımlar gelir.
  function expansionSequence(legs, floors) {
    const list = Array.isArray(legs) ? legs : [];
    const steps = stepList(list);
    const counts = list.map((pick, index) => Math.min(
      Math.max(1, Number(floors?.[index]) || 1),
      Math.max(1, pick?.ranked?.length || 1)
    ));
    const used = new Set();
    const sequence = [];
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (let i = 0; i < steps.length; i += 1) {
        if (used.has(i)) continue;
        const step = steps[i];
        if (counts[step.index] !== step.from) continue;
        if (counts[step.index] >= maxPicksOf(list[step.index])) { used.add(i); continue; }
        used.add(i);
        sequence.push(step);
        counts[step.index] += 1;
        progressed = true;
      }
    }
    return sequence;
  }

  // floors: her ayak için en az seçim sayısı (planlayıcı karar verir).
  // Bütçe tabanı karşılamıyorsa null döner; kararı çağıran verir.
  // Dönen `nextStep`, KURAL A yürüyüşünün DURDUĞU adımdır: sığmayan ilk genişleme. Kart bunu
  // "Kullanılmayan: X TL · bir sonraki adım Y TL (N. ayak a→b)" satırında gösterir; plana dokunmaz.
  function allocate(legs, maxColumns, floors) {
    const list = Array.isArray(legs) ? legs : [];
    if (!list.length) return null;
    const counts = list.map((pick, index) => Math.min(
      Math.max(1, Number(floors?.[index]) || 1),
      Math.max(1, pick?.ranked?.length || 1)
    ));
    let columns = productOf(counts);
    if (!(columns <= maxColumns)) return null;
    let nextStep = null;
    for (const step of expansionSequence(list, floors)) {
      // Dizi bütçeden bağımsız; sığmayan İLK adımda durulur (atlama yok ⇒ KURAL A).
      const nextColumns = (columns / counts[step.index]) * (counts[step.index] + 1);
      if (!(nextColumns <= maxColumns)) {
        nextStep = { index: step.index, from: step.from, to: step.from + 1, columns: nextColumns };
        break;
      }
      counts[step.index] += 1;
      columns = nextColumns;
    }
    return { counts, columns, nextStep };
  }

  // OPSİYONEL TAM DOLGU (varsayılan DEĞİL). `allocate` sığmayan ilk adımda durur; bu yüzden
  // bütçe tam dolmaz. Burada sığmayan adım ATLANIR ve sığan en verimli adım alınır: bütçe son
  // kolona kadar kullanılır. Monotonluk bilinçli olarak feda edilir (opt-in anahtar), bu yüzden
  // varsayılan plan hâlâ `allocate`'tır (KURAL A).
  // `startCounts` verilirse (ör. optimizeCouponCounts tohumu) oradan devam eder, asla küçültmez.
  function fillAllocate(legs, maxColumns, floors, startCounts) {
    const list = Array.isArray(legs) ? legs : [];
    if (!list.length) return null;
    const counts = list.map((pick, index) => {
      const limit = Math.max(1, pick?.ranked?.length || 1);
      const floor = Math.min(Math.max(1, Number(floors?.[index]) || 1), limit);
      const start = Math.floor(Number(startCounts?.[index]));
      return Number.isFinite(start) && start > 0 ? Math.min(Math.max(floor, start), limit) : floor;
    });
    let columns = productOf(counts);
    if (!(columns <= maxColumns)) return null;
    // Sonlu döngü: her turda en az bir sayaç artar ve toplam artış sahadaki at sayısıyla sınırlıdır.
    for (let guard = 0; guard < 500; guard += 1) {
      let best = null;
      counts.forEach((count, index) => {
        const ranked = list[index]?.ranked || [];
        if (count >= Math.min(ranked.length, maxPicksOf(list[index]))) return;
        const before = coverageOf(ranked, count);
        const after = coverageOf(ranked, count + 1);
        if (!(before > 0) || !(after > 0)) return;
        const nextColumns = (columns / count) * (count + 1);
        if (!(nextColumns <= maxColumns)) return;
        const gain = (Math.log(after) - Math.log(before)) * count * priorityWeight(list[index]);
        if (!best || gain > best.gain + 1e-12 || (Math.abs(gain - best.gain) <= 1e-12 && index < best.index)) {
          best = { index, gain, nextColumns };
        }
      });
      if (!best) break;
      columns = best.nextColumns;
      counts[best.index] += 1;
    }
    return { counts, columns };
  }

  return { coverageOf, stepList, allocate, fillAllocate, expansionSequence, productOf, priorityWeight, maxPicksOf, BANKO_PRIORITY, RISK_PRIORITY, BANKO_MAX_PICKS };
});
