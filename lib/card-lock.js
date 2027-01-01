// KART KİLİDİ (v372) — yarış günü ortasında uygulama sürümü değişince aynı kartın kuponu başka atlarla geliyordu:
// 01.01.2027 Antalya kartında v369.0 3. ayağa 1 ve 2'yi yazdı, 15:26'da yayınlanan v370.0 aynı bülten ve aynı bütçeyle
// yalnız 1'i yazdı. Kart bütün gün, onu ilk puanlayan sürümün hesabıyla kalır:
//   · o sürümün her at için AGF'ye göre verdiği fark (olasılık / AGF payı) korunur, yeni AGF bu farkla işlenir;
//     AGF değişmediyse olasılık birebir aynıdır,
//   · jokeyi, kilosu, mesafesi ya da pisti değişen veya kadrosuna at eklenen koşu kilitlenmez; çekilen at düşer,
//   · ilk analiz, arşivsiz ya da eksik katmanlı analiz ve AGF'siz koşu kilide girmez.
// Kupon kuralına dokunmaz. `couponChange` önceki kuponla yenisinin farkını söyler.
// Saf modül: DOM / ağ / saat / depolama yok; girdi değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./win-probability'));
  else root.RaceCardLock = factory(root.RaceWinProbability);
})(typeof globalThis === 'undefined' ? this : globalThis, function (win) {
  const VERSION = 'card-lock-1.0.0';
  const list = (value) => (Array.isArray(value) ? value : []);
  const fold = (value) => String(value || '').toLocaleUpperCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I').replace(/[^A-Z0-9]/g, '');
  const positive = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0;
  const identity = (horse) => `${Number(horse?.number ?? horse?.horseNumber ?? horse?.no)}|${fold(horse?.name)}`;
  const same = (left, right) => fold(left) === fold(right);
  const sameNumber = (left, right) => (Number(left) || 0) === (Number(right) || 0);

  // Kartın kilitli koşuları { koşu no → { version, at, race } } ya da null. `predictions`: kayıtlı tahminler.
  // Kilidi kullanıcı açtıysa (`lockReleased`) ondan önceki analizler sayılmaz.
  function find(predictions, { date = '', city = '', version = '' } = {}) {
    if (!date || !fold(city) || !version) return null;
    const runs = list(predictions).filter((row) => row?.date === date && same(row.city, city) && row.appVersion)
      .sort((a, b) => String(a.predictionCreatedAt || '').localeCompare(String(b.predictionCreatedAt || '')));
    const released = runs.filter((row) => row.lockReleased).at(-1)?.runId;
    const start = released ? runs.findIndex((row) => row.runId === released) : 0;
    const first = new Map();
    for (const row of runs.slice(start)) {
      if (row.lockable !== true || first.has(Number(row.no)) || !list(row.horses).some((horse) => positive(horse.winProbability) && positive(horse.marketProbability))) continue;
      first.set(Number(row.no), { version: row.appVersion, at: row.predictionCreatedAt, race: row });
    }
    const pins = new Map([...first].filter(([, pin]) => pin.version !== version));
    return pins.size ? pins : null;
  }

  // Koşan atların korunan olasılığı (girdi sırasıyla) ya da null: koşu kilitli değildir, güncel model karar verir.
  // `exponent`: modelin AGF üssü (yerli 1, yabancı ≈0,82); AGF hareketi olasılığa bu oranda geçer.
  function probabilities(pin, race, horses, exponent = 1) {
    const before = pin?.race;
    if (!before || !sameNumber(before.distance, race?.distance) || !same(before.surface, race?.surface)) return null;
    const shares = win.marketShares(horses);
    if (!shares) return null;
    const known = new Map(before.horses.map((horse) => [identity(horse), horse]));
    const logs = horses.map((horse, index) => {
      const old = known.get(identity(horse));
      if (!old || !positive(old.winProbability) || !positive(old.marketProbability) || !positive(shares[index])
        || !same(old.jockey, horse.jockey) || !sameNumber(old.weight, horse.weight)) return NaN;
      return Math.log(old.winProbability) + exponent * (Math.log(shares[index]) - Math.log(old.marketProbability));
    });
    if (!logs.every(Number.isFinite)) return null;
    const top = Math.max(...logs);
    const raised = logs.map((value) => Math.exp(value - top));
    const total = raised.reduce((sum, value) => sum + value, 0);
    return raised.map((value) => value / total);
  }

  // ---------------------------------------------------------------- kupon farkı
  const numbersOf = (leg) => list(leg?.horses).map((horse) => Number(horse.number));
  const sameLegs = (left, right) => {
    const key = (legs) => JSON.stringify(list(legs).map((leg) => [Number(leg.raceNo), numbersOf(leg).sort((a, b) => a - b)]));
    return key(left) === key(right);
  };

  // Kurgu arşivindeki kayıt ile ekrandaki kupon: fark yoksa null. `previous`, `current`: lib/coupon-archive.js kaydı.
  // `chances(run, koşu)` → Map(at no → { chance, market }): iki analizin olasılıkları (bilinmiyorsa null).
  function couponChange(previous, current, chances = () => null) {
    if (!previous || !list(previous.legs).length || !list(current?.legs).length || sameLegs(previous.legs, current.legs)) return null;
    const moved = [];
    const reasons = new Set();
    for (const leg of current.legs) {
      const old = previous.legs.find((item) => Number(item.raceNo) === Number(leg.raceNo));
      if (!old) return null;
      const [was, now] = [chances(previous.run, leg.raceNo), chances(current.run, leg.raceNo)];
      if (was && now) {
        if ([...was.keys()].some((number) => !now.has(number))) reasons.add('koşmaz at');
        if ([...now].some(([number, { market }]) => was.has(number) && Math.abs(market - was.get(number).market) >= 0.005)) reasons.add('AGF güncellemesi');
      }
      const row = (horse) => ({ number: Number(horse.number), name: String(horse.name || ''), from: was?.get(Number(horse.number))?.chance ?? null, to: now?.get(Number(horse.number))?.chance ?? null });
      const removed = old.horses.filter((horse) => !numbersOf(leg).includes(Number(horse.number))).map(row);
      const added = leg.horses.filter((horse) => !numbersOf(old).includes(Number(horse.number))).map(row);
      if (removed.length || added.length) moved.push({ raceNo: Number(leg.raceNo), removed, added });
    }
    if (previous.surum && current.surum && previous.surum !== current.surum) reasons.add(`uygulama sürümü (${previous.surum} → ${current.surum})`);
    return { at: previous.olusturuldu || '', version: previous.surum || '', total: previous.toplam ?? null, legs: previous.legs, moved, reasons: [...reasons] };
  }

  return { VERSION, find, probabilities, sameLegs, couponChange };
});
