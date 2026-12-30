// KAZANMA OLASILIĞI MOTORU (v364) — LightGBM ağaçları + kalibre olasılık. Sıralamanın ve kuponun tek kaynağı.
//
//   logit(at) = üs × ln(AGF payı) + ağaçların toplamı(17 at ölçütü + koşu bilgisi) + bilgi katmanı
//   olasılık  = koşudaki logitlerin softmax'ı
//
// AGF başlangıç değeridir, ağaçlar yalnız AGF'nin eksik fiyatladığını öğrenir. Yabancı kartta üs 1'in
// altındadır: piyasanın şişirdiği favori törpülenir. Ölçütler koşu içinde standartlaştırılır; okunamayan
// değer 0 puan değil "saha ortalaması" sayılır, yani at eksik veri yüzünden ne düşer ne yükselir.
//
// Bilgi katmanı arşivden damıtılmış dört dinamiktir (lib/race-knowledge.js): önceki koşudan 3+ kg hafif, yeni takı,
// sınıf düşüşü ve o hipodrom+pistte favorinin beklenene göre gücü. Dördüncüsü girilen her sonuçla güncellenir.
//
// Model dosyası: lib/win-model.js (npm run model:train ile üretilir, elle yazılmaz). Eğitim ve canlı uygulama
// ölçütleri bu dosyadan üretir; ikisi ayrışamaz. AGF yayınlanmadıysa olasılık yoktur (null) ve eski puan
// sırası geçerlidir: AGF'siz model arşivde eski motorun gerisinde kaldı.
// Saf modül: DOM / ağ / depolama / saat / rastgelelik yok; girdi değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./race-knowledge'));
  else root.RaceWinProbability = factory(root.RaceKnowledge);
})(typeof globalThis === 'undefined' ? this : globalThis, function (knowledge) {
  const VERSION = 'win-probability-1.1.0';
  const MIN_AGF_MASS = 50;
  const MIN_SHARE = 0.003;
  // Az binişli isim ölçülmüş sayılmaz: bu sayının altında oran 0'dır (nötr).
  const MIN_STARTS = 3;
  const PRIOR = 3.3;
  const LIMIT = 3;
  const FEATURES = Object.freeze(['form3', 'formLast', 'formBest', 'formCount', 'formWins', 's20', 'hp', 'weight', 'weightExtra',
    'rest', 'age', 'stall', 'bestTime', 'jockeyRate', 'trainerRate', 'ownerRate', 'jockeyStarts',
    'logMarket', 'fieldSize', 'distance', 'surface', 'maiden', 'handicap']);
  const SURFACES = ['Kum', 'Sentetik', 'Çim'];

  const numberOf = (value) => (/^-?\d*\.?\d+$/.test(String(value ?? '').trim()) ? Number(value) : NaN);
  const mean = (list) => (list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : NaN);
  const nameKey = (value) => String(value || '').replace(/\s*\((?:[A-Z]{2,3}|Koşmaz)\)/g, '').trim().toUpperCase();
  const jockeyKey = (value) => nameKey(value).replace(/\s+AP$/, '');
  const secondsOf = (value) => {
    const match = /^(\d+)[.:](\d+)[.:](\d+)$/.exec(String(value || '').trim());
    return match ? match[1] * 60 + Number(match[2]) + match[3] / 100 : NaN;
  };
  // Adı yazmayan jokey, antrenör ya da sahip ortak bir kişi sayılmaz: anahtarı null, oranı 0'dır.
  const keysOf = (horse) => [['j', jockeyKey(horse.jockey)], ['t', nameKey(horse.trainer)], ['o', nameKey(horse.owner)]].map(([kind, name]) => (/\p{L}/u.test(name) ? `${kind}:${name}` : null));

  // AGF payları (toplam 1). Kütle yetersizse null.
  function marketShares(horses) {
    const values = horses.map((horse) => Math.max(0, Number(horse?.agf) || 0));
    const mass = values.reduce((sum, value) => sum + value, 0);
    if (horses.length < 2 || mass < MIN_AGF_MASS) return null;
    const floored = values.map((value) => Math.max(MIN_SHARE, value / mass));
    const total = floored.reduce((sum, value) => sum + value, 0);
    return floored.map((value) => value / total);
  }

  // Kalibre AGF payı: üs uygulanmış, toplamı 1.
  function calibratedShares(horses, exponent = 1) {
    const shares = marketShares(horses);
    return shares && softmax(shares.map((share) => exponent * Math.log(share)));
  }

  // İsim → [biniş, kazanma, AGF'nin beklediği kazanma]. Oran: beklentinin üstünde ya da altında kazanma.
  function rateOf(entry) {
    if (!entry || entry[0] < MIN_STARTS) return 0;
    return (entry[1] - entry[2]) / (entry[2] + PRIOR);
  }

  function observe(book, horses, winners, shares) {
    horses.forEach((horse, index) => {
      const won = winners.includes(Number(horse.number)) ? 1 : 0;
      for (const key of keysOf(horse).filter(Boolean)) {
        const [starts, wins, expected] = book.get(key) || [0, 0, 0];
        book.set(key, [starts + 1, wins + won, expected + shares[index]]);
      }
    });
    return book;
  }

  function rawRow(horse, book) {
    // Son 6'da 0 "10. ve gerisi"dir; en sağdaki hane son yarıştır.
    const form = String(horse.form || horse.last6 || '').replace(/\D/g, '').split('').map((digit) => Number(digit) || 10);
    const [jockey, trainer, owner] = keysOf(horse).map((key) => book?.get(key));
    return [
      mean(form.slice(-3)), form.length ? form.at(-1) : NaN, form.length ? Math.min(...form) : NaN, form.length, form.filter((digit) => digit === 1).length,
      numberOf(horse.s20), numberOf(horse.handicapPoints ?? horse.hp) || NaN, numberOf(horse.weight), horse.weightExtra == null ? 0 : numberOf(horse.weightExtra),
      Math.log1p(numberOf(horse.daysSinceLastRace)), numberOf(/^\d*/.exec(String(horse.age ?? ''))[0]), numberOf(horse.startStall), secondsOf(horse.bestTime),
      rateOf(jockey), rateOf(trainer), rateOf(owner), Math.log1p(jockey && jockey[0] >= MIN_STARTS ? jockey[0] : 0)
    ];
  }

  function standardize(rows) {
    const stats = rows[0].map((_, column) => {
      const known = rows.map((row) => row[column]).filter(Number.isFinite);
      const center = mean(known);
      const spread = Math.sqrt(mean(known.map((value) => (value - center) ** 2)));
      return [center, spread > 1e-9 ? spread : 1];
    });
    return rows.map((row) => row.map((value, column) => (Number.isFinite(value)
      ? Math.max(-LIMIT, Math.min(LIMIT, (value - stats[column][0]) / stats[column][1]))
      : 0)));
  }

  // Atların model satırları (FEATURES sırasıyla).
  function rowsFor(race, horses, book, shares) {
    const type = String(race?.raceType || race?.type || '');
    const context = [horses.length, Number(race?.distance) || 0, SURFACES.indexOf(race?.surface), Number(/maiden/i.test(type)), Number(/handikap/i.test(type))];
    return standardize(horses.map((horse) => rawRow(horse, book))).map((row, index) => [...row, Math.log(shares[index]), ...context]);
  }

  // Ağaç: [[ölçüt, eşik, sol, sağ], ...]; sol/sağ sayıysa alt düğüm, diziyse yaprak değeri ([değer]).
  function leafOf(tree, row) {
    let node = tree[0];
    while (node.length === 4) {
      const next = row[node[0]] <= node[1] ? node[2] : node[3];
      if (Array.isArray(next)) return next[0];
      node = tree[next];
    }
    return node[0];
  }

  function softmax(logits) {
    const top = Math.max(...logits);
    const powered = logits.map((value) => Math.exp(value - top));
    const total = powered.reduce((sum, value) => sum + value, 0);
    return powered.map((value) => value / total);
  }

  const books = new WeakMap();
  function bookOf(model) {
    if (model.rates instanceof Map) return model.rates;
    if (!books.has(model)) {
      books.set(model, new Map(String(model.rates || '').split('\n').filter(Boolean).map((line) => {
        const [key, starts, wins, expected] = line.split('|');
        return [key, [Number(starts), Number(wins), Number(expected)]];
      })));
    }
    return books.get(model);
  }

  // Yayınlanan oran defteri + yeni sonuçlar.
  function withResults(book, extra) {
    if (!extra?.size) return book;
    return { get: (key) => {
      const [known, added] = [book.get(key), extra.get(key)];
      return known && added ? known.map((value, index) => value + added[index]) : known || added;
    } };
  }

  // Koşan atların kazanma olasılıkları (girdi sırasıyla), AGF payları ve dinamikleri. Hesaplanamıyorsa null.
  // context: { starts (atların eski koşuları), zones ve rates (yayından sonraki sonuçlar), tempo }; yoksa o bilgi 0'dır.
  function predict(race, horses, model, context = {}) {
    const shares = Array.isArray(horses) ? marketShares(horses) : null;
    if (!shares || !model?.trees?.length) return null;
    const rows = rowsFor(race, horses, withResults(bookOf(model), context.rates), shares);
    const signals = horses.map((horse) => knowledge.signalsOf(race, horse, knowledge.lastStart(context.starts, horse.name, String(race?.date || '').slice(0, 10)), context.tempo));
    const strength = model.layer ? knowledge.favouriteStrength(race, model.zones, context.zones) : 0;
    const logits = rows.map((row, index) => {
      const logShare = Math.log(shares[index]);
      const layer = model.layer ? knowledge.layerRow(signals[index], strength, logShare).reduce((sum, value, column) => sum + value * model.layer[column], 0) : 0;
      return model.exponent * logShare + model.trees.reduce((sum, tree) => sum + leafOf(tree, row), 0) + layer;
    });
    const probabilities = softmax(logits);
    return probabilities.every((value) => value > 0) ? { probabilities, market: shares, signals } : null;
  }

  // Shannon entropisi: 0 = tek atın koşusu, 1 = bütün atlar eşit şanslı.
  function entropy(probabilities) {
    const list = (Array.isArray(probabilities) ? probabilities : []).filter((value) => value > 0);
    if (list.length < 2) return 0;
    const total = list.reduce((sum, value) => sum + value, 0);
    return -list.reduce((sum, value) => sum + (value / total) * Math.log(value / total), 0) / Math.log(list.length);
  }

  // Koşunun zorluğu entropiden okunur (kör ölçümde liderin kazanma payı: yerli %42 / %27 / %23, yabancı %45 / %31 / %26).
  const BANDS = Object.freeze([
    { key: 'clear', label: 'Net', below: 0.8 },
    { key: 'mixed', label: 'Dengeli', below: 0.9 },
    { key: 'chaos', label: 'Kaotik', below: Infinity }
  ]);
  const bandOf = (value) => BANDS.findIndex((band) => value < band.below);

  return { VERSION, BANDS, bandOf, FEATURES, MIN_STARTS, MIN_AGF_MASS, marketShares, calibratedShares, observe, rowsFor, predict, entropy, jockeyKey, nameKey };
});
