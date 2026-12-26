// Uzun ara (KGS) — TEK KAYNAK (v348).
//
// Aynı atın arası önceden beş ayrı yerde (analiz kalkanı, pist/hava robotu, satış robotu, mikro
// sinyal robotu, v309 maiden profili) ayrı ayrı cezalandırılıyordu. Artık puan yalnız burada
// hesaplanır ve bir kez, analiz kalkanında uygulanır. Taze galop uzun ara riskini siler: at
// koşmamış ama çalışmıştır. Arşivde uzun aradan dönenler kendi AGF'lerinden kötü koşmadığı
// (61-120 gün: 1,07 kat) için ceza küçük tutulur.
// Saf modül; girdi değiştirilmez. Kupon tarafı aynı eşiği `isNarrowLegRisk` ile okur.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceRestPolicy = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'rest-policy-1.0.0';
  const LONG_REST = 60;
  const VERY_LONG_REST = 120;
  const FRESH_WORKOUT_DAYS = 14;
  const GOOD_WORKOUT = 60;
  const STRONG_AGF = 25;
  const POINTS = Object.freeze({ long: -1, extended: -2, veryLong: -3 });

  function finite(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function daysOf(horse, race) {
    for (const value of [horse?.daysSinceLastRace, horse?.kgs, horse?.restDays, race?.kgs, race?.daysSinceLastRace]) {
      const days = finite(value);
      if (days !== null && days >= 0) return days;
    }
    return null;
  }

  // Son 14 günde ortalamanın üstünde galop: hazır dönüş.
  function hasFreshWorkout(horse) {
    const fit = finite(horse?.workoutFit ?? horse?.features?.workoutFit);
    const age = finite(horse?.workoutRecencyDays ?? horse?.workoutDetail?.recencyDays);
    return fit !== null && fit >= GOOD_WORKOUT && age !== null && age <= FRESH_WORKOUT_DAYS;
  }

  function evaluate(horse, race) {
    const days = daysOf(horse, race);
    if (days === null || days <= LONG_REST) return { days, points: 0, label: '', ready: false };
    const rounded = Math.round(days);
    if (hasFreshWorkout(horse)) return { days, points: 0, label: `KGS ${rounded} gün · taze galopla hazır dönüş`, ready: true };
    const points = days >= VERY_LONG_REST ? POINTS.veryLong : days > 90 ? POINTS.extended : POINTS.long;
    return { days, points, label: `KGS ${rounded} gün kondisyon cezası`, ready: false };
  }

  function isNarrowLegRisk(horse, race) {
    const days = daysOf(horse, race);
    const agf = finite(horse?.agf);
    return days !== null && days >= VERY_LONG_REST && agf !== null && agf < STRONG_AGF && !hasFreshWorkout(horse);
  }

  return { VERSION, LONG_REST, VERY_LONG_REST, FRESH_WORKOUT_DAYS, GOOD_WORKOUT, STRONG_AGF, POINTS, daysOf, hasFreshWorkout, evaluate, isNarrowLegRisk };
});
