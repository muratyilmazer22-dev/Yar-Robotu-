// v322.0 — Robot 1: Otonom Kararsızlık ve Zamanlama Robotu.
// Dışarıdan verilen saate göre "Altın Pencere (2. AGF Oturmuş)" durumunu üretir.
// 1. Koşu saati geçtiyse 2. Altılı (3. Koşu) odağını önceliklendirir.
// Aynı yarışa tekrar kurgu üretildiğinde, önceki kurgudan düşen at hâlâ koşuyor ve
// AGF'si korunmuş/artmış ya da EİD ilk 2 içindeyse 1'e 1 takasla kupona geri kilitler.
// Saf modül: saat parametre olarak gelir; rastgelelik / ağ / DOM / depolama YOKTUR.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceMeshTiming = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const ID = 'timing';
  const VERSION = 'v322.0';
  const GOLDEN_MIN = 25;
  const GOLDEN_MAX = 45;

  function parseMinutes(value) {
    const match = /^(\d{1,2})[.:](\d{2})$/.exec(String(value || '').trim());
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours > 23 || minutes > 59) return null;
    return hours * 60 + minutes;
  }

  function raceMinutes(race) {
    return parseMinutes(race?.time || race?.startTime || race?.clock);
  }

  function windowState({ nowMinutes = null, races = [] } = {}) {
    const list = (Array.isArray(races) ? races : [])
      .map((race) => ({ race, minutes: raceMinutes(race) }))
      .filter((entry) => entry.minutes !== null)
      .sort((a, b) => a.minutes - b.minutes);
    if (!list.length || !Number.isFinite(Number(nowMinutes))) {
      return { active: false, goldenWindow: false, focus: 'first', minutesToNext: null, reason: 'saat/koşu saati yok' };
    }
    const now = Number(nowMinutes);
    const next = list.find((entry) => entry.minutes >= now) || null;
    const minutesToNext = next ? next.minutes - now : null;
    const goldenWindow = minutesToNext !== null && minutesToNext >= GOLDEN_MIN && minutesToNext <= GOLDEN_MAX;
    const firstStarted = list.length > 0 && list[0].minutes < now;
    return {
      active: true,
      goldenWindow,
      focus: firstStarted ? 'second' : 'first',
      minutesToNext,
      reason: goldenWindow
        ? `Altın Pencere · 2. AGF oturmuş (${minutesToNext} dk)`
        : firstStarted ? '1. koşu saati geçti; 2. Altılı odağı' : 'normal pencere'
    };
  }

  function number(value) {
    // Eksik veri 0 değildir (Number(null) === 0).
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function weakestIndex(selected, agfOf) {
    let index = 0;
    let weakest = Infinity;
    selected.forEach((horse, position) => {
      const score = (agfOf(horse) ?? 0) * 1000 + (number(horse?.score) ?? 0);
      if (score < weakest) {
        weakest = score;
        index = position;
      }
    });
    return index;
  }

  // previousPicks/currentPicks: legsToPicks çıktısı ({ no, ranked, count }).
  // raceState: Map<number, { scratched?: boolean }> (UI/orkestratörden gelir).
  function applyToPicks({ previousPicks = [], picks = [], raceState = null, agfOf = null } = {}) {
    const current = Array.isArray(picks) ? picks : [];
    const previous = Array.isArray(previousPicks) ? previousPicks : [];
    if (!current.length || !previous.length) return current;
    const agf = typeof agfOf === 'function' ? agfOf : (horse) => number(horse?.agf);
    const previousByNo = new Map(previous.map((pick) => [Number(pick?.no), pick]));
    const state = raceState instanceof Map ? raceState : new Map();
    let changes = 0;
    const next = current.map((pick) => {
      const before = previousByNo.get(Number(pick?.no));
      const count = Number(pick?.count) || 0;
      if (!before || count < 1) return pick;
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked.slice() : [];
      const selected = ranked.slice(0, count);
      const selectedNumbers = new Set(selected.map((horse) => Number(horse?.number ?? horse?.no)));
      const previousSelected = (Array.isArray(before?.ranked) ? before.ranked : []).slice(0, Number(before?.count) || 0);
      const dropped = previousSelected.filter((horse) => !selectedNumbers.has(Number(horse?.number ?? horse?.no)));
      for (const horse of dropped) {
        const horseNo = Number(horse?.number ?? horse?.no);
        const stateRow = state.get(Number(pick?.no)) || {};
        if (stateRow.scratched === true) continue;
        const currentHorse = ranked.find((entry) => Number(entry?.number ?? entry?.no) === horseNo) || horse;
        const beforeAgf = agf(horse);
        const afterAgf = agf(currentHorse);
        const preserved = beforeAgf !== null && afterAgf !== null && afterAgf >= beforeAgf * 0.98;
        const bestTimeTop2 = Number(currentHorse?.bestTimeRank ?? horse?.bestTimeRank) <= 2;
        if (!preserved && !bestTimeTop2) continue;
        const swapIndex = weakestIndex(selected, agf);
        const target = selected[swapIndex];
        if (!target) continue;
        const targetIndex = ranked.indexOf(target);
        const sourceIndex = ranked.indexOf(currentHorse);
        if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) continue;
        const swapped = ranked.slice();
        swapped[targetIndex] = currentHorse;
        swapped[sourceIndex] = target;
        pick.ranked = swapped;
        pick.timingSwap = `${Number(target?.number ?? target?.no)} -> ${horseNo}`;
        changes += 1;
        break;
      }
      return pick;
    });
    if (!changes) return current;
    next.timing = { version: VERSION, changes };
    return next;
  }

  return { id: ID, version: VERSION, parseMinutes, raceMinutes, windowState, applyToPicks, GOLDEN_MIN, GOLDEN_MAX };
});
