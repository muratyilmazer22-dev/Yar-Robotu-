// PARÇALI KUPON (v374) — aynı para, tek kupon yerine en çok üç küçük kupon. Tek kuponun yanında ikinci bir karttır;
// at sırasını, olasılığı ve tek kuponu değiştirmez.
//
// Tek kuponda her at öteki ayaklardaki her atla eşleşir, para zayıf × zayıf kolonlara da gider. Burada bir ayağın atları
// ardışık gruplara ayrılır, her grubun kuponunda öteki beş ayak ayrı kurulur. Gruplar ayrık olduğu için hiçbir kolon iki
// kez oynanmaz; 6/6 ihtimali kuponların toplamıdır. Bölünen ayak, gruplar ve at sayıları bu toplamı en yüksek yapan
// seçimdir. Ek kupon, ihtimali en az %1 artırmıyorsa yazılmaz.
// Girdi lib/value-ladder.js'in kurduğu ayaklardır (`coverChance`: sıralı atların toplam olasılığı). Saf modül.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceSplitCoupon = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'split-coupon-1.0.0';
  const MAX_TICKETS = 3;
  const MIN_TICKET = 20; // TL; daha küçük kuponla uğraşmaya değmez
  const MIN_GAIN = 1.01;
  const MAX_SPLIT = 10; // bölünen ayakta bakılan en çok at

  // Beş ayağın en iyi dağılımları: kolon arttıkça kapsamı gerçekten artan basamaklar.
  function frontier(covers, limit) {
    let states = new Map([[1, { value: 1, counts: [] }]]);
    for (const cover of covers) {
      const next = new Map();
      for (const [columns, state] of states) {
        for (let count = 1; count <= cover.length && columns * count <= limit; count += 1) {
          const value = state.value * cover[count - 1];
          const known = next.get(columns * count);
          if (!known || value > known.value) next.set(columns * count, { value, counts: [...state.counts, count] });
        }
      }
      states = new Map();
      let best = 0;
      for (const [columns, state] of [...next].sort((a, b) => a[0] - b[0])) {
        if (state.value > best + 1e-15) { best = state.value; states.set(columns, state); }
      }
    }
    return [...states].map(([columns, state]) => ({ columns, ...state }));
  }

  // covers: altı ayağın kümülatif olasılığı. Dönen `tickets`: her ayakta [ilk at, son at) aralığı.
  function best(covers, limit, least) {
    const found = Array.from({ length: MAX_TICKETS + 1 }, () => ({ chance: -1 }));
    covers.forEach((cover, leg) => {
      const points = frontier(covers.filter((_, index) => index !== leg), limit);
      const last = new Int16Array(limit + 1);
      for (let columns = 0, index = -1; columns <= limit; columns += 1) {
        if (points[index + 1]?.columns === columns) index += 1;
        last[columns] = index;
      }
      const highest = Math.min(cover.length, MAX_SPLIT);
      const search = (from, left, chance, chosen) => {
        const count = chosen.length + 1;
        for (let to = from + 1; to <= highest; to += 1) {
          const size = to - from;
          const share = cover[to - 1] - (from ? cover[from - 1] : 0);
          const top = last[Math.floor(left / size)];
          if (top < 0 || size * points[top].columns < least) continue;
          const closed = chance + share * points[top].value;
          if (closed > found[count].chance + 1e-15) found[count] = { chance: closed, leg, points, groups: [...chosen, [from, to, top]] };
          if (count === MAX_TICKETS || to === highest) continue;
          // Kalan atların hepsi en geniş kutuyla oynansa bile en iyiyi geçmiyorsa bu dal bırakılır.
          const rest = (cover[highest - 1] - cover[to - 1]) * points[points.length - 1].value;
          const floor = Math.min(...found.slice(count + 1).map((item) => item.chance));
          for (let at = top; at >= 0 && size * points[at].columns >= least; at -= 1) {
            const value = chance + share * points[at].value;
            if (value + rest <= floor) break;
            if (left - size * points[at].columns >= least) search(to, left - size * points[at].columns, value, [...chosen, [from, to, at]]);
          }
        }
      };
      search(0, limit, 0, []);
    });
    let pick = found[1];
    for (const item of found.slice(2)) if (item.chance > pick.chance * MIN_GAIN) pick = item;
    if (!(pick.chance > 0)) return null;
    const tickets = pick.groups.map(([from, to, at]) => {
      const ranges = pick.points[at].counts.map((count) => [0, count]);
      ranges.splice(pick.leg, 0, [from, to]);
      return ranges;
    });
    return { chance: pick.chance, leg: pick.leg, tickets };
  }

  const columnsOf = (ranges) => ranges.reduce((total, [from, to]) => total * (to - from), 1);

  // Kuponun parçalı hali; bölmek en az %1 kazandırmıyorsa, olasılık yoksa ya da bütçe iki kupona yetmiyorsa null.
  function of(coupon, budget = coupon?.budget) {
    const picks = coupon?.picks;
    const unit = coupon?.columns > 0 ? coupon.total / coupon.columns : 0;
    if (coupon?.probabilitySource !== 'calibrated' || coupon.economy || !(coupon.sixLegProbability > 0) || !(unit > 0) || !(budget > 0)) return null;
    if (!Array.isArray(picks) || picks.length !== 6 || !picks.every((pick) => pick.coverChance?.length === pick.ranked?.length)) return null;
    const limit = Math.floor(budget / unit + 1e-9);
    const least = Math.ceil(MIN_TICKET / unit - 1e-9);
    if (limit < 2 * least) return null;
    const split = best(picks.map((pick) => pick.coverChance), limit, least);
    if (!split || split.tickets.length < 2 || split.chance < coupon.sixLegProbability * MIN_GAIN) return null;
    const tickets = split.tickets.map((ranges) => {
      const columns = columnsOf(ranges);
      return { columns, total: columns * unit, legs: ranges.map(([from, to], index) => ({ no: picks[index].no, units: picks[index].ranked.slice(from, to) })) };
    });
    const columns = tickets.reduce((total, ticket) => total + ticket.columns, 0);
    return { tickets, columns, total: columns * unit, chance: split.chance, single: coupon.sixLegProbability, splitNo: picks[split.leg].no };
  }

  return { VERSION, MAX_TICKETS, MIN_TICKET, best, of };
});
