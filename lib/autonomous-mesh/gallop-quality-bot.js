// v325.0 — R25 · İDMAN VE GALOP KALİTE ROBOTU (GallopQualityBot).
//
// OMNI_PASTE_PARSER'ın `omniWorkout.times` verisini kullanır. İngiliz/Arap eşikleri:
// 600m < 37.00 / 41.00 sn, 400m < 24.00 / 26.50 sn. Eşiği geçen ata +1.5 `GALOP_POZİTİF`.
// İdman verisi yoksa nötr (0). Saf modül: DOM/ağ/depolama/rastgelelik/saat yok.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshGallopQuality = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'gallop-quality';
  const VERSION = 'v325.0';
  const BONUS = 1.5;

  function breedOf(horse, race) {
    return common.fold([
      horse?.breed, horse?.origin, horse?.pedigree?.breed,
      race?.breed, race?.origin, race?.raceType
    ].filter((value) => typeof value === 'string').join(' '));
  }

  function timesOf(horse) {
    const workout = horse?.omniWorkout || horse?.workoutBulletin || horse?.workout || null;
    const times = workout?.times && typeof workout.times === 'object' ? workout.times : {};
    const read = (key) => common.num(times[key] ?? horse?.[key] ?? workout?.[key]);
    return { 600: read(600), 400: read(400), 800: read(800) };
  }

  function adjust(horse, race) {
    const times = timesOf(horse);
    if (times[600] === null && times[400] === null && times[800] === null) return { delta: 0, labels: [] };
    const arabic = /arap|arab/.test(breedOf(horse, race));
    const limit600 = arabic ? 41 : 37;
    const limit400 = arabic ? 26.5 : 24;
    const positive = (times[600] !== null && times[600] > 0 && times[600] < limit600)
      || (times[400] !== null && times[400] > 0 && times[400] < limit400);
    if (!positive) return { delta: 0, labels: [] };
    return { delta: BONUS, labels: ['GALOP_POZİTİF'] };
  }

  return { id: ID, version: VERSION, adjust, timesOf };
});
