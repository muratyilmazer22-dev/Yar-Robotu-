// Merkezi BANKO / TEK AT karar fonksiyonu — TEK KAYNAK (izole, saf, deterministik).
//
// Önceden 12 (v290), 12.5 (coupon-optimizer), 15 (dominant favori) ve 25 (coupon-protection)
// puanlık dört ayrı "banko farkı" eşiği vardı; aynı ayak bir katmanda banko, başka katmanda
// "eşit rakip" sayılabiliyordu. Bu modül kararı tek yerde toplar:
//
//   * Banko kilidi YALNIZ model puanında 1. sıradaki at için geçerlidir.
//   * 2. atla fark SIFIR veya NEGATİFSE (beraberlik) banko kilidi ASLA açılmaz.
//   * Yakın fark (<= NEAR_TIE) "Eşit Rakip" bandıdır; banko kilidi açılmaz.
//   * Fark >= SINGLE_GAP ise banko; ya da piyasa payı >= MARKET_LOCK_SHARE ve fark
//     "eşit rakip" bandının dışındaysa banko (güçlü piyasa favorisi gerekçesi).
//
// AGF tek başına (fark pozitif değilken) banko üretmez: %45 AGF'li at model puanında
// 2. ise veya farkı sıfırsa tek at yazılmaz.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RaceBankoDecision = factory();
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'banko-decision-1.0.0';
  const CONFIG = Object.freeze({
    // Tek "anlamlı fark" eşiği (puan). Tüm katmanlar bunu kullanır.
    SINGLE_GAP: 12,
    // Bu bandın içindeki fark "Eşit Rakip" sayılır; banko kilidi açılmaz.
    NEAR_TIE: 6,
    // Güçlü piyasa favorisi eşiği (ayaktaki AGF kütlesinin %45'i).
    MARKET_LOCK_SHARE: 45,
    // Baskın favori (açık koşu istisnası) eşikleri.
    DOMINANT_AGF: 70,
    DOMINANT_GAP: 12
  });

  function num(value) {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  function activeUnits(ranked) {
    return (Array.isArray(ranked) ? ranked : []).filter((unit) => unit && unit.scratched !== true);
  }

  function marketLeaderShare(ranked) {
    const list = activeUnits(ranked);
    const agf = list.map((unit) => Math.max(0, Number(unit?.agf) || 0));
    const mass = agf.reduce((sum, value) => sum + value, 0);
    return mass > 0 ? (agf[0] / mass) * 100 : 0;
  }

  // Ana karar. `options.gapThreshold` / `marketShareThreshold` yalnız çağıranın
  // belgelenmiş bir gerekçesi varsa değiştirilebilir (varsayılan CONFIG).
  function evaluate(ranked, options = {}) {
    const list = activeUnits(ranked);
    const gapThreshold = num(options.gapThreshold) ?? CONFIG.SINGLE_GAP;
    const shareThreshold = num(options.marketShareThreshold) ?? CONFIG.MARKET_LOCK_SHARE;
    if (list.length <= 1) {
      return {
        version: VERSION,
        locked: false,
        single: list.length === 1,
        gap: null,
        leaderShare: list.length ? 100 : 0,
        modelLeader: true,
        nearTie: false,
        label: list.length === 1 ? 'Tek at' : 'At yok',
        reasons: list.length === 1 ? ['tek kosabilir at'] : ['bos ayak']
      };
    }
    const leaderScore = num(list[0]?.score) ?? 0;
    const topScore = list.reduce((best, unit) => Math.max(best, num(unit?.score) ?? 0), leaderScore);
    // Sıra bozulmuş olsa bile "model lideri" en yüksek puanlı attır.
    const modelLeader = leaderScore >= topScore - 1e-9;
    const gap = round1(leaderScore - (num(list[1]?.score) ?? 0));
    const positiveGap = Number.isFinite(gap) && gap > 0;
    const leaderShare = marketLeaderShare(list);
    const nearTie = !positiveGap || gap <= CONFIG.NEAR_TIE;
    const strongMarket = leaderShare >= shareThreshold && !nearTie;
    const clearModel = gap >= gapThreshold;
    // v344 KURAL 2/3 koruması: ayakta "Gizli Form / son yarış tuzağı" adayı varsa o ayak
    // banko kilitlenmez — favorinin zayıf karnı tam olarak bu sinyaldir. Lider yine 1. sırada
    // kalır; yalnız "tek at" yazılmaz (kapsam korunur).
    const hiddenFormLeg = list.some((unit) => unit?.hiddenFormCandidate === true);
    const locked = modelLeader && positiveGap && (clearModel || strongMarket) && !hiddenFormLeg;
    const reasons = [];
    if (!modelLeader) reasons.push('not-model-leader');
    if (!positiveGap) reasons.push('no-positive-gap');
    if (nearTie && positiveGap) reasons.push('near-tie');
    if (hiddenFormLeg) reasons.push('hidden-form-candidate');
    return {
      version: VERSION,
      locked,
      single: false,
      gap: Number.isFinite(gap) ? gap : null,
      leaderShare: round1(leaderShare),
      modelLeader,
      nearTie,
      label: locked ? 'Banko' : nearTie ? 'Eşit Rakip' : 'Daha net',
      reasons
    };
  }

  function isLocked(ranked, options = {}) {
    return evaluate(ranked, options).locked;
  }

  return { VERSION, CONFIG, evaluate, isLocked, marketLeaderShare };
});
