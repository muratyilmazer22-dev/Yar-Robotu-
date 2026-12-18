// v319 — Yerli 1.25 TL / Yabancı 1.00 TL birim fiyatını doğrular ve korur.
// Karar TEK kaynaktan (lib/unit-price.js) okunur; bu robot yalnız doğrular.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshPrice = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'price-classifier';
  const VERSION = 'v319';

  function unitPrice() {
    if (typeof globalThis !== 'undefined' && globalThis.RaceUnitPrice) return globalThis.RaceUnitPrice;
    if (typeof require === 'function') { try { return require('../unit-price'); } catch { return null; } }
    return null;
  }

  function classify(context = {}) {
    const source = unitPrice();
    if (!source || typeof source.resolveUnitPrice !== 'function') {
      return { unit: 1.25, domestic: true, foreign: false, label: 'TJK Yerli 6\'lı Ganyan (varsayılan)', verified: false };
    }
    const decision = source.resolveUnitPrice({
      venueText: context.venueText || context.city || '',
      rawText: context.rawText || context.text || '',
      foreign: context.foreign === true
    });
    return {
      unit: Number(decision.price) === 1 ? 1 : 1.25,
      domestic: !decision.foreign,
      foreign: Boolean(decision.foreign),
      label: decision.label,
      verified: true
    };
  }

  function run(context = {}) {
    return { ...context, price: classify(context) };
  }

  return { id: ID, version: VERSION, classify, run };
});
