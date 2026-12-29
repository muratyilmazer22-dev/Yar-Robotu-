// DEDEKTİF ROBOT v2 — HATA OTOPSİSİ (window.RaceDetectiveV2Autopsy)
//
// Kayıtlar + gerçek kazananlar → (1) kazanan puan sırasında kaçıncıydı, (2) 4-6. sıradan kazananlar hangi
// koşularda ve hangi işaretle geliyor, (3) her sinyal AGF'den beklenenden sık kazanıyor mu, (4) 3/6 kalan
// altılılarda ayaklar neden yattı. Yalnız sayar; hiçbir ayarı değiştirmez. Saf modül.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../lib/intelligence/detective-bot'), require('./sensors'));
  else root.RaceDetectiveV2Autopsy = factory(root.RaceDetectiveBot, root.RaceDetectiveV2);
})(typeof globalThis === 'undefined' ? this : globalThis, function (v1, v2) {
  // Yaklaşık 45 sinyal birlikte sınanır: tek sinyalin z ≥ 2 olması şansla da çıkar.
  const GATE = Object.freeze({ horses: 30, z: 3.2 });
  const MIN_GROUP = 30;
  const MIN_MASS = 50;
  const list = (value) => (Array.isArray(value) ? value : []);
  const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
  const pct = (part, whole) => (whole ? round((100 * part) / whole) : null);
  const plain = (name) => String(name || '').toLocaleUpperCase('tr-TR').replace(/\s*\([A-Z]{2,3}\)\s*$/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I').replace(/[^A-Z0-9]+/g, ' ').trim();

  // Kazananın kayıttaki satırları. Adı tutmayan sonuç başka koşunundur, bağlanmaz (null).
  function settle(record, winners) {
    const rows = [];
    for (const winner of list(winners)) {
      const row = record.h.find((item) => (winner.name ? plain(item[1]) === winner.name : item[0] === winner.number));
      if (!row) return null;
      rows.push(row);
    }
    return rows.length ? rows : null;
  }
  const settled = (records, winners) => list(records).map((record) => ({ record, won: settle(record, winners.get(v1.raceKey(record.d, record.c, record.n))) })).filter(({ won }) => won);
  // Eşit bitirişte en öndeki kazanan sayılır.
  const winnerRank = (won) => { const ranks = won.map((row) => row[4]).filter((rank) => rank !== null); return ranks.length ? Math.min(...ranks) : null; };
  const bandOf = (rank) => (rank === null ? 'unknown' : rank <= 3 ? 'top3' : rank <= 6 ? 'mid' : 'far');

  const tally = () => ({ horses: 0, wins: 0, priced: 0, pricedWins: 0, expected: 0, variance: 0 });
  const close = ({ variance, ...row }) => ({ ...row, rate: pct(row.wins, row.horses), expected: round(row.expected), z: variance > 0 ? round((row.pricedWins - row.expected) / Math.sqrt(variance), 2) : null });

  // Sinyal karnesi: bütün atlar ve ayrıca puan sırasında 4-6. atlar.
  function evaluate(records, winners) {
    const rows = new Map(v2.catalog().map((item) => [item.id, { races: 0, all: tally(), mid: tally() }]));
    for (const { record, won } of settled(records, winners)) {
      const mass = record.h.reduce((sum, row) => sum + (row[3] || 0), 0);
      const byNumber = new Map(record.h.map((row) => [row[0], row]));
      const winning = new Set(won.map((row) => row[0]));
      for (const id of record.m) if (rows.has(id)) rows.get(id).races += 1;
      for (const [id, hits] of Object.entries(record.s)) {
        if (!rows.has(id)) continue;
        for (const [number] of hits) {
          const row = byNumber.get(number);
          if (!row) continue;
          const targets = [rows.get(id).all, ...(bandOf(row[4]) === 'mid' ? [rows.get(id).mid] : [])];
          for (const target of targets) {
            target.horses += 1;
            if (winning.has(number)) target.wins += 1;
            if (mass < MIN_MASS || row[3] === null) continue;
            const chance = row[3] / mass;
            target.priced += 1;
            target.expected += chance;
            target.variance += chance * (1 - chance);
            if (winning.has(number)) target.pricedWins += 1;
          }
        }
      }
    }
    return v2.catalog().map((item) => { const row = rows.get(item.id); return { ...item, races: row.races, all: close(row.all), mid: close(row.mid) }; });
  }

  const DISTANCE = [[1400, '1400 m altı'], [1900, '1400-1899 m'], [Infinity, '1900 m ve üstü']];
  const TRAITS = {
    type: ['Koşu türü', (record) => record.q?.type || null],
    surface: ['Pist', (record) => ({ KUM: 'Kum', CIM: 'Çim', SENTETIK: 'Sentetik' }[record.q?.surface] || null)],
    distance: ['Mesafe', (record) => (record.q?.distance ? DISTANCE.find(([limit]) => record.q.distance < limit)[1] : null)],
    field: ['At sayısı', (record) => (record.h.length <= 8 ? '8 ve az' : record.h.length <= 11 ? '9-11' : '12 ve çok')],
    favourite: ['AGF favorisinin payı', (record) => { const top = Math.max(0, ...record.h.map((row) => row[3] || 0)); return top ? (top >= 40 ? '%40 ve üstü' : top >= 25 ? '%25-39' : '%25 altı') : null; }],
    pace: ['Tahmini tempo', (record) => record.p?.label || null],
    city: ['Hipodrom', (record) => record.c || null]
  };

  // Kaçan kazananların nerede toplandığı.
  function winners46(records, winners) {
    const ranks = {};
    const bands = { top3: 0, mid: 0, far: 0, unknown: 0 };
    const market = { first3: 0, fourth6: 0, later: 0, unknown: 0 };
    const groups = Object.fromEntries(Object.keys(TRAITS).map((key) => [key, new Map()]));
    let races = 0;
    let flagged = 0;
    for (const { record, won } of settled(records, winners)) {
      races += 1;
      const rank = winnerRank(won);
      const band = bandOf(rank);
      bands[band] += 1;
      if (rank !== null) ranks[rank] = (ranks[rank] || 0) + 1;
      for (const [key, [, read]] of Object.entries(TRAITS)) {
        const name = read(record);
        if (!name) continue;
        if (!groups[key].has(name)) groups[key].set(name, { name, races: 0, mid: 0, lost: 0 });
        const group = groups[key].get(name);
        group.races += 1;
        if (band === 'mid') group.mid += 1;
        if (band === 'mid' || band === 'far') group.lost += 1;
      }
      if (band !== 'mid') continue;
      const row = won.find((item) => item[4] === rank);
      const agfRank = row[3] === null ? null : record.h.filter((item) => item[3] !== null && item[3] > row[3]).length + 1;
      market[agfRank === null ? 'unknown' : agfRank <= 3 ? 'first3' : agfRank <= 6 ? 'fourth6' : 'later'] += 1;
      if (v2.signalsFor(record, row[0]).some((signal) => signal.tone === 'plus')) flagged += 1;
    }
    const traits = Object.entries(groups).map(([key, map]) => ({
      key, label: TRAITS[key][0],
      groups: [...map.values()].filter((group) => group.races >= MIN_GROUP).map((group) => ({ ...group, rate: pct(group.mid, group.races), lostRate: pct(group.lost, group.races) })).sort((a, b) => b.rate - a.rate)
    })).filter((trait) => trait.groups.length);
    return { races, ranks, bands, rate: pct(bands.mid, races), market, flagged, traits };
  }

  // Altılılar. Satır: { legs: [[tarih, hipodrom, koşu no] × 6], coupon300?: [[at no…] × 6] }
  // abc = her ayakta puanın ilk üç atı yazılsaydı; coupon = canlı kuralın 300 TL kuponu.
  function pools(windows, records, winners) {
    const byKey = new Map(settled(records, winners).map(({ record, won }) => [v1.raceKey(record.d, record.c, record.n), { won: won.map((row) => row[0]), band: bandOf(winnerRank(won)) }]));
    const sheet = () => ({ pools: 0, hits: [0, 0, 0, 0, 0, 0, 0], losses: Object.fromEntries([3, 4, 5].map((count) => [count, { pools: 0, top3: 0, mid: 0, far: 0, unknown: 0, rescue: 0 }])) });
    const abc = sheet();
    const coupon = sheet();
    const lines = [];
    const add = (target, rows, covered) => {
      const count = covered.filter(Boolean).length;
      target.pools += 1;
      target.hits[count] += 1;
      const loss = target.losses[count];
      if (!loss) return count;
      const missed = rows.filter((row, index) => !covered[index]);
      loss.pools += 1;
      for (const row of missed) loss[row.band] += 1;
      if (missed.every((row) => row.band === 'mid')) loss.rescue += 1;
      return count;
    };
    for (const window of list(windows)) {
      const rows = window.legs.map((leg) => byKey.get(v1.raceKey(...leg)));
      if (rows.length !== 6 || rows.some((row) => !row)) continue;
      const line = { date: window.legs[0][0], city: window.legs[0][1], from: window.legs[0][2], abc: add(abc, rows, rows.map((row) => row.band === 'top3')), coupon: null, mid: rows.filter((row) => row.band === 'mid').length };
      if (window.coupon300) line.coupon = add(coupon, rows, rows.map((row, index) => row.won.some((number) => window.coupon300[index].includes(number))));
      lines.push(line);
    }
    return { abc, coupon: coupon.pools ? coupon : null, lines };
  }

  // Kanıt: yeterli at, yüksek z ve iki yarıda da artı.
  const proven = (row, halves) => row.priced >= GATE.horses && row.z !== null && row.z >= GATE.z && list(halves).length === 2 && halves.every((half) => half.z !== null && half.z > 0);

  // Bir kayıt kümesinin tam raporu. İki yarı tarihe göre bölünür.
  function report(records, winners, windows = []) {
    const days = [...new Set(list(records).map((record) => record.d))].sort();
    const middle = days[Math.floor(days.length / 2)] || '';
    const halves = [records.filter((record) => record.d < middle), records.filter((record) => record.d >= middle)].map((half) => evaluate(half, winners));
    return {
      from: days[0] || null, to: days.at(-1) || null, winners46: winners46(records, winners), pools: pools(windows, records, winners),
      signals: evaluate(records, winners).map((row, index) => {
        const parts = (key) => halves.map((half) => half[index][key]);
        return { ...row, allProven: proven(row.all, parts('all')), midProven: proven(row.mid, parts('mid')), midHalves: parts('mid').map((half) => half.z) };
      })
    };
  }

  return { GATE, report, MIN_GROUP, MIN_MASS, settled, winnerRank, evaluate, winners46, pools, proven, bandOf, settle };
});
