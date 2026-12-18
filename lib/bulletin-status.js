// v301 — Bülten doğrulama şeridi (canlı, analizden ÖNCE).
//
// Tek ekranda yapıştırılan metni üç açıdan denetler:
//   1) Kaç koşu / kaç at okundu,
//   2) İdman verisi varsa kaç koşu/atla eşleşti, eksik koşular,
//   3) Yarım kesilmiş kopyalama (son atın AGF/Ganyan verisi yok ya da son satır eksik sütunlu).
// Saf fonksiyonlar: ağ, DOM ve puanlama yok; script.js sonucu ekrana basar.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RaceBulletinStatus = factory();
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'v320.1';
  const PARTIAL_MAX_RACES = 5;

  // v320.1 — çift AGF devam satırı ve "yayınlanmış piyasa verisi" kuralı TEK KAYNAKTAN
  // (lib/parser-guard.js) okunur. Devam satırı (`%27(2)`) yarım at satırı değildir; yayınlanmış
  // bir AGF `%0` de veridir, yokluğu değil. Modül yoksa eski davranışa düşülür (çökme yok).
  function guardModule() {
    if (typeof module === 'object' && module.exports) {
      try { return require('./parser-guard.js'); } catch { return null; }
    }
    return (typeof globalThis === 'undefined' ? null : globalThis.RaceParserGuard) || null;
  }
  function isAgfContinuationLine(line) {
    return Boolean(guardModule()?.isAgfContinuationLine?.(line));
  }

  function num(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }
  function raceNumber(race, index) {
    const value = num(race?.no);
    return Number.isSafeInteger(value) && value > 0 ? value : index + 1;
  }
  function horseNumber(horse) {
    const value = Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  function hasMarket(horse) {
    const guard = guardModule();
    if (typeof guard?.hasPublishedMarket === 'function') return guard.hasPublishedMarket(horse);
    return (num(horse?.agf) ?? 0) > 0 || (num(horse?.odds) ?? 0) > 0;
  }

  function formatTruncation(entry) {
    return entry.horseNo
      ? `⚠️ Eksik kopyalama tespit edildi: ${entry.raceNo}. Koşu ${entry.horseNo} nolu atın verisi yarım!`
      : `⚠️ Eksik kopyalama tespit edildi: ${entry.raceNo}. Koşu son atın verisi yarım!`;
  }

  // Son/ilk atın piyasa verisi (AGF/Ganyan) yoksa satır yarım kopyalanmış olabilir. Yalnızca
  // sahanın en az bir atında piyasa verisi varken uyarır; AGF'si hiç olmayan kartı işaretlemez.
  // v320.1: "piyasa verisi var mı" kararı `parser-guard.hasPublishedMarket` ile verilir; çift
  // AGF'li kartta 2. Altılı AGF'si `%0` olan at (ya da 999.99 yer tutucu oranlı at) YAYINLANMIŞ
  // veri taşır, yarım kopyalanmış sayılmaz.
  function detectTruncations(races) {
    const list = Array.isArray(races) ? races : [];
    const found = [];
    const seen = new Set();
    list.forEach((race, index) => {
      const horses = Array.isArray(race?.horses) ? race.horses.filter(Boolean) : [];
      if (!horses.length) return;
      const no = raceNumber(race, index);
      const withMarket = horses.filter(hasMarket).length;
      // Saha fiyatlıysa son/ilk atın piyasa verisi eksikliği yarım kopyalama işaretidir.
      if (withMarket < 1) return;
      // Son satır (kopyalama genelde sonda kesilir) ve ilk satır (kopyalama baştan eksik
      // başlamışsa) ayrı ayrı denetlenir; aynı at iki kez raporlanmaz.
      for (const [position, horse] of [['last', horses[horses.length - 1]], ['first', horses[0]]]) {
        if (hasMarket(horse)) continue;
        const horseNo = horseNumber(horse);
        const key = `${no}|${horseNo ?? position}`;
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({ raceNo: no, horseNo, name: String(horse?.name || ''), message: '' });
      }
    });
    return found.map((entry) => ({ ...entry, message: formatTruncation(entry) }));
  }

  function dominantSeparator(text) {
    const sample = String(text || '').split(/\r?\n/).slice(0, 60);
    let best = null;
    let bestCount = 0;
    for (const separator of ['\t', '|', ';']) {
      const count = sample.reduce((sum, line) => sum + (line.split(separator).length - 1), 0);
      if (count > bestCount) { bestCount = count; best = separator; }
    }
    return bestCount >= 3 ? best : null;
  }

  // Metin düzeyi: son satır başlıktan belirgin dar ve at numarasıyla başlıyorsa yarım satır.
  // v320.1: çift AGF devam satırları (`%27(2)`) önce bir üstteki atın AGF hücresine katlanır;
  // kalan devam satırı hiçbir zaman "son satır" sayılmaz (yarım kopyalama değildir).
  function detectTruncatedTail(text, races) {
    const guard = guardModule();
    const merged = typeof guard?.mergeAgfContinuationLines === 'function'
      ? guard.mergeAgfContinuationLines(text)
      : String(text || '');
    const lines = merged.split(/\r?\n/).filter((line) => line.trim() && !isAgfContinuationLine(line));
    if (lines.length < 2) return [];
    const separator = dominantSeparator(merged);
    if (!separator) return [];
    const headerLine = lines.find((line) => line.split(separator).length >= 6);
    if (!headerLine) return [];
    const headerCells = headerLine.split(separator).length;
    const lastLine = lines[lines.length - 1];
    if (/^\s*\d{1,2}\s*[.)]\s*ko[sş]u/i.test(lastLine)) return [];
    const cells = lastLine.split(separator).length;
    if (cells >= headerCells - 2) return [];
    if (!/^\s*\d{1,2}\b/.test(lastLine)) return [];
    const raceNo = races.length ? raceNumber(races[races.length - 1], races.length - 1) : null;
    if (!raceNo) return [];
    const horseNo = Number((lastLine.match(/^\s*(\d{1,2})\b/) || [])[1]) || null;
    const entry = { raceNo, horseNo, name: '', message: '' };
    return [{ ...entry, message: formatTruncation(entry) }];
  }

  function inspect(input = {}) {
    const parsed = input.parsed && typeof input.parsed === 'object' ? input.parsed : {};
    // (Koşmaz) atlar okunmuş olsa da analiz/kupon havuzuna girmez; şerit de onları saymaz.
    const races = (Array.isArray(parsed.races) ? parsed.races : [])
      .map((race) => ({ ...race, horses: (Array.isArray(race?.horses) ? race.horses : []).filter((horse) => horse && horse.scratched !== true) }))
      .filter((race) => race.horses.length);
    const raceCount = races.length;
    const horseCount = races.reduce((sum, race) => sum + race.horses.length, 0);
    const partial = raceCount > 0 && raceCount <= PARTIAL_MAX_RACES;
    const partialLabel = partial ? `Kısmi Program Modu (${raceCount} Koşu Analiz Edildi)` : "";

    const workoutSummary = input.workoutSummary && typeof input.workoutSummary === 'object' ? input.workoutSummary : null;
    const workoutText = String(input.workoutText || '').trim();
    const workout = workoutText
      ? {
        present: true,
        foreign: Boolean(workoutSummary?.foreign),
        rows: Number(workoutSummary?.rows) || 0,
        races: Number(workoutSummary?.races) || 0,
        horses: Number(workoutSummary?.horses) || 0,
        totalRaces: raceCount,
        missingRaces: []
      }
      : { present: false, foreign: false, rows: 0, races: 0, horses: 0, totalRaces: raceCount, missingRaces: [] };
    if (workout.present && !workout.foreign) {
      const matched = new Set(Array.isArray(workoutSummary?.matchedRaces) ? workoutSummary.matchedRaces.map(Number) : []);
      workout.missingRaces = races
        .map((race, index) => raceNumber(race, index))
        .filter((no) => !matched.has(Number(no)));
    }

    const truncations = detectTruncations(races);
    for (const entry of detectTruncatedTail(input.bulletinText, races)) {
      const duplicate = truncations.some((item) => item.raceNo === entry.raceNo && (item.horseNo ?? null) === (entry.horseNo ?? null));
      if (!duplicate) truncations.push(entry);
    }

    const workoutMissing = workout.present && !workout.foreign
      ? workout.missingRaces.map((raceNo) => ({ raceNo, message: `⚠️ İdman eksik: ${raceNo}. koşu bulunamadı` }))
      : [];

    return {
      version: VERSION,
      raceCount,
      horseCount,
      partial,
      partialLabel,
      workout,
      truncations,
      workoutMissing,
      hasTruncation: truncations.length > 0
    };
  }

  return { VERSION, PARTIAL_MAX_RACES, inspect, detectTruncations, detectTruncatedTail, formatTruncation };
});
