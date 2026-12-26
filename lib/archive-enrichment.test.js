const test = require('node:test');
const assert = require('node:assert/strict');
const { archiveRichness, mergeArchiveRecord, partitionRecordsForUpsert, raceKey } = require('./archive-enrichment');

function race(overrides = {}) {
  return {
    raceDate: '2026-11-21',
    city: 'Ankara',
    raceNo: 3,
    program: {
      surface: 'Kum',
      distance: 1400,
      runners: [
        { no: 1, name: 'ALP', jockey: 'J1', trainer: 'T1', weight: 57, agf: 40, handicapPoints: 60, tack: ['KG'] },
        { no: 2, name: 'BORA', jockey: 'J2', trainer: 'T2', weight: 55, agf: 35, handicapPoints: 55 }
      ]
    },
    results: { runners: [{ no: 1, finishPosition: 1, time: '1.23.45', odds: 3.2, marginLengths: 1.5 }] },
    ...overrides
  };
}

test('archive richness rewards trainer, time, AGF and HP coverage', () => {
  const rich = race();
  const poor = race({
    program: { runners: [{ no: 1, name: 'ALP' }, { no: 2, name: 'BORA' }] },
    results: { runners: [{ no: 1, finishPosition: 1 }] }
  });

  assert.ok(archiveRichness(rich) > archiveRichness(poor));
  assert.equal(raceKey(rich), '2026-11-21|ankara|3');
});

test('partition marks only richer records as updates', () => {
  const existing = race({
    program: { runners: [{ no: 1, name: 'ALP' }, { no: 2, name: 'BORA' }] },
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
    program: { runners: [{ no: 1, name: 'ALP' }, { no: 2, name: 'BORA' }] },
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
  const thin = race({ program: { runners: [{ no: 1, name: 'ALP' }, { no: 2, name: 'BORA' }] } });
  const rich = race();
  const result = partitionRecordsForUpsert([thin, rich], []);

  assert.equal(result.inserts.length, 1);
  assert.equal(archiveRichness(result.inserts[0]), archiveRichness(rich));
});

test('partition never renumbers: a record whose winner is not on the card is refused, names stay whole', () => {
  const shifted = race({
    program: { surface: 'Kum', distance: 1400, runners: [{ no: 7, name: 'ALP' }, { no: 2, name: 'BORA' }] },
    results: { runners: [{ no: 1, name: 'ALP', finishPosition: 1 }, { no: 2, name: 'BORA', finishPosition: 2 }] }
  });
  assert.equal(partitionRecordsForUpsert([shifted], []).skipped.length, 1);
  // v351: eski onarım adımı "GÜZEL" ekini takı kodu (G) sanıp adı kesiyordu; at geçmişi kopuyordu.
  const named = race();
  named.program.runners[0].name = 'VAHŞİ GÜZEL';
  named.results.runners[0].name = 'VAHŞİ GÜZEL';
  assert.equal(partitionRecordsForUpsert([named], []).inserts[0].program.runners[0].name, 'VAHŞİ GÜZEL');
});

test('partition rejects unresolved duplicate-number records', () => {
  const corrupt = race({
    program: { runners: [{ no: 1, name: 'ALP' }, { no: 1, name: 'BORA' }] },
    results: { runners: [{ no: 1, name: '', finishPosition: 1 }, { no: 1, name: '', finishPosition: 2 }] }
  });
  const result = partitionRecordsForUpsert([corrupt], []);

  assert.equal(result.inserts.length, 0);
  assert.equal(result.updates.length, 0);
  assert.equal(result.skipped.length, 1);
});

test('re-import merge keeps real numbers and restores older metadata by horse name', () => {
  const existing = race({
    program: {
      weather: 'Yağmurlu',
      trackCondition: 'Ağır',
      surface: 'Kum',
      distance: 1400,
      runners: [
        { no: 1, name: 'ALP', jockey: 'J1', form: '123', bestTime: '1.23.45', weight: 57 },
        { no: 2, name: 'BORA', jockey: 'J2', form: '456', weight: 55 }
      ]
    }
  });
  const clean = race({
    program: {
      surface: 'Kum',
      distance: 1400,
      runners: [
        { horseNumber: 5, no: 5, name: 'ALP', jockey: 'J1', weight: 57, agf: 40 },
        { horseNumber: 2, no: 2, name: 'BORA', jockey: 'J2', weight: 55, agf: 35 }
      ]
    },
    results: { runners: [{ horseNumber: 5, no: 5, name: 'ALP', finishPosition: 1 }] }
  });

  const merged = mergeArchiveRecord(clean, existing);

  assert.equal(merged.program.weather, 'Yağmurlu');
  assert.equal(merged.program.trackCondition, 'Ağır');
  assert.deepEqual(merged.program.runners.map((runner) => runner.no), [5, 2]);
  assert.equal(merged.program.runners[0].form, '123');
  assert.equal(merged.program.runners[0].bestTime, '1.23.45');
  assert.equal(merged.program.runners[1].form, '456');
  assert.equal(merged.results.runners[0].no, 5);
});

test('re-import merge never copies an old finish-order number onto the real number', () => {
  const existing = race({
    program: { runners: [{ no: 1, name: 'ALP' }, { no: 2, name: 'BORA' }] }
  });
  const clean = race({
    program: { runners: [{ horseNumber: 9, no: 9, name: 'ALP' }, { horseNumber: 2, no: 2, name: 'BORA' }] }
  });

  const merged = mergeArchiveRecord(clean, existing);

  assert.equal(merged.program.runners[0].no, 9);
  assert.equal(merged.program.runners[0].horseNumber, 9);
});

test('re-import merge returns the new record when there is no existing row', () => {
  const clean = race();
  assert.equal(mergeArchiveRecord(clean, null), clean);
});

