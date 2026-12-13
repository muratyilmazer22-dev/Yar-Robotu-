(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceArchiveNumbering = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  function number(value) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }

  // A race is suspected when the program numbers are exactly 1..N and every result
  // repeats its finish position as the horse number. That is the old TJK CSV pattern:
  // the "At No" column was the finish order, not the program number.
  function suspected(race) {
    const programNumbers = (Array.isArray(race?.program?.runners) ? race.program.runners : [])
      .map((runner) => number(runner?.horseNumber ?? runner?.no));
    const results = (Array.isArray(race?.results?.runners) ? race.results.runners : [])
      .map((runner) => ({ number: number(runner?.horseNumber ?? runner?.no), place: number(runner?.finishPosition) }));
    if (programNumbers.length < 3 || results.length < 3) return false;
    if (programNumbers.some((value) => value === null) || results.some((entry) => entry.number === null || entry.place === null)) return false;
    const sequentialProgram = programNumbers.every((value, index) => value === index + 1);
    const finishOrderNumbers = results.every((entry) => entry.number === entry.place);
    return sequentialProgram && finishOrderNumbers;
  }

  // Eski TJK CSV'si program numarası sütununa bitiş sırasını yazmış. Ölçüm: bu satırlarda
  // özellikler isimle hizalı (kazanan AGF sahanın 2,01x'i; temiz satırlarda 2,06x), yani veri
  // gerçek — yalnız numara etiketi sonucu taşıyor. Numarayı isme göre yeniden vermek etiketi
  // nötrler: sonuç artık eşitlik kırıcıdan, arayüzden ve kupondan sızamaz.
  function repairFinishOrder(race) {
    if (!suspected(race)) return null;
    const program = race.program.runners;
    const results = race.results.runners;
    const normalize = (value) => String(value || '').toLocaleLowerCase('tr-TR').normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, ' ').trim();
    const order = program.map((horse, index) => ({ index, key: normalize(horse?.name) || `#${index}` }))
      .sort((left, right) => left.key.localeCompare(right.key, 'tr') || left.index - right.index);
    const newNumberOf = new Array(program.length);
    order.forEach((entry, position) => { newNumberOf[entry.index] = position + 1; });
    const oldToNew = new Map();
    program.forEach((horse, index) => {
      const old = number(horse?.horseNumber ?? horse?.no);
      if (old !== null) oldToNew.set(old, newNumberOf[index]);
      horse.horseNumber = newNumberOf[index];
      horse.no = newNumberOf[index];
    });
    for (const runner of results) {
      const old = number(runner?.horseNumber ?? runner?.no);
      const mapped = old !== null ? oldToNew.get(old) : null;
      if (mapped) {
        runner.horseNumber = mapped;
        runner.no = mapped;
      }
    }
    return { repaired: true, runners: program.length, numbering: 'finish_order' };
  }

  return { suspected, repairFinishOrder };
});
