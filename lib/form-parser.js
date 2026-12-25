// Merkezi "Son 6" (form) ayrıştırıcısı — TEK KAYNAK (izole, saf, deterministik).
//
// TJK bülteninde "Son 6 Y." hücresi en SOLDAKİ hane EN ESKİ, en SAĞDAKİ hane EN SON
// koşudur. Örnek: "322111" → en eski 3, en son 1. Eski kodlarda bazı katmanlar dizinin
// ilk iki hanesini "en yeni" sayıyordu; bu yüzden formu iyileşen at ceza, kötüleşen at
// bonus alabiliyordu. Bu modül yönü tek yerde tanımlar:
//   placesOf()      → soldan sağa (en eski → en son)
//   newestFirst()   → en son → en eski
//   weightedScore() → en son koşuya en yüksek ağırlık + küçük örneklem düzeltmesi
//   trend()         → 'up' (iyileşen) / 'down' (kötüleşen) / 'flat'
// "0" koşmadı/start almadı demektir; 10. sıra DEĞİLDİR ve forma girmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RaceFormParser = factory();
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'form-parser-1.0.0';
  const MAX_STARTS = 6;
  // En son koşu 1.0; geriye doğru azalan ağırlık (en çok 6 koşu).
  const RECENCY_WEIGHTS = Object.freeze([1, 0.85, 0.7, 0.55, 0.45, 0.4]);
  // Küçük örneklem düzeltmesi: n gözlemde ağırlık n/(n+2). 1 startlı at 6 startlı
  // istikrarlı atın önüne geçemez.
  const SAMPLE_PRIOR = 2;
  // Trend bandı: bitiriş sırası farkı bu değerin altındaysa "yatay".
  const TREND_BAND = 0.75;

  function clamp(value, lo = 0, hi = 100) {
    return Math.max(lo, Math.min(hi, value));
  }

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  function rawDigits(value) {
    if (value === null || value === undefined || value === '') return [];
    return String(value).replace(/[^0-9]/g, '').slice(0, MAX_STARTS).split('').map(Number);
  }

  // Soldan sağa (en eski → en son), yalnız 1-9 bitirişleri.
  function placesOf(value) {
    return rawDigits(value).filter((place) => place >= 1 && place <= 9);
  }

  // En son → en eski.
  function newestFirst(value) {
    return placesOf(value).slice().reverse();
  }

  // En son `count` koşu (en son → en eski).
  function lastPlaces(value, count = 2) {
    const size = Math.max(1, Math.floor(Number(count) || 1));
    return newestFirst(value).slice(0, size);
  }

  function startCount(value) {
    return placesOf(value).length;
  }

  function winCount(value) {
    return placesOf(value).filter((place) => place === 1).length;
  }

  // Bitiriş sırası → 0-100 alt puan (1. = 100, 9. = 11,1).
  function placeScore(place) {
    const numeric = Number(place);
    if (!Number.isFinite(numeric) || numeric < 1 || numeric > 9) return null;
    return ((10 - numeric) / 9) * 100;
  }

  // Ağırlıklı form puanı (0-100). Veri yoksa null (0 değil).
  function weightedScore(value) {
    const places = newestFirst(value);
    if (!places.length) return null;
    let weighted = 0;
    let weightSum = 0;
    places.forEach((place, index) => {
      const weight = RECENCY_WEIGHTS[Math.min(index, RECENCY_WEIGHTS.length - 1)];
      weighted += placeScore(place) * weight;
      weightSum += weight;
    });
    if (!(weightSum > 0)) return null;
    const raw = weighted / weightSum;
    const confidence = places.length / (places.length + SAMPLE_PRIOR);
    return round1(clamp(50 + (raw - 50) * confidence));
  }

  // Eşit ortalamalı form puanı (eski davranış; karşılaştırma/test için).
  function evenScore(value) {
    const places = placesOf(value);
    if (!places.length) return null;
    const mean = places.reduce((sum, place) => sum + placeScore(place), 0) / places.length;
    return round1(clamp(mean));
  }

  // Yön: en son 1-2 koşu, daha eski koşulara göre daha iyi mi?
  function trend(value) {
    const places = newestFirst(value);
    if (places.length < 3) return null;
    const recent = places.slice(0, 2);
    const older = places.slice(2, MAX_STARTS);
    if (!older.length) return null;
    const recentAverage = recent.reduce((sum, place) => sum + place, 0) / recent.length;
    const olderAverage = older.reduce((sum, place) => sum + place, 0) / older.length;
    if (recentAverage <= olderAverage - TREND_BAND) return 'up';
    if (recentAverage >= olderAverage + TREND_BAND) return 'down';
    return 'flat';
  }

  function trendLabel(value) {
    const direction = trend(value);
    if (direction === 'up') return 'Yükselen form';
    if (direction === 'down') return 'Düşen form';
    if (direction === 'flat') return 'Yatay form';
    return null;
  }

  // Kısa (≤3 start) ve tabelada olan at: taze tabela bonusunun tek kaynağı.
  function hasFreshTopThree(value) {
    const places = placesOf(value);
    return places.length > 0 && places.length <= 3 && places.some((place) => place <= 3);
  }

  return {
    VERSION,
    MAX_STARTS,
    RECENCY_WEIGHTS,
    SAMPLE_PRIOR,
    TREND_BAND,
    rawDigits,
    placesOf,
    newestFirst,
    lastPlaces,
    startCount,
    winCount,
    placeScore,
    weightedScore,
    evenScore,
    trend,
    trendLabel,
    hasFreshTopThree
  };
});
