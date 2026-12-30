// Olasılık merdiveni (v364) — canlı kuponun adım sırası. Girdi: kalibre kazanma olasılıkları (lib/win-probability.js).
//
// 6/6 ihtimali = ayakların (yazılan atların olasılık toplamı) çarpımıdır; kupon bu çarpımın logaritmasını
// kolon bütçesi içinde büyütür:
//   1. Her ayakta atlar kazanma olasılığına göre dizilir.
//   2. İki ayak tek adayıdır: Shannon entropisi en yüksek iki (kaos) ayak hiç aday olmaz; kalanlardan önce
//      modelin ve AGF'nin 1. atı aynı olanlar, sonra liderinin olasılığı yüksek olanlar gelir.
//   3. 150 TL'ye kadar bu iki ayak ZORUNLU tektir, öteki dört ayak en az 2 at taşır.
//   4. 150 TL'nin üstünde tekler de açılabilir: karar bütçe kısıtlı log-olasılık en iyilemesinindir.
//   5. En iyileme sabit ara bütçelerde yapılır ve her durak bir öncekini içerir. Aradaki adımlar kolon başına
//      en çok kazanma payı ekleyen attan başlar. Bütçe artınca at düşmez (KURAL A).
//
// Adım sırası kullanıcının bütçesini görmez; bütçe yalnız sıranın nerede duracağını belirler. Doğrulama ve
// kolon matematiği lib/coupon-ladder.js + lib/coupon-protection.js'tedir. Olasılık yoksa (AGF yayınlanmadı),
// "Sürpriz"/"Standart" modu seçiliyse ya da dağıtım anahtarı kapalıysa eski merdiven aynen çalışır.
// Saf modül: DOM / ağ / saat / rastgelelik yok; girdi seçimleri değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./coupon-ladder'), require('./win-probability'));
  else root.RaceValueLadder = factory(root.RaceCouponLadder, root.RaceWinProbability);
})(typeof globalThis === 'undefined' ? this : globalThis, function (base, win) {
  const VERSION = 'probability-ladder-2.0.0';
  const LOW_BUDGET = 150;
  const FORCED_SINGLES = 2;
  const CHAOS_LEGS = 2;
  // Duraklar 150 TL'den sonra ikiye katlanır: sık durak teki hiç açtırmıyor, büyük bütçede 6/6 kaybettiriyordu.
  const STOPS = Object.freeze([20, 30, 50, 75, 100, 150, 300, 600, 1200, 2400, 4800]);
  // AGF payı bu eşiğin altındaki tek "banko" değil, bütçenin zorladığı tektir (lib/live-chain.js ile aynı eşik).
  const STRONG_SHARE = 0.5;
  const DIFFICULTY = Object.freeze({ clear: 'easy', mixed: 'hard', chaos: 'chaos' });

  const membersOf = (unit) => (Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit]);
  const totalOf = (unit, field) => membersOf(unit).reduce((sum, horse) => sum + (Number(horse?.[field]) || 0), 0);
  const chanceOf = (unit) => totalOf(unit, 'winProbability');
  const marketOf = (unit) => totalOf(unit, 'marketProbability');

  function applies(picks, options = {}) {
    return options.fullFill === true && (options.mode || 'form') === 'form' && Array.isArray(picks) && picks.length === 6
      && picks.every((pick) => Array.isArray(pick?.ranked) && pick.ranked.length > 0 && pick.ranked.every((unit) => chanceOf(unit) > 0));
  }

  // Ayağın olasılık resmi: sıralı atlar, kümülatif kapsam, entropi ve lider bilgisi.
  function readLeg(pick) {
    const ranked = pick.ranked.map((unit, index) => ({ unit, index, chance: chanceOf(unit) }))
      .sort((a, b) => b.chance - a.chance || a.index - b.index);
    const mass = ranked.reduce((sum, entry) => sum + entry.chance, 0);
    let covered = 0;
    const cover = ranked.map((entry, index) => { covered += entry.chance / mass; return index === ranked.length - 1 ? 1 : Math.min(1, covered); });
    const leader = ranked[0].unit;
    const market = marketOf(leader);
    return {
      ranked: ranked.map((entry) => entry.unit),
      cover,
      entropy: win.entropy(ranked.map((entry) => entry.chance)),
      leaderMarket: market,
      agree: market >= Math.max(...pick.ranked.map(marketOf)) - 1e-9,
      banned: membersOf(leader).some((horse) => horse?.overbetRisk?.preventSingle === true)
    };
  }

  const byRank = (legs, compare) => legs.map((_, index) => index).sort((a, b) => compare(legs[a], legs[b]) || a - b);

  function chooseSingles(legs) {
    const chaos = byRank(legs, (a, b) => b.entropy - a.entropy).slice(0, CHAOS_LEGS);
    const singles = byRank(legs, (a, b) => Number(a.banned) - Number(b.banned) || Number(b.agree) - Number(a.agree) || b.cover[0] - a.cover[0])
      .filter((index) => !chaos.includes(index)).slice(0, FORCED_SINGLES);
    return { chaos, singles };
  }

  // Kolon sınırı içinde Σ log(kapsam) en büyük at sayıları. `low` tabanının altına inmez.
  function bestCounts(legs, low, high, limit) {
    let states = new Map([[1, { value: 0, counts: [] }]]);
    legs.forEach((leg, index) => {
      const next = new Map();
      for (const [columns, state] of states) {
        for (let count = low[index]; count <= high[index] && columns * count <= limit; count += 1) {
          const value = state.value + Math.log(leg.cover[count - 1]);
          const known = next.get(columns * count);
          if (!known || value > known.value + 1e-12) next.set(columns * count, { value, counts: [...state.counts, count] });
        }
      }
      states = next;
    });
    let best = null;
    for (const [columns, state] of states) {
      if (!best || state.value > best.value + 1e-12 || (Math.abs(state.value - best.value) <= 1e-12 && columns < best.columns)) best = { ...state, columns };
    }
    return best?.counts || null;
  }

  function stepsFor(legs, singles, unitPrice) {
    const lengths = legs.map((leg) => leg.cover.length);
    const counts = legs.map(() => 1);
    const steps = [];
    const gain = (index) => Math.log(legs[index].cover[counts[index]] / legs[index].cover[counts[index] - 1]) / Math.log((counts[index] + 1) / counts[index]);
    const walkTo = (targets, stage) => {
      for (;;) {
        let best = -1;
        for (let index = 0; index < legs.length; index += 1) {
          if (counts[index] < targets[index] && (best < 0 || gain(index) > gain(best))) best = index;
        }
        if (best < 0) return;
        steps.push({ index: best, from: counts[best], to: counts[best] + 1, stage });
        counts[best] += 1;
      }
    };
    const floors = lengths.map((length, index) => (singles.includes(index) ? 1 : Math.min(2, length)));
    walkTo(floors, 'floor');
    for (const stop of STOPS) {
      const limit = Math.floor(stop / unitPrice + 1e-9);
      if (counts.reduce((product, count) => product * count, 1) > limit) continue;
      const high = lengths.map((length, index) => (stop <= LOW_BUDGET && singles.includes(index) ? 1 : length));
      const target = bestCounts(legs, counts, high, limit);
      if (target) walkTo(target, stop <= LOW_BUDGET ? 'low-budget' : 'probability');
    }
    walkTo(lengths, 'open');
    return { steps, floors };
  }

  function build(picks, options = {}) {
    if (!applies(picks, options) || !(Number(options.unit) > 0)) return base.build(picks, options);
    const read = picks.map(readLeg);
    const { chaos, singles } = chooseSingles(read);
    const { steps, floors } = stepsFor(read, singles, Number(options.unit));
    const flags = picks.map((_, index) => chaos.includes(index));
    const legs = picks.map((pick, index) => {
      const single = singles.includes(index);
      const leg = read[index];
      const strong = single && leg.agree && leg.leaderMarket >= STRONG_SHARE;
      return {
        ...pick,
        ranked: leg.ranked,
        entropy: leg.entropy,
        coverChance: leg.cover,
        chaosLeg: flags[index],
        minPicks: undefined, maxPicks: undefined, dominantFavorite: false, riskDonor: false,
        // Eski merdivenin risk etiketleri bu kuponu kurmaz; kartta da görünmez.
        riskLeg: false, riskLegReason: undefined, singleBanReason: undefined, singleShare: undefined,
        noSingle: !single && leg.ranked.length > 1,
        singleEligible: single, bankoLocked: single, bankoCandidate: strong,
        bankoCandidateShare: single ? Math.round(leg.leaderMarket * 1000) / 10 : undefined,
        singleKind: single ? (strong ? 'banko' : 'forced') : null,
        bankoCandidateReason: single ? (leg.agree ? 'model ve AGF 1. sırada aynı at' : 'model lideri, AGF lideri değil') : ''
      };
    });
    return {
      mode: 'form', fullFill: true, legs, flags, hard: floors, soft: floors, extras: [], steps, valueOrder: true,
      singles: singles.slice().sort((a, b) => a - b),
      chaos: { flags, coverage: read.map((leg) => leg.cover[Math.min(1, leg.cover.length - 1)]), singleBanned: picks.map(() => false), effectiveFlags: flags }
    };
  }

  function plan(picks, budget, unit, options = {}) {
    const ladder = options.ladder || (applies(picks, options) && Number(unit) > 0 ? build(picks, { ...options, unit: Number(unit) }) : null);
    const planned = base.plan(picks, budget, unit, ladder ? { ...options, ladder } : options);
    if (planned.ok && ladder?.valueOrder) {
      for (const pick of planned.picks) {
        // Etiket entropiden gelir; at sayısına göre "net/zorlu" yazan eski etiket özetle çelişirdi.
        const band = win.BANDS[win.bandOf(pick.entropy)];
        if (pick.foreignAll) continue;
        pick.difficulty = pick.count === 1 && pick.ranked.length > 1
          ? { ...pick.difficulty, key: 'banko', label: pick.singleKind === 'banko' ? 'Banko (tek at)' : 'Zorunlu tek (bütçe)' }
          : { ...pick.difficulty, key: DIFFICULTY[band.key], label: `${band.label} ayak` };
      }
      // Ekrandaki kapsam ve 6/6 ihtimali kuponu kuran olasılığın kendisidir; ikinci bir tahmin yoktur.
      const cover = planned.picks.map((pick) => pick.coverChance[pick.count - 1]);
      Object.assign(planned.plan, { coverageByLeg: cover, probabilitySource: 'calibrated', sixLegProbability: cover.reduce((product, value) => product * value, 1) });
    }
    return planned;
  }

  return { VERSION, LOW_BUDGET, FORCED_SINGLES, STOPS, STRONG_SHARE, applies, chanceOf, marketOf, build, plan };
});
