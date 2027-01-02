// ZİNCİR PUANI, TAZE KULVAR ve ANAHTAR KOŞU (v370) — yalnız yerli kart. Dördü de geçmiş resmî sonuçlardan hesaplanır.
//
//   derece(at, koşu) = at + at×pist + at×mesafe + jokey − kilo etkisi + koşu + standart + günün pisti + kulvar + gürültü
//
// ZİNCİR: bütün dereceler AYNI ANDA çözülür; rakiplerin sonradan yaptığı, eski koşunun değerini de düzeltir
// (lib/own-handicap.js yalnız ileri gider). Her koşudan "düzeltilmiş rakam" çıkar; modele zirvesi, sonu, oynaklığı girer.
// Tam çözüm ağırdır: yalnız eğitimde, üç ayda bir `anchor` ile yapılır ve yayınlanır. Aradaki günlerde çapadan sonraki
// koşular, çapanın at/jokey/standart bilgisi üstüne çözülür. Eğitim satırları da aynı yoldan üretilir.
// KULVAR: hipodrom + pist için yakın günlerin kulvar yanlılığı; derece bu yanlılıktan arındırılır. Modele bugünkü
// yanlılık ve atın geçen koşularındaki kulvar şansı girer: kötü kulvardan koşmuş at, sonucu kadar kötü değildir.
// ANAHTAR KOŞU: atın son iki koşusundaki rakipler o günden sonra ne yaptı?
//
// KAPALI DEVRE: `observeDay` gün bittikten sonra çağrılır, `rowsOf` yalnız önceki günleri görür. Derecesi yazılmayan koşu
// rakam üretmez; bilinmeyen değer saha ortalamasıdır. Ayarlar 2022-07 – 2024-06 döneminde sabitlendi
// (docs/SEZGISEL-SINYAL-DENEYI.md), sonuca bakılarak değiştirilmez.
// Saf modül: DOM / ağ / depolama / saat / rastgelelik yok; girdi değiştirilmez. Kullanan: lib/long-history.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceChainRating = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'chain-rating-1.0.0';
  // Birim: süre farkının yüzdesi. noise: bir derecenin hatası, drift: eskiyen derecenin günlük güven kaybı, clip: kazanandan
  // en çok bu kadar geride sayılır, tolerance/distrust: beklenenin çok altında kalan derece az sayılır.
  const CHAIN = Object.freeze({ noise: 0.5, drift: 0.001, clip: 10, tolerance: 1, distrust: 2, kilo: 0.1, span: 1100 });
  // Önsel değişkenlikler (standart sapmanın karesi).
  const PRIOR = Object.freeze({ horse: 8, surface: 1, length: 0.1, jockey: 0.1, race: 0.1, par: 25, track: 6 });
  const ORIGIN_SPEED = 268;      // 100·ln(m/sn) ölçeğinin sıfırı; veriden hesaplanmaz
  const [FULL_ROUNDS, DAY_ROUNDS] = [4, 3];
  const ACCURACY = 1e-4;          // çözümün durma eşiği (bağıl artık)
  const MIN_TIMES = 3;
  const FIGURES = 10;
  const SURFACES = 'KCS';
  const SLOT = 8;                // at başına bilinmeyen: güç, 3 pist, 4 mesafe

  const BINS = 11;               // kulvar konumu 0 (en iç) – 1 (en dış)
  // Unutan toplamlar: yarı ömür (gün) ve neyin ölçüldüğü.
  const COUNTERS = Object.freeze([[30, 'effort'], [7, 'finish'], [365, 'effort'], [14, 'edge']]);
  // Okuma biçimi: sayaç, kulvar genişliği, küçültme, mesafe genişliği (0: bütün mesafeler).
  const [LUCK, ...DRAWS] = [[0, 0.18, 10, 400], [0, 0.25, 10, 400], [1, 0.18, 15, 0], [2, 0.18, 15, 300], [3, 0.18, 15, 0]];

  const KEY_DAYS = 240;
  const KEY_SHRINK = 6;

  const COLUMNS = Object.freeze(['chain:strength', 'chain:strengthZ', 'chain:strengthGap', 'chain:doubt', 'chain:peak', 'chain:second', 'chain:top3', 'chain:last', 'chain:mean3',
    'chain:spread', 'chain:peakAge', 'chain:peakSurface', 'chain:peakLength', 'chain:trend',
    'draw:month', 'draw:week', 'draw:year', 'draw:win', 'draw:last', 'draw:last3', 'draw:change', 'key:win', 'key:finish']);

  const sum = (list) => list.reduce((total, value) => total + value, 0);
  const mean = (list) => (list.length ? sum(list) / list.length : NaN);
  const numberOf = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? NaN : Number(value));
  const lengthOf = (distance) => (distance < 1400 ? 0 : distance < 1700 ? 1 : distance < 2000 ? 2 : 3);
  const carried = (horse) => (numberOf(horse.weight) || 57) + (numberOf(horse.weightExtra) || 0) - 57;
  const centered = (values) => { const middle = mean(values.filter(Number.isFinite)); return values.map((value) => (Number.isFinite(value) ? value - middle : 0)); };

  // horses : at → { figures: [[rakam, gün, yer, ağırlık] son 10], older: { yer: [ağırlık, toplam] } } (çapada hesaplanır)
  // jockeys, pars : ad → [değer, kesinlik] (çapa)        recent : çapadan sonraki koşular     log : tam çözüm için (yalnız eğitim)
  // draw   : hipodrom|pist → { day, cells: { mesafe: Float64Array } }        luck : at → son üç koşusundaki kulvar yanlılığı
  // fields : koşu → { day, runners: [[at, bitiş|null]] }                      runs : at → son iki koşusu
  const emptyState = () => ({ horses: new Map(), jockeys: new Map(), pars: new Map(), recent: [], log: [], draw: new Map(), luck: new Map(), fields: new Map(), runs: new Map(), solved: null });
  const overlay = (state, layered) => ({
    ...state, recent: [...state.recent], log: null, solved: null,
    draw: layered(state.draw), luck: layered(state.luck), fields: layered(state.fields), runs: layered(state.runs)
  });

  // ---------------------------------------------------------------- kulvar
  // Kulvar sırası 0–1. Yazılmamış kulvar sahanın ortası sayılır.
  function placesOf(stalls) {
    const middle = mean(stalls.filter(Number.isFinite)) || 0;
    const shown = stalls.map((stall) => (Number.isFinite(stall) ? stall : middle));
    const places = new Array(stalls.length);
    shown.map((_, index) => index).sort((a, b) => shown[a] - shown[b] || a - b).forEach((horse, rank) => { places[horse] = rank / Math.max(1, stalls.length - 1); });
    return places;
  }
  const trackKey = ({ venue, surface }) => `${venue}|${surface}`;

  function biasOf(track, form, day, distance, places) {
    const [counter, width, shrink, reach] = form;
    if (!track) return places.map(() => 0);
    const fade = 0.5 ** ((day - track.day) / COUNTERS[counter][0]);
    const [mass, value] = [new Float64Array(BINS), new Float64Array(BINS)];
    for (const [length, cells] of Object.entries(track.cells)) {
      const near = reach ? Math.exp(-(((Number(length) - distance) / reach) ** 2)) * fade : fade;
      for (let bin = 0; bin < BINS; bin += 1) { mass[bin] += near * cells[bin * 8 + counter * 2]; value[bin] += near * cells[bin * 8 + counter * 2 + 1]; }
    }
    return centered(places.map((place) => {
      let [weight, total] = [0, 0];
      for (let bin = 0; bin < BINS; bin += 1) { const near = Math.exp(-(((bin / (BINS - 1) - place) / width) ** 2)); weight += near * mass[bin]; total += near * value[bin]; }
      return total / (weight + shrink);
    }));
  }

  // Atların güce göre beklenenden ne kadar iyi koştuğu (derece yoksa 0).
  function effortOf({ times, strength }) {
    const timed = times.flatMap((time, index) => (time > 20 ? [index] : []));
    if (timed.length < MIN_TIMES) return times.map(() => 0);
    const fastest = Math.min(...timed.map((index) => times[index]));
    const raw = times.map((time, index) => (time > 20 ? Math.max(-6, -100 * Math.log(time / fastest)) - strength[index] : NaN));
    return centered(raw);
  }

  function observeDraw(state, day, cards) {
    for (const card of cards) {
      if (!card.edges) continue;
      const key = trackKey(card);
      const old = state.draw.get(key);
      const track = { day, cells: {} };
      for (const [length, cells] of Object.entries(old?.cells || {})) {
        track.cells[length] = old.day === day ? cells.slice() : cells.map((value, index) => value * 0.5 ** ((day - old.day) / COUNTERS[(index % 8) >> 1][0]));
      }
      const cells = (track.cells[Number(card.race?.distance) || 0] ||= new Float64Array(BINS * 8));
      const measured = { effort: effortOf(card), finish: card.finishes.map((value) => (Number.isFinite(value) ? value : 0)), edge: card.edges };
      card.places.forEach((place, index) => {
        const spot = place * (BINS - 1);
        const low = Math.min(BINS - 2, Math.floor(spot));
        for (const [bin, share] of [[low, low + 1 - spot], [low + 1, spot - low]]) COUNTERS.forEach(([, source], counter) => {
          cells[bin * 8 + counter * 2] += share;
          cells[bin * 8 + counter * 2 + 1] += share * measured[source][index];
        });
      });
      state.draw.set(key, track);
    }
  }

  // ---------------------------------------------------------------- zincir
  // En küçük kareler: satır i'nin tahmini, `columns` ile gösterilen bilinmeyenlerin toplamıdır. 0. bilinmeyen boştur.
  // Ön koşullu eşlenik gradyan; `x` başlangıç ve sonuçtur.
  function solve({ count, width, columns, target, weight, center, precision, x }) {
    const size = x.length;
    const diagonal = precision.slice();
    const gradient = new Float64Array(size);
    const apply = (vector, out) => {
      for (let index = 0; index < size; index += 1) out[index] = precision[index] * vector[index];
      for (let row = 0, at = 0; row < count; row += 1, at += width) {
        let total = 0;
        for (let slot = 0; slot < width; slot += 1) total += vector[columns[at + slot]];
        total *= weight[row];
        for (let slot = 0; slot < width; slot += 1) out[columns[at + slot]] += total;
      }
      out[0] = precision[0] * vector[0];
      return out;
    };
    for (let index = 0; index < size; index += 1) gradient[index] = precision[index] * center[index];
    for (let row = 0, at = 0; row < count; row += 1, at += width) {
      const pull = weight[row] * target[row];
      for (let slot = 0; slot < width; slot += 1) { gradient[columns[at + slot]] += pull; diagonal[columns[at + slot]] += weight[row]; }
    }
    gradient[0] = 0;
    diagonal[0] = precision[0];
    const image = apply(x, new Float64Array(size));
    const [residual, direction] = [new Float64Array(size), new Float64Array(size)];
    let [energy, left, limit] = [0, 0, 0];
    for (let index = 0; index < size; index += 1) {
      const rest = gradient[index] - image[index];
      residual[index] = rest;
      direction[index] = rest / diagonal[index];
      energy += rest * direction[index];
      left += rest * rest;
      limit += gradient[index] * gradient[index];
    }
    limit *= ACCURACY ** 2;
    for (let round = 0; round < 200 && left > limit; round += 1) {
      apply(direction, image);
      let curve = 0;
      for (let index = 0; index < size; index += 1) curve += direction[index] * image[index];
      const step = energy / curve;
      let next = 0;
      left = 0;
      for (let index = 0; index < size; index += 1) {
        x[index] += step * direction[index];
        const rest = residual[index] - step * image[index];
        residual[index] = rest;
        next += (rest * rest) / diagonal[index];
        left += rest * rest;
      }
      const keep = next / energy;
      energy = next;
      for (let index = 0; index < size; index += 1) direction[index] = residual[index] / diagonal[index] + keep * direction[index];
    }
    return diagonal;
  }

  // Koşunun derecelerinden çözüm satırları: [at sırası, derece (kilo ve kulvardan arınmış)].
  function timedRows({ times, race, horses, luck }) {
    const distance = Number(race?.distance) || 0;
    const timed = times.flatMap((time, index) => (time > 20 ? [index] : []));
    if (timed.length < MIN_TIMES || !distance) return [];
    const fastest = Math.min(...timed.map((index) => times[index]));
    const level = 100 * Math.log(distance / fastest) - ORIGIN_SPEED;
    return timed.map((index) => [index, level + Math.max(-CHAIN.clip, -100 * Math.log(times[index] / fastest)) - luck[index] + CHAIN.kilo * carried(horses[index])]);
  }
  const placeOf = ({ surface, race }) => `${surface}${lengthOf(Number(race?.distance) || 0)}`;
  const slotsOf = (place) => [0, 1 + SURFACES.indexOf(place[0]), 4 + Number(place[1])];

  // cards: çözülecek koşular. anchor: çapa bilgisi (at rakamları, jokey, standart) ya da null (tam çözüm).
  // Dönen: at → { x: 8 değer, diagonal: 8 kesinlik, figures }, jokey → değer, standart.
  function fit(cards, day, anchor, rounds) {
    const runs = [];
    const [horses, jockeys, pars, tracks] = [new Map(), new Map(), new Map(), new Map()];
    let size = 1;
    const columnOf = (table, name, step = 1) => { if (!table.has(name)) { table.set(name, size); size += step; } return table.get(name); };
    let unnamed = 0;
    for (const card of cards) {
      const rows = timedRows(card);
      if (!rows.length) continue;
      const place = placeOf(card);
      const race = size;
      size += 1;
      const par = card.breed ? columnOf(pars, `${trackKey(card)}|${Number(card.race.distance)}|${card.breed}`) : 0;
      const track = columnOf(tracks, `${trackKey(card)}|${card.day}`);
      for (const [index, value] of rows) {
        const { horse, jockey } = card.names[index];
        runs.push({ day: card.day, place, value, first: columnOf(horses, horse || `?${unnamed += 1}`, SLOT), jockey: jockey ? columnOf(jockeys, jockey) : 0, race, par, track });
      }
    }
    // Çapadaki rakamlar at başına hazır satırlardır.
    const known = [];
    if (anchor) for (const [name, first] of horses) for (const [place, [weight, total]] of cellsOf(anchor.horses.get(name))) known.push({ place, first, weight, value: total / weight });
    const [count, width] = [runs.length + known.length, 7];
    const columns = new Int32Array(count * width);
    const [target, weight] = [new Float64Array(count), new Float64Array(count)];
    const put = (row, place, first, rest) => [...slotsOf(place).map((slot) => first + slot), ...rest].forEach((column, slot) => { columns[row * width + slot] = column; });
    runs.forEach((run, row) => { put(row, run.place, run.first, [run.jockey, run.race, run.par, run.track]); target[row] = run.value; });
    known.forEach((cell, index) => { const row = runs.length + index; put(row, cell.place, cell.first, [0, 0, 0, 0]); target[row] = cell.value; weight[row] = cell.weight; });
    const [precision, center, x] = [new Float64Array(size), new Float64Array(size), new Float64Array(size)];
    precision.fill(1 / PRIOR.race);
    precision[0] = 1;
    for (const first of horses.values()) for (let slot = 0; slot < SLOT; slot += 1) precision[first + slot] = 1 / (slot === 0 ? PRIOR.horse : slot < 4 ? PRIOR.surface : PRIOR.length);
    for (const [table, prior, past] of [[jockeys, PRIOR.jockey, anchor?.jockeys], [pars, PRIOR.par, anchor?.pars], [tracks, PRIOR.track, null]]) {
      for (const [name, column] of table) { const old = past?.get(name); precision[column] = old ? old[1] : 1 / prior; center[column] = old ? old[0] : 0; }
    }
    x.set(center);
    const trust = new Float64Array(runs.length);
    let diagonal = precision;
    const errorOf = (row) => { let shown = 0; for (let slot = 0; slot < width; slot += 1) shown += x[columns[row * width + slot]]; return target[row] - shown; };
    for (let round = 0; round < (runs.length ? rounds : 0); round += 1) {
      runs.forEach((run, row) => { weight[row] = 1 / (CHAIN.noise + CHAIN.drift * (day - run.day) + trust[row]); });
      diagonal = solve({ count, width, columns, target, weight, center, precision, x });
      runs.forEach((_, row) => { const error = errorOf(row); trust[row] = error < -CHAIN.tolerance ? CHAIN.distrust * (error + CHAIN.tolerance) ** 2 : 0; });
    }
    // Düzeltilmiş rakam: jokeyden, koşudan, standarttan ve günün pistinden arınmış derece.
    const figures = new Map();
    runs.forEach((run, row) => {
      if (!figures.has(run.first)) figures.set(run.first, []);
      figures.get(run.first).push([run.value - x[run.jockey] - x[run.race] - x[run.par] - x[run.track], run.day, run.place, weight[row]]);
    });
    const read = (table) => new Map([...table].map(([name, column]) => [name, [x[column], diagonal[column]]]));
    return {
      horses: new Map([...horses].filter(([name]) => name[0] !== '?').map(([name, first]) => [name, { x: x.slice(first, first + SLOT), diagonal: diagonal.slice(first, first + SLOT), figures: figures.get(first) }])),
      jockeys: read(jockeys), pars: read(pars)
    };
  }

  // Atın çapadaki bütün rakamları, koştuğu yere (pist + mesafe) göre toplanmış. Güveni sıfırlanmış rakam satır olmaz.
  function cellsOf(entry) {
    if (!entry) return [];
    const cells = new Map(Object.entries(entry.older).map(([place, [weight, total]]) => [place, [weight, total]]));
    for (const [value, , place, weight] of entry.figures) { const cell = cells.get(place) || [0, 0]; cells.set(place, [cell[0] + weight, cell[1] + weight * value]); }
    return [...cells].filter(([, [weight]]) => weight > 0);
  }

  // Çapadan sonra koşmamış atın gücü: yalnız kendi rakamları, 8 bilinmeyen.
  function fitAlone(entry) {
    const cells = cellsOf(entry);
    const columns = Int32Array.from(cells.flatMap(([place]) => slotsOf(place).map((slot) => slot + 1)));
    const precision = Float64Array.from([1, 1 / PRIOR.horse, ...[1, 2, 3].map(() => 1 / PRIOR.surface), ...[1, 2, 3, 4].map(() => 1 / PRIOR.length)]);
    const x = new Float64Array(SLOT + 1);
    const diagonal = solve({ count: cells.length, width: 3, columns, target: Float64Array.from(cells.map(([, [weight, total]]) => total / weight)), weight: Float64Array.from(cells.map(([, [weight]]) => weight)), center: new Float64Array(SLOT + 1), precision, x });
    return { x: x.slice(1), diagonal: diagonal.slice(1), figures: [] };
  }

  // Yalnız eğitim: `day`den önceki bütün koşularla tam çözüm. Sonraki günler bunun üstüne kurulur.
  function anchor(state, day) {
    state.log = state.log.filter((card) => card.day >= day - CHAIN.span);
    const full = fit(state.log.filter((card) => card.day < day), day, null, FULL_ROUNDS);
    state.horses = new Map([...full.horses].map(([name, { figures }]) => {
      const older = {};
      for (const [value, , place, weight] of figures.slice(0, -FIGURES)) { const cell = older[place] || [0, 0]; older[place] = [cell[0] + weight, cell[1] + weight * value]; }
      return [name, { figures: figures.slice(-FIGURES), older }];
    }));
    [state.jockeys, state.pars, state.recent, state.solved] = [full.jockeys, full.pars, state.recent.filter((card) => card.day >= day), null];
  }

  // Koşu gününün gücü; aynı gün için bir kez çözülür.
  function solvedAt(state, day) {
    if (state.solved?.day !== day || state.solved.count !== state.recent.length) state.solved = { day, count: state.recent.length, alone: new Map(), ...fit(state.recent, day, state, DAY_ROUNDS) };
    return state.solved;
  }
  function powerOf(state, solved, name) {
    const found = solved.horses.get(name);
    if (found) return found;
    if (!solved.alone.has(name)) solved.alone.set(name, fitAlone(name ? state.horses.get(name) : null));
    return solved.alone.get(name);
  }

  // Atın bugünkü genel gücü ve bilinen son rakamları [değer, gün, yer, ağırlık] (lib/form-sequence.js okur).
  function recordOf(state, day, name) {
    const { x, figures } = powerOf(state, solvedAt(state, day), name);
    return { strength: x[0], figures: [...(state.horses.get(name)?.figures || []), ...figures].slice(-FIGURES) };
  }

  function chainRows(state, card, luck) {
    const solved = solvedAt(state, card.day);
    const place = placeOf(card);
    const slots = slotsOf(place);
    const field = card.horses.map((horse, index) => {
      const { horse: name, jockey } = card.names[index];
      const { x, diagonal, figures: fresh } = powerOf(state, solved, name);
      const rider = jockey ? (solved.jockeys.get(jockey) || state.jockeys.get(jockey) || [0])[0] : 0;
      const load = CHAIN.kilo * carried(horse);
      const figures = [...((name && state.horses.get(name)?.figures) || []), ...fresh].slice(-FIGURES);
      const values = figures.map(([value]) => value);
      const ranked = [...values].sort((a, b) => b - a);
      const where = (test) => { const list = figures.filter((figure) => test(figure[2])).map(([value]) => value); return list.length ? Math.max(...list) - load : NaN; };
      const middle = mean(values);
      return {
        mean: sum(slots.map((slot) => x[slot])) + rider - load + luck[index], doubt: sum(slots.map((slot) => 1 / diagonal[slot])),
        peak: values.length ? ranked[0] - load : NaN, second: values.length ? (ranked.length > 1 ? ranked[1] : ranked[0] - 1) - load : NaN, top3: mean(ranked.slice(0, 3)) - load,
        last: values.length ? values.at(-1) - load : NaN, mean3: mean(values.slice(-3)) - load, spread: values.length > 2 ? Math.sqrt(mean(values.map((value) => (value - middle) ** 2))) : NaN,
        peakAge: values.length ? Math.log1p(card.day - figures[values.indexOf(ranked[0])][1]) : NaN, peakSurface: where((spot) => spot[0] === place[0]), peakLength: where((spot) => spot[1] === place[1]),
        trend: mean(values.slice(-3)) - middle
      };
    });
    const middle = mean(field.map((horse) => horse.mean));
    const [first, second] = field.map((horse) => horse.mean).sort((a, b) => b - a);
    const plain = ['peak', 'second', 'top3', 'last', 'mean3', 'spread', 'peakAge', 'peakSurface', 'peakLength', 'trend'].map((name) => centered(field.map((horse) => horse[name])));
    return field.map((horse, index) => [
      horse.mean - middle, (horse.mean - middle) / Math.sqrt(horse.doubt + CHAIN.noise), horse.mean - (horse.mean === first && field.length > 1 ? second : first), Math.sqrt(horse.doubt), ...plain.map((values) => values[index])
    ]);
  }

  // ---------------------------------------------------------------- anahtar koşu
  // startsOf(at): atın bilinen son koşuları [{ day, won, share, finish, market }] (lib/long-history.js).
  function keyRow(state, name, day, startsOf) {
    let [won, finish, mass] = [0, 0, 0];
    for (const id of (name && state.runs.get(name)) || []) {
      const race = state.fields.get(id);
      if (!race || day - race.day > KEY_DAYS) continue;
      const own = race.runners.find(([runner]) => runner === name)?.[1];
      for (const [rival, place] of race.runners) {
        if (!rival || rival === name) continue;
        // Bizi geçen rakibin sonrası daha çok şey söyler.
        const weight = own && place && place < own ? 1.5 : 1;
        for (const start of startsOf(rival)) {
          if (start.day <= race.day || start.day >= day || !Number.isFinite(start.market)) continue;
          won += weight * (start.won - start.share);
          finish += weight * (Number.isFinite(start.finish) ? start.finish : 0);
          mass += weight;
        }
      }
    }
    return [won / (mass + KEY_SHRINK), finish / (mass + KEY_SHRINK)];
  }

  // ---------------------------------------------------------------- satırlar
  // COLUMNS sırasıyla, at başına bir satır. card: { race, horses, names, venue, surface, stalls, day }
  function rowsOf(state, card, startsOf) {
    const places = placesOf(card.stalls);
    const track = state.draw.get(trackKey(card));
    const distance = Number(card.race?.distance) || 0;
    const luck = biasOf(track, LUCK, card.day, distance, places);
    const chain = chainRows(state, card, luck);
    const draws = DRAWS.map((form) => biasOf(track, form, card.day, distance, places));
    const past = card.names.map(({ horse }) => (horse && state.luck.get(horse)) || null);
    const memory = [past.map((list) => (list ? list.at(-1) : 0)), past.map((list) => (list ? mean(list) : 0)), past.map((list, index) => (list ? luck[index] - list.at(-1) : 0))].map(centered);
    const keys = card.names.map(({ horse }) => keyRow(state, horse, card.day, startsOf));
    const rivals = [0, 1].map((column) => centered(keys.map((row) => row[column])));
    return card.horses.map((_, index) => [...chain[index], ...draws.map((values) => values[index]), ...memory.map((values) => values[index]), ...rivals.map((values) => values[index])]);
  }

  // Bir günün biten koşuları. cards: rowsOf girdisi + { times: [sn|NaN], finishes: [bitiş sapması|NaN], edges: [kazanan − AGF payı] | null,
  // positions: [bitiş|null], strength: [koşudan önceki güç puanı], breed }. Kayıtlar hangi sırayla gelirse gelsin sonuç aynıdır.
  function observeDay(state, day, entries) {
    const cards = [...entries].sort((a, b) => (a.venue < b.venue ? -1 : a.venue > b.venue ? 1 : (Number(a.race?.no) || 0) - (Number(b.race?.no) || 0))).map((card) => {
      const places = placesOf(card.stalls);
      return { ...card, places, luck: biasOf(state.draw.get(trackKey(card)), LUCK, day, Number(card.race?.distance) || 0, places) };
    });
    observeDraw(state, day, cards);
    for (const card of cards) {
      const id = `${day}|${card.venue}|${card.race?.no}`;
      const kept = { day, venue: card.venue, surface: card.surface, race: card.race, horses: card.horses, names: card.names, times: card.times, luck: card.luck, breed: card.breed };
      state.recent.push(kept);
      state.log?.push(kept);
      state.fields.set(id, { day, runners: card.names.map(({ horse }, index) => [horse, card.positions[index] || null]) });
      card.names.forEach(({ horse }, index) => {
        if (!horse) return;
        state.runs.set(horse, [...(state.runs.get(horse) || []), id].slice(-2));
        if (card.edges) state.luck.set(horse, [...(state.luck.get(horse) || []), card.luck[index]].slice(-3));
      });
    }
    state.solved = null;
  }

  // ---------------------------------------------------------------- yayın
  // At satırı: kulvar şansları ; son iki koşunun sırası ; rakamlar (değer.gün.yer.ağırlık) ; 10'dan eski rakamların toplamı
  const whole = (value, scale) => String(Math.round(value * scale));
  const byName = (map) => [...map].sort(([a], [b]) => (a < b ? -1 : 1));

  function publish(state, origin, keep) {
    const names = [...new Set([...state.horses.keys(), ...state.runs.keys()])].filter(keep).sort((a, b) => (a < b ? -1 : 1));
    const order = new Map(names.map((name, index) => [name, index]));
    const ids = [...new Set(names.flatMap((name) => state.runs.get(name) || []))].filter((id) => origin - state.fields.get(id).day <= KEY_DAYS);
    const races = new Map(ids.map((id, index) => [id, index]));
    const horses = names.map((name) => {
      const { figures, older } = state.horses.get(name) || { figures: [], older: {} };
      return [
        `${name}\t${(state.luck.get(name) || []).map((value) => whole(value, 1e3)).join(',')}`,
        (state.runs.get(name) || []).filter((id) => races.has(id)).map((id) => races.get(id)).join(','),
        figures.map(([value, day, place, weight]) => `${whole(value, 1e2)},${day - origin},${place},${whole(weight, 1e3)}`).join(' '),
        Object.entries(older).map(([place, [weight, total]]) => `${place},${whole(weight, 1e3)},${whole(total, 1e3)}`).join(' ')
      ].join(';').replace(/;+$/, '');
    });
    return {
      horses: horses.join('\n'),
      fields: ids.map((id, index) => { const { day, runners } = state.fields.get(id); return `${index}\t${day - origin};${runners.filter(([name]) => order.has(name)).map(([name, place]) => `${order.get(name)}${place ? `:${place}` : ''}`).join(',')}`; }).join('\n'),
      jockeys: byName(state.jockeys).map(([name, [value, precision]]) => `${name}\t${whole(value, 1e3)},${whole(precision, 10)}`).join('\n'),
      pars: byName(state.pars).map(([name, [value, precision]]) => `${name}\t${whole(value, 1e2)},${whole(precision, 10)}`).join('\n'),
      draw: byName(state.draw).map(([name, { day, cells }]) => `${name}\t${[day - origin, ...Object.entries(cells).map(([length, values]) => `${length}:${[...values].map((value, index) => whole(value, index % 2 ? 1e3 : 1e2)).join(',')}`)].join(';')}`).join('\n')
    };
  }

  // `lazy(metin, aç)`: lib/long-history.js'in satırı ancak sorulunca açan tablosu.
  function restore(data, origin, lazy) {
    const names = data.horses.split('\n').map((line) => line.slice(0, line.indexOf('\t')));
    const raw = lazy(data.horses, (text) => text.split(';'));
    const part = (index, open) => { const seen = new Map(); return { get(name) { if (!seen.has(name)) { const row = raw.get(name); seen.set(name, row?.[index] ? open(row[index], row) : undefined); } return seen.get(name); } }; };
    const numbers = (text) => text.split(',').map(Number);
    return {
      ...emptyState(), log: null,
      luck: part(0, (text) => numbers(text).map((value) => value / 1e3)),
      runs: part(1, (text) => text.split(',')),
      horses: part(2, (text, row) => ({
        figures: text.split(' ').map((item) => { const [value, day, place, weight] = item.split(','); return [value / 1e2, origin + Number(day), place, weight / 1e3]; }),
        older: Object.fromEntries((row[3] ? row[3].split(' ') : []).map((item) => { const [place, weight, total] = item.split(','); return [place, [weight / 1e3, total / 1e3]]; }))
      })),
      fields: lazy(data.fields, (text) => { const [day, runners] = text.split(';'); return { day: origin + Number(day), runners: (runners ? runners.split(',') : []).map((item) => { const [index, place] = item.split(':'); return [names[index], Number(place) || null]; }) }; }),
      jockeys: lazy(data.jockeys, (text) => { const [value, precision] = numbers(text); return [value / 1e3, precision / 10]; }),
      pars: lazy(data.pars, (text) => { const [value, precision] = numbers(text); return [value / 1e2, precision / 10]; }),
      draw: lazy(data.draw, (text) => { const [day, ...cells] = text.split(';'); return { day: origin + Number(day), cells: Object.fromEntries(cells.map((cell) => { const [length, values] = cell.split(':'); return [length, Float64Array.from(numbers(values), (value, index) => value / (index % 2 ? 1e3 : 1e2))]; })) }; })
    };
  }

  return { VERSION, COLUMNS, CHAIN, KEY_DAYS, emptyState, overlay, rowsOf, recordOf, observeDay, anchor, publish, restore };
});
