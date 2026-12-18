// v319 — Form/momentum robotu.
//
// Son 6 körlüğünü kapatır:
//   • Son yarış %40, sondan bir önceki %25, kalanlar %35 ağırlık.
//   • "9895", "7543" gibi yükselişte +3.5…+5.0; düşüşte −2.0…−4.0.
//   • "0" = 10. ve daha geri; "-" = yarış yok.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshForm = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'form-momentum';
  const VERSION = 'v319';
  const CAP = 8;

  function momentum(horse) {
    const places = common.rawFormPlaces(horse).filter((place) => place !== null);
    if (places.length < 2) return 0;
    const last = places[places.length - 1];
    const previous = places.slice(0, -1);
    const average = previous.reduce((sum, place) => sum + place, 0) / previous.length;
    return common.clamp((average - last) / 9, -1, 1);
  }

  function effectiveForm(horse) {
    const places = common.rawFormPlaces(horse).filter((place) => place !== null);
    if (!places.length) return null;
    const last = places[places.length - 1];
    const previous = places.slice(0, -1);
    const base = previous.length
      ? (10 - last) * 10 * 0.40
        + (10 - previous[previous.length - 1]) * 10 * 0.25
        + previous.slice(0, -1).reduce((sum, place) => sum + (10 - place) * 10, 0) / Math.max(1, previous.length - 1) * 0.35
      : (10 - last) * 10;
    const average = previous.length ? previous.reduce((sum, place) => sum + place, 0) / previous.length : last;
    const rising = Math.max(0, (average - last) * 3);
    return common.clamp(base + rising, 0, 100);
  }

  function adjust(horse) {
    const labels = [];
    let delta = 0;
    const core = common.formFeatureOf(horse);
    const weighted = common.weightedFormScore(horse);
    if (core !== null && weighted !== null) {
      delta += (weighted - core) * 0.25;
      if (Math.abs(weighted - core) >= 2) labels.push('Form ağırlıklı son yarış (%40/%25/%35)');
    }
    const effective = effectiveForm(horse);
    if (core !== null && effective !== null && effective > core) {
      delta += (effective - core) * 0.117;
      labels.push(`Efektif form ${Math.round(effective)}/100`);
    }
    const trend = momentum(horse);
    if (trend > 0.15) {
      delta += 3.5 + 1.5 * Math.min(1, (trend - 0.15) / 0.45);
      labels.push('Yükseliş ivmesi');
    } else if (trend < -0.15) {
      delta += -2.0 - 2.0 * Math.min(1, (-trend - 0.15) / 0.45);
      labels.push('Düşüş ivmesi');
    }
    return { delta: common.clamp(delta, -CAP, CAP), labels, effectiveForm: effective };
  }

  return { id: ID, version: VERSION, momentum, effectiveForm, adjust };
});
