// ÖĞRENME VE KALİBRASYON DENETÇİSİ (window.RaceLearningAudit)
//
// Girilen sonuçların bir sonraki bültenin puanlamasına gerçekten ulaşıp ulaşmadığını denetler:
//   1. her sonucun kazananı, puanlamanın okuduğu at geçmişi dizininde o günkü birinciliğiyle var mı,
//   2. yanlış tek ve kaçan sürprizler kaç tane ve onlar da dizine girmiş mi,
//   3. ekrandaki bültende kaç atın geçmişi okunuyor,
//   4. canlı puan hangi ağırlığı kullanıyor, onay bekleyen aday var mı.
// Yalnız okur ve raporlar; ağırlık, puan ve kupon değiştirmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceLearningAudit = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'learning-audit-1.0.0';
  const RECENT_DAYS = 10;

  const dayOf = (outcome) => String(outcome?.date || outcome?.at || '').slice(0, 10);

  // Aynı koşunun ikinci analizinden gelen kayıt iki kez sayılmaz; yarış öncesi tahmin önceliklidir.
  function racesOf(outcomes) {
    const races = new Map();
    for (const outcome of Array.isArray(outcomes) ? outcomes : []) {
      const date = dayOf(outcome);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !outcome?.winnerName) continue;
      const key = `${date}|${String(outcome.city || '').toLocaleLowerCase('tr-TR')}|${Number(outcome.raceNo)}`;
      const previous = races.get(key);
      if (!previous || (previous.retrospective && !outcome.retrospective)) races.set(key, outcome);
    }
    return [...races.values()];
  }

  function audit({ outcomes, findStarts, currentRaces = [], pending = 0, model = {} } = {}) {
    const all = racesOf(outcomes);
    const days = [...new Set(all.map(dayOf))].sort().slice(-RECENT_DAYS);
    const recent = all.filter((outcome) => days.includes(dayOf(outcome)));
    const read = typeof findStarts === 'function' ? findStarts : () => [];
    const inIndex = (outcome) => read(outcome.winnerName).some((start) => start.date === dayOf(outcome) && Number(start.place) === 1);
    const missing = recent.filter((outcome) => !inIndex(outcome));
    const live = recent.filter((outcome) => !outcome.retrospective);
    const wrongSingles = live.filter((outcome) => outcome.singleCandidate === true && outcome.singleHit === false);
    const surprises = live.filter((outcome) => outcome.favoriteMiss === true && outcome.top3Hit === false);
    const horses = (Array.isArray(currentRaces) ? currentRaces : []).flatMap((race) => (race?.horses || []).map((horse) => ({ name: horse.name, date: String(race.date || '').slice(0, 10) })));
    const known = horses.filter((horse) => read(horse.name, horse.date).length > 0).length;
    return {
      version: VERSION,
      status: !recent.length ? 'empty' : missing.length || pending ? 'warn' : 'ok',
      days: days.length,
      races: recent.length,
      reflected: recent.length - missing.length,
      missing: missing.map((outcome) => ({ date: dayOf(outcome), city: outcome.city || '', raceNo: Number(outcome.raceNo) || null })),
      wrongSingles: wrongSingles.length,
      missedSurprises: surprises.length,
      errorsReflected: [...new Set([...wrongSingles, ...surprises])].every((outcome) => !missing.includes(outcome)),
      pending: Number(pending) || 0,
      current: { horses: horses.length, known },
      model: { source: model.source || 'base', candidate: model.candidate === true }
    };
  }

  function linesOf(report) {
    if (!report) return [];
    const lines = [];
    if (report.status === 'empty') {
      lines.push('Henüz denetlenecek sonuç yok; ilk sonucu girdiğinizde bir sonraki bültene ulaşıp ulaşmadığı burada yazar.');
    } else {
      lines.push(`Son ${report.days} sonuç günündeki ${report.races} koşudan ${report.reflected} tanesi puanlamanın okuduğu at geçmişinde.`);
      if (report.missing.length) lines.push(`Geçmişe girmeyen koşular: ${report.missing.slice(0, 5).map((race) => `${race.date} ${race.city} ${race.raceNo}. koşu`).join(', ')}${report.missing.length > 5 ? ` ve ${report.missing.length - 5} koşu daha` : ''}.`);
      const errors = report.wrongSingles + report.missedSurprises;
      if (errors) lines.push(`Yanlış tek: ${report.wrongSingles}, kaçan sürpriz: ${report.missedSurprises}. ${report.errorsReflected ? 'Bu koşular da geçmişe işlendi.' : 'Bir kısmı geçmişe girmedi.'}`);
    }
    if (report.pending) lines.push(`${report.pending} sonuç kaydı henüz okunamadı.`);
    if (report.current.horses) lines.push(`Ekrandaki bültende ${report.current.horses} attan ${report.current.known} tanesinin geçmişi okunuyor.`);
    lines.push(`Puan ağırlığı: ${report.model.source === 'base' ? 'sabit temel ağırlık' : 'kör testten geçmiş onaylı ağırlık'}.${report.model.candidate ? ' Bu cihazda öğrenilen aday ağırlık var; kör testten geçmeden puana girmez.' : ''}`);
    return lines;
  }

  return { VERSION, RECENT_DAYS, audit, linesOf };
});
