(function (root, factory) {
  const memoryMerge = factory();
  if (typeof module === 'object' && module.exports) module.exports = memoryMerge;
  else root.RaceMemoryMerge = memoryMerge;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  function recordTimestamp(item) {
    return Date.parse(item.updatedAt || item.analyzedAt || item.savedAt || item.createdAt || item.predictionCreatedAt || item.at || '') || 0;
  }

  function withoutConflictMetadata(item) {
    const { conflictVersions, ...record } = item;
    return record;
  }

  function mergeMemoryRecords(remoteRecords, localRecords, keyOf) {
    const merged = new Map();
    for (const item of [...(remoteRecords || []), ...(localRecords || [])]) {
      if (!item || typeof item !== 'object') continue;
      const key = keyOf(item);
      const previous = merged.get(key);
      if (!previous) {
        merged.set(key, { ...item });
        continue;
      }

      const previousRecord = withoutConflictMetadata(previous);
      const incomingRecord = withoutConflictMetadata(item);
      const previousSerialized = JSON.stringify(previousRecord);
      const incomingSerialized = JSON.stringify(incomingRecord);
      const previousTime = recordTimestamp(previousRecord);
      const incomingTime = recordTimestamp(incomingRecord);
      const winner = incomingTime > previousTime || (incomingTime === previousTime && incomingSerialized > previousSerialized)
        ? incomingRecord
        : previousRecord;
      const resolvedAt = Math.max(Number(previous.conflictsResolvedAt) || 0, Number(item.conflictsResolvedAt) || 0);
      const variants = [
        ...(previous.conflictVersions || []),
        ...(item.conflictVersions || []),
        ...(previousSerialized === incomingSerialized ? [] : [previousRecord, incomingRecord])
      ];
      const unique = new Map();
      for (const variant of variants) {
        if (!variant || typeof variant !== 'object') continue;
        const cleanVariant = withoutConflictMetadata(variant);
        if (JSON.stringify(cleanVariant) === JSON.stringify(winner) || recordTimestamp(cleanVariant) <= resolvedAt) continue;
        unique.set(JSON.stringify(cleanVariant), cleanVariant);
      }
      const conflictVersions = [...unique.values()]
        .sort((a, b) => recordTimestamp(b) - recordTimestamp(a) || JSON.stringify(a).localeCompare(JSON.stringify(b)))
        .slice(0, 5);
      merged.set(key, {
        ...winner,
        ...(resolvedAt ? { conflictsResolvedAt: resolvedAt } : {}),
        ...(conflictVersions.length ? { conflictVersions } : {})
      });
    }
    return [...merged.values()];
  }

  return { mergeMemoryRecords };
});
