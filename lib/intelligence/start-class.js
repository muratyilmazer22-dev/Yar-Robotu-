(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./support'), require('../start-experience'));
  else root.RaceIntelStart = factory(root.RaceIntelSupport, root.RaceStartExperience);
})(typeof globalThis === 'undefined' ? this : globalThis, function (support, startExperience) {
  const MAX_TRACKED = 6;
  const LOW_START_LIMIT = 2;

  // "Son 6 Y." prints the last finishing positions. With a real form column, zero digits means the
  // horse has never run; one or two digits means one or two career starts. Without a form column an
  // empty value is unknown, not a debut, so the caller passes hasFormColumn explicitly.
  //
  // TEK SAYAÇ: puan hattının rakam sayımı `lib/start-experience.js` `careerStarts`'tan gelir. "0" (10. ve
  // gerisi) bu hatta sayılmaz; ekrandaki gerçek start sayısı `actualStarts`'tır (bkz. lib/form-parser.js).
  function careerStarts(form, options) {
    const hasFormColumn = options?.hasFormColumn !== false;
    if (form === null || form === undefined) return { starts: null, capped: false, known: false };
    const shared = startExperience?.careerStarts?.(form);
    const starts = shared && shared.known ? Number(shared.starts) || 0 : 0;
    if (!starts) {
      return hasFormColumn ? { starts: 0, capped: false, known: true } : { starts: null, capped: false, known: false };
    }
    return { starts, capped: Boolean(shared?.capped), known: true };
  }

  function bucketOf(starts) {
    const count = support.numeric(starts);
    if (count === null) return { key: 'unknown', label: 'Start bilinmiyor', low: false };
    if (count === 0) return { key: 'debut', label: 'İlk Start (0 Yarış)', low: true };
    if (count <= LOW_START_LIMIT) return { key: 'low', label: `Az Yarışlı (${count} Start) · Orijin/İdman Ağırlıklı`, low: true };
    return { key: 'experienced', label: `${count}+ start`, low: false };
  }

  const COMPONENTS = [
    { key: 'market', label: 'piyasa', weight: 0.18 },
    { key: 'pedigree', label: 'orijin/kan hattı', weight: 0.22 },
    { key: 's20', label: 's20 hazırlık', weight: 0.16 },
    { key: 'jockey', label: 'jokey', weight: 0.14 },
    { key: 'trainer', label: 'antrenör', weight: 0.10 },
    { key: 'owner', label: 'sahip', weight: 0.06 },
    { key: 'team', label: 'ekip/aile bağı', weight: 0.06 },
    { key: 'draw', label: 'kulvar', weight: 0.08 }
  ];

  // Only the signals that really exist are used. Missing components are dropped and the remaining
  // weights are renormalised, so a debut horse is never punished for the past it cannot have.
  function fallbackScore(components) {
    const source = components || {};
    const available = COMPONENTS
      .map((component) => ({ ...component, value: support.numeric(source[component.key]) }))
      .filter((component) => component.value !== null);
    if (!available.length) return { score: null, coverage: 0, components: [] };
    const totalWeight = available.reduce((sum, component) => sum + component.weight, 0);
    const score = available.reduce((sum, component) => sum + component.value * component.weight, 0) / totalWeight;
    return {
      score: support.round1(score),
      coverage: Math.round((available.length / COMPONENTS.length) * 100),
      components: available.map((component) => ({
        key: component.key,
        label: component.label,
        value: support.round1(component.value),
        weight: Math.round((component.weight / totalWeight) * 100)
      }))
    };
  }

  function s20Score(s20, fieldStats) {
    const value = support.numeric(s20);
    if (value === null) return null;
    const median = support.numeric(fieldStats?.median);
    const upper = support.numeric(fieldStats?.upper);
    const lower = support.numeric(fieldStats?.lower);
    if (median === null) return support.clamp(50 + (value - 50) * 0.8, 0, 100);
    const spread = upper !== null && lower !== null && upper > lower ? upper - lower : 10;
    return support.clamp(50 + ((value - median) / spread) * 35, 0, 100);
  }

  function classify(horse, context) {
    const startsInfo = careerStarts(horse?.form, { hasFormColumn: context?.hasFormColumn !== false });
    const bucket = bucketOf(startsInfo.starts);
    const fallback = fallbackScore({
      market: context?.marketScore,
      pedigree: context?.pedigreeScore,
      s20: s20Score(horse?.s20, context?.s20Field),
      jockey: context?.jockeyScore,
      trainer: context?.trainerScore,
      owner: context?.ownerScore,
      team: context?.teamScore,
      draw: context?.drawScore
    });
    return {
      number: horse?.horseNumber ?? horse?.number ?? horse?.no ?? null,
      name: String(horse?.name || ''),
      starts: startsInfo.starts,
      capped: startsInfo.capped,
      known: startsInfo.known,
      key: bucket.key,
      label: bucket.label,
      low: bucket.low,
      fallback,
      note: bucket.low
        ? fallback.score === null
          ? 'Geçmiş yarış yok; orijin, idman, jokey/ekip ve kulvar verisi de bulunmadığı için puan üretilmedi.'
          : `Rozet/kupon sinyali ${fallback.score.toFixed(1)} · kapsam %${fallback.coverage} (${fallback.components.map((component) => component.label).join(', ')}). Çekirdeğe yalnızca sınırlı ilk-start katkısı olarak girer.`
        : ''
    };
  }

  return { MAX_TRACKED, LOW_START_LIMIT, COMPONENTS, careerStarts, bucketOf, fallbackScore, s20Score, classify };
});
