// v319 — Şartlı (1–5) uzman robotu.
//
// Kural seti:
//   • HP (rating) ve sınıf geçmişi ağırlığı yüksek.
//   • Dar ayaklarda MIN_FAVORITE_AGF = %10 KESİN kilidi (esneklik yok).
//   • 3. slot terfisi yok.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshConditional = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'conditional';
  const VERSION = 'v319';
  const SIDE_CAP = 4;
  const MIN_AGF = 10;

  function matches(race) {
    return common.raceKind(race) === 'conditional';
  }

  function policy() {
    return {
      botId: ID,
      version: VERSION,
      minFavoriteAgf: MIN_AGF,
      thirdSlotMinAgf: MIN_AGF,
      sideSignalCap: SIDE_CAP,
      bankoAgf: 35,
      kaosAgf: 25,
      promoteThirdSlot: false
    };
  }

  function adjust(horse, race, context = {}) {
    const labels = [];
    let delta = 0;
    const rating = common.featureOf(horse, 'rating');
    const classHistory = common.featureOf(horse, 'classHistory');
    if (rating !== null) {
      delta += (rating - 50) * 0.15;
      labels.push('Şartlı HP ağırlığı');
    }
    if (classHistory !== null) {
      delta += (classHistory - 50) * 0.15;
      labels.push('Şartlı sınıf geçmişi');
    }
    return { delta: common.clamp(delta, -SIDE_CAP, SIDE_CAP), labels };
  }

  function thirdSlotScore() {
    return null;
  }

  function promoteThirdSlot(ranked) {
    return ranked;
  }

  return { id: ID, version: VERSION, matches, policy, adjust, thirdSlotScore, promoteThirdSlot };
});
