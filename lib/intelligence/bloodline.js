(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./support'));
  else root.RaceIntelBloodline = factory(root.RaceIntelSupport);
})(typeof globalThis === 'undefined' ? this : globalThis, function (support) {
  function horseRef(race, horse) {
    return {
      raceNo: race?.no ?? null,
      number: horse?.horseNumber ?? horse?.number ?? horse?.no ?? null,
      name: String(horse?.name || ''),
      sire: String(horse?.sire || ''),
      dam: String(horse?.dam || '')
    };
  }

  function collect(races) {
    const entries = [];
    for (const race of Array.isArray(races) ? races : []) {
      for (const horse of Array.isArray(race?.horses) ? race.horses : []) {
        const sire = support.ancestorName(horse?.sire);
        const dam = support.ancestorName(horse?.dam);
        if (!sire && !dam) continue;
        entries.push({ sire, dam, ref: horseRef(race, horse) });
      }
    }
    return entries;
  }

  // Aynı bültende aynı baba + aynı anne = öz kardeş; yalnızca biri ortaksa yarı kardeş.
  // İsimler normalize edilir; ülke etiketleri ve noktalama farkı eşleşmeyi bozmaz.
  function siblings(races) {
    const entries = collect(races);
    const full = new Map();
    const paternal = new Map();
    const maternal = new Map();
    for (const entry of entries) {
      if (entry.sire && entry.dam) {
        const key = `${entry.sire}|${entry.dam}`;
        const list = full.get(key) || [];
        list.push(entry);
        full.set(key, list);
      }
      if (entry.sire) {
        const list = paternal.get(entry.sire) || [];
        list.push(entry);
        paternal.set(entry.sire, list);
      }
      if (entry.dam) {
        const list = maternal.get(entry.dam) || [];
        list.push(entry);
        maternal.set(entry.dam, list);
      }
    }
    const distinct = (list) => {
      const seen = new Map();
      for (const entry of list) {
        const key = support.normalize(entry.ref.name);
        if (key && !seen.has(key)) seen.set(key, entry);
      }
      return [...seen.values()];
    };
    const groups = [];
    for (const [key, list] of full) {
      const horses = distinct(list);
      if (horses.length < 2) continue;
      const [sire, dam] = key.split('|');
      groups.push({ type: 'full', label: 'Öz kardeş (aynı baba + anne)', sire, dam, horses: horses.map((entry) => entry.ref) });
    }
    const fullSets = groups.map((group) => new Set(group.horses.map((horse) => support.normalize(horse.name))));
    const coveredByFullGroup = (horses) => {
      const keys = horses.map((entry) => support.normalize(entry.ref.name));
      return fullSets.some((set) => keys.every((key) => set.has(key)) && set.size === new Set(keys).size);
    };
    for (const [sire, list] of paternal) {
      const horses = distinct(list);
      if (horses.length < 2 || coveredByFullGroup(horses)) continue;
      groups.push({ type: 'paternal', label: 'Yarı kardeş (aynı baba)', sire, dam: '', horses: horses.map((entry) => entry.ref) });
    }
    for (const [dam, list] of maternal) {
      const horses = distinct(list);
      if (horses.length < 2 || coveredByFullGroup(horses)) continue;
      groups.push({ type: 'maternal', label: 'Yarı kardeş (aynı anne)', sire: '', dam, horses: horses.map((entry) => entry.ref) });
    }
    return groups;
  }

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

  return { siblings, ancestorStats };
});
