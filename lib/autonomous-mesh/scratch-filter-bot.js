// v319 — "(Koşmaz)" işaretli atları analiz/kupon havuzundan ayıklar.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshScratch = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'scratch-filter';
  const VERSION = 'v319';

  function filter(ranked) {
    const list = Array.isArray(ranked) ? ranked : [];
    const kept = list.filter((horse) => !common.isScratched(horse));
    return { ranked: kept, removed: list.length - kept.length };
  }

  function run(context = {}) {
    const result = filter(context.ranked);
    return { ...context, ranked: result.ranked, scratchedRemoved: result.removed };
  }

  return { id: ID, version: VERSION, filter, run };
});
