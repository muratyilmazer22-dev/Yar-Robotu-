// GÖZDEN KAÇAN AT (v379) — yalnız yerli kart. Kupona yazılıp yanan atlarda ortak özellik bulunmadı; kupona yazılmayan
// kazananlarda bulundu (docs/KAZANAN-FARKI-OLCUMU.md). Üç işaret, ağaç ve ağın yanında olasılığa doğrudan girer:
//
//   SON GALİBİYET FARKI : at en son kazandığında ikinciyi kaç boy geçti (yarışsız ya da farkı yazılmamış galibiyet: 0).
//   AZ TANINAN AT       : kendi gücümüzün belirsizliği (`chain:doubt`) sahada kaçıncı; 0 en çok, 1 en az tanınan.
//   ÖTEKİ AYAKLAR       : altılının öteki beş ayağı ne kadar karışık (AGF payının entropisi, ortalaması). AGF altılı
//                         oynayanların payıdır; öteki ayaklar zorsa favorinin payı şişer, kolaysa küçülür. Halkın payı bu
//                         yüzden zor altılıda az, kolay altılıda çok sayılır. Altılısı ya da bir ayağının AGF'si belli
//                         olmayan koşuda bu düzeltme yapılmaz.
//
// KAPALI DEVRE: `observeDay` gün bittikten sonra çağrılır, `rowsOf` yalnız önceki günleri görür. Katsayılar 2022-07 – 2024-06
// döneminde belirlendi ve eğitilen modelle gelir (scripts/long-history/train.js `WEIGHTS`); sonuca bakılarak değiştirilmez.
// Saf modül: DOM / ağ / depolama / saat / rastgelelik yok; girdi değiştirilmez. Kullanan: lib/long-history.js, script.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./win-probability'));
  else root.RaceOverlookedHorse = factory(root.RaceWinProbability);
})(typeof globalThis === 'undefined' ? this : globalThis, function (win) {
  const VERSION = 'overlooked-horse-1.0.0';
  const LEGS = 6;
  // Öteki beş ayağın ortalama zorluğu, seçim döneminde.
  const AVERAGE = 1.8336;
  // TJK'nın farkı kelimeyle yazdığı galibiyetler (lib/tjk-csv.js ile aynı).
  const WORDS = [[/BURUN/, 0.1], [/BOYUN/, 0.2], [/BAS/, 0.2], [/YARIM/, 0.5], [/UZAK/, 20]];

  const numeric = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
  const plain = (value) => String(value || '').toLocaleUpperCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I');

  // Sonuç satırı → ikinciyle arasındaki boy farkı; yazmıyorsa null.
  function lengthsOf(result) {
    if (numeric(result?.marginLengths)) return Number(result.marginLengths);
    const text = plain(result?.margin);
    return text ? WORDS.find(([word]) => word.test(text))?.[1] ?? null : null;
  }

  // ---------------------------------------------------------------- altılının öteki ayakları
  const entropyOf = (horses) => {
    const shares = win.marketShares((Array.isArray(horses) ? horses : []).filter((horse) => horse?.scratched !== true));
    return shares ? -shares.reduce((sum, share) => sum + share * Math.log(share), 0) : null;
  };

  // races: kartın koşuları [{ no, horses }]; starts: altılıların ilk koşuları. → Map(koşu no → öteki beş ayağın ortalama zorluğu).
  // İki altılıya giren koşu, altı ayağının da AGF'si belli olan ilk altılıdan okunur.
  function difficultiesOf(races, starts) {
    const known = new Map((Array.isArray(races) ? races : []).map((race) => [Number(race.no), entropyOf(race.horses)]));
    const found = new Map();
    for (const start of [...new Set((Array.isArray(starts) ? starts : []).map(Number))].sort((a, b) => a - b)) {
      const legs = Array.from({ length: LEGS }, (_, index) => start + index);
      if (legs.some((no) => !Number.isFinite(known.get(no) ?? NaN))) continue;
      const total = legs.reduce((sum, no) => sum + known.get(no), 0);
      for (const no of legs) if (!found.has(no)) found.set(no, (total - known.get(no)) / (LEGS - 1));
    }
    return found;
  }

  // Koşunun altılısı ortalamadan ne kadar zor (+) ya da kolay (−); bilinmiyorsa 0.
  const contextOf = (race) => (typeof race?.poolDifficulty === 'number' && Number.isFinite(race.poolDifficulty) ? race.poolDifficulty - AVERAGE : 0);

  // ---------------------------------------------------------------- geçmiş: at → son galibiyetinin boy farkı
  const emptyState = () => ({ gaps: new Map() });
  const overlay = (state, layered) => ({ gaps: layered(state.gaps) });

  // Bir günün biten koşuları. cards: [{ names: [{ horse }], positions: [bitiş|null], gaps: [boy|null] }]
  function observeDay(state, cards) {
    for (const { names, positions, gaps } of cards) names.forEach(({ horse }, index) => {
      if (horse && positions[index] === 1 && numeric(gaps[index])) state.gaps.set(horse, Number(gaps[index]));
    });
    return state;
  }

  // Sahadaki sırası, 0 (en küçük) – 1 (en büyük); eşit değerler sırayı paylaşır, bilinmeyen değer ortada kalır.
  function rankShares(values) {
    const last = Math.max(1, values.length - 1);
    return values.map((value) => {
      if (!Number.isFinite(value)) return 0.5;
      const below = values.filter((other) => !(other >= value)).length;
      const equal = values.filter((other) => other === value).length;
      return (below + (equal - 1) / 2) / last;
    });
  }

  // → at başına { lastWin: ln(1 + boy), doubt: 0–1 }
  function rowsOf(state, names, doubts) {
    const ranks = rankShares(doubts);
    return names.map(({ horse }, index) => ({ lastWin: Math.log1p((horse && state.gaps.get(horse)) || 0), doubt: ranks[index] }));
  }

  const publish = (state, keep) => [...state.gaps].filter(([name, gap]) => gap > 0 && keep(name)).sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, gap]) => `${name}\t${Math.round(gap * 100) / 100}`).join('\n');
  const restore = (text, lazy) => ({ gaps: lazy(text, Number) });

  return { VERSION, AVERAGE, lengthsOf, entropyOf, difficultiesOf, contextOf, emptyState, overlay, observeDay, rankShares, rowsOf, publish, restore };
});
