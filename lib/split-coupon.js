// PARÇALI KUPON (v374, v375) — tek kupon yerine iki küçük kupon. Tek kuponun yanında ikinci bir karttır;
// at sırasını, olasılığı ve tek kuponu değiştirmez.
//
// Tek kuponda her at öteki ayaklardaki her atla eşleşir, para zayıf × zayıf kolonlara da gider. Burada bir ayağın atları
// ardışık gruplara ayrılır, her grubun kuponunda öteki beş ayak ayrı kurulur. Gruplar ayrık olduğu için hiçbir kolon iki
// kez oynanmaz; 6/6 ihtimali kuponların toplamıdır. Bölünen ayak, gruplar ve at sayıları bu toplamı en yüksek yapan
// seçimdir. İkinci kupon, ihtimali en az %1 artırmıyorsa yazılmaz.
// TUTAR (v375, yalnız yerli): toplamı sistem seçer, bütçenin %75-125'i arasında. Ölçüt `ihtimal - PRICE x kolon`: eklenen
// para ihtimali ortalamadan çok artırıyorsa üste, az artırıyorsa alta gider. Yabancıda ölçümü geçmedi, tutar bütçedir.
// Girdi lib/value-ladder.js'in kurduğu ayaklardır (`coverChance`: sıralı atların toplam olasılığı). KURAL A burada
// geçerli değildir: her bütçe kendi en iyi bölünmesini alır. Saf modül.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./strategy-summary'));
  else root.RaceSplitCoupon = factory(root.RaceStrategySummary);
})(typeof globalThis === 'undefined' ? this : globalThis, function (strategy) {
  const VERSION = 'split-coupon-1.1.0';
  const MAX_TICKETS = 2;
  const MIN_TICKET = 20; // TL; daha küçük kuponla uğraşmaya değmez
  const MIN_GAIN = 1.01;
  const MAX_SPLIT = 10; // bölünen ayakta bakılan en çok at
  const SHARES = [0.75, 5 / 6, 11 / 12, 1, 13 / 12, 7 / 6, 1.25]; // bütçenin denenen katları
  // Bir kolonun ihtimal karşılığı: [bütçenin kolonu, değer]. Temmuz 2022 – Haziran 2024 yerli altılılarında ortalama
  // harcama bütçeye eşit olacak biçimde bulundu (docs/PARCALI-KUPON-OLCUMU.md); sonraki dönemler kullanılmadı.
  const PRICE = [[48, 0.000503], [80, 0.000391], [96, 0.000365], [120, 0.000321], [144, 0.000299], [240, 0.000227], [480, 0.000153], [960, 0.0000995]];
  function priceOf(columns) {
    const at = Math.min(Math.max(PRICE.findIndex(([known]) => known >= columns), 1), PRICE.length - 1);
    const end = columns > PRICE[PRICE.length - 1][0] ? PRICE.length - 1 : at;
    const [[low, from], [high, to]] = [PRICE[end - 1], PRICE[end]];
    return from * (to / from) ** (Math.log(columns / low) / Math.log(high / low));
  }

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

  const spentOf = (split) => split.tickets.reduce((total, ranges) => total + columnsOf(ranges), 0);

  // Yerlide tutar da seçilir; eşitlikte küçük tutar kalır.
  function choose(covers, budget, unit, least) {
    const price = priceOf(budget / unit);
    let pick = null;
    for (const share of SHARES) {
      const limit = Math.floor(Math.round(budget * share) / unit + 1e-9);
      const split = limit < 2 * least ? null : best(covers, limit, least);
      const value = split && split.chance - price * spentOf(split);
      if (split && (!pick || value > pick.value + 1e-12)) pick = { value, split };
    }
    return pick?.split || null;
  }

  // Kuponun parçalı hali; bölmek kazandırmıyorsa, olasılık yoksa ya da bütçe iki kupona yetmiyorsa null.
  function of(coupon, budget = coupon?.budget, { foreign = false } = {}) {
    const picks = coupon?.picks;
    const unit = coupon?.columns > 0 ? coupon.total / coupon.columns : 0;
    if (coupon?.probabilitySource !== 'calibrated' || coupon.economy || !(coupon.sixLegProbability > 0) || !(unit > 0) || !(budget > 0)) return null;
    if (!Array.isArray(picks) || picks.length !== 6 || !picks.every((pick) => pick.coverChance?.length === pick.ranked?.length)) return null;
    const limit = Math.floor(budget / unit + 1e-9);
    const least = Math.ceil(MIN_TICKET / unit - 1e-9);
    if (limit < 2 * least) return null;
    const covers = picks.map((pick) => pick.coverChance);
    const split = foreign ? best(covers, limit, least) : choose(covers, budget, unit, least);
    if (!split || split.tickets.length < 2 || (foreign && split.chance < coupon.sixLegProbability * MIN_GAIN)) return null;
    const tickets = split.tickets.map((ranges) => {
      const columns = columnsOf(ranges);
      return { columns, total: columns * unit, legs: ranges.map(([from, to], index) => ({ no: picks[index].no, units: picks[index].ranked.slice(from, to) })) };
    });
    const columns = spentOf(split);
    return { tickets, columns, total: columns * unit, budget, chosen: !foreign, chance: split.chance, single: coupon.sixLegProbability, splitNo: picks[split.leg].no };
  }

  // Ölçüm: kazananlar gizliyken, aynı altılılar ve 180 TL bütçe (`npm run split:gate`, docs/PARCALI-KUPON-OLCUMU.md).
  // [tek kupon, parçalı]; `spend` ortalama harcama. Model ya da kupon kuralı değişince yeniden ölçülür.
  const EVIDENCE = Object.freeze({
    domestic: Object.freeze({ period: 'Temmuz 2024 – Eylül 2026', pools: 2897, scope: 'yerli', spend: [180, 187], six: [221, 252], five: [938, 1038] }),
    foreign: Object.freeze({ period: 'Ekim – Aralık 2026', pools: 794, scope: 'yabancı', spend: [180, 180], six: [53, 61], five: [239, 263] })
  });

  const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const count = (value) => value.toLocaleString('tr-TR');
  const money = (value) => `${value.toFixed(2)} TL`;
  const LETTERS = 'ABC'; // v374 kayıtlarında üç kupon olabilir
  const membersOf = (unit) => (Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit]);
  const numberOf = (horse) => (Number.isSafeInteger(Number(horse?.number)) && Number(horse.number) > 0 ? Number(horse.number) : '?');

  // Kayıt biçimi (lib/coupon-archive.js `parcali`): kupon başına tutar ve ayakların at no + isimleri.
  const record = (split) => (split ? {
    toplam: split.total,
    kuponlar: split.tickets.map((ticket) => ({
      toplam: ticket.total,
      legs: ticket.legs.map((leg) => ({ raceNo: leg.no, horses: leg.units.flatMap(membersOf).map((horse) => ({ number: Number(horse.number) || null, name: String(horse.name ?? '') })).filter((horse) => horse.number) }))
    }))
  } : null);
  const recordText = (row) => row.kuponlar.map((ticket, index) => `${LETTERS[index]} (${money(ticket.toplam)}): ${ticket.legs.map((leg) => `${leg.raceNo}. koşu ${leg.horses.map((horse) => horse.number).join(', ')}`).join(' · ')}`).join(' | ');

  // `previous`: aynı altılı ve bütçenin önceki parçalı kuponu (kayıttan) ve saati; kupon sessizce değişmez.
  function markup(split, coupon, { foreign = false, previous = null, clock = '' } = {}) {
    if (!split) return '';
    // Kuponlardaki bütün atlar, ayak ayak ve puan sırasıyla.
    const used = coupon.picks.map((pick, index) => pick.ranked.filter((unit) => split.tickets.some((ticket) => ticket.legs[index].units.includes(unit))));
    const titled = (unit) => `${numberOf(unit)}\u00a0${unit.name}`; // numara satır sonunda isminden ayrılmaz
    // Her ayakta numaralar kupon kupon, altında aynı numaraların at isimleri.
    const rows = split.tickets[0].legs.map((leg, index) => `<tr><th scope="row" rowspan="2">${index + 1}. ayak<small>${escape(leg.no)}. koşu</small></th>${split.tickets.map((ticket) => `<td>${ticket.legs[index].units.map(numberOf).join(', ')}</td>`).join('')}</tr><tr class="split-names"><td colspan="${split.tickets.length}">${escape(used[index].map(titled).join(' · '))}</td></tr>`).join('');
    const added = coupon.picks.flatMap((pick, index) => {
      const units = used[index].filter((unit) => !pick.ranked.slice(0, pick.count).includes(unit));
      return units.length ? [`${pick.no}. koşu ${units.map(titled).join(', ')}`] : [];
    });
    const coupled = coupon.picks.flatMap((pick, index) => used[index]
      .filter((unit) => unit.isCoupled && unit.members?.length > 1).map((unit) => `${pick.no}. koşu ${unit.members.map(numberOf).join(' ve ')}`));
    // İki kartın tutarı farklıysa kıyas tek kuponun tutarıyla yazılır.
    const singleSpend = Math.abs(coupon.total - split.total) < 0.005 ? '' : ` (${money(coupon.total)})`;
    const proof = EVIDENCE[foreign ? 'foreign' : 'domestic'];
    const gap = split.total - split.budget;
    const amount = split.chosen && Math.abs(gap) >= 2
      ? `<p class="coupon-intro" data-split-amount="1"><strong>Tutarı sistem seçti: ${money(split.total)}</strong> (bütçe ${money(split.budget)}). Bu altılıda eklenen para 6/6 ihtimalini ortalamadan ${gap > 0 ? 'çok' : 'az'} artırıyor.</p>` : '';
    const notes = [
      added.length ? `<p class="coupon-intro">Tek kuponda olmayan at: ${escape(added.join(' · '))}.</p>` : '',
      coupled.length ? `<p class="coupon-intro">Eküri tek seçimdir: ${escape(coupled.join(' · '))}. Ortağı kazanırsa da bu seçim kazanır.</p>` : '',
      `<p class="coupon-intro">Ölçüm (${proof.period}, ${count(proof.pools)} ${proof.scope} altılı, 180 TL${proof.spend[1] === proof.spend[0] ? '' : `; parçalıda ortalama ${proof.spend[1]} TL harcandı`}): 6/6 ${count(proof.six[0])} → ${count(proof.six[1])}, 5/6 ve üstü ${count(proof.five[0])} → ${count(proof.five[1])}. Bazen tek kupon tutar, parçalı yatar; uzun vadede ikisi de kâr ettirmez.</p>`
    ].join('');
    const changed = previous ? `<p class="alert warning" data-split-change="1"><strong>Parçalı kupon değişti.</strong> Önceki${clock ? ` (${escape(clock)})` : ''}: ${escape(recordText(previous))}</p>` : '';
    return `<article class="card coupon-detail split-coupon" data-split-coupon="${split.tickets.length}"><header><h3>Parçalı kupon · ${split.tickets.length} kupon</h3><div class="coupon-total"><strong>${split.columns} kolon · ${money(split.total)}</strong><span>6/6 ihtimali ${strategy.percent(split.chance)} · tek kuponda${singleSpend} ${strategy.percent(split.single)}</span></div></header>${changed}<p class="coupon-intro"><strong>Yukarıdaki tek kuponun yerine oynanır;</strong> 2 kuponun ikisi de yatırılır. Tek kuponla birlikte oynarsanız toplam ${money(split.total + coupon.total)} harcarsınız.</p>${amount}<div class="strategy-table-wrap" role="region" aria-label="Parçalı kupon tablosu" tabindex="0"><table class="strategy-table"><thead><tr><th scope="col">Ayak</th>${split.tickets.map((ticket, index) => `<th scope="col">${LETTERS[index]} · ${money(ticket.total)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>${notes}</article>`;
  }

  return { VERSION, MAX_TICKETS, MIN_TICKET, SHARES, EVIDENCE, priceOf, best, of, record, markup };
});
