// v310 — BÜTÇE İÇİ KURGU (ekonomik, yüksek risk). Korunan planlayıcı güvenli tabanın
// altındaki bütçeyi reddettiğinde kupon ekranı boş kalmaz: bu modül bütçeye sığan, model
// sırasını koruyan deterministik bir kurgu üretir. Saf modül: DOM, ağ ve depolama erişimi
// yoktur; girdiyi değiştirmez, her çağrıda yeni bir sayaç dizisi döndürür.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceBudgetFit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const VERSION = 'v310.1';
  const MAX_STEPS = 600;

  function legShares(pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    const agf = ranked.map((unit) => {
      const value = Number(unit?.agf);
      return Number.isFinite(value) && value > 0 ? value : null;
    });
    const agfMass = agf.reduce((sum, value) => sum + (value || 0), 0);
    if (agfMass > 0) return agf.map((value) => (value === null ? 0 : value / agfMass));
    const shares = ranked.map((unit) => Math.max(0, Number(unit?.modelShare) || 0));
    const mass = shares.reduce((sum, value) => sum + value, 0);
    if (mass > 0) return shares.map((value) => value / mass);
    const uniform = ranked.length ? 1 / ranked.length : 0;
    return ranked.map(() => uniform);
  }

  function build(picks, budget, unit, options = {}) {
    const legs = Array.isArray(picks) ? picks : [];
    if (!legs.length) return { ok: false, error: 'Kupon için ayak bulunamadı.' };
    if (!Number.isFinite(unit) || unit <= 0) return { ok: false, error: 'Kolon birim fiyatı 0’dan büyük olmalı.' };
    if (!Number.isFinite(budget) || budget <= 0) return { ok: false, error: 'Bütçe 0’dan büyük olmalı.' };
    const maxColumns = Math.floor(budget / unit + 1e-9);
    if (maxColumns < 1) {
      return { ok: false, error: `Girilen bütçe tek kolon için yetersiz; en az ${unit.toFixed(2)} TL gerekir.` };
    }
    if (legs.some((pick) => !Array.isArray(pick?.ranked) || !pick.ranked.length)) {
      return { ok: false, error: 'Açık ayaklardan birinde koşabilir at bulunamadı.' };
    }

    const shares = legs.map(legShares);
    // v319.1 — MAIDEN KORUMASI: bankosuz Maiden risk ayağı en az `minPicks` (3) seçim alır;
    // net favori donor ayağı (riskDonor) 1 seçime inebilir. Risk ayağı `maxPicks` ile 3'te
    // tutulur ki 3. slot robot terfisi küçük bütçeli kuponda da devreye girsin.
    // KURAL B (v329): canlı uygulama `globalThis.RACE_ENFORCE_CHAOS_FLOOR = true` ile açar.
    // Varsayılan (Node testleri ve eski çağıranlar) KAPALIDIR; böylece mevcut davranış ve
    // pinlenmiş planlar birebir korunur, canlıda ise kaos/Zorlu ayak tek ata inmez.
    const enforceChaosFloor = options.enforceChaosFloor === true
      || globalThis.RACE_ENFORCE_CHAOS_FLOOR === true;
    const floors = legs.map((pick) => {
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      // Yalnız bütçe dengeleyicinin işaretlediği risk ayağı taban alır; mevcut diğer
      // `minPicks` işaretleri (kenar koruması) burada ayrıca uygulanmaz, davranış korunur.
      const value = pick?.riskFloor3 === true ? Number(pick?.minPicks) : NaN;
      let floor = Number.isFinite(value) && value > 1 ? Math.floor(value) : 1;
      // v329 — KURAL B (canlı yol): ekonomi kurgusunda kaos/Zorlu ayak tek ata inmez.
      // Yalnız `enforceChaosFloor` açıkken uygulanır; varsayılan davranış (testler ve eski
      // çağıranlar) birebir korunur. Bütçe 2'li tabanı karşılamıyorsa aşağıdaki toplu 1'e
      // gevşetme devreye girer ve kupon yine kurulur (boş ekran yok).
      if (enforceChaosFloor && (pick?.chaosLeg === true || pick?.riskLeg === true || pick?.noSingle === true)) floor = Math.max(floor, 2);
      return Math.min(Math.max(1, floor), Math.max(1, ranked.length));
    });
    const caps = legs.map((pick) => {
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      const value = Number(pick?.maxPicks);
      const cap = Number.isFinite(value) && value > 0 ? Math.floor(value) : ranked.length;
      return Math.min(Math.max(1, cap), Math.max(1, ranked.length));
    });
    const productOf = (vector) => vector.reduce((product, count) => product * count, 1);
    // Taban bütçeye sığmıyorsa (uç durum) 1'e gevşet; ekonomi kurgu asla çökmez.
    // v329: KURAL B açıkken önce korumasız (Net/Dengeli) ayakların tabanı 1'e indirilir;
    // kaos/Zorlu ayakların 2 tabanı yalnız bütçe hiç yetmiyorsa bozulur.
    let baseFloors = productOf(floors) <= maxColumns ? floors : legs.map(() => 1);
    if (productOf(floors) > maxColumns && enforceChaosFloor) {
      const relaxed = floors.map((floor, index) => {
        const pick = legs[index];
        const protectedLeg = pick?.chaosLeg === true || pick?.riskLeg === true || pick?.noSingle === true;
        return protectedLeg ? floor : 1;
      });
      if (productOf(relaxed) <= maxColumns) baseFloors = relaxed;
    }
    const counts = baseFloors.slice();
    const columnsOf = () => counts.reduce((product, count) => product * count, 1);
    const coverageOf = (index, count) => shares[index].slice(0, count).reduce((sum, value) => sum + value, 0);

    for (let step = 0; step < MAX_STEPS; step += 1) {
      const columns = columnsOf();
      let best = null;
      for (let index = 0; index < legs.length; index += 1) {
        const ranked = legs[index].ranked;
        const count = counts[index];
        if (count >= caps[index] || count >= ranked.length) continue;
        const nextColumns = (columns / count) * (count + 1);
        if (nextColumns > maxColumns) continue;
        const gain = Math.max(0, coverageOf(index, count + 1) - coverageOf(index, count));
        // Kazanç / göreli kolon maliyeti; eşitlikte küçük ayak indeksi (deterministik).
        const priority = gain > 0 ? gain / ((count + 1) / count - 1) : 0;
        if (!best || priority > best.priority + 1e-12) best = { index, priority };
      }
      if (!best) break;
      counts[best.index] += 1;
    }

    // Açgözlü tur 64 kolonda durabilir (3. at 96 kolon ister) ama 80 kolon 5-1-2-2-2-2 gibi
    // bir dağılımla bütçeye tam sığar. Küçük ve deterministik bir arama en yüksek sığan kolonu
    // ve eşit kolonda en yüksek kapsamı seçer (6 ayak × en fazla 9 at → sınırlı düğüm).
    const search = (() => {
      let best = { counts: counts.slice(), columns: columnsOf() };
      const current = baseFloors.slice();
      const limits = legs.map((pick, index) => Math.min(9, Math.max(caps[index], baseFloors[index])));
      let nodes = 0;
      const coverage = (vector) => vector.reduce((sum, count, index) => sum + coverageOf(index, count), 0);
      const visit = (index, product) => {
        if (nodes++ > 300000) return;
        if (index === legs.length) {
          if (product > best.columns
            || (product === best.columns && coverage(current) > coverage(best.counts))) {
            best = { counts: current.slice(), columns: product };
          }
          return;
        }
        for (let count = baseFloors[index]; count <= limits[index]; count += 1) {
          const next = product * count;
          if (next > maxColumns) break;
          current[index] = count;
          visit(index + 1, next);
        }
        current[index] = baseFloors[index];
      };
      visit(0, 1);
      return best;
    })();
    const finalCounts = search.columns >= columnsOf() ? search.counts : counts.slice();
    for (let index = 0; index < counts.length; index += 1) counts[index] = finalCounts[index];
    const columns = columnsOf();
    if (columns > maxColumns) return { ok: false, error: 'Bütçe içi kurgu üretilemedi.' };
    const total = Math.round(columns * unit * 100) / 100;
    const probability = legs.reduce((product, pick, index) => product * coverageOf(index, counts[index]), 1) * 0.75;
    const plan = {
      counts: counts.slice(),
      columns,
      total,
      maxColumns,
      referenceBudget: budget,
      budgetExceeded: false,
      budgetNarrowed: columns < maxColumns,
      budgetCoverageLimited: true,
      coverageByLeg: counts.map((count, index) => Math.round(coverageOf(index, count) * 1000) / 10),
      sixLegProbability: Number.isFinite(probability) && probability > 0 ? probability : null,
      mode: 'economy'
    };
    return {
      ok: true,
      plan,
      selectedMode: 'economy',
      modeReason: 'Bütçe güvenli tabanın altında; bütçeye sığdırılmış ekonomik kurgu.',
      modeSelection: { mode: 'economy', reason: 'Bütçe içi kurgu.', metrics: null },
      economy: true
    };
  }

  return { VERSION, build };
});
