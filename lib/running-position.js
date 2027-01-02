// KOŞU İÇİ KONUM (v378) — yalnız yerli kart. Kaynak: resmî sonuç PDF'indeki "Son 800" (lib/tjk-pdf.js).
//
//   [kazanan, öndeki] = kazananın kendi son 800'ü ve öndeki atın 800 girişinden kazananın bitişine geçen süre (sn).
//   Farkları, kazananın 800 kala kaç saniye geride olduğudur; tek değer yazıyorsa kazanan öndeydi.
//
// KONUM PUANI: "800 kala öndeki at hangisiydi" yarışı. Kazanan öndeyse puanı artar, rakiplerininki azalır; geriden
//   geldiyse tersi. At + jokey + baba + antrenör + kulvar. "Önde" eşiği değişen beş puan ve yalnız galibiyete bakan
//   altıncısı vardır. Her biri belirsizliğini taşır: az bilinen atın puanı hızlı, çok bilineninki yavaş değişir.
// STİL: at kazansa önden mi kazanır? Son galibiyetleri, kaybettiği koşuların nasıl kazanıldığı, jokeyi, antrenörü,
//   babası, pistin yakın eğilimi ve kulvarı. Ağırlıkları yalnız eğitimde, üç ayda bir `anchor` çözer.
// HİPODROM: atın bu hipodromda AGF'nin beklediğinden ne kadar çok kazandığı.
//
// KAPALI DEVRE: `observeDay` gün bittikten sonra çağrılır, `rowsOf` yalnız önceki günleri görür ve kartın kendi Son 800'ünü
// okumaz. Son 800'ü yazmayan koşu hiçbir konum üretmez. Ayarlar 2022-07 – 2024-06 döneminde sabitlendi
// (docs/SON-800-OLCUMU.md), sonuca bakılarak değiştirilmez.
// Saf modül: DOM / ağ / depolama / saat / rastgelelik yok; girdi değiştirilmez. Kullanan: lib/long-history.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceRunningPosition = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'running-position-1.0.0';
  // gap: bu kadar saniye gerideki kazanan da "önde" sayılır (null: kesintisiz ölçü, 'win': yalnız galibiyet);
  // first: hiç görülmemiş atın belirsizliği; boost: kazananın zaten önde olma eğilimi.
  const RATINGS = Object.freeze([
    { gap: null, first: 2.5, boost: 1.6 }, { gap: 0, first: 4, boost: 1.2 }, { gap: 0.4, first: 2.5, boost: 2 },
    { gap: 0.6, first: 2.5, boost: 2.4 }, { gap: 0.9, first: 2.5, boost: 2.8 }, { gap: 'win', first: 1, boost: 0 }
  ]);
  // Jokey, baba ve antrenörün ilk belirsizliği ve koşunun toplam belirsizliğindeki payı.
  const PEOPLE = Object.freeze([['jockey', 0.15, 0.5], ['sire', 0.3, 0.3], ['trainer', 0.1, 0.5]]);
  const [DRIFT, REST, HORSE_FLOOR, NAME_FLOOR, STALL_RATE] = [0.0004, 400, 0.05, 0.01, 0.02];
  const SOFT = 0.5;              // saniye: kesintisiz ölçüde 0 önde, büyüdükçe geriden
  const USUAL = 0.45;            // kazananların ortalama konumu
  const [WINS, LOSSES] = [6, 10];
  // Unutan ortalamalar: [yarı ömür (gün), küçültme]
  const MEANS = Object.freeze({ track: [400, 10], lately: [20, 6], jockey: [500, 15], trainer: [500, 20], sire: [700, 25], pace: [700, 6], paceWide: [900, 3], venue: [700, 2] });
  const [RIDGE, MIN_WINNERS] = [5, 800];

  const COLUMNS = Object.freeze(['run:near', 'run:front', 'run:near4', 'run:near6', 'run:near9', 'run:win', 'run:gap', 'run:rank', 'run:doubt', 'run:share', 'run:crowd',
    'run:style', 'run:sireStyle', 'run:styleTrack', 'run:lastWin', 'run:winStyle', 'run:lastPace', 'run:track', 'run:venue']);

  const sum = (list) => list.reduce((total, value) => total + value, 0);
  const centered = (values) => { const middle = sum(values) / values.length; return values.map((value) => value - middle); };
  const fade = (days, half) => 0.5 ** (days / half);
  const band = (distance) => (distance < 1400 ? 0 : distance < 1900 ? 1 : 2);
  const lengthOf = (distance) => (distance < 1400 ? 0 : distance < 1700 ? 1 : distance < 2000 ? 2 : 3);

  // horses : at → { day, ratings: [değer, belirsizlik] × 6 | null, wins: [[konum, son 800 hızı]], losses: [[konum, bitiş sapması]], venues: { yer: [gün, beklenen, kazanan − beklenen] } }
  // people : tür:isim → [değer, belirsizlik] × 6        means : ortalama|anahtar → [gün, ağırlık, toplam]
  // stalls : mesafe bandı × puan                        style : { weights, count, gram, pull } (son üçü yalnız eğitimde)
  const emptyState = () => ({ horses: new Map(), people: new Map(), means: new Map(), stalls: new Float64Array(3 * RATINGS.length), style: { weights: null, count: 0, gram: new Float64Array(STYLE * STYLE), pull: new Float64Array(STYLE) } });
  const overlay = (state, layered) => ({ horses: layered(state.horses), people: layered(state.people), means: layered(state.means), stalls: state.stalls.slice(), style: { weights: state.style.weights, count: 0, gram: null, pull: null } });

  const meanOf = (state, kind, key, day, prior) => {
    const entry = state.means.get(`${kind}|${key}`);
    const [half, shrink] = MEANS[kind];
    const old = entry ? fade(day - entry[0], half) : 0;
    return ((entry ? entry[2] * old : 0) + shrink * prior) / ((entry ? entry[1] * old : 0) + shrink);
  };
  const addMean = (state, kind, key, day, value) => {
    const entry = state.means.get(`${kind}|${key}`);
    const old = entry ? fade(day - entry[0], MEANS[kind][0]) : 0;
    state.means.set(`${kind}|${key}`, [day, (entry ? entry[1] * old : 0) + 1, (entry ? entry[2] * old : 0) + value]);
  };

  // Kulvar sırası −0,5 (en iç) – 0,5 (en dış); yazılmamış kulvar sahanın ortası sayılır.
  function placesOf(stalls) {
    const known = stalls.filter(Number.isFinite);
    const middle = known.length ? sum(known) / known.length : 0;
    const shown = stalls.map((stall) => (Number.isFinite(stall) ? stall : middle));
    const places = new Array(stalls.length);
    shown.map((_, index) => index).sort((a, b) => shown[a] - shown[b] || a - b).forEach((horse, rank) => { places[horse] = rank / Math.max(1, stalls.length - 1) - 0.5; });
    return places;
  }

  // Son 800 → { behind: kazanan 800 kala kaç sn geride, position: 1 önde … 0 çok geride, own: kazananın kendi son 800'ü } ya da null.
  function readLast(card) {
    const values = (Array.isArray(card.race?.last800) ? card.race.last800 : []).filter((value) => value > 0);
    const winners = card.positions.flatMap((place, index) => (place === 1 ? [index] : []));
    const distance = Number(card.race?.distance) || 0;
    if (!values.length || !winners.length || distance < 1000) return null;
    const [own, leader] = [Math.min(...values), Math.max(...values)];
    const behind = leader - own;
    const time = card.times[winners[0]];
    // Ölçülemeyecek kadar uç değer yazım hatasıdır.
    if (!(own > 38 && own < 75) || behind > 3.9 || !(time - leader >= 5)) return null;
    return { behind, own, winners, position: Math.exp(-behind / SOFT) };
  }

  // ---------------------------------------------------------------- konum puanı
  const ratingOf = (ratings, kind, first) => (ratings ? [ratings[kind * 2], ratings[kind * 2 + 1]] : [0, first]);
  const personKey = (kind, name) => `${kind}:${name}`;

  // Koşudan önceki toplam puan ve atın kendi belirsizliği.
  function standing(state, card, places, kind) {
    const { first } = RATINGS[kind];
    const length = band(Number(card.race?.distance) || 0);
    const doubts = [];
    const totals = card.names.map((names, index) => {
      const horse = names.horse ? state.horses.get(names.horse) : undefined;
      const [value, doubt] = ratingOf(horse?.ratings, kind, first);
      doubts.push(horse?.ratings ? doubt + DRIFT * Math.min(REST, card.day - horse.day) : doubt);
      return value + sum(PEOPLE.map(([role, start]) => (names[role] ? ratingOf(state.people.get(personKey(role, names[role])), kind, start)[0] : 0))) + state.stalls[length * RATINGS.length + kind] * places[index];
    });
    return { totals, doubts };
  }

  // Koşunun puanlara etkisi: at başına yön, ortak adım ve belirsizlik kaybı.
  function lesson({ totals, doubts }, winner, last, { gap, boost }) {
    const top = Math.max(...totals);
    const powers = totals.map((value) => Math.exp(value - top));
    const all = sum(powers);
    const spread = doubts.map((doubt) => doubt + sum(PEOPLE.map(([, start, share]) => start * share)));
    let [pulls, error, certainty] = [null, 1, 1];
    if (gap === 'win') pulls = powers.map((power, index) => Number(index === winner) - power / all);
    else {
      const others = Math.max(all - powers[winner], 1e-12);
      const expected = 1 / (1 + Math.exp(-(Math.log(powers[winner] + 1e-12) - Math.log(others + 1e-12) + boost)));
      pulls = powers.map((power, index) => (index === winner ? 1 : -power / others));
      error = (gap === null ? last.position : Number(last.behind <= gap + 1e-9)) - expected;
      certainty = expected * (1 - expected);
    }
    const scale = 1 + certainty * sum(pulls.map((pull, index) => pull * pull * spread[index]));
    return { pulls, error, step: error / scale, loss: certainty / scale };
  }

  // ---------------------------------------------------------------- stil
  const STYLE = 21;
  function habits(state, card) {
    const { race, names, day } = card;
    const distance = Number(race?.distance) || 0;
    const track = meanOf(state, 'track', `${card.venue}|${card.surface}|${lengthOf(distance)}`, day, USUAL);
    const lately = meanOf(state, 'lately', `${card.venue}|${card.surface}`, day, track);
    const people = (role, name) => meanOf(state, role, name, day, USUAL) - USUAL;
    return names.map((name) => {
      const known = name.horse ? state.horses.get(name.horse) : undefined;
      const [wins, losses] = [known?.wins || [], known?.losses || []];
      const hidden = (2 * sum(wins.map(([position]) => position - USUAL)) + 4 * sum(losses.map(([position, finish]) => position * finish))) / (2 * wins.length + 0.25 * losses.length + 2);
      return {
        count: wins.length, winStyle: wins.length ? sum(wins.map(([position]) => position)) / wins.length - USUAL : 0, lastWin: wins.length ? wins.at(-1)[0] - USUAL : 0, lastPace: wins.length ? wins.at(-1)[1] : 0,
        hidden, jockey: people('jockey', name.jockey), trainer: people('trainer', name.trainer), sire: people('sire', name.sire), track: track - USUAL, lately: lately - track
      };
    });
  }
  function styleRow(habit, { race, surface, shares, names }, place, index) {
    const [size, far] = [(names.length - 10) / 4, ((Number(race?.distance) || 0) - 1500) / 400];
    const [won, market] = [Number(habit.count > 0), Math.log(shares[index]) + 2];
    return [1, won, habit.winStyle, habit.winStyle * (Math.min(habit.count, 4) / 4), habit.lastWin, habit.hidden, (1 - won) * habit.hidden, habit.jockey, habit.trainer, habit.sire, habit.track, habit.lately,
      place, far < 0 ? place : 0, size, far, far * far, market, market * size, Number(surface === 'S'), Number(surface === 'C')];
  }

  // Yalnız eğitim: `day`den önceki bütün kazananlarla stil ağırlıkları (cezalı en küçük kareler).
  function anchor(state) {
    const { style } = state;
    if (style.count < MIN_WINNERS) return;
    const rows = Array.from({ length: STYLE }, (_, row) => [...style.gram.slice(row * STYLE, (row + 1) * STYLE), style.pull[row]]);
    rows.forEach((row, index) => { row[index] += RIDGE; });
    for (let pivot = 0; pivot < STYLE; pivot += 1) for (let row = 0; row < STYLE; row += 1) {
      if (row === pivot) continue;
      const share = rows[row][pivot] / rows[pivot][pivot];
      for (let column = pivot; column <= STYLE; column += 1) rows[row][column] -= share * rows[pivot][column];
    }
    style.weights = rows.map((row, index) => row[STYLE] / row[index]);
  }

  // ---------------------------------------------------------------- satırlar
  // COLUMNS sırasıyla, at başına bir satır. card: { race, horses, names, venue, surface, stalls, day, shares }
  function rowsOf(state, card) {
    const places = placesOf(card.stalls);
    const standings = RATINGS.map((_, kind) => standing(state, card, places, kind));
    const [near, front] = standings.map(({ totals }) => totals);
    const order = near.map((_, index) => index).sort((a, b) => near[b] - near[a] || a - b);
    const top = Math.max(...front);
    const powers = front.map((value) => Math.exp(value - top));
    const shares = powers.map((power) => power / sum(powers));
    const crowd = sum(shares.map((share) => share * share));
    const habit = habits(state, card);
    const style = centered(habit.map((item, index) => (state.style.weights ? sum(styleRow(item, card, places[index], index).map((value, column) => value * state.style.weights[column])) : 0)));
    const venue = centered(card.names.map(({ horse }) => {
      const entry = horse ? state.horses.get(horse)?.venues[card.venue] : undefined;
      const old = entry ? fade(card.day - entry[0], MEANS.venue[0]) : 0;
      return entry ? (entry[2] * old) / (entry[1] * old + MEANS.venue[1]) : 0;
    }));
    const middles = standings.map(({ totals }) => centered(totals));
    return card.names.map((_, index) => [
      ...middles.map((values) => values[index]), near[index] - near[index === order[0] && order.length > 1 ? order[1] : order[0]], order.indexOf(index), Math.sqrt(standings[0].doubts[index]), shares[index], crowd,
      style[index], habit[index].sire, style[index] * habit[index].track, habit[index].lastWin, habit[index].winStyle, habit[index].lastPace, habit[index].track, venue[index]
    ]);
  }

  // Bir günün biten koşuları. cards: rowsOf girdisi + { times: [sn|NaN], positions: [bitiş|null], finishes: [bitiş sapması|NaN], edges: [kazanan − AGF payı] | null }.
  // Kayıtlar hangi sırayla gelirse gelsin sonuç aynıdır: önce hepsi okunur, sonra yazılır.
  function observeDay(state, day, entries) {
    const cards = [...entries].sort((a, b) => (a.venue < b.venue ? -1 : a.venue > b.venue ? 1 : (Number(a.race?.no) || 0) - (Number(b.race?.no) || 0))).map((card) => {
      const last = readLast(card);
      const places = placesOf(card.stalls);
      const rated = last && card.shares && last.winners.length === 1;
      const distance = Number(card.race?.distance) || 0;
      const breed = /arap/i.test(String(card.race?.ageGroup || '')) ? 'A' : 'I';
      const spot = { pace: `${card.venue}|${card.surface}|${distance}|${breed}`, paceWide: `${card.surface}|${lengthOf(distance)}|${breed}`, track: `${card.venue}|${card.surface}|${lengthOf(distance)}`, lately: `${card.venue}|${card.surface}` };
      const level = last ? 100 * Math.log(last.own / 800) : NaN;
      return {
        card, last, places, spot, level, habit: last && card.shares && state.style.gram ? habits(state, card) : null,
        pace: last ? meanOf(state, 'pace', spot.pace, day, meanOf(state, 'paceWide', spot.paceWide, day, level)) - level : NaN,
        lessons: rated ? RATINGS.map((rating, kind) => { const before = standing(state, card, places, kind); return { ...lesson(before, last.winners[0], last, rating), doubts: before.doubts }; }) : null
      };
    });
    const horseOf = (name) => state.horses.get(name) || { day: 0, ratings: null, wins: [], losses: [], venues: {} };
    for (const { card, last, places, spot, level, habit, pace, lessons } of cards) {
      const length = band(Number(card.race?.distance) || 0);
      if (lessons) {
        lessons.forEach(({ pulls, error }, kind) => { state.stalls[length * RATINGS.length + kind] += STALL_RATE * error * sum(pulls.map((pull, index) => pull * places[index])); });
        card.names.forEach((names, index) => {
          const learn = (old, kind, first, doubt, floor) => {
            const { pulls, step, loss } = lessons[kind];
            return [ratingOf(old, kind, first)[0] + doubt * pulls[index] * step, Math.max(floor, doubt - doubt * doubt * pulls[index] ** 2 * loss)];
          };
          if (names.horse) {
            const known = horseOf(names.horse);
            state.horses.set(names.horse, { ...known, day, ratings: RATINGS.flatMap(({ first }, kind) => learn(known.ratings, kind, first, lessons[kind].doubts[index], HORSE_FLOOR)) });
          }
          for (const [role, start] of PEOPLE) {
            if (!names[role]) continue;
            const key = personKey(role, names[role]);
            const old = state.people.get(key);
            state.people.set(key, RATINGS.flatMap((_, kind) => learn(old, kind, start, ratingOf(old, kind, start)[1], NAME_FLOOR)));
          }
        });
      }
      if (last) {
        if (habit) for (const winner of last.winners) {
          const row = styleRow(habit[winner], card, places[winner], winner);
          state.style.count += 1;
          row.forEach((value, at) => { state.style.pull[at] += value * last.position; row.forEach((other, to) => { state.style.gram[at * STYLE + to] += value * other; }); });
        }
        addMean(state, 'pace', spot.pace, day, level);
        addMean(state, 'paceWide', spot.paceWide, day, level);
        addMean(state, 'track', spot.track, day, last.position);
        addMean(state, 'lately', spot.lately, day, last.position);
        card.names.forEach((names, index) => {
          const won = last.winners.includes(index);
          if (won) for (const role of ['jockey', 'trainer', 'sire']) if (names[role]) addMean(state, role, names[role], day, last.position);
          if (!names.horse) return;
          const known = horseOf(names.horse);
          if (won) state.horses.set(names.horse, { ...known, wins: [...known.wins, [last.position, pace]].slice(-WINS) });
          // AGF'si olmayan koşuda beklenen sıra bilinmez; kayıt yazılmaz.
          else if (card.shares) state.horses.set(names.horse, { ...known, losses: [...known.losses, [last.position - USUAL, Number.isFinite(card.finishes[index]) ? card.finishes[index] : -0.3]].slice(-LOSSES) });
        });
      }
      // Ağırlık koşu sayısı değil, AGF'nin beklediği galibiyettir.
      if (card.edges) card.names.forEach(({ horse }, index) => {
        if (!horse) return;
        const known = horseOf(horse);
        const entry = known.venues[card.venue];
        const old = entry ? fade(day - entry[0], MEANS.venue[0]) : 0;
        state.horses.set(horse, { ...known, venues: { ...known.venues, [card.venue]: [day, (entry ? entry[1] * old : 0) + card.shares[index], (entry ? entry[2] * old : 0) + card.edges[index]] } });
      });
    }
  }

  // ---------------------------------------------------------------- yayın
  // At satırı: gün ; puanlar ; galibiyetler ; kayıplar ; hipodromlar. Sayılar binde bir.
  const whole = (value) => String(Math.round(value * 1e3));
  const byName = (map) => [...map].sort(([a], [b]) => (a < b ? -1 : 1));
  const pairs = (list) => list.map((pair) => pair.map(whole).join(',')).join(' ');

  function publish(state, origin, keep) {
    const venues = [...new Set([...state.horses.values()].flatMap((horse) => Object.keys(horse.venues)))].sort();
    return {
      venues,
      horses: byName(state.horses).filter(([name]) => keep(name)).map(([name, horse]) => `${name}\t${[
        horse.ratings ? horse.day - origin : '', (horse.ratings || []).map(whole).join(','), pairs(horse.wins), pairs(horse.losses),
        Object.entries(horse.venues).map(([venue, [day, mass, total]]) => { const old = fade(origin - day, MEANS.venue[0]); return [venues.indexOf(venue), whole(mass * old), whole(total * old)].join(','); }).join(' ')
      ].join(';')}`).join('\n'),
      people: byName(state.people).map(([name, ratings]) => `${name}\t${ratings.map(whole).join(',')}`).join('\n'),
      means: byName(state.means).map(([key, [day, mass, total]]) => { const old = fade(origin - day, MEANS[key.slice(0, key.indexOf('|'))][0]); return [key, mass * old, total * old]; }).filter(([, mass]) => mass >= 0.01)
        .map(([key, mass, total]) => `${key}\t${whole(mass)},${whole(total)}`).join('\n'),
      stalls: [...state.stalls].map((value) => Math.round(value * 1e6) / 1e6),
      style: state.style.weights && state.style.weights.map((value) => Math.round(value * 1e6) / 1e6)
    };
  }

  function restore(data, origin, lazy) {
    const numbers = (text) => (text ? text.split(',').map((value) => Number(value) / 1e3) : []);
    const lists = (text) => (text ? text.split(' ').map(numbers) : []);
    return {
      horses: lazy(data.horses, (text) => {
        const [day, ratings, wins, losses, venues] = text.split(';');
        return {
          day: origin + Number(day), ratings: ratings ? numbers(ratings) : null, wins: lists(wins), losses: lists(losses),
          venues: Object.fromEntries((venues ? venues.split(' ') : []).map((item) => { const [venue, mass, total] = item.split(','); return [data.venues[venue], [origin, mass / 1e3, total / 1e3]]; }))
        };
      }),
      people: lazy(data.people, numbers),
      means: lazy(data.means, (text) => [origin, ...numbers(text)]),
      stalls: Float64Array.from(data.stalls), style: { weights: data.style, count: 0, gram: null, pull: null }
    };
  }

  return { VERSION, COLUMNS, RATINGS, emptyState, overlay, rowsOf, observeDay, anchor, publish, restore };
});
