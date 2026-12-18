// v319 — İdman/Galop bağlayıcı robotu.
//
// Birleşik veya ayrı yapıştırılan İdman tablosunu at isimleriyle eşleştirir; 800m/400m
// derecesini hıza çevirir. Veri yoksa güvenli nötr 50 kullanır; çekirdek özelliği
// UYDURMAZ (workoutFit null kalır), yalnız sınırlı yan sinyal üretir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshWorkout = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'workout-linker';
  const VERSION = 'v319';
  const CAP = 4;

  function timeOf(horse) {
    return common.parseWorkoutTime(horse?.workoutTime ?? horse?.workout?.time ?? horse?.idman);
  }

  function distanceOf(horse) {
    const value = common.num(horse?.workoutDistance ?? horse?.workout?.distance ?? horse?.idmanDistance);
    return value && value > 0 ? value : null;
  }

  function fitOf(horse, context = {}) {
    const stored = common.workoutFitOf(horse);
    if (stored !== null) return stored;
    const seconds = timeOf(horse);
    const distance = distanceOf(horse);
    if (seconds === null || seconds <= 0 || distance === null) return 50;
    const speed = distance / seconds;
    const median = common.num(context.workoutMedianSpeed);
    if (median === null || median <= 0) return 50;
    return common.clamp(50 + ((speed - median) / median) * 50, 0, 100);
  }

  function adjust(horse, race, context = {}) {
    const fit = fitOf(horse, context);
    if (fit === 50) return { delta: 0, labels: [] };
    const delta = common.clamp((fit - 50) * 0.10, -CAP, CAP);
    return { delta, labels: delta ? [`İdman/galop hızı ${Math.round(fit)}/100`] : [] };
  }

  function link(races, workouts) {
    const rows = Array.isArray(workouts) ? workouts : [];
    const byName = new Map();
    for (const row of rows) {
      const name = common.cleanHorseName(row?.horseName ?? row?.name ?? row?.at ?? '');
      if (name) byName.set(common.fold(name), row);
    }
    let matched = 0;
    const output = (Array.isArray(races) ? races : []).map((race) => ({
      ...race,
      horses: (Array.isArray(race?.horses) ? race.horses : []).map((horse) => {
        const row = byName.get(common.fold(common.cleanHorseName(horse?.name ?? '')));
        if (!row) return horse;
        matched += 1;
        return {
          ...horse,
          workoutTime: row.time ?? row.workoutTime ?? horse.workoutTime,
          workoutDistance: common.num(row.distance ?? row.workoutDistance) ?? horse.workoutDistance,
          workoutFit: common.num(row.workoutFit ?? row.fit) ?? horse.workoutFit
        };
      })
    }));
    return { races: output, matched };
  }

  function medianSpeedOf(ranked) {
    const speeds = (Array.isArray(ranked) ? ranked : []).map((horse) => {
      const seconds = timeOf(horse);
      const distance = distanceOf(horse);
      return seconds && distance ? distance / seconds : null;
    }).filter((value) => value !== null);
    return common.fieldMedian(speeds);
  }

  return { id: ID, version: VERSION, timeOf, distanceOf, fitOf, medianSpeedOf, link, adjust };
});
