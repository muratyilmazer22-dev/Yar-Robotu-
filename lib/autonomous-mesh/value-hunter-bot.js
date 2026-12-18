// v319 — Piyasa anomali robotu.
//
// Şişirilmiş sahte favorileri cezalandırır; piyasada gizli kalmış ama formu, idmanı veya
// pedigrisi güçlü sürprizleri (#11 TRANSİSTHOR gibi) pozitif değer sinyaliyle işaretler.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshValueHunter = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'value-hunter';
  const VERSION = 'v319';
  const CAP = 4;

  function valueScore(horse) {
    const form = common.weightedFormScore(horse) ?? common.formFeatureOf(horse);
    const fit = common.workoutFitOf(horse);
    const pedigree = common.featureOf(horse, 'pedigree');
    const places = common.rawFormPlaces(horse).filter((place) => place !== null);
    const momentum = places.length >= 2
      ? common.clamp((places.slice(0, -1).reduce((sum, place) => sum + place, 0) / (places.length - 1) - places[places.length - 1]) / 9, -1, 1)
      : 0;
    const momentumScore = 50 + momentum * 50;
    const parts = [[form, 0.35], [fit, 0.25], [pedigree, 0.20], [momentumScore, 0.20]].filter(([value]) => value !== null);
    if (!parts.length) return null;
    const total = parts.reduce((sum, [, weight]) => sum + weight, 0);
    return parts.reduce((sum, [value, weight]) => sum + value * weight, 0) / total;
  }

  function adjust(horse, race, context = {}) {
    const labels = [];
    let delta = 0;
    const agf = common.agfOf(horse);
    const rating = common.featureOf(horse, 'rating');
    const form = common.weightedFormScore(horse) ?? common.formFeatureOf(horse);
    const kgs = common.num(horse?.daysSinceLastRace);
    if (agf >= 35) {
      const risks = [form !== null && form < 35, rating !== null && rating < 35, kgs !== null && kgs > 90].filter(Boolean).length;
      if (risks >= 2) {
        delta -= 2.0 + risks;
        labels.push('Şişirilmiş favori riski');
      }
    }
    if (agf >= 4 && agf <= 9) {
      const value = valueScore(horse);
      if (value !== null && value >= 50) {
        delta += common.clamp((value - 50) * 0.10, 1.5, CAP);
        labels.push(`Gizli değer (${Math.round(value)}/100)`);
        // İşaret orchestrator tarafından atın üzerine yazılır; race mutasyona uğratılmaz.
      }
    }
    return { delta: common.clamp(delta, -CAP, CAP), labels };
  }

  function isValue(horse) {
    const agf = common.agfOf(horse);
    const value = valueScore(horse);
    return agf >= 4 && agf <= 9 && value !== null && value >= 50;
  }

  return { id: ID, version: VERSION, valueScore, isValue, adjust };
});
