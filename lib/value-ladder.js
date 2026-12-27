// Değer merdiveni (v355) — "En verimli dağıtım" açıkken canlı kuponun adım sırası.
//
// Dondurulmuş merdivene (lib/coupon-ladder.js) DOKUNMAZ: tek (banko) kararını, tek at yasaklarını,
// kupon doğrulamasını ve bütçe matematiğini oradan alır; yalnız at sırasını ve adım listesini kurar.
//   1. Tek kararı aynen kalır. Tek ayağın lideri 1. sırada durur.
//   2. Öteki atlar AGF sırasıyla dizilir (eşitlikte ve AGF yoksa robotun sırası).
//   3. Tek yazılmayan her ayak önce 2 ata çıkar; tek at yasağı olanlar en önce.
//   4. Sonra sıradaki at, log(kapsam artışı) / log(kolon artışı) en yüksek olan ayağa yazılır.
//   5. Tek ayak ancak öteki ayaklarda yazılacak at kalmayınca açılır.
// Sıra bütçeyi hiç görmez ve sığmayan ilk adımda durulur: bütçe artınca at düşmez (KURAL A).
//
// AGF'si okunamayan ayak varsa, "Sürpriz" veya "Standart" kurgu modu seçiliyse ya da dağıtım anahtarı
// kapalıysa eski merdiven aynen çalışır. Ölçüm: docs/SURUM-GECMISI.md, v355.0.
// Saf modül: DOM / ağ / saat / rastgelelik yok; girdi seçimleri değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./coupon-ladder'));
  else root.RaceValueLadder = factory(root.RaceCouponLadder);
})(typeof globalThis === 'undefined' ? this : globalThis, function (base) {
  const VERSION = 'value-ladder-1.0.0';
  const MIN_AGF_MASS = 50;
  // AGF'si %0 veya boş at sıfır şanslı sayılmaz; yalnız dağıtım hesabında bu küçük payı alır.
  const FLOOR_AGF = 0.3;
  const FULL_FIELD_MAX = 6;

  const agfOf = (unit) => Math.max(0, Number(unit?.agf) || 0);
  const massOf = (pick) => (Array.isArray(pick?.ranked) ? pick.ranked : []).reduce((sum, unit) => sum + agfOf(unit), 0);

  function applies(picks, options = {}) {
    return options.fullFill === true && (options.mode || 'form') === 'form'
      && Array.isArray(picks) && picks.length > 0 && picks.every((pick) => massOf(pick) >= MIN_AGF_MASS);
  }

  function orderByMarket(ranked, single) {
    const list = ranked.map((unit, index) => ({ unit, index }));
    const head = single ? list.splice(0, 1) : [];
    list.sort((a, b) => agfOf(b.unit) - agfOf(a.unit) || a.index - b.index);
    return [...head, ...list].map(({ unit }) => unit);
  }

  function coverageOf(ranked) {
    const weights = ranked.map((unit) => Math.max(FLOOR_AGF, agfOf(unit)));
    const mass = weights.reduce((sum, value) => sum + value, 0);
    let total = 0;
    return weights.map((value) => { total += value; return total / mass; });
  }

  function stepsFor(legs, hard, floors, foreign) {
    const lengths = legs.map((pick) => pick.ranked.length);
    const coverage = legs.map((pick) => coverageOf(pick.ranked));
    const counts = legs.map(() => 1);
    const steps = [];
    const push = (index, stage) => {
      steps.push({ index, from: counts[index], to: counts[index] + 1, stage });
      counts[index] += 1;
    };
    const valueOf = (index) => Math.log(coverage[index][counts[index]] / coverage[index][counts[index] - 1])
      / Math.log((counts[index] + 1) / counts[index]);
    // Yabancı kart: en fazla 6 atlı ayakta tek at dışarıda bırakılmaz (N-1 → HEPSİ).
    const closeField = (index) => {
      if (foreign && lengths[index] <= FULL_FIELD_MAX && counts[index] >= 2 && counts[index] === lengths[index] - 1) push(index, 'all');
    };
    const raise = (targets, stage, close) => {
      for (;;) {
        let best = -1;
        for (let index = 0; index < legs.length; index += 1) {
          if (counts[index] < Math.min(targets[index], lengths[index]) && (best < 0 || valueOf(index) > valueOf(best))) best = index;
        }
        if (best < 0) return;
        push(best, stage);
        if (close) closeField(best);
      }
    };
    raise(hard, 'single-ban', false);
    raise(floors, 'floor', false);
    legs.forEach((_, index) => closeField(index));
    raise(lengths.map((length, index) => (floors[index] === 1 ? 1 : length)), 'value', true);
    raise(lengths, 'open', true);
    return steps;
  }

  function build(picks, options = {}) {
    const ladder = base.build(picks, options);
    if (!applies(picks, options)) return ladder;
    const floors = ladder.soft.map((count) => (count > 1 ? 2 : 1));
    const hard = ladder.hard.map((count) => (count > 1 ? 2 : 1));
    // Sıra robotun kendi sırasından kurulur (özel aday ve dar ayak süzmesi uygulanmadan).
    const legs = ladder.legs.map((pick, index) => ({ ...pick, ranked: orderByMarket(picks[index].ranked, floors[index] === 1) }));
    return { ...ladder, legs, hard, soft: floors, extras: [], steps: stepsFor(legs, hard, floors, options.foreign === true), valueOrder: true };
  }

  function plan(picks, budget, unit, options = {}) {
    if (options.ladder || !applies(picks, options) || picks.length !== 6) return base.plan(picks, budget, unit, options);
    return base.plan(picks, budget, unit, { ...options, ladder: build(picks, options) });
  }

  return { VERSION, applies, orderByMarket, build, plan };
});
