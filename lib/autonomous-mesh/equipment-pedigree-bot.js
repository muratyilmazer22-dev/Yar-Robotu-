// v319 — Takı ve pedigri sinyallerini uyandıran robot.
//
// v292'de ağırlığı 0 bırakılan sinyalleri (takı, pedigri, KGS, hipodrom, pist/hava,
// grup/rakip, s20) sınırlı yan sinyale çevirir. Hiçbir metrik artık tamamen kör değildir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshEquipmentPedigree = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'equipment-pedigree';
  const VERSION = 'v319';
  const CAP = 6;
  const WEIGHTS = { pedigree: 0.06 };

  function adjust(horse, race) {
    const labels = [];
    let delta = 0;
    for (const [key, weight] of Object.entries(WEIGHTS)) {
      const value = common.featureOf(horse, key);
      if (value === null) continue;
      const contribution = (value - 50) * weight;
      if (Math.abs(contribution) >= 0.05) {
        delta += contribution;
        if (Math.abs(contribution) >= 0.5) labels.push(`${key} ${Math.round(value)}`);
      }
    }
    const tack = common.tackCodes(horse);
    if (tack.some((code) => ['SGKR', 'ÖG', 'OG'].includes(code))) delta += 0.6;
    else if (tack.some((code) => ['KG', 'DB', 'SK'].includes(code))) delta += 0.4;
    if (tack.length) labels.push(`Takı: ${tack.join('/')}`);
    if (horse?.damSire) { delta += 0.3; labels.push('Anne babası hattı'); }
    const pedigree = common.featureOf(horse, 'pedigree');
    const starts = common.startsOf(horse);
    const kind = common.raceKind(race);
    if (pedigree !== null && pedigree > 50 && (kind === 'maiden' || starts <= 4)) {
      const bonus = common.clamp(2.0 + (pedigree - 50) * 0.03, 2.0, 3.5);
      delta += bonus;
      labels.push(`Pedigri katkısı +${bonus.toFixed(1)}`);
    }
    const tackFit = common.featureOf(horse, 'tackFit');
    if (tack.length && tackFit === null) {
      delta += 1.5;
      labels.push('Aktif donanım baz puanı +1.5');
    }
    return { delta: common.clamp(delta, -CAP, CAP), labels };
  }

  return { id: ID, version: VERSION, adjust };
});
