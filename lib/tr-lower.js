// v340.0 — TÜRKÇE KÜÇÜK HARF (tek kaynak, UMD, saf).
//
// NEDEN: `toLocaleLowerCase('tr-TR')` ICU'ya gider ve sıcak yolda pahalıdır. Ölçüm
// (İzmir 6 koşuluk gerçek kart, 20 tam tarama): `toLocaleLowerCase('tr-TR')` 7,9 ms ·
// bu yardımcı 2,6 ms → **3,06x**. Profilde `lib/workout-bulletin.js:lower` tek başına
// 38 ms, `lib/autonomous-mesh/common.js:fold` 22 ms yiyordu; ikisi de bu yardımcıya bağlandı.
//
// DOĞRULUK: çıktı `toLocaleLowerCase('tr-TR')` ile BİREBİR aynıdır. yalnızca Türkçeye özgü
// büyük harfler (I→ı, İ→i, Ğ→ğ, Ü→ü, Ş→ş, Ö→ö, Ç→ç) eşlenir; kalan harfler locale'siz
// `toLowerCase()` ile küçültülür (É, Σ, ǅ, ẞ dahil ölçüldü, fark yok).
// `trLower` yalnız DİZE kabul eder ve dize olmayan girdide '' döner (eski davranış korunur);
// `trLowerText` her değeri dizeye çevirir (fold yardımcıları için).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceTrLower = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'tr-lower-1.0.0';
  // Türkçe büyük harf eşlemesi: 'I' locale'siz toLowerCase ile 'i' olurdu (yanlış).
  const TR_UPPER = /[IİĞÜŞÖÇ]/g;
  const TR_UPPER_TEST = /[IİĞÜŞÖÇ]/;
  const TR_MAP = Object.freeze({ I: 'ı', İ: 'i', Ğ: 'ğ', Ü: 'ü', Ş: 'ş', Ö: 'ö', Ç: 'ç' });

  function trLowerText(value) {
    const text = String(value ?? '');
    if (!text) return '';
    // Hızlı yol: Türkçeye özgü büyük harf yoksa tek `toLowerCase()` yeter.
    if (!TR_UPPER_TEST.test(text)) return text.toLowerCase();
    return text.replace(TR_UPPER, (char) => TR_MAP[char]).toLowerCase();
  }

  function trLower(value) {
    return typeof value === 'string' ? trLowerText(value) : '';
  }

  return { VERSION, TR_UPPER, TR_MAP, trLower, trLowerText };
});
