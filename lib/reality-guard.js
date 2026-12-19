// ============================================================================
// v322.0 — ROBOT 0 · SAF GERÇEKLİK BEKÇİSİ (window.RaceRealityGuard)
// ----------------------------------------------------------------------------
// Bültende/sonuçta olmayan hiçbir derece, AGF, oran veya hipodrom uydurulmaz.
// Kurallar:
//   * Sayısal alan ya geçerli ve aralık içinde, ya da null olmalı (0/NaN uydurma).
//   * 900+ yer tutucu oran (999.99) gerçek oran sayılmaz.
//   * Öğrenme/kalibrasyon önerisi için en az 3 tam gerçek yarış (kazanan + 2+ at).
// Saf modül: DOM, ağ, depolama, Math.random, saat YOKTUR.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceRealityGuard = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'reality-guard-1.0.0';
  const LABEL = 'GERÇEKLİK DOĞRULANDI · SIFIR UYDURMA';
  const MIN_REAL_RACES = 3;
  const RANGES = Object.freeze({
    agf: [0, 100],
    odds: [0.01, 900],
    weight: [25, 80],
    distance: [600, 4000],
    handicapPoints: [0, 200],
    s20: [0, 99]
  });

  function numeric(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : NaN;
  }

  function checkNumber(value, field, issues, context) {
    const number = numeric(value);
    if (number === null) return;
    if (Number.isNaN(number)) {
      issues.push(`${context} ${field} sayı değil (${value}).`);
      return;
    }
    const range = RANGES[field];
    if (range && (number < range[0] || number > range[1])) {
      issues.push(`${context} ${field} aralık dışı (${number}).`);
    }
  }

  function audit({ races = [], results = [] } = {}) {
    const issues = [];
    const list = Array.isArray(races) ? races : [];
    let runners = 0;
    for (const race of list) {
      const context = `${Number(race?.no) || '?'}. koşu`;
      checkNumber(race?.distance, 'distance', issues, context);
      for (const horse of Array.isArray(race?.horses) ? race.horses : []) {
        runners += 1;
        const horseContext = `${context} #${Number(horse?.number ?? horse?.horseNumber) || '?'}`;
        for (const field of ['agf', 'odds', 'weight', 'handicapPoints', 's20']) {
          checkNumber(horse?.[field], field, issues, horseContext);
        }
        const odds = numeric(horse?.odds);
        if (Number.isFinite(odds) && odds >= 900) {
          issues.push(`${horseContext} yer tutucu oran (${odds}) gerçek oran sayılamaz.`);
        }
      }
    }
    const realResults = (Array.isArray(results) ? results : []).filter((race) => {
      const horses = Array.isArray(race?.horses) ? race.horses : [];
      if (horses.length < 2) return false;
      return horses.some((horse) => Number(horse?.place ?? horse?.rank ?? horse?.finishPosition) === 1);
    });
    const ok = issues.length === 0;
    return {
      version: VERSION,
      ok,
      issues,
      races: list.length,
      runners,
      realResults: realResults.length,
      label: ok ? LABEL : 'GERÇEKLİK UYARISI · UYDURMA RİSKİ'
    };
  }

  // Öğrenme/kalibrasyon önerisi için en az 3 tam gerçek yarış ister.
  function canLearn({ outcomes = [], results = [] } = {}) {
    const rows = Array.isArray(outcomes) ? outcomes : [];
    const verified = rows.filter((row) => {
      const runners = Array.isArray(row?.program?.runners) ? row.program.runners : [];
      const winners = Array.isArray(row?.results?.runners)
        ? row.results.runners.filter((runner) => Number(runner?.finishPosition) === 1)
        : [];
      return runners.length >= 2 && winners.length === 1 && row?.resultOnly !== true;
    });
    const resultRaces = (Array.isArray(results) ? results : []).filter((race) => {
      const horses = Array.isArray(race?.horses) ? race.horses : [];
      return horses.length >= 2 && horses.some((horse) => Number(horse?.place ?? horse?.rank) === 1);
    });
    const complete = Math.max(verified.length, resultRaces.length);
    return {
      ok: complete >= MIN_REAL_RACES,
      completeRaces: complete,
      required: MIN_REAL_RACES,
      reason: complete >= MIN_REAL_RACES ? '' : `En az ${MIN_REAL_RACES} tam gerçek yarış gerekir; ${complete} var.`
    };
  }

  return { VERSION, LABEL, MIN_REAL_RACES, RANGES, audit, canLearn };
});
