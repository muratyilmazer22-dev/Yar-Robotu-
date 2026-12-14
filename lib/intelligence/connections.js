(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./support'));
  else root.RaceIntelConnections = factory(root.RaceIntelSupport);
})(typeof globalThis === 'undefined' ? this : globalThis, function (support) {
  function horseRef(race, horse) {
    return {
      raceNo: race?.no ?? null,
      number: horse?.horseNumber ?? horse?.number ?? horse?.no ?? null,
      name: String(horse?.name || '')
    };
  }

  // Jokey, antrenör ve sahip aynı soyadını taşıyorsa bu bir aile/ekip bağı olabilir. Kesin akrabalık
  // iddiası değildir; yalnızca bültendeki gerçek soyadı eşleşmesi raporlanır.
  function teamMatches(race) {
    const horses = Array.isArray(race?.horses) ? race.horses : [];
    const matches = [];
    for (const horse of horses) {
      const pairs = [
        ['jokey-antrenör', horse?.jockey, horse?.trainer],
        ['jokey-sahip', horse?.jockey, horse?.owner],
        ['antrenör-sahip', horse?.trainer, horse?.owner]
      ];
      for (const [type, left, right] of pairs) {
        if (!left || !right || support.samePerson(left, right)) continue;
        if (!support.sameSurname(left, right)) continue;
        matches.push({
          type,
          horse: horseRef(race, horse),
          left: String(left),
          right: String(right),
          surname: support.surnameDisplay(left) || support.surname(left)
        });
      }
    }
    return matches;
  }

  // Aynı bültende aynı soyadlı farklı jokeyler (kardeş jokey / aile ekibi olabilir).
  function bulletinSurnamePairs(races) {
    const bySurname = new Map();
    for (const race of Array.isArray(races) ? races : []) {
      for (const horse of Array.isArray(race?.horses) ? race.horses : []) {
        const jockey = String(horse?.jockey || '').trim();
        const key = support.surname(jockey);
        if (!key) continue;
        const entries = bySurname.get(key) || new Map();
        const nameKey = support.normalize(jockey);
        if (!entries.has(nameKey)) entries.set(nameKey, { jockey, horses: [] });
        entries.get(nameKey).horses.push(horseRef(race, horse));
        bySurname.set(key, entries);
      }
    }
    const pairs = [];
    for (const [surname, entries] of bySurname) {
      if (entries.size < 2) continue;
      pairs.push({
        surname,
        jockeys: [...entries.values()].map((entry) => entry.jockey),
        horses: [...entries.values()].flatMap((entry) => entry.horses)
      });
    }
    return pairs.sort((a, b) => b.horses.length - a.horses.length || a.surname.localeCompare(b.surname));
  }

  return { teamMatches, bulletinSurnamePairs };
});
