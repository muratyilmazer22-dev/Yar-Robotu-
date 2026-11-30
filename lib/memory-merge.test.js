const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeMemoryRecords } = require('./memory-merge');

const byId = (record) => record.id;

test('concurrent edits to one record retain both versions deterministically', () => {
  const left = { id: 'draft-program', text: 'Sekme A metni', updatedAt: '2026-11-30T20:00:00.100Z' };
  const right = { id: 'draft-program', text: 'Sekme B metni', updatedAt: '2026-11-30T20:00:00.200Z' };

  const merged = mergeMemoryRecords([left], [right], byId);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].text, right.text);
  assert.deepEqual(merged[0].conflictVersions.map((version) => version.text), [left.text]);
  assert.deepEqual(mergeMemoryRecords(merged, [left], byId), merged);
  assert.deepEqual(mergeMemoryRecords([right], [left], byId), merged);
});

test('identical edits do not create a false conflict and explicit resolution clears old versions', () => {
  const current = { id: 'draft-result', text: 'Sonuç', updatedAt: '2026-11-30T20:00:00.200Z' };
  assert.equal(mergeMemoryRecords([current], [{ ...current }], byId)[0].conflictVersions, undefined);

  const resolved = { ...current, text: 'Seçilen sürüm', updatedAt: '2026-11-30T20:00:02.000Z', conflictsResolvedAt: Date.parse('2026-11-30T20:00:02.000Z') };
  const oldConflict = { ...current, text: 'Eski çakışan sürüm' };
  assert.equal(mergeMemoryRecords([resolved], [oldConflict], byId)[0].conflictVersions, undefined);
});
