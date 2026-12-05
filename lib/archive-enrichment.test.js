const test = require('node:test');
const assert = require('node:assert/strict');
const { archiveRichness, partitionRecordsForUpsert, raceKey } = require('./archive-enrichment');

function race(overrides = {}) {
  return {
    raceDate: '2026-11-21',
    city: 'Ankara',
    raceNo: 3,
    program: {
      surface: 'Kum',
      distance: 1400,
      runners: [
        { no: 1, name: 'A', jockey: 'J1', trainer: 'T1', weight: 57, agf: 40, handicapPoints: 60, tack: ['KG'] },
        { no: 2, name: 'B', jockey: 'J2', trainer: 'T2', weight: 55, agf: 35, handicapPoints: 55 }
      ]
    },
    results: { runners: [{ no: 1, finishPosition: 1, time: '1.23.45', odds: 3.2, marginLengths: 1.5 }] },
    ...overrides
  };
}

test('archive richness rewards trainer, time, AGF and HP coverage', () => {
  const rich = race();
  const poor = race({
    program: { runners: [{ no: 1, name: 'A' }, { no: 2, name: 'B' }] },
    results: { runners: [{ no: 1, finishPosition: 1 }] }
  });

  assert.ok(archiveRichness(rich) > archiveRichness(poor));
  assert.equal(raceKey(rich), '2026-11-21|ankara|3');
});

test('partition marks only richer records as updates', () => {
  const existing = race({
    program: { runners: [{ no: 1, name: 'A' }, { no: 2, name: 'B' }] },
    results: { runners: [{ no: 1, finishPosition: 1 }] }
  });
  const result = partitionRecordsForUpsert([race()], [existing]);

  assert.equal(result.inserts.length, 0);
  assert.equal(result.updates.length, 1);
  assert.equal(result.skipped.length, 0);
});

test('partition keeps a richer existing row and inserts a missing race', () => {
  const existing = race();
  const thinner = race({
    program: { runners: [{ no: 1, name: 'A' }, { no: 2, name: 'B' }] },
    results: { runners: [{ no: 1, finishPosition: 1 }] }
  });
  const missing = race({ raceNo: 4 });
  const result = partitionRecordsForUpsert([thinner, missing], [existing]);

  assert.equal(result.inserts.length, 1);
  assert.equal(result.updates.length, 0);
  assert.equal(result.skipped.length, 1);
  assert.equal(result.inserts[0].raceNo, 4);
});

test('partition keeps the richest duplicate from the same import batch', () => {
  const thin = race({ program: { runners: [{ no: 1, name: 'A' }, { no: 2, name: 'B' }] } });
  const rich = race();
  const result = partitionRecordsForUpsert([thin, rich], []);

  assert.equal(result.inserts.length, 1);
  assert.equal(archiveRichness(result.inserts[0]), archiveRichness(rich));
});
