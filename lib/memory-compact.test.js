const test = require('node:test');
const assert = require('node:assert/strict');
const {
  compactOutcomeHorses,
  prunePredictions,
  pruneOutcomes,
  pruneCoupons,
  compactStateForStorage
} = require('./memory-compact');

const horse = (number, extras = {}) => ({
  number,
  name: `AT ${number}`,
  score: 70 - number,
  modelShare: 1 / 8,
  marketScore: 80 - number,
  signal: 'Veri yetersiz',
  features: { rating: 90, market: 80, bestTimeFit: null, workoutFit: null },
  reasoning: { summary: 'x'.repeat(600), evidence: ['y'.repeat(400), 'z'.repeat(400)] },
  alternatives: [{ name: 'other' }],
  members: [{ number, name: 'ekuri copy' }],
  ...extras
});

test('an outcome horse keeps what learning reads and drops display text', () => {
  const [compact] = compactOutcomeHorses([horse(3)]);
  assert.equal(compact.number, 3);
  assert.equal(compact.name, 'AT 3');
  assert.equal(compact.score, 67);
  assert.equal(compact.modelShare, 1 / 8);
  assert.equal(compact.marketScore, 77);
  assert.deepEqual(compact.features, { rating: 90, market: 80 });
  assert.equal(compact.reasoning, undefined);
  assert.equal(compact.alternatives, undefined);
  assert.equal(compact.members, undefined);
  assert.ok(JSON.stringify(compact).length < JSON.stringify(horse(3)).length / 3);
});

test('only the latest prediction run keeps its reasoning text', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const rows = [
    { date: '2026-12-01', predictionCreatedAt: '2026-12-01T10:00:00Z', horses: [horse(1)] },
    { date: '2026-12-02', predictionCreatedAt: '2026-12-02T10:00:00Z', horses: [horse(1)] },
    { date: '2026-12-08', predictionCreatedAt: '2026-12-08T10:00:00Z', horses: [horse(1)] }
  ];
  const pruned = prunePredictions(rows, { now });
  assert.equal(pruned.length, 3);
  assert.equal(pruned[0].horses[0].reasoning, undefined);
  assert.equal(pruned[1].horses[0].reasoning, undefined);
  assert.ok(pruned[2].horses[0].reasoning);
});

test('predictions older than the retention window are dropped, the latest run is kept', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const rows = [
    { date: '2026-01-01', predictionCreatedAt: '2026-01-01T10:00:00Z', horses: [horse(1)] },
    { date: '2026-12-08', predictionCreatedAt: '2026-12-08T10:00:00Z', horses: [horse(1)] }
  ];
  const pruned = prunePredictions(rows, { now });
  assert.equal(pruned.length, 1);
  assert.equal(pruned[0].date, '2026-12-08');
});

test('the prediction row cap keeps the newest rows', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const rows = Array.from({ length: 10 }, (_, index) => ({
    date: `2026-12-0${(index % 8) + 1}`,
    predictionCreatedAt: `2026-12-0${(index % 8) + 1}T10:00:0${index % 10}Z`,
    horses: [horse(1)]
  }));
  const pruned = prunePredictions(rows, { now, maxRows: 4 });
  assert.equal(pruned.length, 4);
});

test('outcome horses are compacted and only the newest rows keep them', () => {
  const rows = Array.from({ length: 6 }, (_, index) => ({
    raceNo: index + 1,
    at: `2026-12-0${index + 1}T12:00:00.000Z`,
    winner: 1,
    horses: [horse(1), horse(2)]
  }));
  const pruned = pruneOutcomes(rows, { fullRows: 2 });
  assert.equal(pruned.length, 6);
  assert.equal(pruned[0].horses, undefined);
  assert.equal(pruned[4].horses.length, 2);
  assert.equal(pruned[4].horses[0].reasoning, undefined);
  assert.equal(pruned[5].winner, 1);
});

test('old coupons are pruned by date and count', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const rows = [
    { date: '2025-01-01', createdAt: '2025-01-01T10:00:00Z' },
    { date: '2026-12-08', createdAt: '2026-12-08T10:00:00Z' }
  ];
  assert.equal(pruneCoupons(rows, { now }).length, 1);
  assert.equal(pruneCoupons(rows, { now, maxRows: 1 }).length, 1);
});

test('compactStateForStorage keeps the rest of the memory untouched', () => {
  const state = {
    bulletins: [{ id: 'b1' }],
    notes: 'not',
    modelWeights: { rating: 1 },
    predictions: [{ date: '2026-12-08', predictionCreatedAt: '2026-12-08T10:00:00Z', horses: [horse(1)] }],
    outcomes: [{ at: '2026-12-08T12:00:00Z', horses: [horse(1)] }],
    coupons: []
  };
  const compact = compactStateForStorage(state);
  assert.deepEqual(compact.bulletins, state.bulletins);
  assert.equal(compact.modelWeights, state.modelWeights);
  assert.equal(compact.outcomes[0].horses[0].reasoning, undefined);
  assert.ok(compact.predictions[0].horses[0].reasoning, 'the latest run keeps its reasoning');
});

test('the official archive projection is not stored but personal outcomes are', () => {
  const state = {
    outcomes: [
      { sourceKey: 'tjk:2026-12-06:Adana:1', at: '2026-12-06T12:00:00Z', horses: [horse(1)] },
      { sourceKey: 'arc:GB:2026-12-06:Ascot:2', at: '2026-12-06T12:30:00Z', horses: [horse(1)] },
      { sourceKey: '2026-12-06:ADANA:1', at: '2026-12-06T13:00:00Z', horses: [horse(1)] }
    ]
  };
  const compact = compactStateForStorage(state);
  assert.equal(compact.outcomes.length, 1);
  assert.equal(compact.outcomes[0].sourceKey, '2026-12-06:ADANA:1');
  assert.equal(state.outcomes.length, 3, 'the in-memory copy is untouched');
});

test('the cloud payload never carries the archive projection', () => {
  const memory = {
    bulletins: [{ id: 'b1' }],
    outcomes: [
      { sourceKey: 'tjk:2026-12-06:Adana:1' },
      { sourceKey: '2026-12-06:ADANA:1' }
    ]
  };
  const cloud = require('./memory-compact').cloudMemory(memory);
  assert.equal(cloud.outcomes.length, 1);
  assert.equal(cloud.outcomes[0].sourceKey, '2026-12-06:ADANA:1');
  assert.equal(cloud.bulletins, memory.bulletins);
  assert.equal(memory.outcomes.length, 2);
});

test('foreign archive outcomes get their own key so domestic history stays untouched', () => {
  const { archiveRowIdentity, archiveOutcomeKey, isArchiveOutcome } = require('./memory-compact');
  const domestic = { race_date: '2026-12-06', city: 'Adana', program: { countryCode: 'TR', country: 'Türkiye' } };
  const legacy = { race_date: '2026-12-06', city: 'Bursa', program: {} };
  const foreign = { race_date: '2026-12-01', city: 'Ascot', program: { countryCode: 'gb', country: 'United Kingdom' } };

  assert.deepEqual(archiveRowIdentity(domestic), { foreign: false, code: 'TR', country: 'Türkiye' });
  assert.deepEqual(archiveRowIdentity(legacy), { foreign: false, code: 'TR', country: 'Türkiye' });
  assert.deepEqual(archiveRowIdentity(foreign), { foreign: true, code: 'GB', country: 'United Kingdom' });
  assert.equal(archiveOutcomeKey(domestic, 3), 'tjk:2026-12-06:Adana:3');
  assert.equal(archiveOutcomeKey(foreign, 3), 'arc:GB:2026-12-01:Ascot:3');
  assert.equal(isArchiveOutcome({ sourceKey: 'arc:US:2026-12-01:Charles Town:4' }), true);
  assert.equal(isArchiveOutcome({ sourceKey: '2026-12-01:ASCOT:4' }), false, 'a personal outcome stays personal');
});
