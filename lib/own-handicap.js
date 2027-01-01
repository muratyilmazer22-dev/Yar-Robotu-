// KENDİ HANDİKAP PUANIMIZ (v368) — yalnız yerli kart. Her atın gücü, geçmişteki bütün derecelerinden hesaplanır.
//
//   derece(at, koşu) = güç + pist sapması + mesafe sapması + jokey gücü − kilo etkisi + koşunun düzeyi + gürültü
//
// Birim: süre farkının yüzdesi (1 puan = %1). Ölçen: Kalman süzgeci. Her koşudan sonra at, jokey ve (ilk koşularda)
// baba puanı, belirsizliği oranında düzelir. Koşunun düzeyi günün pist hızı ile hipodrom + pist + mesafe + ırk
// standardından okunur. KÖTÜ KOŞUYA DÜŞÜK GÜVEN: beklenenin `tolerance` puandan fazla altında kalan derece az sayılır;
// piyasa son kötü koşuyu fazla cezalandırır, kazancın çoğu buradan gelir (docs/KENDI-HANDIKAP-PUANI-DENEYI.md).
//
// İki ayar takımı iki puan üretir; ikisi de 2022-07 – 2024-06 döneminde sabitlendi, sonuca bakılarak değiştirilmez.
// KULVAR: hipodrom + pist + 200 m + sahadaki beşte birlik dilim için (bitiş − AGF'nin beklediği) ve (kazanan − AGF payı).
//
// KAPALI DEVRE: `observeDay` gün bittikten sonra çağrılır, `rowsOf` yalnız önceki günleri görür. Irk bültende yazmaz:
// arşivden bilinen atlardan okunur, hiçbiri bilinmiyorsa boş kalır. Yabancı dereceler arşivde yoktur, puan kurulmaz.
// Saf modül: DOM / ağ / depolama / saat / rastgelelik yok; girdi değiştirilmez. Kullanan: lib/long-history.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./race-knowledge'));
  else root.RaceOwnHandicap = factory(root.RaceKnowledge);
})(typeof globalThis === 'undefined' ? this : globalThis, function (knowledge) {
  const VERSION = 'own-handicap-1.0.0';
  // noise: bir derecenin hatası, drift: gücün günlük değişimi, length: mesafe sapması, kilo: kg başına puan (`byLength`: kısa
  // koşuda daha ağır), clip: kazanandan en çok bu kadar geride sayılır, sire: baba puanının payı.
  const SETTINGS = Object.freeze([
    Object.freeze({ noise: 0.6, drift: 0.0005, length: 0.05, kilo: 0.2, byLength: false, clip: 4, tolerance: 1, sire: 0 }),
    Object.freeze({ noise: 0.8, drift: 0.0015, length: 0.15, kilo: 0.25, byLength: true, clip: 3, tolerance: 0.5, sire: 0.4 })
  ]);
  const UNKNOWN = 8;            // hiç koşmamış atın belirsizliği
  const SURFACE = 1;
  const JOCKEY = 0.1;
  const JOCKEY_DRIFT = 0.0001;
  const DRIFT_DAYS = 400;
  const LEVEL = 0.1;            // koşular arası düzey farkı
  const TRACK_DAY = 6;          // günün pist hızının oynaklığı
  const LEVEL_TRUST = 1.1;
  const [PAR_MEMORY, CLASS_MEMORY] = [0.99, 0.995];
  const MIN_TIMES = 3;
  const SIRE_STARTS = 3;
  const PER_SETTING = Object.freeze(['strength', 'strengthZ', 'strengthGap', 'strengthDoubt', 'lastSurprise', 'jockeyStrength']);
  const COLUMNS = Object.freeze([...SETTINGS.flatMap((_, index) => PER_SETTING.map((name) => `power${index + 1}:${name}`)), 'stall:finish', 'stall:win']);
  const SLOTS = Object.freeze(['K', 'C', 'S', '0', '1', '2', '3']);

  const sum = (list) => list.reduce((total, value) => total + value, 0);
  const numberOf = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? NaN : Number(value));
  const lengthOf = (distance) => (distance < 1400 ? '0' : distance < 1700 ? '1' : distance < 2000 ? '2' : '3');
  const carried = (horse) => (numberOf(horse.weight) || 57) + (numberOf(horse.weightExtra) || 0);

  // engines[i]: horses  at → { mean, doubt, day, count, last, slots: { pist|mesafe: [sapma, belirsizlik] } }
  //             jockeys, sires, classes, pars (isim/sınıf/standart → küçük dizi)
  // breeds: at → 'A' | 'I'      stalls: dilim → [koşan, bitiş sapması, beklenen kazanan, kazanan − beklenen]
  const emptyState = () => ({ breeds: new Map(), stalls: new Map(), engines: SETTINGS.map(() => ({ horses: new Map(), jockeys: new Map(), sires: new Map(), classes: new Map(), pars: new Map() })) });
  const overlay = (state, layered) => ({ breeds: layered(state.breeds), stalls: layered(state.stalls), engines: state.engines.map((engine) => Object.fromEntries(Object.entries(engine).map(([name, table]) => [name, layered(table)]))) });

  // Programda yazıyorsa oradan, yazmıyorsa sahadaki bilinen atların çoğundan.
  function breedOf(state, race, names) {
    if (/arap/i.test(race?.ageGroup || '')) return 'A';
    if (/[iİ]ngiliz/i.test(race?.ageGroup || '')) return 'I';
    const known = names.map((entry) => (entry.horse ? state.breeds.get(entry.horse) : '')).filter(Boolean);
    const arabs = known.filter((breed) => breed === 'A').length;
    return known.length ? (arabs * 2 > known.length ? 'A' : 'I') : '';
  }

  function classKey(race, horses, breed) {
    const ages = horses.map((horse) => Number.parseInt(horse.age, 10)).filter((age) => age > 1);
    return breed ? `${breed}|${knowledge.classLevel(race?.raceType || race?.type || race?.title) ?? ''}|${ages.length ? Math.min(4, ...ages) : ''}` : '';
  }

  // Atların koşudan önceki beklenen gücü ve belirsizliği.
  function expected(engine, setting, { surface, distance, day, horses, names, group }) {
    const level = group ? engine.classes.get(group) : null;
    const base = level ? level[0] / level[1] : 0;
    const kilo = setting.byLength && distance > 0 ? setting.kilo * (1500 / distance) : setting.kilo;
    const slots = [[surface, SURFACE], [lengthOf(distance), setting.length]];
    return horses.map((horse, index) => {
      const known = names[index].horse ? engine.horses.get(names[index].horse) : undefined;
      const sire = !known && setting.sire && names[index].sire ? engine.sires.get(names[index].sire) : undefined;
      const jockey = names[index].jockey ? engine.jockeys.get(names[index].jockey) : undefined;
      const own = known ? [known.mean, known.doubt + setting.drift * Math.min(day - known.day, DRIFT_DAYS)] : [base + (sire ? sire[0] : 0), UNKNOWN];
      const offsets = slots.map(([slot, prior]) => known?.slots[slot] || [0, prior]);
      const rider = jockey ? [jockey[0], Math.min(JOCKEY, jockey[1] + JOCKEY_DRIFT * (day - jockey[2]))] : [0, JOCKEY];
      return {
        known, own, offsets, slots, rider,
        mean: own[0] + offsets[0][0] + offsets[1][0] + rider[0] - kilo * (carried(horse) - 57),
        doubt: own[1] + offsets[0][1] + offsets[1][1] + rider[1]
      };
    });
  }

  // Kulvar dilimi: sahadaki kulvar sırası beşe bölünür. Yazılmamış kulvar sahanın ortası sayılır.
  function stallKeys(race, venue, surface, stalls) {
    const distance = Number(race?.distance) || 0;
    const written = stalls.filter(Number.isFinite);
    const places = stalls.map((stall) => (Number.isFinite(stall) ? stall : sum(written) / (written.length || 1)));
    const order = places.map((_, index) => index).sort((a, b) => places[a] - places[b] || a - b);
    const keys = new Array(stalls.length);
    order.forEach((horse, rank) => {
      const part = Math.min(4, Math.floor(((rank + 0.5) / stalls.length) * 5));
      keys[horse] = [`${venue}|${surface}|${distance < 1500 ? 'kisa' : 'uzun'}|${part}`, `${venue}|${surface}|${Math.floor(distance / 200)}|${part}`];
    });
    return keys;
  }

  function stallRow(state, [wide, narrow]) {
    const [all, near] = [state.stalls.get(wide) || [0, 0, 0, 0], state.stalls.get(narrow) || [0, 0, 0, 0]];
    return [(near[1] + 60 * (all[1] / (all[0] + 60))) / (near[0] + 60), (near[3] + 20 * (all[3] / (all[2] + 20))) / (near[2] + 20)];
  }

  // COLUMNS sırasıyla, at başına bir satır. card: { race, horses, names, venue, surface, stalls, day }
  function rowsOf(state, card) {
    const { race, horses, names, venue, surface, stalls, day } = card;
    const distance = Number(race?.distance) || 0;
    const group = classKey(race, horses, breedOf(state, race, names));
    const parts = SETTINGS.map((setting, index) => {
      const field = expected(state.engines[index], setting, { surface, distance, day, horses, names, group });
      const center = sum(field.map((horse) => horse.mean)) / field.length;
      const [first, second] = field.map((horse) => horse.mean).sort((a, b) => b - a);
      return field.map(({ mean, doubt, known, rider }) => [
        mean - center, (mean - center) / Math.sqrt(doubt + setting.noise), mean - (mean === first && field.length > 1 ? second : first), Math.sqrt(doubt), known ? known.last : 0, rider[0]
      ]);
    });
    const draw = stallKeys(race, venue, surface, stalls).map((keys) => stallRow(state, keys));
    const middle = [0, 1].map((column) => sum(draw.map((row) => row[column])) / draw.length);
    return horses.map((_, index) => [...parts.flatMap((rows) => rows[index]), draw[index][0] - middle[0], draw[index][1] - middle[1]]);
  }

  // Bir derecenin düzelttiği [değer, belirsizlik].
  const corrected = ([value, doubt], surprise, total) => [value + (doubt / total) * surprise, doubt * (1 - doubt / total)];

  function observeTimes(state, engine, setting, day, cards) {
    const meetings = new Map();
    for (const card of cards) {
      const distance = Number(card.race?.distance) || 0;
      const timed = card.times.flatMap((time, index) => (time > 20 ? [index] : []));
      if (timed.length < MIN_TIMES || !distance) continue;
      const breed = breedOf(state, card.race, card.names);
      const group = classKey(card.race, card.horses, breed);
      const field = expected(engine, setting, { ...card, distance, day, group });
      const fastest = Math.min(...timed.map((index) => card.times[index]));
      const shown = new Map(timed.map((index) => [index, Math.max(-setting.clip, -100 * Math.log(card.times[index] / fastest))]));
      const weight = sum(timed.map((index) => 1 / (field[index].doubt + setting.noise)));
      const offset = sum(timed.map((index) => (shown.get(index) - field[index].mean) / (field[index].doubt + setting.noise))) / weight;
      const parKey = `${card.venue}|${card.surface}|${distance}|${breed}`;
      const par = breed ? engine.pars.get(parKey) : null;
      const speed = offset - 100 * Math.log(fastest / distance);
      const key = `${card.venue}|${card.surface}`;
      if (!meetings.has(key)) meetings.set(key, []);
      meetings.get(key).push({ ...card, timed, field, shown, weight, offset, group, parKey: breed ? parKey : '', speed, level: par && par[1] >= 2 ? speed - par[0] / par[1] : null });
    }
    const updates = [];
    for (const races of meetings.values()) {
      // Günün pist hızı: o gün aynı pistte koşulan koşuların düzey ortalaması, az koşuda 0'a çekilir.
      const levels = races.filter((race) => race.level !== null).map((race) => [race.level, 1 / (LEVEL + 1 / race.weight)]);
      const track = sum(levels.map(([level, trust]) => level * trust)) / (sum(levels.map(([, trust]) => trust)) + 1 / TRACK_DAY);
      for (const race of races) {
        const shift = race.level === null ? 0 : (LEVEL_TRUST * (race.level - track) * (1 / race.weight)) / (1 / race.weight + LEVEL);
        for (const index of race.timed) {
          if (race.names[index].horse) updates.push({ part: race.field[index], names: race.names[index], group: race.group, surprise: race.shown.get(index) - race.field[index].mean - race.offset + shift, total: race.field[index].doubt + setting.noise });
        }
      }
    }
    for (const { part, names, group, surprise, total: plain } of updates) {
      const { known, own, offsets, slots, rider } = part;
      if (setting.sire && names.sire && (known?.count || 0) < SIRE_STARTS) {
        const sire = engine.sires.get(names.sire) || [0, setting.sire];
        engine.sires.set(names.sire, corrected(sire, Math.max(surprise, -4), sire[1] + plain));
      }
      const total = surprise < -setting.tolerance ? plain + (surprise + setting.tolerance) ** 2 : plain;
      const [mean, doubt] = corrected(own, surprise, total);
      engine.horses.set(names.horse, {
        mean, doubt, day, count: (known?.count || 0) + 1, last: surprise,
        slots: { ...known?.slots, ...Object.fromEntries(slots.map(([slot], index) => [slot, corrected(offsets[index], surprise, total)])) }
      });
      if (group) { const level = engine.classes.get(group) || [0, 0]; engine.classes.set(group, [level[0] * CLASS_MEMORY + mean, level[1] * CLASS_MEMORY + 1]); }
      if (names.jockey) {
        const old = engine.jockeys.get(names.jockey);
        engine.jockeys.set(names.jockey, [...corrected(old ? [old[0], Math.min(JOCKEY, old[1] + JOCKEY_DRIFT * (day - old[2]))] : [0, JOCKEY], surprise, total), day]);
      }
    }
    for (const races of meetings.values()) for (const race of races) {
      if (!race.parKey) continue;
      const par = engine.pars.get(race.parKey) || [0, 0];
      engine.pars.set(race.parKey, [par[0] * PAR_MEMORY + race.speed, par[1] * PAR_MEMORY + 1]);
    }
  }

  // Bir günün biten koşuları. cards: rowsOf girdisi + { times: [sn|NaN], finishes: [bitiş sapması|NaN], edges: [kazanan − AGF payı] | null, shares }
  // Aynı gün iki kez binen jokey yüzünden sıra önemlidir: kayıtlar hangi sırayla gelirse gelsin hipodrom ve koşu no sırası kullanılır.
  function observeDay(state, day, entries) {
    const cards = [...entries].sort((a, b) => (a.venue < b.venue ? -1 : a.venue > b.venue ? 1 : (Number(a.race?.no) || 0) - (Number(b.race?.no) || 0)));
    state.engines.forEach((engine, index) => observeTimes(state, engine, SETTINGS[index], day, cards));
    for (const { race, names, venue, surface, stalls, finishes, edges, shares } of cards) {
      const breed = breedOf(state, race, names);
      if (breed) for (const { horse } of names) if (horse && state.breeds.get(horse) !== breed) state.breeds.set(horse, breed);
      if (!edges) continue;
      stallKeys(race, venue, surface, stalls).forEach((keys, index) => {
        const finish = Number.isFinite(finishes[index]) ? [1, finishes[index]] : [0, 0];
        for (const key of keys) { const old = state.stalls.get(key) || [0, 0, 0, 0]; state.stalls.set(key, [old[0] + finish[0], old[1] + finish[1], old[2] + shares[index], old[3] + edges[index]]); }
      });
    }
  }

  // ---------------------------------------------------------------- yayın: satır başına "anahtar\tsayılar"; birim 1/10.000
  const SCALE = 1e4;
  const write = (values) => values.map((value) => Math.round(value * SCALE)).join(',');
  const parse = (text) => text.split(',').map((value) => Number(value) / SCALE);
  const sorted = (map) => [...map].sort(([a], [b]) => (a < b ? -1 : 1));
  const table = (map, origin) => sorted(map).map(([key, values]) => `${key}\t${write(origin ? [values[0], values[1]] : values)}${origin ? `,${values[2] - origin}` : ''}`).join('\n');

  // `keep(at)`: yazılacak atlar (uzun süredir koşmayan at yazılmaz).
  function publish(state, origin, keep) {
    return {
      breeds: sorted(state.breeds).filter(([name]) => keep(name)).map((row) => row.join('\t')).join('\n'),
      stalls: table(state.stalls),
      engines: state.engines.map((engine) => ({
        horses: sorted(engine.horses).filter(([name]) => keep(name)).map(([name, { mean, doubt, day, count, last, slots }]) => `${name}\t${day - origin},${count},${write([mean, doubt, last])}${SLOTS.map((slot) => (slots[slot] ? `;${slot}${write(slots[slot])}` : '')).join('')}`).join('\n'),
        jockeys: table(engine.jockeys, origin), sires: table(engine.sires), classes: table(engine.classes), pars: table(engine.pars)
      }))
    };
  }

  // `lazy(metin, aç)`: lib/long-history.js'in satırı ancak sorulunca açan tablosu.
  function restore(data, origin, lazy) {
    const horse = (text) => {
      const [head, ...slots] = text.split(';');
      const [day, count, mean, doubt, last] = head.split(',').map(Number);
      return { mean: mean / SCALE, doubt: doubt / SCALE, day: origin + day, count, last: last / SCALE, slots: Object.fromEntries(slots.map((slot) => [slot[0], parse(slot.slice(1))])) };
    };
    return {
      breeds: lazy(data.breeds, (text) => text), stalls: lazy(data.stalls, parse),
      engines: data.engines.map((engine) => ({
        horses: lazy(engine.horses, horse),
        jockeys: lazy(engine.jockeys, (text) => { const [mean, doubt, day] = text.split(',').map(Number); return [mean / SCALE, doubt / SCALE, origin + day]; }),
        sires: lazy(engine.sires, parse), classes: lazy(engine.classes, parse), pars: lazy(engine.pars, parse)
      }))
    };
  }

  return { VERSION, SETTINGS, COLUMNS, emptyState, overlay, rowsOf, observeDay, publish, restore, breedOf };
});
