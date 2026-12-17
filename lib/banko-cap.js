// v303 final — orta bütçede en fazla iki banko.
//
// Banko kanıtı (AGF lideri >= %45 veya model farkı >= 25) çekirdek
// `lib/coupon-protection.js` içinde kalır; bu modül yalnız seçilmiş kilitleri
// en güçlü İKİ ayakla sınırlar. Böylece çekirdek hash'i değişmez, üçüncü tek
// at zorlu ayağa döner ve KURAL A (bütçe artınca sayaç düşmez) korunur.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./coupon-protection'));
  } else {
    root.RaceBankoCap = factory(root.RaceCouponProtection);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (protection) {
  const MAX_BANKO_LEGS = 2;

  function evidenceOf(pick) {
    if (pick?.bankoLock && typeof pick.bankoLock === 'object') return pick.bankoLock;
    return protection?.bankoLockOf ? protection.bankoLockOf(pick) : { locked: false, leaderShare: 0, gap: null };
  }

  function cap(picks) {
    const list = Array.isArray(picks) ? picks : [];
    const candidates = list
      .map((pick, index) => ({ index, pick, evidence: evidenceOf(pick) }))
      .filter((entry) => entry.pick?.bankoLocked === true && entry.evidence?.locked === true)
      .sort((a, b) => (Number(b.evidence.leaderShare) || 0) - (Number(a.evidence.leaderShare) || 0)
        || (Number(b.evidence.gap) || 0) - (Number(a.evidence.gap) || 0)
        || a.index - b.index);
    const keep = new Set(candidates.slice(0, MAX_BANKO_LEGS).map((entry) => entry.index));
    candidates.forEach((entry) => {
      if (!keep.has(entry.index)) {
        entry.pick.bankoLocked = false;
        // v307: kısıt (1 ata sabitleme) ve "Banko Adayı" işareti yalnız geçerli kilide bağlıdır;
        // kilit düşünce ikisi de düşer (yabancı modun kendi banko adayı korunur).
        entry.pick.bankoCap = false;
        if (entry.pick.allocationTier === 'banko') {
          entry.pick.bankoCandidate = false;
          delete entry.pick.bankoCandidateShare;
          delete entry.pick.allocationTier;
        }
      }
    });
    return list;
  }

  return { MAX_BANKO_LEGS, cap };
});
