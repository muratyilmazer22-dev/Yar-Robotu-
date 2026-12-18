// v319 — Kısa Vade (KV) ve Grup (G1–G3, A2–A3) uzman robotu.
//
// Kural seti:
//   • AGF, jokey uyumu ve mesafe/pist uyumu ağırlığı yüksek.
//   • %45+ AGF'li favoride banko kilidi güçlü (bankoAgf = 45).
//   • Dar ayaklarda MIN_FAVORITE_AGF = %10.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshStakes = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'stakes';
  const VERSION = 'v319';
  const SIDE_CAP = 4;
  const MIN_AGF = 10;
  const BANKO_AGF = 45;

  function matches(race) {
    return common.raceKind(race) === 'stakes';
  }

  function policy() {
    return {
      botId: ID,
      version: VERSION,
      minFavoriteAgf: MIN_AGF,
      thirdSlotMinAgf: MIN_AGF,
      sideSignalCap: SIDE_CAP,
      bankoAgf: BANKO_AGF,
      kaosAgf: 25,
      promoteThirdSlot: false,
      bankoModelRatio: 1.4
    };
  }

  function adjust(horse, race, context = {}) {
    const labels = [];
    let delta = 0;
    const market = common.featureOf(horse, 'market');
    const jockey = common.featureOf(horse, 'jockeyFit');
    const distance = common.featureOf(horse, 'distanceFit');
    const track = common.featureOf(horse, 'trackFit');
    if (market !== null) {
      delta += (market - 50) * 0.15;
      labels.push('Grup/KV piyasa ağırlığı');
    }
    if (jockey !== null) {
      delta += (jockey - 50) * 0.10;
      labels.push('Grup/KV jokey uyumu');
    }
    if (distance !== null) {
      delta += (distance - 50) * 0.05;
      labels.push('Grup/KV mesafe uyumu');
    }
    if (track !== null) {
      delta += (track - 50) * 0.05;
      labels.push('Grup/KV pist uyumu');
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
