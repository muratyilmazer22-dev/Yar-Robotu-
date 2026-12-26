// Yarış günü durumu (v348): bitmiş koşuları programa işler ve altılı havuzlarını ayırır.
//   Durum A: hiçbir koşu başlamadı → 1. ve 2. Altılı kurulur.
//   Durum B: gün sürüyor → bitmiş/başlamış ayağı olan altılı "Süresi Geçti / Tamamlandı";
//            kupon ve bütçe yalnız henüz koşulmamış altılıya gider.
//   Durum C: bütün koşular bitti → kupon yok, sonuç karşılaştırması.
// Saf modül: DOM / ağ / saat yok. Koşu nesneleri yalnız burada açıkça işaretlenir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceDay = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const EXPIRED_LABEL = 'Süresi Geçti / Tamamlandı';

  function fold(value) {
    return String(value ?? '').replace(/[İIı]/g, 'i').toLocaleLowerCase('tr-TR')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }

  const namesOf = (race) => new Set((race?.horses || []).map((horse) => fold(horse?.name)).filter(Boolean));

  function overlap(left, right) {
    const a = namesOf(left);
    const b = namesOf(right);
    const smaller = Math.min(a.size, b.size);
    if (!smaller) return 0;
    return [...a].filter((name) => b.has(name)).length / smaller;
  }

  function placeOf(horse) {
    const place = Number(horse?.place ?? horse?.rank);
    return Number.isInteger(place) && place > 0 ? place : null;
  }

  // Sonuç tablosu, atlarının en az yarısı ortak olan program koşusunu bitirir. Koşu numarası tek
  // başına yetmez: başka günün/hipodromun sonucu programa yazılmaz.
  function applyResults(races, resultRaces) {
    const applied = [];
    for (const result of Array.isArray(resultRaces) ? resultRaces : []) {
      const winner = (result?.horses || []).find((horse) => placeOf(horse) === 1);
      if (!winner) continue;
      const race = (Array.isArray(races) ? races : [])
        .map((entry) => ({ entry, share: overlap(entry, result) }))
        .filter(({ share }) => share >= 0.5)
        .sort((a, b) => b.share - a.share || Number(b.entry.no === result.no) - Number(a.entry.no === result.no))[0]?.entry;
      if (!race || race.finished) continue;
      const places = new Map(result.horses.map((horse) => [fold(horse.name), placeOf(horse)]));
      race.horses.forEach((horse) => {
        const place = places.get(fold(horse.name));
        if (place) { horse.place = place; horse.rank = place; }
      });
      race.finished = true;
      race.inProgress = false;
      race.resultApplied = true;
      applied.push(Number(race.no));
    }
    return applied.sort((a, b) => a - b);
  }

  function poolStatus(legs) {
    const list = Array.isArray(legs) ? legs : [];
    const finishedNos = list.filter((race) => race?.finished).map((race) => Number(race.no));
    const startedNos = list.filter((race) => race?.inProgress && !race.finished).map((race) => Number(race.no));
    return {
      expired: finishedNos.length + startedNos.length > 0,
      completed: list.length > 0 && finishedNos.length === list.length,
      finishedNos,
      startedNos,
      winners: list.filter((race) => race?.finished).map((race) => {
        const winner = (race.horses || []).find((horse) => placeOf(horse) === 1);
        return { no: Number(race.no), number: Number(winner?.number ?? winner?.horseNumber ?? winner?.no) || null, name: winner?.name || '' };
      })
    };
  }

  function dayStatus(races) {
    const list = Array.isArray(races) ? races : [];
    const finished = list.filter((race) => race?.finished).length;
    if (!list.length) return 'empty';
    if (finished === list.length) return 'finished';
    return finished || list.some((race) => race?.inProgress) ? 'partial' : 'open';
  }

  return { EXPIRED_LABEL, applyResults, poolStatus, dayStatus };
});
