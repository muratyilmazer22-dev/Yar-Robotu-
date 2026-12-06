(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceModelVersion = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  const MODEL_VERSION = 'monte-carlo-analysis-v13-independent-group-fit';
  const MODEL_KEY = `automatic-learning-model:${MODEL_VERSION}`;
  return { MODEL_VERSION, MODEL_KEY };
});
