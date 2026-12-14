(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./support'));
  else root.RaceIntelCoupling = factory(root.RaceIntelSupport);
})(typeof globalThis === 'undefined' ? this : globalThis, function (support) {
  function officialGroup(horse) {
    return support.normalize(horse?.couplingGroup);
  }

  function officiallyCoupled(a, b) {
    const left = officialGroup(a);
    const right = officialGroup(b);
    return Boolean(left && right && left === right);
  }

  function member(horse) {
    return {
      number: horse?.horseNumber ?? horse?.number ?? horse?.no ?? null,
      name: String(horse?.name || '')
    };
  }

  function groupHorses(horses, keyOf) {
    const groups = new Map();
    for (const horse of horses) {
      const key = keyOf(horse);
      if (!key) continue;
      const list = groups.get(key) || [];
      list.push(horse);
      groups.set(key, list);
    }
    return groups;
  }

  // The official "[...] eküridir" line is already handled by the parser. This finds the pairs the
  // bulletin does not print: the same trainer or the same owner in one race.
  function hiddenCouplings(race) {
    const horses = (Array.isArray(race?.horses) ? race.horses : []).filter((horse) => horse && !horse.scratched);
    const groups = [];
    for (const [key, members] of groupHorses(horses, (horse) => support.normalize(horse?.trainer))) {
      if (members.length < 2) continue;
      const allOfficial = members.every((horse, index) => members.slice(index + 1).every((other) => officiallyCoupled(horse, other)));
      if (allOfficial) continue;
      groups.push({
        type: 'trainer',
        key,
        label: `Gizli eküri (aynı antrenör): ${members[0].trainer}`,
        horses: members.map(member)
      });
    }
    for (const [key, members] of groupHorses(horses, (horse) => support.normalize(horse?.owner))) {
      if (members.length < 2) continue;
      const allOfficial = members.every((horse, index) => members.slice(index + 1).every((other) => officiallyCoupled(horse, other)));
      if (allOfficial) continue;
      groups.push({
        type: 'owner',
        key,
        label: `Gizli eküri (aynı sahip): ${members[0].owner}`,
        horses: members.map(member)
      });
    }
    for (const [key, members] of groupHorses(horses, (horse) => support.surname(horse?.owner))) {
      if (members.length < 2) continue;
      const owners = new Set(members.map((horse) => support.normalize(horse?.owner)));
      if (owners.size < 2) continue;
      groups.push({
        type: 'owner-surname',
        key,
        label: `Sahip soyadı ortaklığı: ${key}`,
        horses: members.map(member)
      });
    }
    return groups.sort((a, b) => b.horses.length - a.horses.length || a.type.localeCompare(b.type));
  }

  return { hiddenCouplings, officialGroup, officiallyCoupled };
});
