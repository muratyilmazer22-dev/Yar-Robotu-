(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RaceRankingWatch = factory();
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  function numberOrNull(value) {
    // Eksik veri 0 değildir (Number(null) === 0).
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function snapshotRaces(races) {
    return (Array.isArray(races) ? races : [])
      .map((race) => ({
        no: numberOrNull(race?.no),
        top: (Array.isArray(race?.horses) ? race.horses : []).slice(0, 6).map((horse, index) => ({
          rank: index + 1,
          number: numberOrNull(horse?.number),
          name: String(horse?.name || ''),
          jockey: String(horse?.jockey || ''),
          agf: numberOrNull(horse?.agf)
        }))
      }))
      .filter((race) => Number.isSafeInteger(race.no));
  }

  function diffSnapshots(previous, current) {
    const previousByRace = new Map((Array.isArray(previous) ? previous : []).map((race) => [race.no, race]));
    const changes = [];
    for (const race of Array.isArray(current) ? current : []) {
      const oldRace = previousByRace.get(race.no);
      if (!oldRace) continue;
      const oldByNumber = new Map((oldRace.top || []).map((horse) => [horse.number, horse]));
      for (const horse of race.top || []) {
        const old = oldByNumber.get(horse.number);
        if (!old) continue;
        const reasons = [];
        if (old.rank !== horse.rank) reasons.push(`sıra ${old.rank} → ${horse.rank}`);
        if (old.jockey !== horse.jockey && horse.jockey) reasons.push(`jokey ${old.jockey || '—'} → ${horse.jockey}`);
        if (old.agf !== null && horse.agf !== null && Math.abs(old.agf - horse.agf) >= 1) {
          reasons.push(`AGF %${old.agf} → %${horse.agf}`);
        }
        if (reasons.length) {
          changes.push({
            raceNo: race.no,
            number: horse.number,
            name: horse.name,
            oldRank: old.rank,
            newRank: horse.rank,
            reasons
          });
        }
      }
    }
    return { changed: changes.length > 0, changes };
  }

  function formatWarning(diff) {
    if (!diff?.changed || !Array.isArray(diff.changes) || !diff.changes.length) return '';
    const first = diff.changes.slice(0, 3).map((change) => {
      const horse = Number.isSafeInteger(change.number) && change.number > 0 ? `#${change.number} ` : '';
      return `${change.raceNo}. koşu ${horse}${change.name} (${change.reasons.join(', ')})`;
    });
    const rest = diff.changes.length > first.length ? ` · +${diff.changes.length - first.length} değişiklik` : '';
    return `Veri Güncellemesi Nedeniyle Sıralama Değişti: ${first.join(' · ')}${rest}. Kupon, güncel sıralamaya göre yeniden hesaplandı.`;
  }

  // Tarihi okunamayan yapıştırma bugünün tarihiyle saklanır; iki farklı kart aynı
  // tarih/hipodrom anahtarına düşünce "sıralama değişti" uyarısı başka kartın atlarıyla
  // üretiliyordu. İsim örtüşmesi düşükse karşılaştırma yapılmaz.
  function snapshotOverlap(previous, current) {
    const names = (snapshot) => new Set((Array.isArray(snapshot) ? snapshot : [])
      .flatMap((race) => (Array.isArray(race?.top) ? race.top : []))
      .map((horse) => String(horse?.name || '').toLocaleLowerCase('tr-TR').trim())
      .filter(Boolean));
    const a = names(previous);
    const b = names(current);
    if (!a.size || !b.size) return 0;
    let shared = 0;
    for (const name of a) if (b.has(name)) shared += 1;
    return shared / Math.min(a.size, b.size);
  }

  function sameCard(previous, current, threshold = 0.5) {
    return snapshotOverlap(previous, current) >= threshold;
  }

  return { snapshotRaces, diffSnapshots, formatWarning, snapshotOverlap, sameCard };
});
