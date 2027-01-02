// YABANCI AT DEFTERİ (v382) — yalnız yabancı kart. Atın resmî sonuçlardan kurulan geçmişi: son koşuları, kendi gücü, halkın ona biçtiği değer.
//
//   defter  = at → { n, wins, edge, power: [ortalama, belirsizlik, gün], market, starts: [son 10 koşu] }
//   learn() = biten bir koşuyu işler. Güç, bitiş sırasından: geçilen ve geçen atların gücüyle birlikte okunur (sıra skoru, Kalman adımı).
//   rowsOf()      = lib/foreign-history.js modelinin at geçmişi sütunları (COLUMNS sırasıyla)
//   sequencesOf() = gidişat ağının girdisi: son 8 koşu, yeniden eskiye (INPUTS sırasıyla; ağ lib/form-sequence.js)
//
// Yabancı dosyada derece ve boy farkı yoktur; defter yalnız yazanı (sıra, AGF, ganyan, HP, kilo, start, isimler) tutar.
// KAPALI DEVRE: bir kart yalnız kendi gününden ÖNCEKİ sonuçlarla okunur. Defterde olmayan atın geçmişi uydurulmaz.
// Defteri sunucu tutar (lib/foreign-form-store.js); uygulama yalnız karttaki atların kaydını ister. Eğitim satırları da buradan üretilir.
// Saf modül: DOM / ağ / depolama / saat / rastgelelik yok.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./win-probability'), require('./race-knowledge'));
  else root.RaceForeignForm = factory(root.RaceWinProbability, root.RaceKnowledge);
})(typeof globalThis === 'undefined' ? this : globalThis, function (win, knowledge) {
  const VERSION = 'foreign-form-1.0.0';
  const KEPT_STARTS = 10;
  const STARTS = 8;
  const MIN_MASS = 50;
  const MIN_AGF = 0.05;
  const SURFACES = ['Kum', 'Sentetik', 'Çim'];
  const COLUMNS = Object.freeze(['hn', 'hw', 'hres', 'hresL3', 'hfin1', 'hfin3', 'hbest', 'hfinS', 'hnS', 'hfinD', 'hnV', 'hshare1', 'hodds1', 'hlate1', 'hdays',
    'distUp', 'kgUp', 'sameJ', 'jUp', 'sameT', 'surfCh', 'elo', 'eloz', 'eloRank', 'mkt', 'mktz', 'mvsToday', 'beat1', 'beat3', 'winBig', 'favLost', 'second1', 'claimUp',
    'Hprev', 'Hmax', 'Hraise', 'HlastField', 'tackNew', 'tackOff', 'sonKulvar', 'kulvarFark', 'trUp', 'azTanin', 'ilkPist', 'gucTop', 'gucFark', 'Hgidis', 'sonSaha']);
  const INPUTS = Object.freeze(['age', 'market', 'won', 'finish', 'beat', 'mark', 'markMissing', 'sameSurface', 'sameVenue', 'distanceChange', 'sameJockey', 'fieldSize', 'weightChange', 'late', 'stall', 'order']);

  const fold = (value) => String(value ?? '').toLocaleUpperCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'I').replace(/[^A-Z0-9]/g, '');
  const nameOf = (value) => fold(knowledge.nameKey(value));
  const jockeyOf = (horse) => nameOf(win.jockeyKey(horse.jockey));
  const horseKey = (value) => fold(String(value || '').replace(/\([^)]*\)/g, ''));
  const numberOf = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? NaN : Number(value));
  const mean = (list) => (list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : NaN);
  const clip = (value, low, high) => Math.max(low, Math.min(high, value));
  const programNumber = (horse) => numberOf(horse.number ?? horse.horseNumber ?? horse.no);
  // Kaçıncı büyük (0 = en büyük) ya da kaçıncı küçük; eşitlikte küçük at numarası öndedir: satır sırası sonucu değiştirmez.
  const ranks = (horses, values, ahead) => values.map((value, index) => values.filter((other, at) => ahead(other, value) || (other === value && programNumber(horses[at]) < programNumber(horses[index]))).length);
  const larger = (a, b) => a > b;
  const smaller = (a, b) => a < b;
  const dayOf = (date) => Math.round(Date.parse(`${String(date).slice(0, 10)}T00:00:00Z`) / 86400000);

  const surfaceOf = (race) => SURFACES.indexOf(knowledge.surfaceOf(race?.surface) || race?.surface);
  const textOf = (race) => fold([race?.raceType, race?.type, race?.title].filter(Boolean).join(' '));
  // Satış koşusu: 0 değil · 1 opsiyonel · 2 satış · +2 maiden
  function claimOf(race) {
    const text = textOf(race);
    return text.includes('SATIS') ? (text.includes('OPS') ? 1 : 2) + (text.includes('MAIDEN') ? 2 : 0) : 0;
  }
  // Mesafe dilimi: start kulvarı sayaçlarının kutusu.
  const bandOf = (distance) => (distance ? clip(Math.floor((distance - 900) / 400), 0, 3) : 0);
  // Bülten okuyucusu `programStartNumber` yazar, puanlama zinciri aynı değeri `startStall` adıyla taşır.
  const stallOrder = (horses) => ranks(horses, horses.map((horse) => numberOf(horse.startStall ?? horse.programStartNumber) || 0), smaller);
  function sharesOf(horses) {
    const values = horses.map((horse) => Math.max(0, Number(horse?.agf) || 0));
    if (horses.length < 2 || !(values.reduce((sum, value) => sum + value, 0) > MIN_MASS)) return null;
    const floored = values.map((value) => Math.max(MIN_AGF, value));
    const total = floored.reduce((sum, value) => sum + value, 0);
    return floored.map((value) => value / total);
  }

  // ---------------------------------------------------------------- biten koşu → kısa kayıt (günlük görev bunu saklar)
  // { v: hipodrom, s: pist, d: mesafe, c: satış, f: sahadaki at, h: HP ortalaması, r: [[ad, pay, kazandı, ganyan, HP, kilo, jokey, antrenör, takı, start sırası]] } — satırlar bitiş sırasıyla
  const round = (value, digits) => (Number.isFinite(value) ? Number(value.toFixed(digits)) : 0);
  function packRace(race, horses, order, winners, odds = {}) {
    const shares = sharesOf(horses) || horses.map(() => 1 / horses.length);
    const stalls = stallOrder(horses);
    const marks = horses.map((horse) => numberOf(horse.handicapPoints)).filter((value) => value > 0);
    const rows = order.map((number) => horses.findIndex((horse) => programNumber(horse) === number)).filter((index) => index >= 0).map((index) => {
      const horse = horses[index];
      return [horseKey(horse.name), round(shares[index], 4), Number(winners.includes(programNumber(horse))), round(numberOf(odds[programNumber(horse)]), 2), round(numberOf(horse.handicapPoints), 1), round(numberOf(horse.weight), 1),
        jockeyOf(horse), nameOf(horse.trainer), (Array.isArray(horse.tack) ? horse.tack : []).join(' '), stalls[index]];
    });
    return rows.length > 1 ? { v: fold(race.city || race.venue), s: surfaceOf(race), d: Number(race.distance) || 0, c: claimOf(race), f: horses.length, h: round(mean(marks), 2), r: rows } : null;
  }

  // ---------------------------------------------------------------- defter
  const START = Object.freeze({ day: 0, venue: 1, surface: 2, distance: 3, size: 4, place: 5, won: 6, share: 7, paid: 8, beat: 9, mark: 10, fieldMark: 11, weight: 12, jockey: 13, trainer: 14, tack: 15, claim: 16, favourite: 17, stall: 18, field: 19, rivals: 20 });
  const at = (start, field) => start[START[field]];

  // Normal dağılımın tersi (Acklam); sıra skoru için.
  function quantile(p) {
    const [a, b, c, d] = [[-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239], [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572],
      [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783], [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416]];
    const poly = (list, x) => list.reduce((sum, value) => sum * x + value, 0);
    if (p < 0.02425 || p > 0.97575) { const q = Math.sqrt(-2 * Math.log(Math.min(p, 1 - p))); return (p < 0.5 ? 1 : -1) * poly(c, q) / (poly(d, q) * q + 1); }
    const q = p - 0.5;
    return (poly(a, q * q) * q) / (poly(b, q * q) * q * q + 1);
  }
  const expectedScore = (place, size) => quantile((size - place - 0.375 + 1) / (size + 0.25));

  const emptyBook = () => new Map();
  const newcomer = () => ({ n: 0, wins: 0, edge: 0, power: null, market: null, starts: [] });

  // Koşan atların hepsi aynı anda işlenir: güç, koşudan önceki güçlerle hesaplanır.
  function learn(book, day, packed) {
    const size = packed?.r?.length || 0;
    if (size < 2) return book;
    const runners = packed.r.map(([name, share, won, odds, mark, weight, jockey, trainer, tack, stall]) => ({ name, share: Math.max(share, 1e-4), won, odds, mark, weight, jockey, trainer, tack, stall, record: book.get(name) || newcomer() }));
    const before = runners.map(({ record }) => { const [value, doubt, last] = record.power || [0, 1, null]; return { value, doubt: last === null ? 1 : Math.min(1, doubt + 0.0006 * Math.max(0, day - last)), raw: doubt }; });
    const trust = before.map(({ raw }) => 1 / (raw + 0.3));
    const level = before.reduce((sum, { value }, index) => sum + value * trust[index], 0) / trust.reduce((sum, value) => sum + value, 0);
    const logs = runners.map(({ share }) => Math.log(share));
    const middle = mean(logs);
    const valued = runners.map(({ record }) => record.market).filter((value) => value !== null);
    const crowd = valued.length ? mean(valued) : 0;
    const paid = runners.map(({ odds }) => (odds > 1 ? 1 / odds : 0));
    const pool = paid.reduce((sum, value) => sum + value, 0);
    const best = Math.max(...runners.map(({ share }) => share));
    const values = before.map(({ value }) => value);
    const totalPower = values.reduce((sum, value) => sum + value, 0);
    runners.forEach((runner, index) => {
      const { record } = runner;
      const hoped = mean(runners.map((other) => Number(other.share > runner.share) + Number(other.share === runner.share) / 2)) * size - 0.5;
      const step = before[index].doubt / (before[index].doubt + 0.8);
      const seen = expectedScore(index + 1, size) + level;
      const worth = logs[index] - middle + crowd;
      const start = [day, packed.v, packed.s, packed.d, size, index + 1, runner.won, runner.share, pool > 0.5 && paid[index] > 0 ? round(paid[index] / pool, 4) : 0, round((hoped - index) / (size - 1), 3), runner.mark, packed.h, runner.weight,
        runner.jockey, runner.trainer, runner.tack, packed.c, Number(runner.share === best), runner.stall, packed.f, round((totalPower - values[index]) / (size - 1), 3)];
      book.set(runner.name, {
        n: record.n + 1, wins: record.wins + runner.won, edge: round(record.edge + runner.won - runner.share, 4),
        power: [round(values[index] + step * (seen - values[index]), 4), round(before[index].doubt * (1 - step), 4), day],
        market: round(record.market === null ? worth : 0.6 * record.market + 0.4 * worth, 4), starts: [...record.starts, start].slice(-KEPT_STARTS)
      });
    });
    return book;
  }

  // ---------------------------------------------------------------- yayınlanan defter: at başına bir satır, istenince çözülür
  const FIELDS = ['n', 'wins', 'edge', 'power', 'market', 'starts'];
  const packBook = (entries) => entries.map(([name, record]) => `${name}\t${JSON.stringify(FIELDS.map((field) => record[field]))}`).sort().join('\n');
  function openBook(text) {
    const lines = new Map(String(text || '').split('\n').filter(Boolean).map((line) => [line.slice(0, line.indexOf('\t')), line]));
    const fresh = new Map();
    const book = {
      get(name) {
        if (fresh.has(name)) return fresh.get(name);
        const line = lines.get(name);
        return line === undefined ? undefined : Object.fromEntries(JSON.parse(line.slice(line.indexOf('\t') + 1)).map((value, index) => [FIELDS[index], value]));
      },
      set(name, record) { fresh.set(name, record); return book; }
    };
    return book;
  }
  // days: [{ date, races: [kısa koşu] }] — yalnız `after`dan sonraki ve `before`dan önceki günler, gün sırasıyla işlenir. → işlenen son gün
  function learnDays(book, days, after, before) {
    let through = after;
    for (const day of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
      if (!(day.date > after) || !(day.date < before)) continue;
      for (const race of day.races) learn(book, dayOf(day.date), race);
      through = day.date;
    }
    return through;
  }

  // ---------------------------------------------------------------- at geçmişi sütunları
  // records: at başına defter kaydı ya da undefined · edge / finish: isim ve kulvar sayaçları (lib/foreign-history.js)
  // card: { race, horses, shares, logs, marks: { values, marked, center }, loads, keys } — bugünkü satırı kuran değerler
  function rowsOf(card, records, { edge, finish }) {
    const { race, horses, logs, marks, loads, keys } = card;
    const day = dayOf(race.date);
    const meanLog = mean(logs);
    const [venue, surface, distance, claim] = [fold(race.city || race.venue), surfaceOf(race), Number(race.distance) || 0, claimOf(race)];
    const power = records.map((record) => record?.power?.[0] ?? 0);
    const middle = mean(power);
    const spread = Math.sqrt(mean(power.map((value) => (value - middle) ** 2)));
    const place = ranks(horses, power, larger);
    const second = [...power].sort((a, b) => b - a)[1] ?? 0;
    const known = records.map((record) => record?.market).filter(Number.isFinite);
    const crowd = known.length ? mean(known) : 0;
    const worth = records.map((record) => (Number.isFinite(record?.market) ? record.market : crowd));
    const worthSpread = Math.sqrt(mean(worth.map((value) => (value - mean(worth)) ** 2)));
    const frac = (start) => 0.5 - (at(start, 'place') - 1) / Math.max(1, at(start, 'size') - 1);
    const shrunk = (starts, read, count) => { const list = starts.slice(-count); return list.length ? list.reduce((sum, start) => sum + read(start), 0) / (list.length + 1) : 0; };
    const over = (start) => Math.log(at(start, 'paid') || at(start, 'share'));
    return horses.map((horse, index) => {
      const record = records[index];
      const starts = record?.starts || [];
      const last = starts.at(-1);
      const same = starts.filter((start) => at(start, 'surface') === surface);
      const near = starts.filter((start) => Math.abs(at(start, 'distance') - distance) <= 200);
      const mark = marks.values[index];
      const recent = starts.slice(-5).map((start) => at(start, 'mark')).filter((value) => value > 0);
      const earlier = starts.slice(-6, -1).map((start) => at(start, 'mark')).filter((value) => value > 0);
      const trail = starts.slice(-4).map((start) => at(start, 'mark')).filter((value) => value > 0);
      const tack = new Set(Array.isArray(horse.tack) ? horse.tack : []);
      const worn = new Set(last ? at(last, 'tack').split(' ').filter(Boolean) : []);
      const lead = logs[index] - meanLog;
      const ifLast = (read) => (last ? Number(read(last)) : 0);
      const stallBefore = ifLast((start) => finish(`st:${at(start, 'venue')}|${at(start, 'surface')}|${bandOf(at(start, 'distance'))}|${Math.floor((3 * at(start, 'stall')) / at(start, 'field'))}`));
      const middleIndex = (trail.length - 1) / 2;
      return [
        record?.n || 0, record?.wins || 0, (record?.edge || 0) / Math.sqrt(1 + (record?.n || 0)), starts.slice(-3).reduce((sum, start) => sum + at(start, 'won') - at(start, 'share'), 0),
        ifLast(frac), shrunk(starts, frac, 3), starts.length ? Math.max(0, ...starts.slice(-5).map(frac)) : 0, shrunk(same, frac, 5), same.length, shrunk(near, frac, KEPT_STARTS), starts.filter((start) => at(start, 'venue') === venue).length,
        ifLast((start) => Math.log(at(start, 'share'))), ifLast(over), ifLast((start) => over(start) - Math.log(at(start, 'share'))), ifLast((start) => Math.log1p(day - at(start, 'day'))),
        ifLast((start) => (distance - at(start, 'distance')) / 400), ifLast((start) => (at(start, 'weight') > 0 ? loads[index] - at(start, 'weight') : 0)), ifLast((start) => at(start, 'jockey') === keys[index].j.slice(2)),
        ifLast((start) => edge(keys[index].j) - edge(`j:${at(start, 'jockey')}`)), ifLast((start) => at(start, 'trainer') === keys[index].t.slice(2)), ifLast((start) => at(start, 'surface') !== surface),
        power[index] - middle, (power[index] - middle) / (spread + 0.3), place[index], worth[index] - crowd, (worth[index] - crowd) / (worthSpread + 0.3), lead - (worth[index] - crowd),
        ifLast((start) => at(start, 'beat')), shrunk(starts, (start) => at(start, 'beat'), 3), starts.length ? Math.max(0, ...starts.slice(-5).map((start) => at(start, 'won') * -Math.log(at(start, 'share')))) : 0,
        ifLast((start) => at(start, 'favourite') && !at(start, 'won')), ifLast((start) => at(start, 'place') === 2), ifLast((start) => Number(claim > 0) - Number(at(start, 'claim') > 0)),
        ifLast((start) => (at(start, 'mark') > 0 && Number.isFinite(mark) ? mark - at(start, 'mark') : 0)), marks.marked[index] - (recent.length ? Math.max(...recent) : marks.marked[index]),
        ifLast((start) => (at(start, 'mark') > 0 && earlier.length ? at(start, 'mark') - Math.max(...earlier) : 0)), ifLast((start) => (at(start, 'fieldMark') > 0 && marks.center ? at(start, 'fieldMark') - marks.center : 0)),
        ifLast(() => [...tack].some((item) => !worn.has(item))), ifLast(() => [...worn].some((item) => !tack.has(item))),
        stallBefore, last ? finish(keys[index].st) - stallBefore : 0, ifLast((start) => edge(keys[index].t) - edge(`t:${at(start, 'trainer')}`)),
        1 / (1 + (record?.n || 0) + 0.5 * String(horse.form || horse.last6 || '').replace(/-/g, '').length), Number(starts.length > 0 && !same.length),
        Number(place[index] === 0), place[index] === 0 ? power[index] - second : 0,
        trail.length > 2 ? trail.reduce((sum, value, step) => sum + (step - middleIndex) * value, 0) / trail.reduce((sum, _value, step) => sum + (step - middleIndex) ** 2, 0) / 5 : 0, ifLast((start) => at(start, 'rivals'))
      ];
    });
  }

  function sequencesOf(card, records) {
    const { race, marks, loads, keys } = card;
    const day = dayOf(race.date);
    const [venue, surface, distance] = [fold(race.city || race.venue), surfaceOf(race), Number(race.distance) || 0];
    return records.map((record, index) => (record?.starts || []).slice(-STARTS).reverse().map((start, order) => {
      const [size, place, share, mark] = ['size', 'place', 'share', 'mark'].map((field) => at(start, field));
      const rated = mark > 0 && marks.center > 0;
      return [
        Math.log1p(day - at(start, 'day')) / 3 - 1.3, Math.log(share * size), at(start, 'won'), 1 - (2 * (place - 1)) / Math.max(1, size - 1), at(start, 'beat'), rated ? (mark - marks.center) / 10 : 0, Number(!rated),
        Number(at(start, 'surface') === surface), Number(at(start, 'venue') === venue), clip((distance - at(start, 'distance')) / 400, -3, 3), Number(at(start, 'jockey') === keys[index].j.slice(2)), (size - 9) / 4,
        at(start, 'weight') > 0 ? (at(start, 'weight') - loads[index]) / 4 : 0, at(start, 'paid') ? Math.log(at(start, 'paid') / share) : 0, at(start, 'stall') / Math.max(1, at(start, 'field') - 1) - 0.5, order / 4 - 1
      ];
    }));
  }

  return { VERSION, COLUMNS, INPUTS, KEPT_STARTS, STARTS, SURFACES, START, fold, nameOf, jockeyOf, horseKey, numberOf, mean, ranks, larger, smaller, programNumber, dayOf, surfaceOf, textOf, claimOf, bandOf, stallOrder, sharesOf, packRace, emptyBook, learn, packBook, openBook, learnDays, rowsOf, sequencesOf };
});
