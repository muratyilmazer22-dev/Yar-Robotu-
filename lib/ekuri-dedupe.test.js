const test = require('node:test');
const assert = require('node:assert/strict');

const edge = require('./race-edge-protection');
const ekuri = require('./ekuri');
const protection = require('./coupon-protection');

function horse(number, overrides = {}) {
  return {
    number,
    name: `AT ${number}`,
    age: 4,
    hp: 50,
    agf: 20 - number,
    odds: 5 + number,
    form: '324153',
    bestTime: '1.24.00',
    s20: 14,
    daysSinceLastRace: 25,
    weight: 56,
    score: 100 - number * 10,
    modelShare: 0.2 - number * 0.02,
    ...overrides
  };
}

function race(no, overrides = {}) {
  return { no, distance: 1400, surface: 'Kum', type: 'Handikap', countryCode: 'TR', ...overrides };
}

test('dedupeUnits keeps the strongest unit per eküri group and skips the rest', () => {
  const units = [
    horse(1, { couplingGroup: 'E1' }),
    horse(2, { couplingGroup: 'E1' }),
    horse(3)
  ];
  const result = edge.dedupeUnits(units);
  assert.deepEqual(result.units.map((unit) => unit.number), [1, 3]);
  assert.deepEqual(result.skipped.map((unit) => unit.number), [2]);
  assert.equal(result.groups, 1);
});

test('dedupeUnits groups by the normalised coupling key, not the raw label', () => {
  const units = [
    horse(1, { couplingGroup: 'E-1' }),
    horse(2, { couplingGroup: ' e1 ' }),
    horse(3, { couplingGroup: 'E2' }),
    horse(4, { couplingGroup: 'E2' })
  ];
  const result = edge.dedupeUnits(units);
  assert.deepEqual(result.units.map((unit) => unit.number), [1, 3]);
  assert.deepEqual(result.skipped.map((unit) => unit.number), [2, 4]);
});

test('dedupeUnits leaves ungrouped horses and merged units untouched', () => {
  const merged = ekuri.selectionUnits([
    horse(1, { couplingGroup: 'E1' }),
    horse(2, { couplingGroup: 'E1' }),
    horse(3)
  ]);
  assert.equal(merged.length, 2, 'selectionUnits zaten tek birim üretmeli');
  const result = edge.dedupeUnits(merged);
  assert.equal(result.units.length, 2);
  assert.deepEqual(result.skipped, []);
});

test('dedupeUnits honours enabled:false (byte-identical fallback)', () => {
  const units = [horse(1, { couplingGroup: 'E1' }), horse(2, { couplingGroup: 'E1' }), horse(3)];
  const result = edge.dedupeUnits(units, { enabled: false });
  assert.equal(result.units, units);
  assert.deepEqual(result.skipped, []);
});

test('the coupon leg takes rank 1, skips its eküri partner at rank 2 and gives the slot to rank 3', () => {
  const legs = [];
  // 1. ayak: #1 ve #2 aynı eküri, puan sıralamasında 1. ve 2.; #3 farklı at.
  const units = [
    horse(1, { couplingGroup: 'E1', score: 90, modelShare: 0.30 }),
    horse(2, { couplingGroup: 'E1', score: 80, modelShare: 0.25 }),
    horse(3, { score: 70, modelShare: 0.20 }),
    horse(4, { score: 60, modelShare: 0.15 }),
    horse(5, { score: 50, modelShare: 0.10 })
  ];
  for (let no = 1; no <= 6; no += 1) {
    const list = no === 1 ? units : [1, 2, 3, 4, 5].map((number) => horse(number));
    const leg = protection.buildLeg(race(no), list, {});
    legs.push(no === 1 ? edge.protectLeg(race(no), leg, {}) : leg);
  }
  const picks = protection.legsToPicks(legs).map((pick, index) => (index === 0 ? edge.applyToPicks([legs[0]], [pick])[0] : pick));
  const first = picks[0];
  assert.equal(first.ranked[0].number, 1, 'birinci sıradaki eküri atı seçilmeli');
  assert.deepEqual(first.ranked.map((unit) => unit.number).slice(0, 2), [1, 3], 'ikinci sıradaki eküri atlanıp yerine 3. sıradaki at gelmeli');
  assert.equal(first.ekuriDedupe.active, true);
  assert.deepEqual(first.ekuriDedupe.skipped.map((entry) => entry.number), [2]);
  assert.ok(!first.ranked.slice(0, 2).some((unit) => Number(unit.number) === 2), 'atlanan eküri kupona girmemeli');
});

test('a planned coupon never carries two horses of the same eküri group on one leg', () => {
  const legs = [];
  for (let no = 1; no <= 6; no += 1) {
    const list = [
      horse(1, { couplingGroup: 'E1', score: 95, modelShare: 0.30 }),
      horse(2, { couplingGroup: 'E1', score: 93, modelShare: 0.28 }),
      horse(3, { couplingGroup: 'E2', score: 80, modelShare: 0.20 }),
      horse(4, { couplingGroup: 'E2', score: 78, modelShare: 0.18 }),
      horse(5, { score: 60, modelShare: 0.15 }),
      horse(6, { score: 55, modelShare: 0.12 })
    ];
    const leg = protection.buildLeg(race(no), list, {});
    legs.push(edge.protectLeg(race(no), leg, {}));
  }
  const picks = protection.legsToPicks(legs).map((pick, index) => edge.applyToPicks([legs[index]], [pick])[0]);
  const planned = protection.planCoupon(picks, 600, 1.25, 'auto', {});
  assert.equal(planned.ok, true, planned.error);
  for (let index = 0; index < picks.length; index += 1) {
    const count = Number(planned.plan.counts[index]) || 0;
    const chosen = picks[index].ranked.slice(0, count);
    const groups = chosen.map((unit) => edge.groupKeyOf(unit)).filter(Boolean);
    assert.equal(new Set(groups).size, groups.length, `${index + 1}. ayakta aynı eküri grubundan iki seçim var`);
    for (const unit of chosen) {
      if (unit.isCoupled) assert.ok(unit.members.length <= 2, 'birleşik birim en fazla iki üye taşır');
    }
  }
});

test('the strongest eküri member still climbs the ranking (combined AGF bonus preserved)', () => {
  const list = [
    { ...horse(1, { score: 70, modelShare: 0.22 }), edgeProtection: undefined },
    horse(2, { score: 62, modelShare: 0.18, couplingGroup: 'E1', agf: 8 }),
    horse(3, { score: 60, modelShare: 0.16, couplingGroup: 'E1', agf: 9 })
  ];
  const before = new Map(list.map((entry) => [entry.number, entry.score]));
  const result = edge.protectRanking(race(1), list, {});
  const members = result.filter((entry) => entry.couplingGroup === 'E1');
  assert.equal(members.length, 2);
  assert.ok(members.every((entry) => entry.edgeProtection.ekuriBonus > 0), 'her iki üye bonus almalı');
  assert.ok(members.every((entry) => entry.score > before.get(entry.number)), 'eküri üyeleri güç kazanmalı');
});

test('foreign cards dedupe the same way as domestic ones', () => {
  const foreignRace = race(1, { countryCode: 'US', type: 'Allowance', distance: 1200 });
  const list = [
    horse(1, { couplingGroup: 'Z1', score: 80, modelShare: 0.3, hp: null, bestTime: '' }),
    horse(2, { couplingGroup: 'Z1', score: 78, modelShare: 0.25, hp: null, bestTime: '' }),
    horse(3, { score: 60, modelShare: 0.2, hp: null, bestTime: '' }),
    horse(4, { score: 55, modelShare: 0.15, hp: null, bestTime: '' })
  ];
  const leg = edge.protectLeg(foreignRace, protection.buildLeg(foreignRace, list, { foreignContext: true }), { foreign: true });
  assert.equal(leg.foreignScoringMode, true);
  assert.equal(leg.ekuriDedupe.active, true);
  assert.deepEqual(leg.ranked.map((unit) => unit.number).slice(0, 2), [1, 3]);
});

test('dedupe is deterministic and does not mutate the leg input', () => {
  const list = [
    horse(1, { couplingGroup: 'E1', score: 90 }),
    horse(2, { couplingGroup: 'E1', score: 80 }),
    horse(3, { score: 70 })
  ];
  const leg = { race: race(1), ranked: list, noSingle: false };
  const snapshot = JSON.stringify(list);
  const first = edge.protectLeg(race(1), leg, {});
  const second = edge.protectLeg(race(1), leg, {});
  assert.equal(JSON.stringify(list), snapshot, 'girdi değişmemeli');
  assert.deepEqual(first.ranked.map((unit) => unit.number), second.ranked.map((unit) => unit.number));
  assert.deepEqual(first.ranked.map((unit) => unit.number), [1, 3]);
});

test('enabled:false keeps the leg exactly as the planner built it', () => {
  const list = [
    horse(1, { couplingGroup: 'E1', score: 90 }),
    horse(2, { couplingGroup: 'E1', score: 80 }),
    horse(3, { score: 70 })
  ];
  const leg = { race: race(1), ranked: list, noSingle: false };
  assert.equal(edge.protectLeg(race(1), leg, { enabled: false }), leg);
});

// ---------------------------------------------------------------------------
// Senaryo B ve üçlü eküri: `(Koşmaz)` üye ve 3+ atlı gruplar.
// ---------------------------------------------------------------------------

test('Senaryo B: a scratched eküri leader is dropped and the running sibling is taken', () => {
  const units = [
    horse(1, { couplingGroup: 'E1', score: 90, modelShare: 0.3, scratched: true }),
    horse(2, { couplingGroup: 'E1', score: 80, modelShare: 0.25 }),
    horse(3, { score: 70, modelShare: 0.2 })
  ];
  const result = edge.dedupeUnits(units);
  assert.deepEqual(result.units.map((unit) => unit.number), [2, 3], 'koşan eküri üyesi ve sıradaki at kalmalı');
  assert.deepEqual(result.skipped.map((unit) => unit.number), [1]);
  assert.equal(result.skipped[0].dedupeReason, 'scratched');
});

test('Senaryo B: in a merged unit the scratched leader hands the representative role to the running member', () => {
  const merged = ekuri.selectionUnits([
    horse(1, { couplingGroup: 'E1', score: 90, modelShare: 0.3, scratched: true }),
    horse(2, { couplingGroup: 'E1', score: 80, modelShare: 0.25 }),
    horse(3, { score: 70, modelShare: 0.2 })
  ]);
  assert.equal(merged[0].number, 1, 'selectionUnits en güçlü üyeyi temsilci yapar');
  const leg = edge.protectLeg(race(1), { race: race(1), ranked: merged, noSingle: false }, {});
  assert.equal(leg.ranked[0].number, 2, 'koşan üye temsilci olmalı');
  assert.deepEqual(leg.ranked[0].members.map((member) => member.number), [2]);
  assert.deepEqual(leg.ranked[0].ekuriScratchedMembers, [1]);
  assert.equal(leg.ekuriDedupe.skipped[0].reason, 'scratched-representative');
  assert.deepEqual(leg.ranked.slice(0, 2).map((unit) => unit.number), [2, 3]);
});

test('a triple eküri group yields exactly one coupon pick and the freed slot goes to the next horse', () => {
  const units = [
    horse(1, { couplingGroup: 'T1', score: 95, modelShare: 0.3 }),
    horse(2, { couplingGroup: 'T1', score: 90, modelShare: 0.25 }),
    horse(3, { couplingGroup: 'T1', score: 85, modelShare: 0.2 }),
    horse(4, { score: 70, modelShare: 0.15 }),
    horse(5, { score: 60, modelShare: 0.1 })
  ];
  const result = edge.dedupeUnits(units);
  assert.deepEqual(result.units.map((unit) => unit.number), [1, 4, 5]);
  assert.deepEqual(result.skipped.map((unit) => unit.number), [2, 3]);
  const leg = edge.protectLeg(race(1), protection.buildLeg(race(1), units, {}), {});
  assert.deepEqual(leg.ranked.slice(0, 2).map((unit) => unit.number), [1, 4]);
});

test('a group whose members are all scratched is dropped entirely', () => {
  const units = [
    horse(1, { couplingGroup: 'E9', score: 90, scratched: true }),
    horse(2, { couplingGroup: 'E9', score: 80, scratched: true }),
    horse(3, { score: 70 })
  ];
  const result = edge.dedupeUnits(units);
  assert.deepEqual(result.units.map((unit) => unit.number), [3]);
  assert.deepEqual(result.skipped.map((unit) => unit.number), [1, 2]);
  assert.ok(result.skipped.every((unit) => unit.dedupeReason === 'scratched'));
});

test('triple eküri groups never put two members on one leg of a planned coupon', () => {
  const legs = [];
  for (let no = 1; no <= 6; no += 1) {
    const list = [
      horse(1, { couplingGroup: 'T1', score: 95, modelShare: 0.26 }),
      horse(2, { couplingGroup: 'T1', score: 93, modelShare: 0.24 }),
      horse(3, { couplingGroup: 'T1', score: 91, modelShare: 0.22 }),
      horse(4, { couplingGroup: 'T2', score: 80, modelShare: 0.14 }),
      horse(5, { couplingGroup: 'T2', score: 78, modelShare: 0.08 }),
      horse(6, { score: 60, modelShare: 0.06 })
    ];
    legs.push(edge.protectLeg(race(no), protection.buildLeg(race(no), list, {}), {}));
  }
  const picks = protection.legsToPicks(legs).map((pick, index) => edge.applyToPicks([legs[index]], [pick])[0]);
  const planned = protection.planCoupon(picks, 600, 1.25, 'auto', {});
  assert.equal(planned.ok, true, planned.error);
  picks.forEach((pick, index) => {
    const count = Number(planned.plan.counts[index]) || 0;
    const chosen = pick.ranked.slice(0, count);
    const groups = chosen.map((unit) => edge.groupKeyOf(unit)).filter(Boolean);
    assert.equal(new Set(groups).size, groups.length, `${index + 1}. ayakta aynı eküri grubundan iki seçim var`);
    assert.ok(chosen.every((unit) => unit.scratched !== true), 'koşmaz at kupona girmemeli');
  });
});
