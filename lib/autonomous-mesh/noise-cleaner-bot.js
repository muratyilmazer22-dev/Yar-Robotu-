// v319 — TJK alt bilgi / menü gürültüsünü temizleyen giriş robotu.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshNoise = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'noise-cleaner';
  const VERSION = 'v319';
  const NOISE = /^(uluslararasi at nakil rehberi|beyaz masa|sosyal medya|tjk at hastaneleri|tjk atla terapi|tjk yayinlari|pony club|tjk ikramiye|gunluk yaris programi|tum kosular)\b/i;

  function clean(text) {
    const lines = String(text ?? '').split(/\r?\n/);
    const kept = lines.filter((line) => !NOISE.test(common.fold(line).trim()));
    return { text: kept.join('\n'), removed: lines.length - kept.length };
  }

  function run(context = {}) {
    const result = clean(context.text ?? context.rawText ?? '');
    return { ...context, text: result.text, noiseRemoved: result.removed };
  }

  return { id: ID, version: VERSION, clean, run };
});
