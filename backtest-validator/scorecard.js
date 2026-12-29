// DOĞRULAMA KARNESİ. Kollar aynı genişlikte (ayak başına üç at) kıyaslanır. Sonuç yalnız burada açılır.
// Kol: ayak anahtarı → üç at ya da null (cevap yok).
const { mcnemarExact } = require('../scripts/coupon-gate');

const keyOf = (leg) => leg.join('|');
const pct = (part, whole) => (whole ? Math.round((1000 * part) / whole) / 10 : null);
const ranked = (card) => [...card.record.h].filter((row) => row[4] !== null).sort((a, b) => a[4] - b[4]);

// Ücretsiz kıyas kolları: AI bunları geçemiyorsa muhakemesi değer katmıyordur.
const REFERENCES = {
  system: { label: 'Mevcut sistem (A-B-C)', pick: (card) => ranked(card).slice(0, 3).map((row) => row[0]) },
  // AGF'si yazılmamış at puan sırasıyla sona eklenir; yoksa bu kol AGF'siz ayaklarda atsız kalıp boşuna kaybederdi.
  agf: { label: 'Yalnız AGF ilk 3', pick: (card) => ranked(card).sort((a, b) => (b[3] ?? -1) - (a[3] ?? -1) || a[4] - b[4]).slice(0, 3).map((row) => row[0]) },
  swap: { label: 'C yerine 4-6. sıranın AGF birincisi', pick: (card) => { const rows = ranked(card); const best = rows.slice(3, 6).filter((row) => row[3] !== null).sort((a, b) => b[3] - a[3])[0]; return best ? [rows[0][0], rows[1][0], best[0]] : rows.slice(0, 3).map((row) => row[0]); } }
};

// windows: altılılar · keep(anahtar): kıyasa giren ayaklar (AI'ın cevapladıkları)
function score({ windows, cards, truth, pick, keep = () => true, baseline = REFERENCES.system.pick }) {
  const hit = (triple, key) => truth[key].some((number) => triple.includes(number));
  const usable = (key) => cards[key] && truth[key]?.length && keep(key);
  const pools = { pools: 0, six: 0, five: 0, four: 0, hits: [0, 0, 0, 0, 0, 0, 0] };
  const legs = new Set();
  for (const window of windows) {
    const keys = window.legs.map(keyOf);
    keys.filter(usable).forEach((key) => legs.add(key));
    if (keys.length !== 6 || !keys.every(usable)) continue;
    const count = keys.filter((key) => hit(pick(cards[key], key), key)).length;
    pools.pools += 1;
    pools.hits[count] += 1;
    if (count === 6) pools.six += 1;
    if (count >= 5) pools.five += 1;
    if (count >= 4) pools.four += 1;
  }
  const result = { pools, legs: legs.size, legHits: 0, midLost: 0, midCaught: 0, farLost: 0, gained: 0, given: 0 };
  for (const key of legs) {
    const mine = hit(pick(cards[key], key), key);
    const base = hit(baseline(cards[key], key), key);
    if (mine) result.legHits += 1;
    if (mine && !base) result.gained += 1;
    if (!mine && base) result.given += 1;
    if (base) continue;
    const rank = Math.min(...cards[key].record.h.filter((row) => truth[key].includes(row[0]) && row[4] !== null).map((row) => row[4]));
    if (rank >= 4 && rank <= 6) { result.midLost += 1; if (mine) result.midCaught += 1; } else result.farLost += 1;
  }
  return { ...result, legRate: pct(result.legHits, result.legs), captureRate: pct(result.midCaught, result.midLost), p: Number(mcnemarExact(result.gained, result.given).toFixed(4)) };
}

module.exports = { REFERENCES, score, keyOf, ranked };
