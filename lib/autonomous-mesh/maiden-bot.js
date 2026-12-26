// v319 — Maiden uzman robotu (/DHÖW yalnız katılım şartıdır, sınıfı değiştirmez).
//
// Kural seti (kullanıcı şartnamesi):
//   • maidenMaxStarts = 4  → 4 starta kadar "maiden profili" sayılır.
//   • Son yarış %60 ağırlıklı yükseliş bonusu: en fazla +3.5 puan.
//   • Galop yan sinyal tavanı ±8.0 (çekirdek ±4 tavanının üstünde, yalnız bu robot için).
//   • 3 atlı dar ayakta 3. slota iyi galoplu / yükselişteki at için MIN_FAVORITE_AGF = %4.
//
// Sınır: yalnız yan sinyal üretir; scoring.js ağırlıklarına dokunmaz.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshMaiden = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'maiden';
  const VERSION = 'v319';
  const MAX_STARTS = 4;
  const SIDE_CAP = 8;
  const RISING_BONUS = 3.5;
  const GALOP_BONUS = 4;
  const MIN_THIRD_AGF = 4;
  const THIRD_MIN_WORKOUT = 60;
  const THIRD_MIN_RISING = 0.15;

  function matches(race) {
    return common.raceKind(race) === 'maiden';
  }

  function policy() {
    return {
      botId: ID,
      version: VERSION,
      minFavoriteAgf: MIN_THIRD_AGF,
      thirdSlotMinAgf: MIN_THIRD_AGF,
      sideSignalCap: SIDE_CAP,
      bankoAgf: 35,
      kaosAgf: 25,
      promoteThirdSlot: true,
      maidenMaxStarts: MAX_STARTS,
      thirdSlotMinWorkout: THIRD_MIN_WORKOUT,
      thirdSlotMinRising: THIRD_MIN_RISING
    };
  }

  function profileScore(horse, maxAgf) {
    const parts = [
      [common.marketScoreOf(horse, maxAgf), 0.40],
      [common.formFeatureOf(horse), 0.15],
      [common.workoutFitOf(horse), 0.20],
      [common.featureOf(horse, 'pedigree'), 0.15],
      [common.featureOf(horse, 'jockeyFit'), 0.10]
    ].filter(([value]) => value !== null);
    if (!parts.length) return null;
    const totalWeight = parts.reduce((sum, [, weight]) => sum + weight, 0);
    return parts.reduce((sum, [value, weight]) => sum + value * weight, 0) / totalWeight;
  }

  function adjust(horse, race, context = {}) {
    const labels = [];
    let delta = 0;
    const rising = common.risingTrend(horse);
    if (rising > 0) {
      delta += RISING_BONUS * Math.min(1, rising / 0.4);
      labels.push('Maiden yükseliş bonusu');
    }
    const fit = common.workoutFitOf(horse);
    if (fit !== null) {
      delta += common.clamp((fit - 50) / 50, -1, 1) * GALOP_BONUS;
      labels.push('Maiden galop sinyali');
    }
    const starts = common.startsOf(horse);
    const last = common.lastPlace(horse);
    const workout = common.workoutOf(horse);
    const fastGalop = workout !== null ? workout.time <= 56.0 : fit !== null && fit >= 75;
    if (starts >= 3 && starts <= MAX_STARTS && (last === 4 || last === 5) && fastGalop) {
      delta += 4.5;
      labels.push('Yükselen Maiden Tay');
    }
    if (common.startsOf(horse) <= MAX_STARTS) {
      const profile = profileScore(horse, context.maxAgf);
      if (profile !== null && profile > 50) {
        delta += (profile - 50) * 0.25;
        labels.push('Maiden profili (≤4 start)');
      }
    }
    return { delta: common.clamp(delta, -SIDE_CAP, SIDE_CAP), labels };
  }

  function thirdSlotScore(horse, race, context = {}) {
    const fit = common.workoutFitOf(horse);
    const rising = common.risingTrend(horse);
    if (!((fit !== null && fit >= THIRD_MIN_WORKOUT) || rising >= THIRD_MIN_RISING)) return null;
    const agfScore = common.marketScoreOf(horse, context.maxAgf) ?? 0;
    return 0.55 * (fit ?? 50) + 0.25 * rising * 100 + 0.20 * agfScore;
  }

  function promoteThirdSlot(ranked, race, context = {}) {
    const policyValue = context.policy || policy();
    return common.promoteThirdSlot(
      ranked,
      (horse) => thirdSlotScore(horse, race, context),
      policyValue.thirdSlotMinAgf ?? MIN_THIRD_AGF
    );
  }

  return { id: ID, version: VERSION, matches, policy, adjust, profileScore, thirdSlotScore, promoteThirdSlot };
});
