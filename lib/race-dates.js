(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceDates = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  function dateInTurkey(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
    return Object.fromEntries(parts.filter((part) => part.type !== 'literal').map(({ type, value }) => [type, value]));
  }

  function shiftDate(isoDate, days) {
    const date = new Date(`${isoDate}T12:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  function todayInTurkey(now = new Date()) {
    const { year, month, day } = dateInTurkey(now);
    return `${year}-${month}-${day}`;
  }

  return { dateInTurkey, shiftDate, todayInTurkey };
});
