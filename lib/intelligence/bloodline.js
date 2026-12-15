(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./support'));
  else root.RaceIntelBloodline = factory(root.RaceIntelSupport);
})(typeof globalThis === 'undefined' ? this : globalThis, function (support) {
  // Arşivdeki gerçek sonuçlardan baba / anne / kısrak babası pist-mesafe başarısı.
  function ancestorStats(horse, context, pedigreeHistory) {
    const index = context?.index;
    const details = support.safe(() => pedigreeHistory?.scoreLinesForHorse?.(index, horse, context, context?.date), null);
    const combined = details?.combined ?? support.safe(() => pedigreeHistory?.scoreForHorse?.(index, horse, context, context?.date), null);
    const combinedValue = combined === null || combined === undefined || combined === '' ? null : Number(combined);
    const feature = support.numeric(horse?.features?.pedigree);
    return {
      number: horse?.horseNumber ?? horse?.number ?? horse?.no ?? null,
      name: String(horse?.name || ''),
      sire: details?.sire || null,
      dam: details?.dam || null,
      damSire: details?.damSire || null,
      // combined is archive-only; feature is the live pedigree-dosage score. They are kept apart so
      // the screen never labels a neutral feature value as an archive result.
      combined: Number.isFinite(combinedValue) ? combinedValue : null,
      feature,
      available: Number.isFinite(combinedValue) || Boolean(details?.sire || details?.dam || details?.damSire)
    };
  }

  return { ancestorStats };
});
