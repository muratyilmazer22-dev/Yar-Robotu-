// YABANCI UZUN GEÇMİŞ KATMANI (v381) — yalnız yabancı kart. Beş yıllık resmî yabancı arşivle eğitilmiş olasılık modeli.
//
//   logit(at) = ln(AGF payı) × üs + ağaçlar + doğrusal katman; payları modelle gelir (`weights`)
//   girdiler  = bültende yazanlar (HP, Son 6, KGS, kilo, yaş, cinsiyet, start, takı, koşu türü)
//               + isim oranları (jokey, antrenör, baba ve ikilileri: AGF'nin beklediğine göre; sahip ve anne ölçümde bilgi katmadı)
//               + hipodrom + pist + mesafede start kulvarının payı + altılının öteki ayaklarının zorluğu
//
// v364'ün yabancı olasılığını değiştirmez; hesaplayabiliyorsa yerine geçer. AGF yoksa, veri inmediyse, kart eğitim
// dönemindeyse ya da bayrak kapalıysa null döner ve v364 kalır.
//
// VERİ: lib/foreign-history-data.js (npm run foreign:train). Sayaçlar `to` gününde donuktur: yabancı sonuç günlük
// toplanmaz. Eğitim de sayaçları üç ayda bir yeniler, yani model bayat sayaçla öğrenir ve öyle ölçülür. Yabancı dosyada
// derece ve boy farkı yoktur; model bunları istemez. Eğitim satırları da bu dosyadan üretilir (`rowsOf`).
// Saf modül: DOM / ağ / depolama / saat / rastgelelik yok; girdi değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./win-probability'), require('./race-knowledge'));
  else root.RaceForeignHistory = factory(root.RaceWinProbability, root.RaceKnowledge);
})(typeof globalThis === 'undefined' ? this : globalThis, function (win, knowledge) {
  const VERSION = 'foreign-history-1.0.0';
  const MIN_MASS = 50;
  const MIN_AGF = 0.05;
  const LEGS = 6;
  // Öteki beş ayağın ortalama zorluğu (yabancı, 2021-08 – 2024-06).
  const AVERAGE_POOL = 1.75;
  // Bu sayıdan az koşan isim ya da ikili ölçülmüş sayılmaz; veri dosyasına da yazılmaz.
  const MIN_STARTS = 3;
  const SURFACES = ['Kum', 'Sentetik', 'Çim'];
  // Halkın alışkanlığı ülkeye göre değişir; listede olmayan ülke 13'tür.
  const COUNTRIES = ['ABD', 'KANADA', 'BIRLESIKKRALLIK', 'IRLANDA', 'FRANSA', 'AVUSTRALYA', 'GUNEYAFRIKA', 'HONGKONG', 'BIRLESIKARAPEMIRLIKLERI', 'MALEZYA', 'ARJANTIN', 'SILI', 'BREZILYA'];
  const COLUMNS = Object.freeze(['logMarket', 'n', 'dist', 'surf', 'maiden', 'handicap', 'stakes', 'claim', 'hasH',
    'H', 'Hz', 'Hrank', 'Hmiss', 'Htop3', 'age', 'male', 'filly', 'gelding', 'kg', 'kgd', 'stall', 'stallIn', 'stallOut', 'kgs', 'kgsm',
    'l1', 'l3', 'lbest', 'lcount', 'lwins', 'l2nd', 'brk', 'blink',
    'jr', 'tr', 'sr', 'jtr', 'jvr', 'tvr', 'srs', 'jfin', 'tfin', 'jn', 'tLay', 'tSurf', 'stallBias', 'stallBias2', 'agfUlke',
    'ulke', 'zorluk', 'zorlukAgf', 'lmN', 'lmMai', 'lmClaim', 'lmCim', 'lmBK', 'lmFR', 'lmHK', 'lmGA']);
  // Koşunun bütün atlarında aynı olan sütunlar doğrusal katmana bilgi vermez; yalnız ağaçlar okur.
  const SHARED = Object.freeze(['n', 'dist', 'surf', 'maiden', 'handicap', 'stakes', 'claim', 'hasH', 'ulke', 'zorluk']);
  const BLINKERS = new Set(['DB', 'KG', 'GKR', 'K', 'KP']);

  const fold = (value) => String(value ?? '').toLocaleUpperCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I').replace(/[^A-Z0-9]/g, '');
  const nameOf = (value) => fold(knowledge.nameKey(value));
  const numberOf = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? NaN : Number(value));
  const mean = (list) => (list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : NaN);
  const programNumber = (horse) => numberOf(horse.number ?? horse.horseNumber ?? horse.no);
  // Kaçıncı büyük (0 = en büyük) ya da kaçıncı küçük; eşitlikte küçük at numarası öndedir: satır sırası sonucu değiştirmez.
  const ranks = (horses, values, ahead) => values.map((value, index) => values.filter((other, at) => ahead(other, value) || (other === value && programNumber(horses[at]) < programNumber(horses[index]))).length);
  const larger = (a, b) => a > b;
  const smaller = (a, b) => a < b;

  // ---------------------------------------------------------------- altılının öteki ayakları
  // Yabancı kartta iki altılıya giren koşunun iki AGF'si vardır: ilki 1., sonuncusu 2. altılınındır.
  const agfFor = (horse, ordinal) => {
    const values = Array.isArray(horse?.agfValues) ? horse.agfValues : [];
    return Number(values.length > 1 ? (ordinal === 2 ? values.at(-1) : values[0]) : horse?.agf) || 0;
  };
  function entropyOf(horses, ordinal) {
    const values = horses.map((horse) => agfFor(horse, ordinal)).filter((value) => value > 0);
    const mass = values.reduce((sum, value) => sum + value, 0);
    return values.length > 1 && mass > MIN_MASS ? -values.reduce((sum, value) => sum + (value / mass) * Math.log(value / mass), 0) : NaN;
  }
  // pools: [{ start, ordinal }] → Map(koşu no → { 1: zorluk, 2: zorluk }). Altı ayağının da AGF'si yazan altılı sayılır.
  function difficultiesOf(races, pools) {
    const byNumber = new Map((Array.isArray(races) ? races : []).map((race) => [Number(race.no), (race.horses || []).filter((horse) => horse?.scratched !== true)]));
    const found = new Map();
    for (const { start, ordinal: written } of Array.isArray(pools) ? pools : []) {
      const ordinal = written === 2 ? 2 : 1;
      const legs = Array.from({ length: LEGS }, (_, index) => Number(start) + index);
      const values = legs.map((no) => (byNumber.has(no) ? entropyOf(byNumber.get(no), ordinal) : NaN));
      if (!values.every(Number.isFinite)) continue;
      const total = values.reduce((sum, value) => sum + value, 0);
      legs.forEach((no, index) => { if (!(ordinal in (found.get(no) || {}))) found.set(no, { ...found.get(no), [ordinal]: (total - values[index]) / (LEGS - 1) }); });
    }
    return found;
  }
  // Koşunun puanlandığı AGF hangi altılınınsa onun zorluğu; iki altılıda da değilse olan.
  function poolOf(race, horses) {
    const both = race?.poolDifficulties;
    const ordinal = horses.some((horse) => horse.agfPool === 1) ? 1 : 2;
    const value = both?.[ordinal] ?? both?.[3 - ordinal];
    return Number.isFinite(value) ? value - AVERAGE_POOL : 0;
  }

  // ---------------------------------------------------------------- isimler ve sayaçlar
  // oran kaydı: [kazanma − beklenen, beklenen, koşu, AGF sırasına göre bitiş]
  const emptyState = () => new Map();
  const surfaceOf = (race) => SURFACES.indexOf(knowledge.surfaceOf(race?.surface) || race?.surface);
  const countryOf = (race) => { const at = COUNTRIES.indexOf(fold(race?.country)); return at < 0 ? COUNTRIES.length : at; };
  const textOf = (race) => fold([race?.raceType, race?.type, race?.title].filter(Boolean).join(' '));
  function claimOf(race) {
    const text = textOf(race);
    return text.includes('SATIS') ? (text.includes('OPS') ? 1 : 2) + (text.includes('MAIDEN') ? 2 : 0) : 0;
  }

  // Sayaç anahtarları: bir atın bu koşuda adıyla ve yeriyle girdiği bütün kutular.
  function keysOf(race, horses, shares) {
    const venue = fold(race?.city || race?.venue);
    const surface = surfaceOf(race);
    const distance = Number(race?.distance) || 0;
    const band = distance ? Math.min(3, Math.max(0, Math.floor((distance - 900) / 400))) : 0;
    const country = countryOf(race);
    // Bülten okuyucusu `programStartNumber` yazar, puanlama zinciri aynı değeri `startStall` adıyla taşır.
    const order = ranks(horses, horses.map((horse) => numberOf(horse.startStall ?? horse.programStartNumber) || 0), smaller);
    return horses.map((horse, index) => {
      const [jockey, trainer, sire] = [win.jockeyKey(horse.jockey), horse.trainer, horse.sire].map(nameOf);
      const pair = (kind, left, right) => (left && right !== '' ? `${kind}:${left}|${right}` : '');
      const one = (kind, name) => (name ? `${kind}:${name}` : '');
      const third = Math.floor((3 * order[index]) / horses.length);
      const rest = numberOf(horse.daysSinceLastRace);
      return {
        order: order[index],
        j: one('j', jockey), t: one('t', trainer), s: one('s', sire),
        jt: pair('jt', jockey, trainer), jv: pair('jv', jockey, venue), tv: pair('tv', trainer, venue), ss: pair('ss', sire, surface),
        tl: pair('tl', trainer, rest > 0 ? Math.min(3, Math.floor(rest / 30)) : 4), ts: pair('ts', trainer, surface),
        st: `st:${venue}|${surface}|${band}|${third}`, sv: `sv:${venue}|${surface}|${third}`,
        cu: `cu:${country}|${Math.min(9, shares.filter((other) => other > shares[index]).length)}`
      };
    });
  }
  const COUNTED = ['j', 't', 's', 'jt', 'jv', 'tv', 'ss', 'tl', 'ts', 'st', 'sv', 'cu'];

  // Biten bir koşu. order: at numaraları bitiş sırasıyla; winners: kazananlar. Koşmayan at sayılmaz.
  function observe(state, race, horses, order, winners) {
    const shares = sharesOf(horses) || horses.map(() => 1 / horses.length);
    const keys = keysOf(race, horses, shares);
    const ran = horses.map((horse, index) => ({ index, at: order.indexOf(programNumber(horse)) })).filter(({ at }) => at >= 0).sort((a, b) => a.at - b.at);
    if (ran.length < 2) return state;
    // AGF'nin beklediği sıra; eşit paylar ortalama sırayı alır, AGF'siz koşuda herkesten sahanın ortası beklenir.
    const expected = ran.map(({ index }) => mean(ran.map((other) => Number(shares[other.index] > shares[index]) + Number(shares[other.index] === shares[index]) / 2)) * ran.length - 0.5);
    ran.forEach(({ index }, place) => {
      const edge = Number(winners.includes(programNumber(horses[index]))) - shares[index];
      const beat = (expected[place] - place) / (ran.length - 1);
      for (const kind of COUNTED) {
        const key = keys[index][kind];
        if (!key) continue;
        const [won, hoped, starts, finish] = state.get(key) || [0, 0, 0, 0];
        state.set(key, [won + edge, hoped + shares[index], starts + 1, finish + beat]);
      }
    });
    return state;
  }

  // ---------------------------------------------------------------- satırlar
  function sharesOf(horses) {
    const values = horses.map((horse) => Math.max(0, Number(horse?.agf) || 0));
    if (horses.length < 2 || !(values.reduce((sum, value) => sum + value, 0) > MIN_MASS)) return null;
    const floored = values.map((value) => Math.max(MIN_AGF, value));
    const total = floored.reduce((sum, value) => sum + value, 0);
    return floored.map((value) => value / total);
  }

  // Bir koşunun model satırları (COLUMNS sırasıyla); AGF yoksa null. state: `get(anahtar)` veren sayaç.
  function rowsOf(state, race, horses) {
    const shares = sharesOf(horses);
    if (!shares) return null;
    const size = horses.length;
    const logs = shares.map(Math.log);
    const meanLog = mean(logs);
    const keys = keysOf(race, horses, shares);
    const entry = (key) => { const row = key ? state.get(key) : null; return row && row[2] >= MIN_STARTS ? row : null; };
    const edge = (key) => { const row = entry(key); return row ? row[0] / (row[1] + 8) : 0; };
    const finish = (key) => { const row = entry(key); return row ? row[3] / (row[2] + 15) : 0; };

    // HP yazmayan at sahanın yarım sapma altında sayılır (eksik değil, zayıf bilinen at).
    const marks = horses.map((horse) => numberOf(horse.handicapPoints) || NaN);
    const known = marks.filter(Number.isFinite);
    const center = known.length ? mean(known) : 0;
    const spread = (known.length > 1 ? Math.sqrt(mean(known.map((value) => (value - center) ** 2))) : 1) || 1;
    const marked = marks.map((value) => (Number.isFinite(value) ? value : center - 0.5 * spread));
    const markRank = ranks(horses, marked, larger);
    const weights = horses.map((horse) => numberOf(horse.weight) || NaN);
    const knownWeights = weights.filter(Number.isFinite);
    const loads = weights.map((value) => (Number.isFinite(value) ? value : knownWeights.length ? mean(knownWeights) : 55));
    const meanLoad = mean(loads);

    const text = textOf(race);
    const [maiden, claim, surface, country] = [Number(text.includes('MAIDEN')), claimOf(race), surfaceOf(race), countryOf(race)];
    const hard = poolOf(race, horses);
    const shared = [size, Number(race?.distance) || 0, surface, maiden, Number(text.includes('HANDIKAP')), Number(/STAKES|LISTED|ACIK/.test(text)), claim, known.length / size];

    return horses.map((horse, index) => {
      const key = keys[index];
      const age = String(horse.age || '');
      const sex = /(\p{L})\s*$/u.exec(age)?.[1]?.toLocaleLowerCase('tr-TR') || '';
      const form = String(horse.form || horse.last6 || '');
      // Son yarış önde; 0 = 10. ve gerisi.
      const places = form.replace(/\D/g, '').split('').map((digit) => Number(digit) || 10).reverse();
      const rest = numberOf(horse.daysSinceLastRace);
      const lead = logs[index] - meanLog;
      return [
        logs[index], ...shared,
        marked[index] - center, (marked[index] - center) / spread, markRank[index], Number(!Number.isFinite(marks[index])), Number(markRank[index] < 3 && Number.isFinite(marks[index])),
        numberOf(/^\d+/.exec(age)?.[0]) || 4, Number(sex === 'e'), Number(sex === 'd' || sex === 'k'), Number(sex === 'g'),
        loads[index], loads[index] - meanLoad, key.order / Math.max(1, size - 1), Number(key.order === 0), Number(key.order === size - 1), rest > 0 ? Math.log1p(rest) : 0, Number(!(rest > 0)),
        places.length ? places[0] : 5.5, places.length ? mean(places.slice(0, 3)) : 5.5, places.length ? Math.min(...places) : 6, places.length, places.filter((place) => place === 1).length, Number(places[1] === 2),
        Number(form.slice(-2).includes('-')), Number((Array.isArray(horse.tack) ? horse.tack : []).some((item) => BLINKERS.has(item))),
        edge(key.j), edge(key.t), edge(key.s), edge(key.jt), edge(key.jv), edge(key.tv), edge(key.ss),
        finish(key.j), finish(key.t), Math.log1p(entry(key.j)?.[2] || 0), edge(key.tl), edge(key.ts), finish(key.st), finish(key.sv), edge(key.cu),
        country, hard, hard * lead, (lead * (size - 8)) / 4, lead * maiden, lead * Number(claim > 0), lead * Number(surface === 2),
        lead * Number(country === 2 || country === 3), lead * Number(country === 4), lead * Number(country === 7), lead * Number(country >= 10 && country <= 12)
      ];
    });
  }

  // ---------------------------------------------------------------- olasılık
  function leafOf(tree, row) {
    let node = tree[0];
    while (node.length === 4) {
      const next = row[node[0]] <= node[1] ? node[2] : node[3];
      if (Array.isArray(next)) return next[0];
      node = tree[next];
    }
    return node[0];
  }

  // model: { trees, scale, exponent, line: [[sütun, ortalama, sapma, ağırlık]], weights: { market, trees, line } }
  function scoresOf(model, rows) {
    const { weights } = model;
    return rows.map((row) => weights.market * row[0]
      + weights.trees * ((model.exponent - 1) * row[0] + model.trees.reduce((sum, tree) => sum + leafOf(tree, row), 0) * model.scale)
      + weights.line * model.line.reduce((sum, [column, center, spread, weight]) => sum + weight * Math.max(-5, Math.min(5, (row[column] - center) / spread)), 0));
  }

  // Koşan atların kazanma olasılıkları (girdi sırasıyla); hesaplanamıyorsa null.
  function predict(race, horses, state) {
    const date = String(race?.date || '').slice(0, 10);
    // Eğitim dönemindeki kartın sonucu sayaçların içindedir; o kart bu veriyle puanlanmaz.
    if (!state?.model?.trees?.length || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !(date > state.to)) return null;
    const rows = rowsOf(state.rates, race, horses);
    if (!rows) return null;
    const scores = scoresOf(state.model, rows);
    const top = Math.max(...scores);
    const powered = scores.map((value) => Math.exp(value - top));
    const total = powered.reduce((sum, value) => sum + value, 0);
    const probabilities = powered.map((value) => value / total);
    return probabilities.every((value) => value > 0) ? { probabilities } : null;
  }

  // ---------------------------------------------------------------- yayınlanan veri
  // Sayaç metni: tür başına bir blok, satır başına "isim\tkazanma−beklenen\tbeklenen\tkoşu\tbitiş" (yüzde bir hassasiyet).
  const pack = (state) => Object.fromEntries(COUNTED.map((kind) => [kind, [...state].filter(([key, row]) => key.startsWith(`${kind}:`) && row[2] >= MIN_STARTS)
    .sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, row]) => [key.slice(kind.length + 1), ...row.map((value, at) => (at === 2 ? value : Math.round(value * 100)))].join('\t')).join('\n')]));
  function unpack(tables) {
    const books = {};
    const bookOf = (kind) => (books[kind] ||= new Map(String(tables?.[kind] || '').split('\n').filter(Boolean).map((line) => [line.slice(0, line.indexOf('\t')), line.slice(line.indexOf('\t') + 1)])));
    return { get(key) {
      const at = key.indexOf(':');
      const line = bookOf(key.slice(0, at)).get(key.slice(at + 1));
      return line === undefined ? undefined : line.split('\t').map((value, column) => (column === 2 ? Number(value) : Number(value) / 100));
    } };
  }
  const open = (data) => (data?.model ? { from: data.from, to: data.to, model: data.model, rates: unpack(data.rates) } : null);
  // AGF hareketi olasılığa bu üsle geçer (kart kilidi okur).
  const exponentOf = (state) => state.model.weights.market + state.model.weights.trees * (state.model.exponent - 1);

  return { VERSION, COLUMNS, SHARED, MIN_STARTS, emptyState, observe, rowsOf, scoresOf, predict, difficultiesOf, pack, unpack, open, exponentOf };
});
