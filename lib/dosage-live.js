(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceDosageLive = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  function hesaplaDozajVeCD({ B = 0, I = 0, C = 0, S = 0, P = 0 } = {}) {
    const toplam = B + I + C + S + P;
    if (toplam === 0) return { di: 0, cd: 0, toplam: 0 };
    const pay = B + I + C / 2;
    const payda = C / 2 + S + P;
    const di = payda === 0 ? Infinity : Number((pay / payda).toFixed(2));
    const cd = Number((((2 * B + I) - (S + 2 * P)) / toplam).toFixed(2));
    return { di, cd, toplam };
  }

  function hesaplaAkrabalikKatsayisi(ortakAtalar = []) {
    const toplam = (Array.isArray(ortakAtalar) ? ortakAtalar : []).reduce((acc, { n1, n2, fa = 0 } = {}) => {
      const katki = Math.pow(0.5, n1 + n2 + 1) * (1 + fa);
      return acc + katki;
    }, 0);
    return Number(toplam.toFixed(4));
  }

  function normalizeNullableMetric(val) {
    if (val === null || val === undefined || val === "") return null;
    const num = Number(val);
    return Number.isNaN(num) ? null : num;
  }

  function normalizeEkstraAlanlar(ekstra = {}) {
    if (!ekstra || typeof ekstra !== "object") return {};
    return Object.fromEntries(
      Object.entries(ekstra).map(([anahtar, deger]) => {
        if (deger === null || deger === undefined || deger === "") return [anahtar, null];
        if (typeof deger === "number" || (!Number.isNaN(Number(deger)) && String(deger).trim() !== "")) {
          const sayi = Number(deger);
          return [anahtar, Number.isNaN(sayi) ? deger : sayi];
        }
        return [anahtar, deger];
      })
    );
  }

  function birlestirCanliAnalizVerisi({
    puanlar = {},
    ortakAtalar = [],
    pedigreeDosage = null,
    workout = null,
    metrikler = {},
    ekstra = {},
    agirliklar = { pedigreeScore: 0.45, workoutFit: 0.35, workoutSpeed: 0.2 }
  } = {}) {
    const dozaj = hesaplaDozajVeCD(puanlar);
    const inbreedingF = hesaplaAkrabalikKatsayisi(ortakAtalar);
    const pedigreeScore = normalizeNullableMetric(pedigreeDosage?.pedigreeScore);
    const idealDistance = normalizeNullableMetric(pedigreeDosage?.idealDistance);
    const workoutFit = normalizeNullableMetric(workout?.workoutFit);
    const workoutSpeed = normalizeNullableMetric(workout?.speed);
    const temizMetrikler = {
      hp: normalizeNullableMetric(metrikler?.hp),
      dereceUyumu: normalizeNullableMetric(metrikler?.dereceUyumu),
      pistUyumu: normalizeNullableMetric(metrikler?.pistUyumu),
      mesafeUyumu: normalizeNullableMetric(metrikler?.mesafeUyumu)
    };
    const icEkstralar = {
      ...(pedigreeDosage ? Object.fromEntries(Object.entries(pedigreeDosage).filter(([key]) => !["pedigreeScore", "idealDistance"].includes(key))) : {}),
      ...(workout ? Object.fromEntries(Object.entries(workout).filter(([key]) => !["workoutFit", "speed"].includes(key))) : {}),
      ...Object.fromEntries(Object.entries(metrikler || {}).filter(([key]) => !["hp", "dereceUyumu", "pistUyumu", "mesafeUyumu"].includes(key))),
      ...ekstra
    };
    const ekAlanlar = normalizeEkstraAlanlar(icEkstralar);
    const adayBilesenler = [
      { deger: pedigreeScore, agirlik: agirliklar.pedigreeScore ?? 0.45 },
      { deger: workoutFit, agirlik: agirliklar.workoutFit ?? 0.35 },
      { deger: workoutSpeed, agirlik: agirliklar.workoutSpeed ?? 0.2 }
    ].filter((entry) => entry.deger !== null && entry.agirlik > 0);
    const toplamAgirlik = adayBilesenler.reduce((sum, entry) => sum + entry.agirlik, 0);
    const dosageDistanceFit = toplamAgirlik > 0
      ? Number((adayBilesenler.reduce((sum, entry) => sum + entry.deger * entry.agirlik, 0) / toplamAgirlik).toFixed(2))
      : null;
    return {
      dozaj,
      inbreedingF,
      dosageDistanceFit,
      workoutFit,
      workoutSpeed,
      detay: { idealDistance, metrikler: temizMetrikler, ekAlanlar }
    };
  }

  function genellestirAnalizVerisi(hamAt = {}) {
    const puanlar = hamAt.puanlar ?? {
      B: hamAt.B ?? 0,
      I: hamAt.I ?? 0,
      C: hamAt.C ?? 0,
      S: hamAt.S ?? 0,
      P: hamAt.P ?? 0
    };
    const pedigreeDosage = hamAt.pedigreeDosage ?? {
      pedigreeScore: hamAt.pedigreeScore ?? null,
      idealDistance: hamAt.idealDistance ?? null
    };
    const workout = hamAt.workout ?? {
      workoutFit: hamAt.workoutFit ?? null,
      speed: hamAt.workoutSpeed ?? hamAt.speed ?? null
    };
    const metrikler = hamAt.metrikler ?? {
      hp: hamAt.hp ?? null,
      dereceUyumu: hamAt.dereceUyumu ?? null,
      pistUyumu: hamAt.pistUyumu ?? null,
      mesafeUyumu: hamAt.mesafeUyumu ?? null
    };
    const bilinenAnahtarlar = new Set([
      "puanlar", "B", "I", "C", "S", "P", "ortakAtalar", "pedigreeDosage", "pedigreeScore",
      "idealDistance", "workout", "workoutFit", "workoutSpeed", "speed", "metrikler", "hp",
      "dereceUyumu", "pistUyumu", "mesafeUyumu", "ekstra", "agirliklar"
    ]);
    const otomatikEkstra = Object.fromEntries(Object.entries(hamAt).filter(([key]) => !bilinenAnahtarlar.has(key)));
    return birlestirCanliAnalizVerisi({
      puanlar,
      ortakAtalar: hamAt.ortakAtalar ?? [],
      pedigreeDosage,
      workout,
      metrikler,
      agirliklar: hamAt.agirliklar,
      ekstra: { ...otomatikEkstra, ...(hamAt.ekstra ?? {}) }
    });
  }

  return {
    hesaplaDozajVeCD,
    hesaplaAkrabalikKatsayisi,
    normalizeNullableMetric,
    normalizeEkstraAlanlar,
    birlestirCanliAnalizVerisi,
    genellestirAnalizVerisi,
    calculateDosageAndCenter: hesaplaDozajVeCD,
    calculateWrightInbreeding: hesaplaAkrabalikKatsayisi,
    mergeLiveAnalysisData: birlestirCanliAnalizVerisi,
    generalizeAnalysisData: genellestirAnalizVerisi
  };
});
