// Yarış Muhakeme Ortağı — RaceSnapshot kurucu (saf). Uygulama nesnelerinden yalnız bilinen alanları
// kopyalar ve sonucu dondurur; hiçbir girdiye yazmaz.
//
// Neden iki kaynak okunur: puanlama hattı gerçek 0'ı null yapabilir (AGF, HP). Puanlı atta değer yoksa
// ham attaki 0 korunur; ikisi de yoksa alan null kalır ve nedeni `nullReasons`'a yazılır.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./validate'), require('../../lib/form-parser'));
  else root.RaceReasoningSnapshot = factory(root.RaceReasoningValidate, root.RaceFormParser);
})(typeof globalThis === 'undefined' ? this : globalThis, function (validate, formParser) {
  const list = (value) => (Array.isArray(value) ? value : []);
  const blank = (value) => value === undefined || value === null || (typeof value === 'string' && /^[\s–—-]*$/.test(value));
  const toNumber = (value) => (typeof value === 'number' ? value : Number(String(value).trim().replace(',', '.')));
  // Geçerli aralık: 0 yalnız gerçekten ölçülebilen alanda değerdir (0 kilo ya da 0 Ganyan olmaz).
  const RANGE = Object.freeze({
    score: [-Infinity, Infinity], agf: [0, 100], odds: [1, 899.99], hp: [0, 200], kgs: [0, 5000], weightKg: [30, 90],
    workoutFit: [0, 100], trackFit: [0, 100], distanceFit: [0, 100], coverage: [0, 100], independentCoverage: [0, 100], rankWithoutMarket: [1, 100]
  });

  // İlk geçerli aday kazanır. `hints` yalnız neden belirtmek içindir, değer olarak alınmaz.
  function read(field, candidates, hints = []) {
    const [low, high] = RANGE[field];
    for (const value of candidates) {
      if (blank(value) || typeof value === 'boolean') continue;
      const number = toNumber(value);
      if (Number.isFinite(number) && number >= low && number <= high) return { value: Math.round(number * 1e4) / 1e4, reason: null };
    }
    const all = [...candidates, ...hints];
    if (all.some((value) => !blank(value))) return { value: null, reason: 'invalid' };
    return { value: null, reason: all.every((value) => value === undefined) ? 'absent' : 'empty' };
  }
  const text = (value) => (blank(value) || typeof value === 'object' ? null : String(value).trim());
  const amount = (value) => {
    const number = blank(value) ? NaN : toNumber(value);
    return Number.isFinite(number) && number >= 0 ? number : null;
  };
  const horseNo = (horse) => amount(horse?.number ?? horse?.horseNumber ?? horse?.no);

  // İki altılılı kartta ham AGF öteki havuza ait olabilir; bu durumda yalnız basılmış 0 kabul edilir.
  function rawAgf(raw) {
    const printed = list(raw?.agfValues).filter((value) => !blank(value)).map(toNumber);
    if (new Set(printed).size < 2) return raw?.agf;
    return printed.includes(0) ? 0 : undefined;
  }

  function horseOf(scored, raw) {
    const features = scored?.features || {};
    const fields = {
      score: read('score', [scored?.score]),
      agf: read('agf', [scored?.agf, rawAgf(raw)]),
      odds: read('odds', [scored?.odds, raw?.odds], [raw?.oddsRaw]),
      hp: read('hp', [scored?.handicapPoints, scored?.hp, raw?.handicapPoints, raw?.hp]),
      kgs: read('kgs', [scored?.daysSinceLastRace, raw?.daysSinceLastRace]),
      weightKg: read('weightKg', [scored?.weight, raw?.weight]),
      workoutFit: read('workoutFit', [features.workoutFit, scored?.workoutFit, raw?.workoutFit]),
      trackFit: read('trackFit', [features.trackFit]),
      distanceFit: read('distanceFit', [features.distanceFit]),
      coverage: read('coverage', [scored?.coverage]),
      independentCoverage: read('independentCoverage', [scored?.independentCoverage]),
      rankWithoutMarket: read('rankWithoutMarket', [scored?.reasoning?.withoutMarketRank])
    };
    const nullReasons = {};
    for (const [key, entry] of Object.entries(fields)) if (entry.value === null) nullReasons[key] = entry.reason;
    const form = [scored?.last6, scored?.form, raw?.last6, raw?.form];
    const last6 = form.map(text).find(Boolean) ?? null;
    const times = [scored?.workoutTime, raw?.workoutTime];
    const workoutTime = times.map(text).find(Boolean) ?? null;
    const reasonOf = (values) => (values.every((value) => value === undefined) ? 'absent' : 'empty');
    if (last6 === null) nullReasons.last6 = nullReasons.wins = reasonOf(form);
    if (workoutTime === null) nullReasons.workoutTime = reasonOf(times);
    const value = (key) => fields[key].value;
    return {
      no: horseNo(scored) ?? horseNo(raw), name: text(scored?.name) ?? text(raw?.name) ?? '',
      score: value('score'), scoreRank: null, agf: value('agf'), agfRank: null, odds: value('odds'), oddsRank: null,
      hp: value('hp'), kgs: value('kgs'), weightKg: value('weightKg'), last6,
      wins: last6 === null ? null : formParser.winCount(last6),
      workoutFit: value('workoutFit'), workoutTime, trackFit: value('trackFit'), distanceFit: value('distanceFit'),
      coverage: value('coverage'), independentCoverage: value('independentCoverage'), rankWithoutMarket: value('rankWithoutMarket'), nullReasons
    };
  }

  // Yalnız değeri olan atlar sıralanır; eşitlikte küçük at numarası öndedir.
  function rank(horses, source, target, direction) {
    horses.filter((horse) => horse[source] !== null)
      .sort((a, b) => direction * (a[source] - b[source]) || a.no - b.no)
      .forEach((horse, index) => { horse[target] = index + 1; });
    for (const horse of horses) if (horse[target] === null) horse.nullReasons[target] = horse.nullReasons[source];
  }

  // `lib/learning-engine.js` riskKey ile aynı anahtar: tür|pist|hipodrom.
  const fold = (value) => String(value ?? '').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'genel';

  const membersOf = (unit) => (list(unit?.members).length ? unit.members : [unit]);
  const numbersOf = (units) => [...new Set(units.flatMap(membersOf).map(horseNo).filter((value) => value !== null))];

  function legOf(pick) {
    const ranked = list(pick?.ranked);
    const units = Math.min(Math.max(0, Math.floor(amount(pick?.count) ?? 0)), ranked.length);
    return { raceNo: amount(pick?.no) ?? 0, units, selected: numbersOf(ranked.slice(0, units)), firstOut: ranked[units] ? horseNo(ranked[units]) : null, isSingle: units === 1 };
  }

  function hash(value) {
    const basis = JSON.stringify(value);
    let first = 0x811c9dc5;
    let second = 0x9e3779b9;
    for (let index = 0; index < basis.length; index += 1) {
      const code = basis.charCodeAt(index);
      first = Math.imul(first ^ code, 0x01000193) >>> 0;
      second = Math.imul(second ^ code, 0x85ebca6b) >>> 0;
    }
    return first.toString(16).padStart(8, '0') + second.toString(16).padStart(8, '0');
  }
  function freeze(value) {
    if (value && typeof value === 'object') Object.values(value).forEach(freeze);
    return Object.freeze(value);
  }

  // input: { races, rankedByRace: { [koşuNo]: puanlı atlar }, coupon, meta, singles, riskThresholds, capturedAt }
  // Her altılı için ayrı snapshot kurulur: kupondaki koşunun puan ve AGF'si o kuponun havuzundan okunur.
  function capture(source) {
    const input = source || {};
    const coupon = input.coupon && !input.coupon.error && list(input.coupon.picks).length ? input.coupon : null;
    const meta = input.meta || {};
    const pickByRace = new Map(list(coupon?.picks).map((pick) => [amount(pick?.no), pick]));
    const races = list(input.races).filter((race) => amount(race?.no) !== null).map((race) => {
      const no = amount(race.no);
      const pick = pickByRace.get(no);
      const scored = (pick ? list(pick.ranked).flatMap(membersOf) : list(input.rankedByRace?.[no])).filter((horse) => horse?.scratched !== true);
      const raws = list(race.horses).filter((horse) => horse && horse.scratched !== true);
      const rawByNo = new Map(raws.map((horse) => [horseNo(horse), horse]));
      const horses = (scored.length ? scored.map((horse) => horseOf(horse, rawByNo.get(horseNo(horse)))) : raws.map((horse) => horseOf(undefined, horse)))
        .filter((horse) => horse.no !== null);
      rank(horses, 'score', 'scoreRank', -1);
      rank(horses, 'agf', 'agfRank', -1);
      rank(horses, 'odds', 'oddsRank', 1);
      const type = text(race.type) ?? text(race.raceType) ?? '';
      const surface = text(race.surface);
      return { no, type, distance: amount(race.distance) || null, surface, riskKey: [meta.foreign === true ? 'foreign' : 'domestic', fold(type), fold(surface), fold(meta.city)].join('|'), fieldSize: horses.length, horses };
    });
    const keys = new Set(races.map((race) => race.riskKey));
    const singles = input.singles && amount(input.singles.total) > 0 && amount(input.singles.hits) !== null
      ? { hits: amount(input.singles.hits), total: amount(input.singles.total) } : null;
    const body = {
      meta: { date: text(meta.date) ?? '', city: text(meta.city) ?? '', foreign: meta.foreign === true, unitPrice: amount(meta.unitPrice) || null, budgetTL: amount(meta.budgetTL) || null },
      races,
      coupons: coupon ? [{
        ordinal: amount(coupon.ordinal) ?? 0, columns: amount(coupon.columns), totalTL: amount(coupon.total),
        budgetTL: amount(meta.budgetTL ?? coupon.budget) || null, legs: coupon.picks.map(legOf)
      }] : [],
      history: {
        singles,
        riskContexts: Object.entries(input.riskThresholds || {}).filter(([key]) => keys.has(key))
          .map(([key, row]) => ({ key, samples: amount(row?.samples) ?? 0, losses: amount(row?.losses) ?? 0 }))
          .sort((a, b) => (a.key < b.key ? -1 : 1))
      }
    };
    return freeze({ schema: validate.SNAPSHOT_SCHEMA, id: hash(body), capturedAt: text(input.capturedAt) ?? '', ...body });
  }

  return { capture };
});
