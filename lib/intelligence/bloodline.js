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

  // Aynı bültendeki (isteğe bağlı olarak tüm koşular) öz kardeş ve yarı kardeş eşleşmesi.
  // Öz kardeş: aynı baba + aynı anne. Yarı kardeş: yalnız baba veya yalnız anne aynı.
  // Eksik soy bilgisi eşleşme sayılmaz; uydurma kardeşlik üretilmez.
  // v337 — BÜLTEN BAŞINA TEK HESAP (açılış/donma onarımı). `siblings` her koşu için TÜM bülteni
  // tarar; 40 koşuluk kartta 40 kez aynı iş yeniden yapılıyordu (kardeş grubu büyükse O(n²)).
  // Girdi imzası (at adı/soy/hp/form/koşmaz) değişmediği sürece sonuç AYNEN döner.
  let siblingsMemo = null;
  function siblingsSignature(races) {
    const parts = [];
    for (const item of races) {
      parts.push(`${item?.no ?? item?.raceNo ?? ""}`);
      const horses = Array.isArray(item?.horses) ? item.horses : [];
      for (const horse of horses) {
        parts.push(`${horse?.horseNumber ?? horse?.number ?? horse?.no ?? ""}~${horse?.name || ""}~${horse?.sire || ""}~${horse?.dam || ""}~${horse?.handicapPoints ?? horse?.hp ?? ""}~${horse?.form || ""}~${horse?.scratched ? 1 : 0}`);
      }
    }
    return parts.join("|");
  }
  function siblings(race, options = {}) {
    const races = Array.isArray(options.allRaces) && options.allRaces.length
      ? options.allRaces
      : (Array.isArray(race) ? race : [race]);
    const memoizable = Boolean(options.allRaces);
    let signature = null;
    if (memoizable) {
      signature = siblingsSignature(races);
      if (siblingsMemo && siblingsMemo.races === races && siblingsMemo.signature === signature) return siblingsMemo.value;
    }
    const entries = [];
    for (const item of races) {
      const raceNo = item?.no ?? item?.raceNo ?? null;
      const horses = (Array.isArray(item?.horses) ? item.horses : []).filter((horse) => horse && !horse.scratched);
      for (const horse of horses) {
        const number = horse.horseNumber ?? horse.number ?? horse.no ?? null;
        const name = String(horse.name || '');
        const sire = support.ancestorName(horse.sire);
        const dam = support.ancestorName(horse.dam);
        if (!name) continue;
        entries.push({
          key: `${raceNo ?? ''}|${number ?? ''}|${support.normalize(name)}`,
          raceNo,
          number,
          name,
          sire: sire || null,
          dam: dam || null,
          hp: support.numeric(horse.handicapPoints ?? horse.hp),
          form: String(horse.form || '')
        });
      }
    }
    const fullGroups = new Map();
    const sireGroups = new Map();
    const damGroups = new Map();
    for (const entry of entries) {
      if (entry.sire && entry.dam) {
        const key = `${entry.sire}|${entry.dam}`;
        if (!fullGroups.has(key)) fullGroups.set(key, []);
        fullGroups.get(key).push(entry);
      }
      if (entry.sire) {
        if (!sireGroups.has(entry.sire)) sireGroups.set(entry.sire, []);
        sireGroups.get(entry.sire).push(entry);
      }
      if (entry.dam) {
        if (!damGroups.has(entry.dam)) damGroups.set(entry.dam, []);
        damGroups.get(entry.dam).push(entry);
      }
    }
    const fullSiblingsOf = new Map();
    for (const group of fullGroups.values()) {
      if (group.length < 2) continue;
      for (const entry of group) {
        fullSiblingsOf.set(entry.key, group.filter((other) => other.key !== entry.key));
      }
    }
    const halfSiblingsOf = new Map();
    for (const groups of [sireGroups, damGroups]) {
      for (const group of groups.values()) {
        if (group.length < 2) continue;
        for (const entry of group) {
          const others = group.filter((other) => other.key !== entry.key);
          if (!others.length) continue;
          if (!halfSiblingsOf.has(entry.key)) halfSiblingsOf.set(entry.key, []);
          halfSiblingsOf.get(entry.key).push(...others);
        }
      }
    }
    const provenDamLine = new Map();
    for (const entry of entries) {
      if (!entry.dam) continue;
      const siblings = entries.filter((other) => other.key !== entry.key && other.dam === entry.dam);
      const proven = siblings.filter((other) => (Number.isFinite(other.hp) && other.hp >= 65) || String(other.form || '').includes('1'));
      if (proven.length) provenDamLine.set(entry.key, proven);
    }
    const horses = entries.map((entry) => {
      const full = fullSiblingsOf.get(entry.key) || [];
      const half = (halfSiblingsOf.get(entry.key) || []).filter((other) => !full.some((fullEntry) => fullEntry.key === other.key));
      const proven = provenDamLine.get(entry.key) || [];
      return {
        raceNo: entry.raceNo,
        number: entry.number,
        name: entry.name,
        sire: entry.sire,
        dam: entry.dam,
        fullSiblings: full.map((other) => ({ raceNo: other.raceNo, number: other.number, name: other.name })),
        halfSiblings: half.map((other) => ({ raceNo: other.raceNo, number: other.number, name: other.name })),
        provenDamLine: proven.length > 0,
        provenSiblings: proven.map((other) => ({ raceNo: other.raceNo, number: other.number, name: other.name, hp: other.hp })),
        score: full.length ? 100 : half.length ? 70 : null
      };
    });
    const value = {
      horses,
      pairs: horses.filter((entry) => entry.score !== null).map((entry) => ({
        raceNo: entry.raceNo,
        number: entry.number,
        name: entry.name,
        type: entry.fullSiblings.length ? 'full' : 'half',
        siblings: entry.fullSiblings.length ? entry.fullSiblings : entry.halfSiblings,
        score: entry.score
      }))
    };
    if (memoizable) siblingsMemo = { races, signature, value };
    return value;
  }

  return { ancestorStats, siblings };
});
