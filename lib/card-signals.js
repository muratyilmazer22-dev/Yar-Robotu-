// KART İŞARETLERİ (v376) — yalnız yerli kart. Bültende yazan ama modelin kullanmadığı bilgiler:
//   CİNSİYET     : karma koşuda dişi atlara fazla oynanıyor; ay, pist, mesafe, yaş ve ara kırılımıyla.
//   AHIR         : aynı sahibin / antrenörün koşudaki ikinci atı (eküride para birinci ata yazılır).
//   ARA          : atın aradan (75+ gün) sonraki kaçıncı koşusu; antrenörün ve babanın arayla sicili.
//   YER          : hipodromda ve sahada favori sıralarının gerçekten ne kadar tuttuğu.
//   ATIN KENDİSİ : bu hipodrom, mevsim ve jokeyle geçmişi; son galibiyeti, son koşudaki geç para, en yüksek payı.
//
// Sayaçların hepsi "AGF'nin beklediğinden fark"tır: bitiş (1 − sıra oranı − AGF sırasının beklediği) ve kazanma (kazandı − pay).
// KAPALI DEVRE: `observeDay` gün bittikten sonra çağrılır, `rowsOf` yalnız önceki günleri görür. Bilinmeyen değer saha
// ortalamasıdır; cinsiyeti yazmayan kartta cinsiyet sayaçları güncellenmez. Küçültme ve yarı ömür ölçümden önce sabitlendi
// (docs/AT-ISABETI-DENEYI.md), sonuca bakılarak değiştirilmez.
// Saf modül: DOM / ağ / depolama / saat / rastgelelik yok; girdi değiştirilmez. Kullanan: lib/long-history.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceCardSignals = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'card-signals-1.0.0';
  const LAYOFF = 75;
  // tür: [yarı ömür (gün), bitiş küçültmesi, kazanma küçültmesi]
  const CARD = [1000, 200, 500];
  const NAME = [540, 12, 40];
  const OWN = [540, 4, 10];
  const TABLES = Object.freeze({
    sexMonth: CARD, ageMonth: CARD, sexRest: CARD, sexBreed: CARD, sexRace: CARD, sexShare: CARD, sexMarket: CARD, sexTrack: CARD,
    run: CARD, ageRest: CARD, venueRank: CARD, rankType: CARD, sireRest: NAME, trainerRest: NAME, trainerRun: NAME
  });
  // Sütun → [sayaç, 1: bitiş | 2: kazanma]
  const COUNTED = Object.freeze([
    ['sexMonth', 1], ['sexMonth', 2], ['sexRest', 1], ['sexRest', 2], ['sexBreed', 1], ['sexBreed', 2], ['sexRace', 1], ['sexRace', 2], ['sexShare', 1], ['sexShare', 2], ['sexMarket', 2], ['sexTrack', 2],
    ['ageMonth', 1], ['ageMonth', 2], ['run', 1], ['sireRest', 1], ['ageRest', 1], ['trainerRun', 1], ['trainerRun', 2], ['trainerRest', 1], ['venueRank', 1], ['venueRank', 2], ['rankType', 2]
  ]);
  const PLAIN = Object.freeze(['female', 'ownerSecond', 'ownerFirst', 'trainerSecond', 'secondRun', 'venue:finish', 'venue:win', 'season:finish', 'season:win', 'rider:win',
    'lateMoney', 'lastSecond', 'lastWin', 'peakMarket', 'firstHood', 'tongueOff', 'trainerHome']);
  const COLUMNS = Object.freeze([...PLAIN.map((name) => `card:${name}`), ...COUNTED.map(([table, kind]) => `card:${table}:${kind === 1 ? 'finish' : 'win'}`), 'month']);

  const numberOf = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? NaN : Number(value));
  const bin = (value, edges) => edges.filter((edge) => value >= edge).length;
  const fade = (days, half) => 0.5 ** (days / half);
  const centered = (values) => {
    const known = values.filter(Number.isFinite);
    const middle = known.length ? known.reduce((total, value) => total + value, 0) / known.length : 0;
    return values.map((value) => (Number.isFinite(value) ? value - middle : 0));
  };
  const monthOf = (day) => new Date(day * 86400000).getUTCMonth() + 1;
  const seasonOf = (day) => Math.floor((monthOf(day) - 1) / 3);

  // "3y k d": yaş, don, cinsiyet. d: dişi, k: kısrak; e, a, g, i: erkek, aygır, iğdiş.
  function sexOf(horse) {
    const code = /^\s*\d+\s*y\s+\S+\s+([dkeagi])\b/iu.exec(String(horse?.age ?? ''))?.[1]?.toLowerCase();
    return code ? (code === 'd' || code === 'k' ? 'F' : 'M') : horse?.sex === 'F' || horse?.sex === 'M' ? horse.sex : '';
  }

  // tables : sayaç|anahtar → [gün, ağırlık, bitiş, kazanma]
  // horses : at → { day, place, drift, won, peak, run, sex }       sexes : yalnız cinsiyeti bilinen at → 'F' | 'M'
  const emptyState = () => ({ tables: new Map(), horses: new Map(), sexes: new Map() });
  const overlay = (state, layered) => ({ tables: layered(state.tables), horses: layered(state.horses), sexes: state.sexes });

  // Kartın koşudan önce bilinen her şeyi. card: { race, horses, names, venue, surface, day, breed, shares }
  function readCard(state, card) {
    const { race, horses, names, shares, day, breed } = card;
    const size = horses.length;
    const type = String(race?.raceType || race?.type || race?.title || '');
    const order = shares.map((_, index) => index).sort((a, b) => shares[b] - shares[a] || a - b);
    const rank = new Array(size);
    order.forEach((horse, place) => { rank[horse] = place; });
    const past = names.map(({ horse }) => (horse ? state.horses.get(horse) : undefined));
    const sexes = horses.map((horse, index) => sexOf(horse) || past[index]?.sex || (names[index].horse && state.sexes.get(names[index].horse)) || '');
    const known = sexes.filter(Boolean);
    const females = known.length ? known.filter((sex) => sex === 'F').length / known.length : 0;
    const mixed = females > 0 && females < 1;
    const month = monthOf(day);
    const [maiden, handicap] = [Number(/maiden/i.test(type)), Number(/handikap/i.test(type))];
    const blood = breed === 'A' ? 1 : 0;
    const length = bin(Number(race?.distance) || 0, [1300, 1500, 1800, 2100]);
    const field = bin(size, [7, 10, 13]);
    const runners = horses.map((horse, index) => {
      const last = past[index]?.day < day ? past[index] : undefined;
      const rest = last ? day - last.day : 999;
      const age = Number.parseInt(horse.age, 10) || 0;
      // Aradan sonraki kaçıncı koşu: 0 dönüş koşusu, 9 ilk kez görülen at.
      const run = !last ? 9 : rest >= LAYOFF ? 0 : Math.min(last.run + 1, 9);
      const pause = bin(rest, [11, 22, 46, 91, 400]);
      const sex = sexes[index] ? (mixed ? (sexes[index] === 'F' ? 2 : 1) : 0) : '';
      const { trainer, sire } = names[index];
      const keys = {
        sexMonth: sexes[index] && `${sexes[index]}${month}`, ageMonth: sexes[index] && `${Math.min(age, 5)},${month},${sexes[index]}`,
        sexRest: `${sex},${pause}`, sexBreed: `${sex},${blood},${Math.min(age, 5)},${seasonOf(day)}`, sexRace: `${sex},${handicap},${maiden},${blood}`,
        sexShare: `${sex},${bin(females, [0.01, 0.25, 0.5, 0.99])},${blood}`, sexMarket: `${sex},${bin(shares[index], [0.05, 0.1, 0.2, 0.35])}`, sexTrack: `${sex},${blood},${card.surface},${length}`,
        run: `${run},${Math.min(age, 5)}`, ageRest: `${Math.min(age, 6)},${pause},${month}`, venueRank: `${card.venue},${card.surface},${Math.min(rank[index], 5)}`, rankType: `${Math.min(rank[index], 8)},${field},${maiden},${handicap}`,
        sireRest: sire && `${sire},${pause}`, trainerRest: trainer && `${trainer},${pause}`, trainerRun: trainer && `${trainer},${Math.min(run, 3)}`
      };
      if (sex === '') for (const name of Object.keys(keys)) if (name.startsWith('sex')) keys[name] = '';
      return { last, run, keys, sex: sexes[index] };
    });
    return { runners, rank, month, complete: known.length === size };
  }

  function counted(state, table, key, kind, day) {
    const entry = key ? state.tables.get(`${table}|${key}`) : undefined;
    if (!entry) return 0;
    const [half, finish, win] = TABLES[table];
    const old = fade(day - entry[0], half);
    return (old * entry[1 + kind]) / (old * entry[1] + (kind === 1 ? finish : win));
  }

  // Atın bilinen son koşularından (lib/long-history.js `starts`) uyanların küçültülmüş ortalaması: [bitiş, kazanma].
  function ownRate(starts, day, test) {
    let [mass, finish, won] = [0, 0, 0];
    for (const start of starts) {
      if (start.day >= day || !Number.isFinite(start.market) || !test(start)) continue;
      const weight = fade(day - start.day, OWN[0]);
      mass += weight;
      finish += weight * (Number.isFinite(start.finish) ? start.finish : 0);
      won += weight * (start.won - start.share);
    }
    return [finish / (mass + OWN[1]), won / (mass + OWN[2])];
  }

  // Aynı isimden koşuda birden çok at varsa: payı en yüksek olan birinci, ötekiler ikinci attır.
  function stable(names, shares, kind) {
    const teams = new Map();
    names.forEach((name, index) => { const key = name[kind] || `?${index}`; teams.set(key, [...(teams.get(key) || []), index]); });
    const [first, second] = [names.map(() => 0), names.map(() => 0)];
    for (const team of teams.values()) {
      if (team.length < 2) continue;
      const top = Math.max(...team.map((index) => shares[index]));
      for (const index of team) (shares[index] < top - 1e-9 ? second : first)[index] = 1;
    }
    return { first, second };
  }

  // COLUMNS sırasıyla, at başına bir satır. startsOf(at): son koşuları; massOf(tür:isim): o ismin yakın koşu sayısı.
  function rowsOf(state, card, startsOf, massOf) {
    const { horses, names, shares, day } = card;
    const { runners, month } = readCard(state, card);
    const [owners, trainers] = [stable(names, shares, 'owner'), stable(names, shares, 'trainer')];
    const plain = runners.map(({ last, run, sex }, index) => {
      const name = names[index];
      const starts = (name.horse && startsOf(name.horse)) || [];
      const [venue, season, rider] = [
        ownRate(starts, day, (start) => start.venue === card.venue), ownRate(starts, day, (start) => seasonOf(start.day) === seasonOf(day)),
        name.jockey ? ownRate(starts, day, (start) => start.jockey === name.jockey) : [0, 0]
      ];
      const before = starts.findLast((start) => start.day < day)?.tack;
      const now = Array.isArray(horses[index].tack) ? horses[index].tack : [];
      const home = name.trainer ? massOf(`trainer:${name.trainer}`) : 0;
      return [
        sex ? Number(sex === 'F') : NaN, owners.second[index], owners.first[index], trainers.second[index], Number(run === 1), ...venue, ...season, rider[1],
        last && Number.isFinite(last.drift) ? last.drift : 0, Number(last?.place === 2), last && Number.isFinite(last.won) ? -Math.log1p(day - last.won) : NaN, last && Number.isFinite(last.peak) ? last.peak - Math.log(shares[index]) : NaN,
        Number(Boolean(before) && now.includes('SKG') && !before.includes('SKG')), Number(Boolean(before) && !now.includes('DB') && before.includes('DB')),
        home >= 3 ? (massOf(`trainerVenue:${name.trainer}|${card.venue}`) + 1) / (home + 4) : NaN
      ];
    });
    const table = runners.map(({ keys }) => COUNTED.map(([name, kind]) => counted(state, name, keys[name], kind, day)));
    const columns = [...PLAIN.map((_, column) => centered(plain.map((row) => row[column]))), ...COUNTED.map((_, column) => centered(table.map((row) => row[column])))];
    return horses.map((_, index) => [...columns.map((values) => values[index]), month]);
  }

  // Bir günün biten koşuları. cards: rowsOf girdisi + { finishes: [bitiş sapması|NaN], edges: [kazanan − pay] | null, positions: [bitiş|null] }.
  // AGF'si ya da sonucu olmayan koşu sayılmaz. Kayıtlar hangi sırayla gelirse gelsin sonuç aynıdır: önce hepsi okunur, sonra yazılır.
  function observeDay(state, day, cards) {
    const read = cards.filter((card) => card.edges && card.shares).map((card) => ({ card, ...readCard(state, card) }));
    for (const { card, runners, complete } of read) {
      runners.forEach(({ last, run, keys, sex }, index) => {
        const finish = Number.isFinite(card.finishes[index]) ? card.finishes[index] : 0;
        const edge = card.edges[index];
        for (const [table, key] of Object.entries(keys)) {
          if (!key || (!complete && (table.startsWith('sex') || table === 'ageMonth'))) continue;
          const id = `${table}|${key}`;
          const old = state.tables.get(id);
          const keep = old ? fade(day - old[0], TABLES[table][0]) : 0;
          state.tables.set(id, [day, (old ? old[1] * keep : 0) + 1, (old ? old[2] * keep : 0) + finish, (old ? old[3] * keep : 0) + edge]);
        }
        const name = card.names[index].horse;
        if (!name) return;
        const odds = numberOf(card.horses[index].odds);
        const market = Math.log(card.shares[index]);
        state.horses.set(name, {
          day, place: card.positions[index] || 0, drift: odds >= 1 ? -Math.log(odds) - market : NaN, won: card.positions[index] === 1 ? day : last ? last.won : NaN,
          peak: last && Number.isFinite(last.peak) ? Math.max(last.peak, market) : market, run: run === 9 && !last ? 0 : run, sex
        });
      });
    }
  }

  // ---------------------------------------------------------------- yayın
  const whole = (value, scale) => (Number.isFinite(value) ? String(Math.round(value * scale)) : '');
  const byName = (map) => [...map].sort(([a], [b]) => (a < b ? -1 : 1));
  const field = (text) => (text === '' || text === undefined ? NaN : Number(text));

  function publish(state, origin, keep) {
    return {
      tables: byName(state.tables).map(([key, [day, ...values]]) => [key, values.map((value) => value * fade(origin - day, TABLES[key.slice(0, key.indexOf('|'))][0]))]).filter(([, [mass]]) => mass >= 0.05)
        .map(([key, values]) => `${key}\t${values.map((value) => whole(value, 1e3)).join(',')}`).join('\n'),
      horses: byName(state.horses).filter(([name]) => keep(name)).map(([name, { day, place, drift, won, peak, run, sex }]) => `${name}\t${[day - origin, place, whole(drift, 1e3), whole(won - origin, 1), whole(peak, 1e3), run, sex].join(',')}`).join('\n'),
      // Kendisi yayınlanmayan atların cinsiyeti (kör testte bülten yerine geçer).
      sexes: byName(state.sexes).map(([name, sex]) => `${name}\t${sex}`).join('\n')
    };
  }

  function restore(data, origin, lazy) {
    return {
      tables: lazy(data.tables, (text) => [origin, ...text.split(',').map((value) => Number(value) / 1e3)]),
      horses: lazy(data.horses, (text) => {
        const [day, place, drift, won, peak, run, sex] = text.split(',');
        return { day: origin + Number(day), place: Number(place), drift: field(drift) / 1e3, won: origin + field(won), peak: field(peak) / 1e3, run: Number(run), sex: sex || '' };
      }),
      sexes: lazy(data.sexes || '', (text) => text)
    };
  }

  return { VERSION, COLUMNS, LAYOFF, TABLES, sexOf, emptyState, overlay, rowsOf, observeDay, publish, restore };
});
