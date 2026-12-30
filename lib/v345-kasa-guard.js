// v345.0 — KASA KORUMA (NO-BET) KALKANI (izole, çekirdek dışı, deterministik).
//
// MADDE 1: 6'lı programda 4 veya daha fazla dağınık ayak (ilk-2 AGF payı < %55) varsa VE net
// güvenilirlikli bir banko adayı çıkmıyorsa kullanıcıya "BUGÜN PAS GEÇ" uyarısı verilir.
// Her altılı ayrı değerlendirilir. AGF yoksa kaos bayrağı ve tek at yasağı yedek ölçüttür.
// Uyarı kupon üretimini ENGELLEMEZ; yalnız kasa koruma tavsiyesidir.
//
// Hiçbir puanlama ağırlığı, kupon kuralı, kolon matematiği veya v344 karar kuralı değişmez.
// Eşik: ilk iki atın AGF payı toplamı < %55 ise ayak dağınıktır.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RaceV345KasaGuard = factory();
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'v345-kasa-guard-1.0.0';
  const CHAOS_TOP2_MAX = 55;
  const CHAOS_MIN_LEGS = 4;
  const MESSAGE = '⛔ BUGÜN PAS GEÇ (YÜKSEK KAOS — KASA KORUMA MODU)';
  const DETAIL = 'Bu program aşırı sürprize açık: 4+ dağınık ayak var ve net güvenilirlikli banko adayı yok. Kupon üretildi ama oynamaman önerilir (kasa koruma).';

  function top2ShareOf(pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    const mass = ranked.reduce((sum, unit) => sum + (Number(unit?.agf) > 0 ? Number(unit.agf) : 0), 0);
    if (!(mass > 0)) return null;
    const top2 = ranked
      .map((unit) => Number(unit?.agf) || 0)
      .sort((a, b) => b - a)
      .slice(0, 2)
      .reduce((sum, value) => sum + value, 0);
    return (top2 / mass) * 100;
  }

  function riskKindOf(pick) {
    // AGF varsa tek ölçüt mutlak dağınıklıktır: göreli kaos bayrağı her altılıda 2 ayak seçer,
    // tek at yasağı ise teke inmeyen her ayakta vardır; ikisi de günü ayırt etmez.
    const top2 = top2ShareOf(pick);
    if (top2 !== null) return top2 < CHAOS_TOP2_MAX ? 'kaos' : null;
    if (pick?.chaosLeg === true) return 'kaos';
    const key = String(pick?.difficulty?.key || '');
    const label = String(pick?.difficulty?.label || '');
    if (key === 'chaos' || /kaos ayak/i.test(label)) return 'kaos';
    if (pick?.noSingle === true) return 'yüksek risk';
    if (pick?.riskLeg === true && /yüksek risk/i.test(String(pick?.riskLegReason || ''))) return 'yüksek risk';
    return null;
  }

  function isBanker(pick) {
    const count = Number(pick?.count);
    // Bütçenin zorladığı tek (AGF payı %50'nin altında) güvenli banko sayılmaz; uyarıyı susturmaz.
    if (count !== 1 || pick?.singleKind === 'forced') return false;
    return pick?.singleEligible === true
      || pick?.bankoLocked === true
      || pick?.dominantFavorite === true
      || pick?.bankoCandidate === true;
  }

  function evaluate(picks) {
    const list = Array.isArray(picks) ? picks : [];
    const chaosLegs = [];
    list.forEach((pick, index) => {
      const kind = riskKindOf(pick);
      if (kind) chaosLegs.push({ leg: index + 1, kind });
    });
    const bankerPick = list.find((pick) => isBanker(pick)) || null;
    const bankerIndex = bankerPick ? list.indexOf(bankerPick) + 1 : null;
    const noBet = chaosLegs.length >= CHAOS_MIN_LEGS && !bankerPick;
    return {
      version: VERSION,
      noBet,
      chaosCount: chaosLegs.length,
      threshold: CHAOS_MIN_LEGS,
      chaosLegs,
      banker: bankerPick
        ? { leg: bankerIndex, number: Number(bankerPick.number ?? bankerPick?.ranked?.[0]?.number) || null }
        : null,
      message: noBet ? MESSAGE : '',
      detail: noBet ? DETAIL : '',
      note: noBet
        ? 'Kupon üretimi engellenmedi; bu yalnız kasa koruma uyarısıdır (puanlama/kupon matematiği değişmedi).'
        : 'Kasa koruma eşiği aşılmadı (4+ dağınık ayak ve banko yok koşulu birlikte aranır).'
    };
  }

  // Bir günün altılıları: her kupon kendi 6 ayağıyla değerlendirilir, ayaklar toplanmaz.
  // coupons: [{ ordinal, picks }] → uyarı verilen altılılar (yoksa null).
  function evaluatePools(coupons) {
    const pools = (Array.isArray(coupons) ? coupons : [])
      .filter((coupon) => Array.isArray(coupon?.picks) && coupon.picks.length)
      .map((coupon, index) => ({ ordinal: Number(coupon.ordinal) || index + 1, ...evaluate(coupon.picks) }))
      .filter((pool) => pool.noBet);
    return pools.length ? { message: MESSAGE, detail: DETAIL, note: pools[0].note, pools } : null;
  }

  return { VERSION, CHAOS_TOP2_MAX, CHAOS_MIN_LEGS, MESSAGE, DETAIL, top2ShareOf, riskKindOf, isBanker, evaluate, evaluatePools };
});
