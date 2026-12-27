// CANLI AĞIRLIK KAPISI (v353). Canlı puana sabit temel ağırlık dışında yalnız buradaki ağırlık girer.
// Dosyayı elle değiştirmeyin: `npm run blind:gate -- --weights=<yedek.json> --approve`, kör testi
// geçen adayı yazar. `null` = onaylı aday yok, temel ağırlıklar kullanılır.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RaceApprovedWeights = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const approved = null;
  return { approved };
});
