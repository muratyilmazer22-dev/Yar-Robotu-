// ============================================================================
// DO NOT MODIFY WITHOUT REGRESSION TEST
// Modül 1/3 · Veri Temizleme ve Doğrulama Katmanı (lib/engine/normalize.js)
// Bu dosya doğrudan değiştirilmez: verify-engine.test.js + lib/engine/normalize.test.js
// yeşil olmadan yapılan değişiklik kabul edilmez (lib/frozen-manifest.json).
// ============================================================================
//
// Sorumluluk: bülten at/koşu nesnelerini TEK bir sözleşmeye indirger.
//   * Eksik veri (null/undefined/'') ile gerçek sıfır (0) ASLA karıştırılmaz.
//   * Eksik özellik null kalır; puanlama katmanı ağırlığı yeniden normalize eder.
//   * Geçersiz sayı (NaN/Infinity) null'a çevrilir, 0'a değil.
//   * İlk kez koşan / geçmişi olmayan at "maiden" olarak işaretlenir ve nötr katsayı alır.
// Bu modül puan üretmez, sıralama yapmaz, bütçe görmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceEngineNormalize = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const NORMALIZER_VERSION = 'normalize-1.0.0';
  const NEUTRAL_SCORE = 50;

  function isMissing(value) {
    if (value === null || value === undefined) return true;
    if (typeof value === 'number') return !Number.isFinite(value);
    if (typeof value === 'string') return value.trim() === '';
    return false;
  }

  // Eksik veya geçersiz sayı null döner. 0 gerçek bir değerdir ve korunur.
  function toNumber(value) {
    if (isMissing(value)) return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function clamp(value, min, max) {
    const number = toNumber(value);
    if (number === null) return null;
    return Math.min(max, Math.max(min, number));
  }

  // AGF/oran bir yayın payıdır: 0 veya negatif "yayınlanmadı" demektir, "sıfır şans" değil.
  function toAgf(value) {
    const number = clamp(value, 0, 100);
    return number !== null && number > 0 ? number : null;
  }

  function toOdds(value) {
    const number = toNumber(value);
    return number !== null && number > 1 ? number : null;
  }

  // TJK "Son 6" hücresi zemin harfleri taşır (K/Ç/S). Harfler korunur; yalnız start sayısı
  // için rakamlar ayrıştırılır. '0' = koşmadı (ceza değil).
  function normalizeForm(value) {
    if (isMissing(value)) return null;
    return String(value).trim();
  }

  function formDigits(value) {
    const form = normalizeForm(value);
    return form ? form.replace(/[^0-9]/g, '') : '';
  }

  function careerStarts(horse) {
    const starts = toNumber(horse?.historicalStarts);
    if (starts !== null && starts > 0) return Math.round(starts);
    const digits = formDigits(horse?.form);
    if (!digits) return 0;
    // TJK "Son 6" hücresi en fazla 6 start basar; 6'dan az rakam varsa at o kadar koşmuştur.
    return digits.length < 6 ? digits.length : 6;
  }

  function normalizeHorse(horse, index = 0) {
    const source = horse && typeof horse === 'object' ? horse : {};
    const number = toNumber(source.number ?? source.horseNumber ?? source.no);
    const starts = careerStarts(source);
    const form = normalizeForm(source.form);
    const hasBestTime = !isMissing(source.bestTime);
    const hasHistory = starts > 0 || formDigits(source.form).length > 0 || hasBestTime;
    return {
      ...source,
      number: number !== null && number > 0 ? number : null,
      index,
      name: String(source.name || '').trim(),
      age: toNumber(source.age),
      weight: clamp(source.weight, 25, 80),
      handicapPoints: clamp(source.handicapPoints ?? source.hp, 0, 200),
      agf: toAgf(source.agf),
      odds: toOdds(source.odds ?? source.ganyan),
      form,
      bestTime: hasBestTime ? source.bestTime : null,
      startStall: toNumber(source.startStall ?? source.programStartNumber),
      careerStarts: starts,
      maiden: !hasHistory,
      hasHistory,
      // Eksik özellik null kalır; 0 yalnızca gerçekten sıfır olan değerlerde görünür.
      missingFields: ['handicapPoints', 'agf', 'odds', 'form', 'bestTime']
        .filter((field) => isMissing(source[field]))
    };
  }

  function normalizeRace(race, index = 0) {
    const source = race && typeof race === 'object' ? race : {};
    const horses = (Array.isArray(source.horses) ? source.horses : []).map((horse, horseIndex) => normalizeHorse(horse, horseIndex));
    const numbers = horses.map((horse) => horse.number).filter((number) => number !== null);
    const diagnostics = [];
    if (!horses.length) diagnostics.push('race_without_horses');
    if (new Set(numbers).size !== numbers.length) diagnostics.push('duplicate_horse_number');
    return {
      ...source,
      no: toNumber(source.no ?? source.raceNo),
      distance: clamp(source.distance, 600, 4000),
      surface: String(source.surface || '').trim(),
      horses,
      diagnostics,
      maidenCount: horses.filter((horse) => horse.maiden).length
    };
  }

  function normalizeRaces(races) {
    return (Array.isArray(races) ? races : []).map((race, index) => normalizeRace(race, index));
  }

  // Eksik veri raporu: hangi at hangi alanda veri taşımıyor (0 sayılmadı).
  function coverageOf(races) {
    const summary = { races: 0, horses: 0, maiden: 0, missing: {} };
    for (const race of normalizeRaces(races)) {
      summary.races += 1;
      for (const horse of race.horses) {
        summary.horses += 1;
        if (horse.maiden) summary.maiden += 1;
        for (const field of horse.missingFields) summary.missing[field] = (summary.missing[field] || 0) + 1;
      }
    }
    return summary;
  }

  return {
    NORMALIZER_VERSION,
    NEUTRAL_SCORE,
    isMissing,
    toNumber,
    toAgf,
    toOdds,
    clamp,
    normalizeForm,
    formDigits,
    careerStarts,
    normalizeHorse,
    normalizeRace,
    normalizeRaces,
    coverageOf
  };
});
