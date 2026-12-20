// v325.0 — R23 · APARANTİ İNDİRİMİ VE HAFİF KİLO ROBOTU (ApprenticeWeightBot).
//
// • Handikap H13-H17'de AP indirimiyle 50-54 kg'a inen ve son yarışlarında tabela yapan
//   ata, 60+ kg rakiplerine karşı +2.0 `HAFİF_KİLO_TEHDİDİ`.
// • +1.50/+2.00 jokey fazla kilosu taşıyan ata tek at yasağı (`JOKEY_FAZLA_KİLOSU`).
//
// Saf modül: DOM/ağ/depolama/rastgelelik/saat yok.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshApprenticeWeight = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'apprentice-weight';
  const VERSION = 'v325.0';
  const BONUS = 2;

  function isHandicap(race) {
    const text = common.fold([race?.type, race?.raceType, race?.title, race?.raceClassLabel].filter((value) => typeof value === 'string').join(' '));
    const match = text.match(/handikap\s*(\d{1,2})/);
    return Boolean(match && Number(match[1]) >= 13 && Number(match[1]) <= 17);
  }

  function isApprentice(horse) {
    if (common.jockeyIsApprentice(horse)) return true;
    const text = common.fold([horse?.jockey, horse?.jockeyName, horse?.apprentice].filter((value) => typeof value === 'string').join(' '));
    return /\bap\b|apapranti|apranti/.test(text);
  }

  function recentTop3(horse) {
    const races = Array.isArray(horse?.recentRaces) ? horse.recentRaces : (Array.isArray(horse?.previousRaces) ? horse.previousRaces : []);
    if (races.length) {
      return races.slice(0, 3).some((row) => {
        const place = common.num(row?.finish ?? row?.place ?? row?.position);
        return place !== null && place >= 1 && place <= 3;
      });
    }
    const places = common.rawFormPlaces(horse).filter((value) => value !== null);
    return places.slice(-3).some((place) => place >= 1 && place <= 3);
  }

  function adjust(horse, race, ctx = {}) {
    const labels = [];
    let delta = 0;
    let preventSingle = false;
    const weight = common.weightOf(horse);
    const extra = common.num(horse?.weightExtra);
    if (extra !== null && extra >= 1.5) {
      preventSingle = true;
      labels.push('JOKEY_FAZLA_KİLOSU');
    }
    if (isHandicap(race) && isApprentice(horse) && weight !== null && weight >= 50 && weight <= 54 && recentTop3(horse)) {
      const rivals = (Array.isArray(ctx?.ranked) ? ctx.ranked : []).filter((unit) => unit !== horse);
      const heavyRival = rivals.some((unit) => (common.weightOf(unit) ?? 0) >= 60);
      if (heavyRival) {
        delta += BONUS;
        labels.push('HAFİF_KİLO_TEHDİDİ');
      }
    }
    if (!delta && !preventSingle) return { delta: 0, labels: [] };
    return {
      delta: common.clamp(delta, -BONUS, BONUS),
      labels,
      ...(preventSingle ? { preventSingle: true } : {})
    };
  }

  return { id: ID, version: VERSION, adjust, isHandicap, isApprentice };
});
