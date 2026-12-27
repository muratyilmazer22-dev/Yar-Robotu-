(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RaceModelSelection = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  function hasCompleteWeights(weights, featureKeys) {
    if (!weights || typeof weights !== 'object') return false;
    const values = featureKeys.map((key) => (typeof weights[key] === 'number' ? weights[key] : NaN));
    return values.length > 0 && values.every((value) => Number.isFinite(value) && value >= 0)
      && values.some((value) => value > 0);
  }

  function keepCompleteContexts(contextWeights, featureKeys) {
    if (!contextWeights || typeof contextWeights !== 'object' || Array.isArray(contextWeights)) return {};
    return Object.fromEntries(Object.entries(contextWeights).filter(([, weights]) => hasCompleteWeights(weights, featureKeys)));
  }

  // Kör test kapısı: cihazda öğrenilen, buluttan ya da yedekten gelen ağırlık buraya hiç verilmez.
  // Canlı puan ya onaylı ağırlığı (lib/approved-weights.js) ya da sabit temel ağırlığı kullanır.
  function resolveActiveModel({ approved = null, baseWeights } = {}) {
    const featureKeys = Object.keys(baseWeights || {});
    if (approved?.approvedAt && hasCompleteWeights(approved.modelWeights, featureKeys)) {
      return {
        source: 'blind-gate-approved',
        modelWeights: approved.modelWeights,
        contextWeights: keepCompleteContexts(approved.contextWeights, featureKeys),
        approvedAt: approved.approvedAt
      };
    }
    return { source: 'base', modelWeights: baseWeights, contextWeights: {}, approvedAt: null };
  }

  // Cihazda öğrenilmiş, henüz onaylanmamış aday var mı?
  function hasCandidate({ modelWeights, contextWeights, baseWeights }) {
    const keys = Object.keys(baseWeights || {});
    const differs = hasCompleteWeights(modelWeights, keys) && keys.some((key) => Math.abs(modelWeights[key] - baseWeights[key]) > 1e-9);
    return differs || Object.keys(keepCompleteContexts(contextWeights, keys)).length > 0;
  }

  return { hasCompleteWeights, keepCompleteContexts, resolveActiveModel, hasCandidate };
});
