// UZUN GEÇMİŞ KATMANI (v366) — yalnız yerli kart. Beş yıllık resmî arşivle eğitilmiş ikinci olasılık modeli.
//
//   logit(at) = ln(AGF payı) × altılının zorluk düzeltmesi + ağaçlar + gidişat ağı (v377, lib/form-sequence.js)
//               + son galibiyet farkı + az tanınan at (v379, lib/overlooked-horse.js); payları modelle gelir (`weights`)
//   girdiler  = v364 ölçütleri (lib/win-probability.js) + atın son koşuları + isim oranları + AGF üstü dereceler
//               + kendi handikap puanımız ve kulvar (v368, lib/own-handicap.js)
//               + zincir puanı, taze kulvar ve anahtar koşu (v370, lib/chain-rating.js)
//               + koşu içi konum ve koşu stili (v378, lib/running-position.js)
//
// v364'ün olasılığını değiştirmez; sonradan çalışır ve hesaplayabiliyorsa yerine geçer. Hesaplanamıyorsa (AGF yok,
// veri dosyası inmedi, bayrak kapalı) null döner ve v364 olasılığı aynen kalır. Çekirdek dosyalar bu modülü bilmez.
//
// VERİ: lib/long-history-data.js (npm run history:train üretir). İçinde atların son koşuları, isim oranları, isim
// defteri, pist sayaçları ve dereceler vardır; hepsi `to` gününe kadardır. KAPALI DEVRE: ondan sonraki resmî ve kişisel
// sonuçlar `open(...).at(gün)` ile aynı sayaçlara eklenir; yalnız `gün`den ÖNCEKİ sonuçlar okunur. Sayaç kayıttan
// yeniden kurulur, bu yüzden aynı koşu iki kez sayılmaz. Dereceler, ağaçlar ve pist standart süreleri yalnız eğitimle yenilenir.
//
// Eğitim satırları da bu dosyadan üretilir (`rowsOf`): eğitim ile uygulama ayrışamaz. Bilinmeyen değer 0 puan değil
// "saha ortalaması"dır. Saf modül: DOM / ağ / depolama / saat / rastgelelik yok; girdi değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./win-probability'), require('./race-knowledge'), require('./own-handicap'), require('./chain-rating'), require('./card-signals'), require('./form-sequence'), require('./running-position'), require('./overlooked-horse'));
  else root.RaceLongHistory = factory(root.RaceWinProbability, root.RaceKnowledge, root.RaceOwnHandicap, root.RaceChainRating, root.RaceCardSignals, root.RaceFormSequence, root.RaceRunningPosition, root.RaceOverlookedHorse);
})(typeof globalThis === 'undefined' ? this : globalThis, function (win, knowledge, power, chain, signals, sequence, running, overlooked) {
  const VERSION = 'long-history-7.0.0';
  const HALF_LIFE = 180;
  // At başına saklanan son koşu; toplam koşu sayısı ve koştuğu pistler ayrıca durur.
  const KEEP = 8;
  const PAR_RACES = 8;
  const PAR_WINDOW = 300;
  const SURFACE_CODES = { Kum: 'K', 'Çim': 'C', Sentetik: 'S' };

  const RATES = Object.freeze(['jockey', 'trainer', 'owner', 'sire', 'jockeyVenue', 'trainerVenue', 'jockeySurface', 'sireSurface', 'sireLength']);
  const RATINGS = Object.freeze(['jockey', 'trainer', 'owner', 'sire', 'jockeyVenue', 'jockeySurface', 'sireSurface', 'horse']);
  const HISTORY = Object.freeze(['starts', 'starts60', 'marketLast', 'marketMean3', 'marketJump', 'finish', 'finishLast', 'finishSurface', 'finishDistance', 'finishVenue', 'winEdge',
    'speedLast', 'speedBest5', 'speedMean4', 'speedSurface', 'speedTrend', 'firstOnSurface', 'classChange', 'weightChange', 'distanceChange', 'jockeyChanged',
    ...RATES.map((name) => `finish:${name}`), ...RATES.map((name) => `win:${name}`), 'jockeyUpgrade']);
  // Ağaçların ve ağın bugünkü sütunları: v364 satırı + 4 bilgi katmanı + geçmiş + dereceler + derece toplamı + kendi puanımız + zincir + kart işaretleri + koşu içi konum.
  const COLUMNS = Object.freeze([...win.FEATURES, ...knowledge.LAYER, 'favouriteStrength', ...HISTORY, ...RATINGS.map((name) => `rating:${name}`), 'rating:total', ...power.COLUMNS, ...chain.COLUMNS, ...signals.COLUMNS, ...running.COLUMNS]);

  const mean = (list) => (list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : NaN);
  const median = (list) => {
    const sorted = [...list].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  };
  const numberOf = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? NaN : Number(value));
  const dayNumber = (date) => Math.round(Date.parse(`${String(date).slice(0, 10)}T00:00:00Z`) / 86400000);
  const secondsOf = (value) => {
    const match = /^(\d+)[.:](\d+)[.:](\d+)$/.exec(String(value ?? '').trim());
    return match ? match[1] * 60 + Number(match[2]) + match[3] / 100 : NaN;
  };
  const fold = (value) => String(value ?? '').toLocaleUpperCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I').replace(/[^A-Z0-9]/g, '');
  const written = (value) => (/[\p{L}\d]/u.test(value) ? value : '');
  const surfaceCode = (race) => SURFACE_CODES[knowledge.surfaceOf(race?.surface)] || '';

  // İsim anahtarları. Yazılmamış isim ortak bir kişi sayılmaz: anahtarı boştur, değeri 0'dır.
  function namesOf(race, horse) {
    const venue = fold(race?.city || race?.venue);
    const surface = surfaceCode(race);
    const [horseName, trainer, owner, sire] = [horse.name, horse.trainer, horse.owner, horse.sire].map((value) => written(knowledge.nameKey(value)));
    const jockey = written(knowledge.nameKey(horse.jockey).replace(/\s+AP$/, ''));
    const pair = (left, right) => (left && right ? `${left}|${right}` : '');
    return {
      jockey, trainer, owner, sire, horse: horseName,
      jockeyVenue: pair(jockey, venue), trainerVenue: pair(trainer, venue), jockeySurface: pair(jockey, surface),
      sireSurface: pair(sire, surface), sireLength: pair(sire, Number(race?.distance) >= 1600 ? 'U' : 'K')
    };
  }

  // ---------------------------------------------------------------- durum
  //   horses  : at → { count, surfaces, starts: [son KEEP koşu] }     rates : tür:isim → [gün, koşu, bitiş, kazanma, beklenen]
  //   book    : v364 isim defteri                                      zones : hipodrom|pist → [koşu, kazanan favori, beklenen]
  //   par     : pist|mesafe → standart süre (sn)                       ratings: tür:isim → AGF üstü derece
  const emptyState = () => ({ horses: new Map(), rates: new Map(), book: new Map(), zones: {}, par: new Map(), ratings: new Map(), power: power.emptyState(), chain: chain.emptyState(), signals: signals.emptyState(), running: running.emptyState(), overlooked: overlooked.emptyState() });

  // Üstüne yazılan kayıt alttakini değiştirmez: yayınlanan veri bütün günlerin ortak tabanıdır.
  function layered(base) {
    const own = new Map();
    return { get: (key) => (own.has(key) ? own.get(key) : base.get(key)), set: (key, value) => { own.set(key, value); }, has: (key) => own.has(key) || base.get(key) !== undefined };
  }
  const overlay = (state) => ({ ...state, horses: layered(state.horses), rates: layered(state.rates), book: layered(state.book), zones: { ...state.zones }, power: power.overlay(state.power, layered), chain: chain.overlay(state.chain, layered), signals: signals.overlay(state.signals, layered), running: running.overlay(state.running, layered), overlooked: overlooked.overlay(state.overlooked, layered) });

  // Kendi handikap puanımızın girdisi: aynı koşu, aynı isimler.
  const powerCard = (race, horses, names, day) => ({ race, horses, names, day, venue: fold(race.city || race.venue), surface: surfaceCode(race), stalls: horses.map((horse) => numberOf(horse.startStall ?? horse.programStartNumber)) });

  const parKey = (race) => `${surfaceCode(race)}|${Number(race?.distance) || 0}`;
  const decay = (days) => 0.5 ** (days / HALF_LIFE);
  const rateAt = (entry, day) => (entry ? entry.slice(1).map((value) => value * decay(day - entry[0])) : [0, 0, 0, 0]);

  // Bir günün biten koşuları, gün bittikten sonra. entries: [{ race, horses: [{ ...at, number, time, finish }], winners }]
  function observeDay(state, date, entries, onTimes = null) {
    const day = dayNumber(date);
    // Pistin o günkü hızı: kazananların standart süreden farkı.
    const track = new Map();
    for (const { race, horses } of entries) {
      const par = state.par.get(parKey(race));
      for (const horse of horses) {
        const time = secondsOf(horse.time);
        if (horse.finish !== 1 || !Number.isFinite(time) || !(par > 0)) continue;
        const key = `${fold(race.city)}|${surfaceCode(race)}`;
        if (!track.has(key)) track.set(key, []);
        track.get(key).push((100 * (par - time)) / par);
      }
    }
    const cards = [];
    for (const { race, horses, winners } of entries) {
      const size = horses.length;
      const card = { ...powerCard(race, horses, horses.map((horse) => namesOf(race, horse)), day), times: horses.map((horse) => secondsOf(horse.time)), positions: horses.map((horse) => horse.finish || null), gaps: horses.map((horse) => horse.gap ?? null), finishes: [], edges: null, shares: null };
      cards.push(card);
      const shares = win.marketShares(horses);
      const venue = fold(race.city);
      const surface = surfaceCode(race);
      const level = knowledge.classLevel(race.raceType || race.type || race.title);
      const par = state.par.get(parKey(race));
      const speeds = track.get(`${venue}|${surface}`) || [];
      const variant = speeds.length ? speeds.reduce((sum, value) => sum + value, 0) / (speeds.length + 2) : 0;
      const place = shares ? shares.map((share, index) => shares.filter((other, at) => other > share || (other === share && at < index)).length) : null;
      horses.forEach((horse, index) => {
        const names = card.names[index];
        const won = Number(winners.includes(horse.number));
        const time = secondsOf(horse.time);
        // Bitiş sapması: AGF sırasının beklediğinden ne kadar iyi (+) ya da kötü (-) bitirdi.
        const finish = horse.finish && shares ? 1 - (horse.finish - 1) / Math.max(1, size - 1) - (0.5 + 0.55 * (0.5 - place[index] / Math.max(1, size - 1))) : NaN;
        card.finishes.push(finish);
        const speed = horse.finish && Number.isFinite(time) && par > 0 ? (100 * (par - time)) / par - variant : NaN;
        if (names.horse) {
          const known = state.horses.get(names.horse) || { count: 0, surfaces: '', starts: [] };
          state.horses.set(names.horse, {
            count: known.count + 1,
            surfaces: surface && !known.surfaces.includes(surface) ? known.surfaces + surface : known.surfaces,
            starts: [...known.starts, {
              day, share: shares ? shares[index] : 0, market: shares ? Math.log(shares[index] * size) : NaN, won, finish, speed, surface, venue,
              distance: Number(race.distance) || 0, level: level ?? NaN, weight: numberOf(horse.weight), tack: Array.isArray(horse.tack) ? horse.tack : [], jockey: names.jockey
            }].slice(-KEEP)
          });
        }
        if (!shares) return;
        for (const kind of RATES) {
          if (!names[kind]) continue;
          const key = `${kind}:${names[kind]}`;
          const old = rateAt(state.rates.get(key), day);
          state.rates.set(key, [day, old[0] + 1, old[1] + (Number.isFinite(finish) ? finish : 0), old[2] + won, old[3] + shares[index]]);
        }
      });
      if (shares && winners.length) {
        card.shares = shares;
        card.edges = horses.map((horse, index) => Number(winners.includes(horse.number)) / winners.length - shares[index]);
        win.observe(state.book, horses, winners, shares);
        const zone = zoneKey(race, size);
        if (zone) {
          const top = shares.indexOf(Math.max(...shares));
          const row = state.zones[zone] || [0, 0, 0];
          state.zones[zone] = [row[0] + 1, row[1] + Number(winners.includes(horses[top].number)), row[2] + shares[top]];
        }
      }
    }
    // Zincir, koşudan ÖNCEKİ güç puanını okur; bu yüzden güç puanı ondan sonra güncellenir.
    const bred = cards.map((card) => ({ ...card, breed: power.breedOf(state.power, card.race, card.names) }));
    signals.observeDay(state.signals, day, bred);
    running.observeDay(state.running, day, cards);
    overlooked.observeDay(state.overlooked, cards);
    chain.observeDay(state.chain, day, bred.map((card) => ({ ...card, strength: power.rowsOf(state.power, card).map((row) => row[0]) })));
    power.observeDay(state.power, day, cards);
    if (onTimes) for (const { race, horses } of entries) for (const horse of horses) if (horse.finish <= 3 && horse.finish > 0 && Number.isFinite(secondsOf(horse.time))) onTimes(parKey(race), secondsOf(horse.time));
    return state;
  }
  // Yalnız eğitim: zincirin tam çözümü ve koşu stilinin ağırlıkları; `date`den önceki koşularla.
  const anchor = (state, date) => { chain.anchor(state.chain, dayNumber(date)); running.anchor(state.running); };
  const zoneKey = (race, size) => knowledge.zonesOf(race, size).find((key) => key.startsWith('track:'))?.slice(6);

  // ---------------------------------------------------------------- satırlar
  function historyRow(state, race, horse, names, share, size, day) {
    const known = state.horses.get(names.horse) || { count: 0, surfaces: '', starts: [] };
    const starts = known.starts.filter((start) => start.day < day);
    const last = starts.at(-1);
    const surface = surfaceCode(race);
    const venue = fold(race.city || race.venue);
    const distance = Number(race.distance) || 0;
    const market = Math.log(share * size);
    // Yakın koşu ağır, uzak koşu hafif; az koşuda değer 0'a çekilir.
    const finishOf = (test) => {
      let [sum, mass] = [0, 0];
      for (const start of starts) if (test(start) && Number.isFinite(start.finish)) { const weight = decay(day - start.day); sum += weight * start.finish; mass += weight; }
      return mass ? sum / (mass + 1) : 0;
    };
    let [edge, expected] = [0, 0];
    for (const start of starts) { const weight = decay(day - start.day); edge += weight * (start.won - start.share); expected += weight * start.share; }
    const speeds = starts.map((start) => start.speed).filter(Number.isFinite);
    const here = starts.filter((start) => start.surface === surface).map((start) => start.speed).filter(Number.isFinite);
    const best = (list) => (list.length ? Math.max(...list) : NaN);
    const markets = starts.slice(-3).map((start) => start.market).filter(Number.isFinite);
    const level = knowledge.classLevel(race.raceType || race.type || race.title) ?? NaN;
    const rates = Object.fromEntries(RATES.map((kind) => [kind, rateAt(names[kind] ? state.rates.get(`${kind}:${names[kind]}`) : null, day)]));
    const finishRate = (rate) => rate[1] / (rate[0] + 15);
    const changed = Boolean(last && last.jockey !== names.jockey);
    const former = changed && last.jockey ? state.rates.get(`jockey:${last.jockey}`) : null;
    return [
      Math.log1p(known.count), starts.filter((start) => day - start.day <= 60).length,
      last ? last.market : NaN, mean(markets), last ? market - last.market : NaN,
      finishOf(() => true), last ? last.finish : NaN, finishOf((start) => start.surface === surface), finishOf((start) => Math.abs(start.distance - distance) <= 200), finishOf((start) => start.venue === venue),
      edge / (expected + 1),
      speeds.length ? speeds.at(-1) : NaN, best(speeds.slice(-5)), mean(speeds.slice(-4)), best(here.slice(-4)), speeds.length >= 2 ? speeds.at(-1) - mean(speeds.slice(-4, -1)) : NaN,
      Number(known.count > 0 && !known.surfaces.includes(surface)), last ? level - last.level : NaN, last ? numberOf(horse.weight) - last.weight : NaN, last && last.distance ? (distance - last.distance) / 200 : NaN,
      Number(changed),
      ...RATES.map((kind) => finishRate(rates[kind])),
      ...RATES.map((kind) => (rates[kind][2] - rates[kind][3]) / (rates[kind][3] + 3)),
      former ? finishRate(rates.jockey) - finishRate(rateAt(former, day)) : 0
    ];
  }

  // Koşu içinde ortalamadan fark; bilinmeyen değer saha ortalaması (0) olur.
  function centered(rows) {
    const centers = rows[0].map((_, column) => mean(rows.map((row) => row[column]).filter(Number.isFinite)));
    return rows.map((row) => row.map((value, column) => (Number.isFinite(value) ? value - centers[column] : 0)));
  }

  const ratingKeys = (names) => RATINGS.map((kind) => (names[kind] ? `${kind}:${names[kind]}` : ''));

  const [STRENGTH, DOUBT] = ['chain:strengthZ', 'chain:doubt'].map((name) => chain.COLUMNS.indexOf(name));

  // Atların model satırları (COLUMNS sırasıyla), ağın ek girdileri (`extras`: bugün, `sequences`: son koşular) ve gözden kaçan at işaretleri. AGF yoksa null.
  function rowsOf(state, race, horses, date) {
    const shares = Array.isArray(horses) ? win.marketShares(horses) : null;
    if (!shares) return null;
    const day = dayNumber(date);
    const names = horses.map((horse) => namesOf(race, horse));
    const base = win.rowsFor(race, horses, state.book, shares);
    const strength = knowledge.favouriteStrength(race, state.zones);
    const history = centered(horses.map((horse, index) => historyRow(state, race, horse, names[index], shares[index], horses.length, day)));
    const ratings = centered(names.map((entry) => ratingKeys(entry).map((key) => (key && state.ratings.get(key)) || 0)));
    const card = powerCard(race, horses, names, day);
    const own = power.rowsOf(state.power, card);
    const startsOf = (name) => state.horses.get(name)?.starts || [];
    const linked = chain.rowsOf(state.chain, card, startsOf);
    const signs = signals.rowsOf(state.signals, { ...card, shares, breed: power.breedOf(state.power, race, names) }, startsOf, (key) => rateAt(state.rates.get(key), day)[0]);
    const inRunning = running.rowsOf(state.running, { ...card, shares });
    const rows = horses.map((horse, index) => {
      const last = state.horses.get(names[index].horse)?.starts.findLast((start) => start.day < day);
      const signals = knowledge.signalsOf(race, horse, last ? { weight: finite(last.weight), distance: last.distance || null, level: finite(last.level), tack: last.tack } : null);
      return [...base[index], ...knowledge.layerRow(signals, strength, Math.log(shares[index])), ...history[index], ...ratings[index], ratings[index].reduce((sum, value) => sum + value, 0), ...own[index], ...linked[index], ...signs[index], ...inRunning[index]];
    });
    const extras = sequence.extrasOf(card, linked.map((row) => row[STRENGTH]), shares);
    return { rows, shares, keys: names.map(ratingKeys), extras, sequences: sequence.sequencesOf(card, startsOf, (name) => chain.recordOf(state.chain, day, name)), overlooked: overlooked.rowsOf(state.overlooked, names, linked.map((row) => row[DOUBT])) };
  }
  const finite = (value) => (Number.isFinite(value) ? value : null);

  function leafOf(tree, row) {
    let node = tree[0];
    while (node.length === 4) {
      const next = row[node[0]] <= node[1] ? node[2] : node[3];
      if (Array.isArray(next)) return next[0];
      node = tree[next];
    }
    return node[0];
  }

  // Koşan atların kazanma olasılıkları (girdi sırasıyla) ya da null.
  function predict(race, horses, state) {
    const model = state?.model;
    const date = String(race?.date || '').slice(0, 10);
    // Eğitim dönemindeki bir kart bu veriyle puanlanmaz: sayaçlar o günün sonucunu zaten içerir.
    if (!model?.trees?.length || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !(date > state.from)) return null;
    const built = rowsOf(state, race, horses, date);
    if (!built) return null;
    const course = sequence.scoresOf(model.net, built.rows.map((row, index) => [...row, ...built.extras[index]]), built.sequences);
    const { weights } = model;
    const market = 1 - weights.pool * overlooked.contextOf(race);
    const logits = built.rows.map((row, index) => market * Math.log(built.shares[index])
      + weights.trees * model.trees.reduce((sum, tree) => sum + leafOf(tree, row), 0) * model.scale
      + weights.net * course[index]
      + weights.lastWin * built.overlooked[index].lastWin + weights.doubt * built.overlooked[index].doubt);
    const top = Math.max(...logits);
    const powered = logits.map((value) => Math.exp(value - top));
    const total = powered.reduce((sum, value) => sum + value, 0);
    const probabilities = powered.map((value) => value / total);
    return probabilities.every((value) => value > 0) ? { probabilities, market: built.shares } : null;
  }

  // ---------------------------------------------------------------- yayınlanan veri
  // Metin tablolar, satır başına bir kayıt. At satırları ancak o at sorulunca açılır.
  const lines = (text) => String(text || '').split('\n').filter(Boolean);
  const field = (text) => (text === '' || text === undefined ? NaN : Number(text));
  const TEXT_ROWS = '\n';

  function lazyTable(text, parse) {
    const raw = new Map(lines(text).map((line) => { const cut = line.indexOf('\t'); return [line.slice(0, cut), line.slice(cut + 1)]; }));
    const open = new Map();
    return { get(key) {
      if (!open.has(key)) open.set(key, raw.has(key) ? parse(raw.get(key)) : undefined);
      return open.get(key);
    } };
  }

  // Yayın dosyası → durum. `data.lists`: jokey ve hipodrom adları (koşu satırları yalnız sırasını yazar).
  function restore(data) {
    const { venues, jockeys, tacks } = data.lists;
    const origin = data.origin;
    const parseStart = (text) => {
      const [day, share, size, won, finish, speed, surface, venue, distance, level, weight, jockey, tack] = text.split(',');
      const [ratio, field_] = [Number(share) / 1e5, Number(size)];
      return {
        day: origin + Number(day), share: ratio, market: ratio > 0 ? Math.log(ratio * field_) : NaN, won: Number(won || 0), finish: field(finish) / 1e3, speed: field(speed) / 1e2, surface, venue: venues[venue],
        distance: Number(distance || 0) * 100, level: field(level), weight: field(weight), jockey: jockeys[jockey] || '', tack: tack ? tack.split('.').map((index) => tacks[index]) : []
      };
    };
    return {
      horses: lazyTable(data.horses, (text) => { const [count, surfaces, ...starts] = text.split(';'); return { count: Number(count), surfaces, starts: starts.map(parseStart) }; }),
      rates: lazyTable(data.rates, (text) => { const [day, ...values] = text.split(','); return [origin + Number(day), ...values.map((value) => Number(value) / 1e3)]; }),
      ratings: lazyTable(data.ratings, (text) => Number(text) / 1e4),
      book: lazyTable(data.book, (text) => { const [starts, wins, expected] = text.split(','); return [Number(starts), Number(wins), Number(expected) / 1e3]; }),
      zones: data.zones, par: new Map(Object.entries(data.par)), model: data.model, power: power.restore(data.power, origin, lazyTable), chain: chain.restore(data.chain, origin, lazyTable), signals: signals.restore(data.signals, origin, lazyTable), running: running.restore(data.running, origin, lazyTable), overlooked: overlooked.restore(data.gaps, lazyTable), from: data.to
    };
  }

  // Durum → yayın dosyasının tabloları. `since`: bundan önce son kez koşan at yazılmaz.
  function publish(state, { to, since }) {
    const origin = dayNumber(to);
    const limit = dayNumber(since) - origin;
    const lists = { venues: [], jockeys: [], tacks: [] };
    const seen = { venues: new Map(), jockeys: new Map(), tacks: new Map() };
    const indexOf = (kind, value) => {
      if (!seen[kind].has(value)) { seen[kind].set(value, lists[kind].length); lists[kind].push(value); }
      return seen[kind].get(value);
    };
    const whole = (value, scale) => (Number.isFinite(value) ? String(Math.round(value * scale)) : '');
    const plain = (value) => (Number.isFinite(value) ? String(value) : '');
    const sorted = (map) => [...map].sort(([a], [b]) => (a < b ? -1 : 1));
    const horses = sorted(state.horses).filter(([, entry]) => entry.starts.at(-1).day - origin >= limit).map(([name, { count, surfaces, starts }]) => [
      `${name}\t${count}`, surfaces, ...starts.map((start, index) => {
        // Kilo, sınıf ve takı yalnız son koşudan okunur.
        const latest = index === starts.length - 1;
        const size = Number.isFinite(start.market) ? Math.round(Math.exp(start.market) / start.share) : '';
        return [start.day - origin, whole(start.share, 1e5), size, start.won || '', whole(start.finish, 1e3), whole(start.speed, 1e2), start.surface, indexOf('venues', start.venue), start.distance / 100,
          latest ? plain(start.level) : '', latest ? plain(start.weight) : '', indexOf('jockeys', start.jockey), latest ? start.tack.map((code) => indexOf('tacks', code)).join('.') : ''].join(',').replace(/,+$/, '');
      })
    ].join(';'));
    const written = new Set(horses.map((line) => line.slice(0, line.indexOf('\t'))));
    const rates = sorted(state.rates).map(([key, entry]) => [key, entry[0], ...rateAt(entry, origin)]).filter(([, , starts]) => starts >= 0.05)
      .map(([key, , ...values]) => `${key}\t0,${values.map((value) => whole(value, 1e3)).join(',')}`);
    return {
      origin, lists, horses: horses.join(TEXT_ROWS), rates: rates.join(TEXT_ROWS),
      book: sorted(state.book).map(([key, [starts, wins, expected]]) => `${key}\t${starts},${wins},${whole(expected, 1e3)}`).join(TEXT_ROWS),
      // Kopya: sayım sürerken fotoğraf sonraki günleri görmemelidir.
      zones: Object.fromEntries(sorted(new Map(Object.entries(state.zones))).map(([key, row]) => [key, row.map((value) => Math.round(value * 1e3) / 1e3)])), par: Object.fromEntries(sorted(state.par)),
      power: power.publish(state.power, origin, (name) => written.has(name)), chain: chain.publish(state.chain, origin, (name) => written.has(name)), signals: signals.publish(state.signals, origin, (name) => written.has(name)),
      running: running.publish(state.running, origin, (name) => written.has(name)), gaps: overlooked.publish(state.overlooked, (name) => written.has(name))
    };
  }

  // Eğitimin verdiği dereceler { anahtar: değer } → tablo.
  const ratingTable = (ratings) => Object.entries(ratings).map(([key, value]) => [key, Math.round(value * 1e4)]).filter(([, value]) => value)
    .sort(([a], [b]) => (a < b ? -1 : 1)).map((row) => row.join('\t')).join(TEXT_ROWS);

  // ---------------------------------------------------------------- kapalı devre
  const isForeign = (row) => { const code = String(row.countryCode || row.program?.countryCode || '').toUpperCase(); return Boolean(code && code !== 'TR'); };

  // Arşiv satırı → biten koşu. Yalnız sonucu yazılı yerli bülten; programı olmayan sonuçta AGF yoktur.
  function entryOf(row) {
    const finishes = new Map((row.results?.runners || []).map((horse) => [Number(horse.horseNumber ?? horse.no), horse]));
    const horses = (row.program?.runners || []).filter((horse) => horse.scratched !== true).map((horse) => {
      const number = Number(horse.horseNumber ?? horse.no);
      const result = finishes.get(number);
      return { ...horse, number, time: horse.time || result?.time, finish: Number(result?.finishPosition) || null, gap: overlooked.lengthsOf(result) };
    });
    return { race: { ...row.program, no: Number(row.race_no), city: row.city, last800: row.results?.last800 || null }, horses, winners: horses.filter((horse) => horse.finish === 1).map((horse) => horse.number) };
  }

  // data: yayınlanan dosya; rows: kişisel ve resmî arşiv. Dönen `at(gün)`: o günden ÖNCEKİ bütün sonuçları bilen durum.
  function open(data, rows) {
    if (!data?.model) return null;
    const base = restore(data);
    const days = new Map();
    const seen = new Set();
    for (const row of Array.isArray(rows) ? rows : []) {
      const date = String(row?.race_date || '').slice(0, 10);
      const key = `${date}|${fold(row?.city)}|${Number(row?.race_no)}`;
      if (!(date > data.to) || row.resultOnly || isForeign(row) || !fold(row.city) || seen.has(key)) continue;
      const entry = entryOf(row);
      if (!entry.winners.length) continue;
      seen.add(key);
      if (!days.has(date)) days.set(date, []);
      days.get(date).push(entry);
    }
    const order = [...days.keys()].sort();
    const cache = new Map();
    function at(day = '') {
      const known = order.filter((date) => !day || date < day);
      if (!cache.has(known.length)) {
        const state = overlay(base);
        for (const date of known) observeDay(state, date, days.get(date));
        cache.set(known.length, Object.assign(state, { to: known.at(-1) || data.to, added: known.reduce((sum, date) => sum + days.get(date).length, 0) }));
      }
      return cache.get(known.length);
    }
    return { at };
  }

  return { VERSION, KEEP, PAR_RACES, PAR_WINDOW, RATES, RATINGS, HISTORY, COLUMNS, emptyState, observeDay, anchor, rowsOf, predict, publish, ratingTable, restore, entryOf, open, median, namesOf };
});
