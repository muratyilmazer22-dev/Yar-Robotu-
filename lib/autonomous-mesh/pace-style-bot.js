// v325.0 — R22 · KOŞU İÇİ TEMPO VE STİL ROBOTU (PaceStyleBot).
//
// • Önde 3+ kaçak/lider at varsa tempo sertleşir: geriden gelen kapanışçılara +2.0
//   `TEMPO_AVANTAJI`.
// • Önde tek kaçak kalıyorsa o ata +2.0 `BEYAZ_BAYRAK_AYNA`.
//
// Stil verisi yoksa sinyal YOKTUR (uydurma yok). Saf modül: DOM/ağ/depolama/rastgelelik/saat yok.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshPaceStyle = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'pace-style';
  const VERSION = 'v325.0';
  const BONUS = 2;
  const analyses = new WeakMap();

  function styleText(horse) {
    return common.fold([
      horse?.runningStyle, horse?.paceStyle, horse?.style, horse?.pace,
      horse?.features?.runningStyle, horse?.features?.paceStyle, horse?.tempoRole
    ].filter((value) => typeof value === 'string').join(' '));
  }

  function roleOf(horse) {
    const text = styleText(horse);
    if (!text) return 'unknown';
    if (/front|kacak|lider|onde|one cikan|one-cikan/.test(text)) return 'front';
    if (/closer|sprinter|geriden|bekleyen|kapanis|hold|arkadan/.test(text)) return 'closer';
    if (/presser|takip|stalker|on grup/.test(text)) return 'presser';
    return 'unknown';
  }

  function raceAnalysis(race, ranked) {
    const key = Array.isArray(ranked) && ranked.length ? ranked : race;
    if (key && analyses.has(key)) return analyses.get(key);
    const list = Array.isArray(ranked) ? ranked : (race?.horses || []);
    const roles = new Map();
    let known = 0;
    let front = 0;
    for (const horse of list) {
      const role = roleOf(horse);
      roles.set(horse, role);
      if (role !== 'unknown') known += 1;
      if (role === 'front') front += 1;
    }
    const result = { known, front, roles };
    if (key) analyses.set(key, result);
    return result;
  }

  function adjust(horse, race, ctx = {}) {
    const analysis = raceAnalysis(race, ctx?.ranked);
    if (!analysis.known) return { delta: 0, labels: [] };
    const role = analysis.roles.get(horse) || roleOf(horse);
    const labels = [];
    let delta = 0;
    if (analysis.front >= 3 && role === 'closer') {
      delta += BONUS;
      labels.push('TEMPO_AVANTAJI');
    } else if (analysis.front === 1 && role === 'front') {
      delta += BONUS;
      labels.push('BEYAZ_BAYRAK_AYNA');
    }
    if (!delta) return { delta: 0, labels: [] };
    return { delta: common.clamp(delta, -BONUS, BONUS), labels };
  }

  return { id: ID, version: VERSION, adjust, roleOf, raceAnalysis };
});
