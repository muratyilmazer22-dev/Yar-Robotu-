// v319 — Dar ayak 3. slot kurallarını uygular ve boş/hatalı slotları onarır.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./common'));
  else root.RaceMeshSlot = factory(root.RaceMeshCommon);
})(typeof globalThis === 'undefined' ? this : globalThis, function (common) {
  const ID = 'slot-repair';
  const VERSION = 'v319';

  function policyFor(kind) {
    if (kind === 'maiden') return { kind, minAgf: 4, promoteThirdSlot: true };
    if (kind === 'handicap' || kind === 'sales') return { kind, minAgf: 5, promoteThirdSlot: true };
    if (kind === 'conditional' || kind === 'stakes') return { kind, minAgf: 10, promoteThirdSlot: false };
    return { kind: kind || 'unknown', minAgf: 4, promoteThirdSlot: true };
  }

  function thirdSlotScore(horse) {
    const form = common.weightedFormScore(horse) ?? common.formFeatureOf(horse);
    const workout = common.workoutFitOf(horse);
    const value = common.valueScore(horse);
    const parts = [[form, 0.45], [workout, 0.35], [value, 0.20]].filter(([value]) => value !== null);
    if (!parts.length) return null;
    const total = parts.reduce((sum, [, weight]) => sum + weight, 0);
    return parts.reduce((sum, [value, weight]) => sum + value * weight, 0) / total;
  }

  function promoteThirdSlot(ranked, pick = {}, options = {}) {
    const kind = options.kind || common.raceKind(pick.race || pick);
    const policy = policyFor(kind);
    if (!policy.promoteThirdSlot) return ranked;
    return common.promoteThirdSlot(ranked, thirdSlotScore, policy.minAgf);
  }

  function repair(ranked, count) {
    const list = (Array.isArray(ranked) ? ranked : []).filter((horse) => !common.isScratched(horse));
    return list.slice(0, Math.max(0, Math.floor(Number(count) || 0)));
  }

  return { id: ID, version: VERSION, policyFor, thirdSlotScore, promoteThirdSlot, repair };
});
