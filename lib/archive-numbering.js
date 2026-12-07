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

  return { suspected };
});
