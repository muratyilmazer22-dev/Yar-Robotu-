// v319 — Satış ve Yamak uzman robotu.
//
// Kural seti:
//   • Yamak: apranti başarı oranı 2x ağırlıklı (jockeyFit sapması ×0.30).
//   • Satış: KGS cezası sert (60/90/120 gün → −2/−4/−6).
//   • Satış 3 atlı dar ayakta 3. slota %5 AGF esnekliği açık.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshSales = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'sales';
  const VERSION = 'v319';
  const SIDE_CAP = 8;
  const SATIS_MIN_AGF = 5;
  const YAMAK_MIN_AGF = 10;

  function matches(race) {
    return common.raceKind(race) === 'sales';
  }

  function isYamak(race) {
    return /yamak/.test(common.raceText(race));
  }

  function policy(race) {
    const yamak = isYamak(race);
    return {
      botId: ID,
      version: VERSION,
      minFavoriteAgf: yamak ? YAMAK_MIN_AGF : SATIS_MIN_AGF,
      thirdSlotMinAgf: yamak ? YAMAK_MIN_AGF : SATIS_MIN_AGF,
      sideSignalCap: SIDE_CAP,
      bankoAgf: 35,
      kaosAgf: 25,
      promoteThirdSlot: !yamak,
      kgsRisk: yamak ? 120 : 60,
      kgsRiskAgf: yamak ? 25 : 30,
      apprenticeMultiplier: yamak ? 2 : 1
    };
  }

  function kgsOf(horse) {
    for (const value of [horse?.daysSinceLastRace, horse?.kgs, horse?.restDays]) {
      const number = common.num(value);
      if (number !== null && number >= 0) return number;
    }
    return null;
  }

  function adjust(horse, race, context = {}) {
    const labels = [];
    let delta = 0;
    const yamak = isYamak(race);
    const jockey = common.featureOf(horse, 'jockeyFit');
    if (yamak) {
      if (jockey !== null) {
        delta += (jockey - 50) * 0.30;
        labels.push('Yamak apranti başarısı (2x)');
      }
    } else {
      const kgs = kgsOf(horse);
      if (kgs !== null) {
        if (kgs > 120) {
          delta -= 6;
          labels.push('Satış KGS > 120 sert ceza');
        } else if (kgs > 90) {
          delta -= 4;
          labels.push('Satış KGS > 90 ceza');
        } else if (kgs > 60) {
          delta -= 2;
          labels.push('Satış KGS > 60 ceza');
        }
      }
    }
    return { delta: common.clamp(delta, -SIDE_CAP, SIDE_CAP), labels };
  }

  function thirdSlotScore(horse, race, context = {}) {
    if (isYamak(race)) return null;
    const fit = common.workoutFitOf(horse);
    const rising = common.risingTrend(horse);
    if (!((fit !== null && fit >= 55) || rising >= 0.15)) return null;
    const agfScore = common.marketScoreOf(horse, context.maxAgf) ?? 0;
    return 0.50 * (fit ?? 50) + 0.30 * rising * 100 + 0.20 * agfScore;
  }

  function promoteThirdSlot(ranked, race, context = {}) {
    const policyValue = context.policy || policy(race);
    if (!policyValue.promoteThirdSlot) return ranked;
    return common.promoteThirdSlot(
      ranked,
      (horse) => thirdSlotScore(horse, race, context),
      policyValue.thirdSlotMinAgf ?? SATIS_MIN_AGF
    );
  }

  return { id: ID, version: VERSION, matches, policy, adjust, thirdSlotScore, promoteThirdSlot };
});
