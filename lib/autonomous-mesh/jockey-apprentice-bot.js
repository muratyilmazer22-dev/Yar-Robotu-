// v319 — Apranti jokey adını temizler; jockeyFit / jockeyPairFit körlüğünü açar.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshJockey = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'jockey-apprentice';
  const VERSION = 'v319';
  const CAP = 4;

  function adjust(horse) {
    const labels = [];
    let delta = 0;
    const apprentice = common.jockeyIsApprentice(horse);
    const weight = common.weightOf(horse);
    const jockey = common.featureOf(horse, 'jockeyFit');
    const pair = common.featureOf(horse, 'jockeyPairFit');
    if (apprentice) {
      delta += 1.0;
      labels.push(`Apranti: ${common.jockeyName(horse) || 'jokey'}`);
      if (jockey === null) { delta += 1.0; labels.push('Apranti jokey nötr taban'); }
    }
    if (apprentice && weight !== null && weight <= 54) {
      delta += 2.5;
      labels.push('Apranti Kilo Avantajı +2.5');
    } else if (weight !== null && weight <= 54) {
      delta += 1.5;
      labels.push('≤54 kg apranti kilo avantajı');
    }
    if (jockey !== null) delta += (jockey - 50) * 0.03;
    if (pair !== null) delta += (pair - 50) * 0.02;
    return { delta: common.clamp(delta, -CAP, CAP), labels };
  }

  return { id: ID, version: VERSION, adjust };
});
