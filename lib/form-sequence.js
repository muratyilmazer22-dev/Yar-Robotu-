// GİDİŞAT AĞI (v377) — yalnız yerli kart. Atın son 8 koşusunu SIRAYLA okuyan, kendi arşivimizle eğitilmiş küçük sinir ağı.
//
//   at = bugünkü model satırı (lib/long-history.js) + dışarıdan start ve kendi gücümüzün sırası (EXTRAS) + son koşularının
//        dikkat ağırlıklı özeti
//   Ağ, hangi geçmiş koşunun bugüne benzediğine kendisi karar verir (bugünkü satır sorar, geçmiş koşular cevaplar);
//   sonra atı, aynı koşudaki atların ortalamasıyla kıyaslar.
//
// DIŞARIDAN START (DS): bültende start sütununda yazar. En dışta DS ile çıkan at, AGF'nin beklediğinden çok; en dışta
// makineden çıkan at, az kazanıyor (docs/GIDISAT-AGI-OLCUMU.md). Modelin geri kalanı bu bilgiyi okumaz.
//
// Ağaçlar geçmişi yalnız özet sayı olarak görür (ortalama, en iyi, son); gidişatı göremez. Ağın çıktısı ağaçların yanına
// ikinci ses olarak girer (v379'da payı büyüdü), tek başına karar vermez. Ağırlıkları `npm run history:train` üretir
// (scripts/long-history/train_net.py); aynı dosya eğitim satırlarını da buradan okur: eğitim ile uygulama ayrışamaz.
//
// KAPALI DEVRE: yalnız bugünden ÖNCEKİ koşular okunur. Hiç koşmamış atın özeti sıfırdır, geçmiş uydurulmaz.
// Saf modül: DOM / ağ / depolama / saat / rastgelelik yok; girdi değiştirilmez. Kullanan: lib/long-history.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceFormSequence = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'form-sequence-1.0.0';
  const STARTS = 8;
  // Bir geçmiş koşunun girdileri, sırasıyla.
  const INPUTS = Object.freeze(['age', 'market', 'won', 'finish', 'speed', 'sameSurface', 'sameVenue', 'distanceChange', 'sameJockey', 'fieldSize', 'figure', 'figureMissing', 'order']);
  // Ağın bugünkü satıra eklediği sütunlar: dışarıdan start ve zincir gücünün (lib/chain-rating.js `chain:strengthZ`) sırası.
  const EXTRAS = Object.freeze(['outsideStart', 'outerStall', 'insideStart', 'strongest', 'strongestGap', 'strongTop3', 'strongestNotFavourite']);
  const LAYERS = Object.freeze(['start1', 'start2', 'query', 'key', 'today', 'join', 'field', 'out', 'line']);

  const clip = (value, low, high) => Math.max(low, Math.min(high, value));
  const or = (value, other) => (Number.isFinite(value) ? value : other);

  // At başına son koşuları, yeniden eskiye: INPUTS sırasıyla sayılar.
  // card: { race, names, venue, surface, day } · startsOf(at): bilinen son koşuları · recordOf(at): { strength, figures: [[rakam, gün]] } (lib/chain-rating.js)
  function sequencesOf(card, startsOf, recordOf) {
    const distance = Number(card.race?.distance) || 0;
    const runners = card.names.map(({ horse, jockey }) => {
      const starts = ((horse && startsOf(horse)) || []).filter((start) => start.day < card.day).slice(-STARTS);
      return { jockey, starts, record: starts.length ? recordOf(horse) : null };
    });
    const known = runners.filter(({ record }) => record);
    const middle = known.length ? known.reduce((total, { record }) => total + record.strength, 0) / known.length : 0;
    return runners.map(({ jockey, starts, record }) => {
      const figures = new Map(record?.figures.map(([value, day]) => [day, value]));
      return starts.map((start, index) => {
        const figure = figures.get(start.day);
        const size = start.share > 0 && Number.isFinite(start.market) ? Math.round(Math.exp(start.market) / start.share) : 10;
        return [
          Math.log1p(card.day - start.day) / 3 - 1.3, or(start.market, 0), start.won, or(start.finish, 0) * 2, clip(or(start.speed, -1), -8, 5) / 3,
          Number(start.surface === card.surface), Number(start.venue === card.venue), clip((distance - start.distance) / 400, -3, 3), Number(start.jockey === jockey), (size - 10) / 4,
          Number.isFinite(figure) ? clip(figure - middle, -8, 6) / 2 : 0, Number(!Number.isFinite(figure)), (starts.length - 1 - index) / 4 - 1
        ];
      }).reverse();
    });
  }

  // EXTRAS sırasıyla, at başına bir satır; koşu ortalamasından fark. Gücü hiç bilinmeyen koşuda güç sütunları 0 kalır.
  // card: { horses, stalls } · strengths: at başına zincir gücü · shares: AGF payları
  function extrasOf(card, strengths, shares) {
    const stalls = card.stalls.map((stall) => or(stall, 0));
    const outer = Math.max(...stalls);
    const power = strengths.map((value) => or(value, 0));
    const known = power.some((value) => Math.abs(value) > 1e-9);
    const order = (values) => { const rank = []; values.map((_, index) => index).sort((a, b) => values[b] - values[a] || a - b).forEach((horse, place) => { rank[horse] = place; }); return rank; };
    const [place, favourite] = [order(power), order(shares)];
    const [first, second] = [...power].sort((a, b) => b - a);
    const rows = card.horses.map((horse, index) => {
      const outside = Number(Array.isArray(horse.tack) && horse.tack.includes('DS'));
      const last = Number(outer > 0 && stalls[index] === outer);
      const best = Number(known && place[index] === 0);
      return [outside * last, (1 - outside) * last, outside * (1 - last), best, best * (first - or(second, first)), Number(known && place[index] < 3), best * Number(favourite[index] > 0)];
    });
    const middle = EXTRAS.map((_, column) => rows.reduce((total, row) => total + row[column], 0) / rows.length);
    return rows.map((row) => row.map((value, column) => value - middle[column]));
  }

  // ---------------------------------------------------------------- ağ
  const gelu = (x) => 0.5 * x * (1 + Math.tanh(Math.sqrt(2 / Math.PI) * (x + 0.044715 * x * x * x)));
  function dense({ inputs, outputs, weight, bias }, x, act = false) {
    const out = Float64Array.from(bias);
    for (let i = 0, at = 0; i < inputs; i += 1, at += outputs) {
      const value = x[i];
      if (value) for (let j = 0; j < outputs; j += 1) out[j] += value * weight[at + j];
    }
    return act ? out.map(gelu) : out;
  }

  // Bir tohumun çıktısı: at başına bir puan. rows: ölçeklenmiş satırlar.
  function forward(net, rows, sequences) {
    const scale = Math.sqrt(net.start2.outputs);
    const horses = rows.map((row, index) => {
      const size = net.start2.outputs;
      const memory = new Float64Array(size);
      const starts = sequences[index].map((start) => dense(net.start2, dense(net.start1, start, true), true));
      if (starts.length) {
        const query = dense(net.query, row);
        const match = starts.map((start) => dense(net.key, start).reduce((total, value, a) => total + value * query[a], 0) / scale);
        const top = Math.max(...match);
        const power = match.map((value) => Math.exp(value - top));
        const total = power.reduce((sum, value) => sum + value, 0);
        starts.forEach((start, n) => start.forEach((value, a) => { memory[a] += (power[n] / total) * value; }));
      }
      return dense(net.join, [...dense(net.today, row, true), ...memory], true);
    });
    const middle = horses[0].map((_, a) => horses.reduce((total, horse) => total + horse[a], 0) / horses.length);
    return horses.map((horse, index) => dense(net.out, dense(net.field, [...horse, ...middle], true))[0] + net.skip * dense(net.line, rows[index])[0]);
  }

  // Çözücü burada yazılıdır: `atob` her ortamda yoktur, ağ sessizce devre dışı kalmamalıdır.
  const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  // Yayınlanan ağırlıklar: katman başına ölçek + 16 bitlik tam sayılar (base64).
  function unpack(data) {
    const numbers = (text) => {
      const out = new Int16Array(Math.floor((text.replace(/=+$/, '').length * 3) / 4 / 2));
      let [held, bits, index, low] = [0, 0, 0, -1];
      for (const letter of text) {
        const value = BASE64.indexOf(letter);
        if (value < 0) break;
        held = (held << 6) | value;
        bits += 6;
        if (bits < 8) continue;
        bits -= 8;
        const byte = (held >> bits) & 255;
        held &= (1 << bits) - 1;
        if (low < 0) low = byte;
        else { out[index] = low | (byte << 8); index += 1; low = -1; }
      }
      return out;
    };
    const layer = ({ inputs, outputs, scale, values }) => {
      const all = Float64Array.from(numbers(values), (value) => value * scale);
      return { inputs, outputs, weight: all.subarray(0, inputs * outputs), bias: all.subarray(inputs * outputs) };
    };
    return { center: data.center, spread: data.spread, seeds: data.seeds.map((seed) => ({ skip: data.skip, ...Object.fromEntries(LAYERS.map((name) => [name, layer(seed[name])])) })) };
  }
  const opened = new WeakMap();

  // data: eğitimin yazdığı `model.net`. rows: lib/long-history.js satırı + EXTRAS (ham). Dönen: at başına puan, tohumların ortalaması.
  function scoresOf(data, rows, sequences) {
    if (!opened.has(data)) opened.set(data, unpack(data));
    const { center, spread, seeds } = opened.get(data);
    const scaled = rows.map((row) => center.map((value, column) => clip((row[column] - value) / spread[column], -5, 5)));
    const scores = seeds.map((net) => forward(net, scaled, sequences));
    return rows.map((_, index) => scores.reduce((total, list) => total + list[index], 0) / seeds.length);
  }

  return { VERSION, STARTS, INPUTS, EXTRAS, LAYERS, sequencesOf, extrasOf, scoresOf };
});
