(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RaceModelSelection = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  function hasCompleteWeights(weights, featureKeys) {
    return Boolean(weights && typeof weights === 'object' && featureKeys.every((key) =>
      Number.isFinite(Number(weights[key])) && Number(weights[key]) > 0
    ));
  }

  function keepCompleteContexts(contextWeights, featureKeys) {
    if (!contextWeights || typeof contextWeights !== 'object' || Array.isArray(contextWeights)) return {};
    return Object.fromEntries(Object.entries(contextWeights).filter(([, weights]) => hasCompleteWeights(weights, featureKeys)));
  }

  function resolveActiveModel({ sharedModel, expectedVersion, personalWeights, personalContextWeights = {}, featureKeys = [] }) {
    const validation = sharedModel?.lastAcceptedValidation;
    const sharedIsValidated = Boolean(
      sharedModel
      && expectedVersion
      && sharedModel.model === expectedVersion
      && typeof validation?.from === 'string'
      && /^\d{4}-\d{2}-\d{2}$/.test(validation.from)
      && Number.isFinite(Number(validation.validationBrier))
      && hasCompleteWeights(sharedModel.weights, featureKeys)
    );

    if (sharedIsValidated) {
      return {
        source: 'shared-validated',
        modelWeights: sharedModel.weights,
        contextWeights: keepCompleteContexts(sharedModel.contextWeights, featureKeys),
        validatedFrom: validation.from,
        validatedTo: validation.to || null
      };
    }

    return {
      source: 'personal-fallback',
      modelWeights: personalWeights,
      contextWeights: keepCompleteContexts(personalContextWeights, featureKeys),
      validatedFrom: null,
      validatedTo: null
    };
  }

  return { hasCompleteWeights, resolveActiveModel };
});
