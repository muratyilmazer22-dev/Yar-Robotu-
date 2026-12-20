// v325.0 — R26 · PEDİGRİ (ORİJİN) VE MESAFE/PİST ROBOTU (PedigreeTrackBot).
//
// Maiden / Şartlı 1 veya ilk kez farklı mesafe/piste çıkan atlarda baba-anne hattının
// pist/mesafe yatkınlığını puanlar: +1.5 `ORİJİN_UYUMLU`.
// Kanıt yoksa sinyal YOKTUR. Saf modül: DOM/ağ/depolama/rastgelelik/saat yok.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshPedigreeTrack = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'pedigree-track';
  const VERSION = 'v325.0';
  const BONUS = 1.5;
  const DISTANCE_TOLERANCE = 400;

  function raceDistance(race) {
    if (common.num(race?.distance) !== null) return common.num(race.distance);
    const match = String(race?.distance || race?.title || '').match(/(\d{3,4})\s*m/i);
    return match ? Number(match[1]) : null;
  }

  function isEligible(horse, race) {
    // Kanıt yalnız OMNI geçmişi/idmanı ile gelir; veri yoksa robot nötr kalır.
    const omniContext = Boolean(horse?.omniWorkout) || (Array.isArray(horse?.previousRaces) && horse.previousRaces.length > 0);
    if (!omniContext) return false;
    const text = common.fold([race?.type, race?.raceType, race?.title, race?.raceClassLabel].filter((value) => typeof value === 'string').join(' '));
    if (/maiden|bakire|dhow/.test(text)) return true;
    if (/sartli\s*1\b/.test(text)) return true;
    if (horse?.firstTimeTrack === true) return true;
    const recent = Array.isArray(horse?.recentRaces) ? horse.recentRaces : (Array.isArray(horse?.previousRaces) ? horse.previousRaces : []);
    if (recent.length) {
      const last = recent[0];
      const currentDistance = raceDistance(race);
      const lastDistance = common.num(last?.distance);
      if (currentDistance !== null && lastDistance !== null && Math.abs(currentDistance - lastDistance) >= DISTANCE_TOLERANCE) return true;
      const currentSurface = common.fold(race?.surface || '');
      const lastSurface = common.fold(last?.surface || '');
      if (currentSurface && lastSurface && currentSurface !== lastSurface) return true;
    }
    return false;
  }

  function evidence(horse, race) {
    const trackFit = common.num(horse?.pedigreeTrackFit ?? horse?.pedigreeSurfaceFit ?? horse?.features?.pedigree);
    if (trackFit !== null && trackFit >= 60) return 'pedigree fit';
    const points = common.num(horse?.pedigreeSignals?.points);
    if (points !== null && points > 0) return 'pedigree signal';
    const ideal = common.num(horse?.pedigreeDosage?.idealDistance);
    const distance = raceDistance(race);
    if (ideal !== null && distance !== null && Math.abs(ideal - distance) <= DISTANCE_TOLERANCE) return 'ideal distance';
    if (horse?.sire && horse?.dam && horse?.pedigreeDosage && horse.pedigreeDosage.surfaceFit !== false) return 'sire/dam profile';
    return '';
  }

  function adjust(horse, race) {
    if (!isEligible(horse, race)) return { delta: 0, labels: [] };
    if (!evidence(horse, race)) return { delta: 0, labels: [] };
    return { delta: BONUS, labels: ['ORİJİN_UYUMLU'] };
  }

  return { id: ID, version: VERSION, adjust, isEligible, evidence };
});
