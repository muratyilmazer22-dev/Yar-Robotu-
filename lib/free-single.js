// SERBEST DAĞITIM (v367 serbest tek, v383 serbest dağıtım) — tek kuponun at dağıtımı. Kupon yine tek kupondur.
//
// Kolon bütçesi içinde Σ log(kapsam), yani 6/6 ihtimali en yüksek olan dağıtım seçilir; tek sayısı baştan sabit değildir
// ve karışık (entropisi yüksek) ayağa da tek at yazılabilir. Ölçüm: docs/SERBEST-DAGITIM-OLCUMU.md.
//   · 300 TL'nin altında her bütçe kendi en iyi dağılımını alır. KURAL A (bütçe artınca at düşmez) burada GEÇERLİ DEĞİLDİR,
//     bu yüzden "sıradaki at" da yazılmaz.
//   · 300 TL ve üstünde (yalnız yerli) merdiven 300 TL'nin en iyi dağılımından başlar; 600, 1200, 2400 ve 4800 TL durakları bir
//     öncekini içerir, aradaki bütçe sonraki durağa kolon başına en çok kazandıran attan yürür. KURAL A GEÇERLİDİR.
//   · Yabancıda 300 TL ve üstü lib/value-ladder.js'tedir: orada serbest dağıtım kör kapıda kazanç vermedi.
// Değişmeyenler: at sırası ve olasılıklar; şişkin favorili ayağın tek kalmaması; doğrulama ve kolon matematiği
// (lib/coupon-ladder.js + lib/coupon-protection.js). AGF yoksa, mod değiştiyse ya da bütçe güvenli tabana yetmiyorsa eski
// yol aynen çalışır. Saf modül: DOM / ağ / saat / rastgelelik yok; girdi seçimleri değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./value-ladder'), require('./coupon-ladder'));
  else root.RaceFreeSingle = factory(root.RaceValueLadder, root.RaceCouponLadder);
})(typeof globalThis === 'undefined' ? this : globalThis, function (ladder, base) {
  const VERSION = 'free-single-2.0.0';
  // Bu bütçeden itibaren KURAL A geçerlidir.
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

  // `from` dağılımından `to` dağılımına kolon başına en çok kazandıran attan başlayan adımlar.
  function walk(covers, from, to) {
    const counts = from.slice();
    const steps = [];
    const gain = (index) => Math.log(covers[index][counts[index]] / covers[index][counts[index] - 1]) / Math.log((counts[index] + 1) / counts[index]);
    for (;;) {
      const open = counts.map((_, index) => index).filter((index) => counts[index] < to[index]);
      if (!open.length) return steps;
      const index = open.reduce((best, next) => (gain(next) > gain(best) ? next : best));
      steps.push({ index, from: counts[index], to: counts[index] + 1, stage: 'free-single' });
      counts[index] += 1;
    }
  }

  // 300 TL altı: bütçenin en iyi dağılımı. 300 TL ve üstü: bütçeyi görmeyen tek adım sırası (KURAL A); nerede durulacağını
  // lib/coupon-ladder.js `countsAt` belirler.
  function stepsFor(covers, low, budget, price) {
    const columns = (money) => Math.floor(money / price + 1e-9);
    const ones = covers.map(() => 1);
    if (budget < UPPER_BUDGET) {
      const counts = bestCounts(covers, low, columns(budget));
      return counts && walk(covers, ones, counts);
    }
    const steps = [];
    let counts = ones;
    let floor = low;
    for (const stop of ladder.STOPS.filter((money) => money >= UPPER_BUDGET)) {
      const target = bestCounts(covers, floor, columns(stop));
      if (!target) return null;
      steps.push(...walk(covers, counts, target));
      counts = floor = target;
    }
    return [...steps, ...walk(covers, counts, covers.map((cover) => cover.length))];
  }

  // Bütçenin merdiveni. Kural bu bütçede ya da bu kartta çalışmıyorsa null.
  function build(picks, budget, unit, options = {}) {
    const price = Number(unit);
    const money = Number(budget);
    if (options.ladder || !(price > 0) || !(money > 0) || (options.foreign && money >= UPPER_BUDGET) || !ladder.applies(picks, options)) return null;
    const limit = Math.floor(money / price + 1e-9);
    const old = ladder.build(picks, { ...options, unit: price });
    if (limit < product(old.hard)) return null;
    const low = old.legs.map((leg) => (membersOf(leg.ranked[0]).some((horse) => horse?.overbetRisk?.preventSingle === true) ? Math.min(2, leg.ranked.length) : 1));
    const steps = stepsFor(old.legs.map((leg) => leg.coverChance), low, money, price);
    if (!steps) return null;
    const { counts } = base.countsAt({ legs: old.legs, steps }, limit);
    // KURAL B doğrulaması (kaos ayağına tek yazılmaz) yalnız eski kuralındır; tek yazılan karışık ayak işaretini taşımaz.
    const flags = old.flags.map((flag, index) => flag && counts[index] > 1);
    const legs = old.legs.map((leg, index) => {
      const single = counts[index] === 1 && leg.ranked.length > 1;
      const market = ladder.marketOf(leg.ranked[0]);
      const agree = market >= Math.max(...leg.ranked.map(ladder.marketOf)) - 1e-9;
      const strong = single && agree && market >= ladder.STRONG_SHARE;
      return {
        ...leg, chaosLeg: flags[index], noSingle: !single && leg.ranked.length > 1, singleEligible: single, bankoLocked: single, bankoCandidate: strong,
        bankoCandidateShare: single ? Math.round(market * 1000) / 10 : undefined, singleKind: single ? (strong ? 'banko' : 'forced') : null,
        bankoCandidateReason: single ? (agree ? 'model ve AGF 1. sırada aynı at' : 'model lideri, AGF lideri değil') : ''
      };
    });
    return {
      ...old, legs, flags, chaos: { ...old.chaos, flags, effectiveFlags: flags }, hard: low, soft: low, freeSingle: true,
      singles: counts.flatMap((count, index) => (count === 1 ? [index] : [])),
      steps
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
  const NEW_TEXT = Object.freeze(['Bütçe teki: ', '; para öteki ayaklarda 6/6 ihtimalini daha çok artırdığı için bu ayağa tek at yazıldı. ']);
  function legReason(summary, pick, index) {
    return OLD_TEXT.reduce((text, old, at) => text.replace(old, NEW_TEXT[at]), summary.legReason(pick, index));
  }

  return { VERSION, UPPER_BUDGET, bestCounts, build, plan, legReason };
});
