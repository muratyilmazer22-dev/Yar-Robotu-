// v324.0 — R20 · SON 6 YARIŞ BAĞLAM VE AFFETME ROBOTU (Last6ContextBot).
//
// • Bağlamlı form: son yarış x1.0, 2. x0.85, 3. x0.70, 4-6. x0.50.
// • DISTANCE_SURFACE_FORGIVENESS: son 3 yarıştaki kötü dereceler (7/8/9/0) farklı pist,
//   uyumsuz mesafe (±400 m), üst yaş grubu veya yeni şehir yüzünden ise o yarışların form
//   cezası sıfırlanır ve [YANILTICI_FORM] üretilir.
// • WEIGHT_DELTA_TRACKER: önceki yarışına göre 3+ kg düşen veya Handikap'ta saha medyanının
//   3+ kg altında ve formda olan ata [KİLO_AVANTAJI] +2.5.
//
// Bağlam verisi yoksa affetme yapılmaz; uydurma yoktur.
// Saf modül: DOM / ağ / depolama / rastgelelik / saat YOKTUR.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshLast6Context = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'last6-context';
  const VERSION = 'v324.0';
  const CAP = 4;
  const WEIGHTS = Object.freeze([1.0, 0.85, 0.70, 0.50, 0.50, 0.50]);
  const FORGIVEN_PLACES = new Set([7, 8, 9, 10]);
  const DISTANCE_TOLERANCE = 400;
  const WEIGHT_BONUS = 2.5;
  const WEIGHT_DROP = 3;

  function number(value) { return common.num(value); }

  function recentRacesOf(horse) {
    for (const value of [horse?.recentRaces, horse?.previousRaces, horse?.history, horse?.startsHistory]) {
      if (Array.isArray(value) && value.length) {
        return value.filter((row) => row && typeof row === 'object')
          .slice()
          .sort((a, b) => String(b?.date || '').localeCompare(String(a?.date || '')));
      }
    }
    return null;
  }

  function placeOf(row) {
    return number(row?.finish ?? row?.place ?? row?.position ?? row?.rank);
  }

  function contextMismatch(horse, race, index, start) {
    if (!start) {
      return horse?.surfaceChange === true || horse?.distanceChange === true
        || horse?.ageGroupChange === true || horse?.newCity === true || horse?.trackChange === true;
    }
    const currentSurface = common.fold(race?.surface || '');
    const startSurface = common.fold(start?.surface || '');
    if (currentSurface && startSurface && currentSurface !== startSurface) return true;
    const currentDistance = number(race?.distance);
    const startDistance = number(start?.distance);
    if (currentDistance !== null && startDistance !== null && Math.abs(currentDistance - startDistance) >= DISTANCE_TOLERANCE) return true;
    const currentAge = common.fold(race?.ageGroup || race?.age || '');
    const startAge = common.fold(start?.ageGroup || start?.age || '');
    if (currentAge && startAge && currentAge !== startAge) return true;
    const currentCity = common.fold(race?.city || '');
    const startCity = common.fold(start?.city || '');
    if (currentCity && startCity && currentCity !== startCity) return true;
    return start?.forgiven === true;
  }

  function contextualForm(horse, race) {
    const races = recentRacesOf(horse);
    const places = common.rawFormPlaces(horse);
    const newestFirst = places.slice().reverse();
    let total = 0;
    let weight = 0;
    let forgiven = 0;
    for (let index = 0; index < newestFirst.length && index < WEIGHTS.length; index += 1) {
      const place = newestFirst[index];
      if (place === null) continue;
      const start = races && races[index] ? races[index] : null;
      const bad = FORGIVEN_PLACES.has(place);
      const forgivenStart = bad && index < 3 && contextMismatch(horse, race, index, start);
      if (forgivenStart) { forgiven += 1; continue; }
      total += (10 - Math.min(10, place)) * 10 * WEIGHTS[index];
      weight += WEIGHTS[index];
    }
    const score = weight ? total / weight : null;
    return { score, forgiven, starts: newestFirst.length };
  }

  function isHandicap(race) {
    return /handikap/.test(common.fold([race?.type, race?.raceType, race?.title].filter((v) => typeof v === 'string').join(' ')));
  }

  function inForm(horse) {
    const places = common.rawFormPlaces(horse).filter((value) => value !== null);
    if (!places.length) return false;
    return places.slice(-3).some((place) => place <= 3);
  }

  function adjust(horse, race, ctx = {}) {
    const form = contextualForm(horse, race);
    const core = common.formFeatureOf(horse);
    const labels = [];
    let delta = 0;

    if (form.score !== null && core !== null) {
      delta += (form.score - core) * 0.12;
    }
    if (form.forgiven > 0) {
      delta += Math.min(2.5, 1 + 0.5 * (form.forgiven - 1));
      labels.push('YANILTICI_FORM');
    }

    const currentWeight = common.weightOf(horse);
    const previousWeight = number(horse?.previousWeight ?? horse?.lastWeight);
    const explicitDrop = previousWeight !== null && currentWeight !== null ? previousWeight - currentWeight : null;
    const declaredDrop = number(horse?.weightDrop ?? horse?.weightDelta);
    const drop = explicitDrop !== null ? explicitDrop : declaredDrop;
    if (drop !== null && drop >= WEIGHT_DROP) {
      delta += WEIGHT_BONUS;
      labels.push('KİLO_AVANTAJI');
    } else {
      const median = number(ctx?.weightMedian);
      if (isHandicap(race) && inForm(horse) && currentWeight !== null && median !== null
        && median - currentWeight >= WEIGHT_DROP) {
        delta += WEIGHT_BONUS;
        labels.push('KİLO_AVANTAJI');
      }
    }

    const bounded = common.clamp(delta, -CAP, CAP);
    if (!bounded && !labels.length) return { delta: 0, labels: [] };
    return { delta: bounded, labels };
  }

  function report(horse, race) {
    const form = contextualForm(horse, race);
    return { id: ID, version: VERSION, contextualForm: form.score === null ? null : Math.round(form.score * 10) / 10, forgiven: form.forgiven };
  }

  return { id: ID, version: VERSION, CAP, WEIGHTS, contextualForm, adjust, report };
});
