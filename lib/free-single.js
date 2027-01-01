// SERBEST TEK (v367) — 300 TL'nin altında kuponun at dağıtımı. Kupon yine tek kupondur.
//
// Eski kural (lib/value-ladder.js) 150 TL'ye kadar iki ayağı zorunlu tek yapar, öteki dört ayağa en az 2 at yazar; 150 ile
// 300 TL arasında da bir sonraki duraktan önce paranın bir kısmını harcamaz. Burada tek sayısı baştan sabit değildir:
// kolon bütçesi içinde Σ log(kapsam), yani 6/6 ihtimali en yüksek olan dağıtım seçilir. Değişmeyen kurallar:
//   · at sırası, olasılıklar ve 300 TL ile üstü aynen lib/value-ladder.js'tedir,
//   · KURAL B: entropisi en yüksek iki (kaos) ayağa ve şişkin favorili ayağa tek at yazılmaz,
//   · doğrulama ve kolon matematiği yine lib/coupon-ladder.js + lib/coupon-protection.js'tedir.
// KURAL A (bütçe artınca at düşmez) bu aralıkta GEÇERLİ DEĞİLDİR: her bütçe kendi en iyi dağılımını alır. Bu yüzden
// "sıradaki at" da yazılmaz. AGF yoksa, mod değiştiyse ya da bütçe güvenli tabana yetmiyorsa eski yol aynen çalışır.
// Saf modül: DOM / ağ / saat / rastgelelik yok; girdi seçimleri değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./value-ladder'));
  else root.RaceFreeSingle = factory(root.RaceValueLadder);
})(typeof globalThis === 'undefined' ? this : globalThis, function (ladder) {
  const VERSION = 'free-single-1.0.0';
  // Bu bütçeden itibaren lib/value-ladder.js karar verir.
  const UPPER_BUDGET = 300;

  const membersOf = (unit) => (Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit]);
  const product = (counts) => counts.reduce((total, count) => total * count, 1);

  // Kolon sınırı içinde Σ log(kapsam) en büyük at sayıları; eşitlikte ucuz olan. `low`: ayağın en az at sayısı.
  function bestCounts(covers, low, limit) {
    let states = new Map([[1, { value: 0, counts: [] }]]);
    covers.forEach((cover, index) => {
      const next = new Map();
      for (const [columns, state] of states) {
        for (let count = low[index]; count <= cover.length && columns * count <= limit; count += 1) {
          const value = state.value + Math.log(cover[count - 1]);
          const known = next.get(columns * count);
          if (!known || value > known.value + 1e-12) next.set(columns * count, { value, counts: [...state.counts, count] });
        }
      }
      states = next;
    });
    const ranked = [...states].sort(([a, x], [b, y]) => (Math.abs(x.value - y.value) > 1e-12 ? y.value - x.value : a - b));
    return ranked[0]?.[1].counts || null;
  }

  // Bütçenin merdiveni: adımlar doğrudan hedef dağılıma çıkar. Bu aralığın dışında null.
  function build(picks, budget, unit, options = {}) {
    const price = Number(unit);
    if (options.ladder || !(price > 0) || !(Number(budget) > 0) || Number(budget) >= UPPER_BUDGET || !ladder.applies(picks, options)) return null;
    const limit = Math.floor(Number(budget) / price + 1e-9);
    const base = ladder.build(picks, { ...options, unit: price });
    if (limit < product(base.hard)) return null;
    const low = base.legs.map((leg, index) => (base.flags[index] || membersOf(leg.ranked[0]).some((horse) => horse?.overbetRisk?.preventSingle === true) ? Math.min(2, leg.ranked.length) : 1));
    const counts = bestCounts(base.legs.map((leg) => leg.coverChance), low, limit);
    if (!counts) return null;
    const legs = base.legs.map((leg, index) => {
      const single = counts[index] === 1 && leg.ranked.length > 1;
      const market = ladder.marketOf(leg.ranked[0]);
      const agree = market >= Math.max(...leg.ranked.map(ladder.marketOf)) - 1e-9;
      const strong = single && agree && market >= ladder.STRONG_SHARE;
      return {
        ...leg, noSingle: !single && leg.ranked.length > 1, singleEligible: single, bankoLocked: single, bankoCandidate: strong,
        bankoCandidateShare: single ? Math.round(market * 1000) / 10 : undefined, singleKind: single ? (strong ? 'banko' : 'forced') : null,
        bankoCandidateReason: single ? (agree ? 'model ve AGF 1. sırada aynı at' : 'model lideri, AGF lideri değil') : ''
      };
    });
    return {
      ...base, legs, hard: low, soft: low, freeSingle: true,
      singles: counts.flatMap((count, index) => (count === 1 ? [index] : [])),
      steps: counts.flatMap((count, index) => Array.from({ length: count - 1 }, (_, step) => ({ index, from: step + 1, to: step + 2, stage: 'free-single' })))
    };
  }

  // lib/value-ladder.js `plan` ile aynı girdi ve çıktı. Zorunlu tek olmadığı için etiket "Bütçe teki"dir.
  function plan(picks, budget, unit, options = {}) {
    const free = build(picks, budget, unit, options);
    if (!free) return ladder.plan(picks, budget, unit, options);
    const planned = ladder.plan(picks, budget, unit, { ...options, ladder: free });
    for (const pick of planned.ok ? planned.picks : []) {
      if (pick.count === 1 && pick.singleKind === 'forced') pick.difficulty = { ...pick.difficulty, label: 'Bütçe teki' };
    }
    return planned;
  }

  // Ayağın gerekçesi lib/strategy-summary.js'ten gelir; "zorunlu tek" ve "en net iki ayak" yalnız eski kuralda doğrudur.
  const OLD_TEXT = Object.freeze(['Zorunlu tek: ', ', ama altı ayağın en net ikisinden biri. ']);
  const NEW_TEXT = Object.freeze(['Bütçe teki: ', '; bu parayla 6/6 ihtimali en yüksek dağılım bu ayağa tek at yazıyor. ']);
  function legReason(summary, pick, index) {
    return OLD_TEXT.reduce((text, old, at) => text.replace(old, NEW_TEXT[at]), summary.legReason(pick, index));
  }

  return { VERSION, UPPER_BUDGET, bestCounts, build, plan, legReason };
});
