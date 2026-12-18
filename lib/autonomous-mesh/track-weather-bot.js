// v319 — KGS, hipodrom, pist/hava, grup/rakip, s20 ve kulvar sinyallerini uyandırır.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshTrack = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'track-weather';
  const VERSION = 'v319';
  const CAP = 4;

  function adjust(horse, race) {
    const labels = [];
    let delta = 0;
    const kgs = common.num(horse?.daysSinceLastRace ?? horse?.kgs);
    if (kgs !== null) {
      if (kgs > 120) { delta -= 3; labels.push(`KGS ${kgs} gün`); }
      else if (kgs > 90) { delta -= 2; labels.push(`KGS ${kgs} gün`); }
      else if (kgs > 60) { delta -= 1; labels.push(`KGS ${kgs} gün`); }
      else if (kgs <= 30) { delta += 0.4; }
    }
    const s20 = common.num(horse?.s20);
    if (s20 !== null && s20 >= 18) { delta += 0.8; labels.push(`s20 ${s20}`); }
    const gate = common.num(horse?.startStall ?? horse?.programStartNumber);
    const distance = common.num(race?.distance) ?? 0;
    if (gate !== null) {
      if (gate >= 1 && gate <= 4) { delta += distance > 0 && distance <= 1400 ? 1.2 : 0.4; labels.push('İç kulvar'); }
      else if (gate >= 9) { delta -= distance > 0 && distance <= 1400 ? 1.0 : 0.4; labels.push('Dış kulvar'); }
    }
    for (const [key, weight, label] of [
      ['venueFit', 0.03, 'Hipodrom'], ['trackFit', 0.03, 'Pist'],
      ['weatherFit', 0.02, 'Hava'], ['groupFit', 0.03, 'Grup'],
      ['rivalFit', 0.02, 'Rakip']
    ]) {
      const value = common.featureOf(horse, key);
      if (value === null) continue;
      const contribution = (value - 50) * weight;
      if (Math.abs(contribution) >= 0.05) delta += contribution;
      if (Math.abs(contribution) >= 0.4) labels.push(`${label} ${Math.round(value)}`);
    }
    return { delta: common.clamp(delta, -CAP, CAP), labels };
  }

  return { id: ID, version: VERSION, adjust };
});
