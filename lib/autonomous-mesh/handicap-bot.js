// v319 — Handikap (H14–H22) uzman robotu.
//
// Kural seti:
//   • Sıklet avantajı 1.5x (weightFit sapmasının %50 fazlası yan sinyal).
//   • ≤54 kg + son 2 yarışın en az birinde tabela → +3.0.
//   • 3 atlı dar ayakta 3. slota ≤54 kg hafif at için MIN_FAVORITE_AGF = %5.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshHandicap = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'handicap';
  const VERSION = 'v319';
  const SIDE_CAP = 8;
  const MIN_THIRD_AGF = 5;
  const LIGHT_WEIGHT = 54;

  function matches(race) {
    return common.raceKind(race) === 'handicap';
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
      weightAdvantageMultiplier: 1.5,
      lightWeight: LIGHT_WEIGHT
    };
  }

  function adjust(horse, race, context = {}) {
    const labels = [];
    let delta = 0;
    const weight = common.weightOf(horse);
    const median = common.num(context.weightMedian);
    // Sıklet avantajı yalnız saha medyanının altındaki (gerçekten hafif) atlara uygulanır;
    // aksi hâlde handikap robotu tüm sahayı yeniden sıralayıp çekirdeği gürültüyle bozuyordu.
    const advantage = weight !== null && median !== null && weight <= median - 0.5;
    const weightFit = common.featureOf(horse, 'weightFit');
    if (weightFit !== null && advantage) {
      delta += (weightFit - 50) * 0.5;
      labels.push('Handikap sıklet avantajı (1.5x)');
    }
    if (weight !== null && weight <= LIGHT_WEIGHT && common.tableInLast2(horse)) {
      delta += 3.0;
      labels.push('≤54 kg + son 2 tabela');
    }
    return { delta: common.clamp(delta, -SIDE_CAP, SIDE_CAP), labels };
  }

  function thirdSlotScore(horse, race, context = {}) {
    const weight = common.weightOf(horse);
    if (weight === null || weight > LIGHT_WEIGHT) return null;
    const agfScore = common.marketScoreOf(horse, context.maxAgf) ?? 0;
    const table = common.tableInLast2(horse);
    return (table ? 20 : 0) + (LIGHT_WEIGHT - weight) * 8 + agfScore * 0.2;
  }

  function promoteThirdSlot(ranked, race, context = {}) {
    const policyValue = context.policy || policy();
    return common.promoteThirdSlot(
      ranked,
      (horse) => thirdSlotScore(horse, race, context),
      policyValue.thirdSlotMinAgf ?? MIN_THIRD_AGF
    );
  }

  return { id: ID, version: VERSION, matches, policy, adjust, thirdSlotScore, promoteThirdSlot };
});
