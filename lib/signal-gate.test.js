const test = require('node:test');
const assert = require('node:assert/strict');
const gate = require('../scripts/signal-gate');

function horse(extra = {}) {
  return { number: 1, name: 'AT', ...extra };
}
function row(date, no, runners) {
  return { race_date: date, city: 'İzmir', race_no: no, program: { runners } };
}

test('coverageGate stays "not ready" while the archive has no program fields', () => {
  const rows = [
    row('2026-12-01', 1, [horse(), horse({ number: 2 })]),
    row('2026-12-02', 1, [horse()])
  ];
  const signals = gate.coverageGate(rows, { minHorses: 100, minRaces: 30, minDays: 23 });
  for (const signal of signals) {
    assert.equal(signal.ready, false);
    assert.ok(signal.gap.horses > 0, 'eksik at sayısı raporlanmalı');
  }
  assert.deepEqual(signals.map((signal) => signal.feature), ['restFit', 'form', 'bestTimeFit']);
});

test('coverageGate flips to ready once the thresholds are met', () => {
  const rows = [
    row('2026-12-01', 1, [horse({ daysSinceLastRace: 30, form: '1234', bestTime: '1.10.20' })]),
    row('2026-12-02', 1, [horse({ daysSinceLastRace: 12, form: '4321', bestTime: '1.11.00' })])
  ];
  const signals = gate.coverageGate(rows, { minHorses: 1, minRaces: 1, minDays: 1 });
  for (const signal of signals) {
    assert.equal(signal.ready, true);
    assert.equal(signal.horses, 2);
    assert.equal(signal.races, 2);
    assert.equal(signal.days, 2);
    assert.equal(signal.gap, null);
  }
});

test('the gate does not run walk-forward while coverage is thin', () => {
  const rows = [row('2026-12-01', 1, [horse()])];
  let called = false;
  const report = gate.run({
    rows,
    minHorses: 100,
    minRaces: 30,
    minDays: 23,
    buildWalkForward: () => { called = true; return { races: [] }; },
    evaluateWalkForward: () => { called = true; return { signalEvaluation: {} }; }
  });
  assert.equal(called, false, 'kapsam yokken walk-forward çağrılmamalı');
  assert.equal(report.walkForwardRan, false);
  assert.match(gate.format(report), /Walk-forward çalıştırılmadı/);
});

test('once coverage passes, the gate runs walk-forward and maps the verdict', () => {
  const rows = [row('2026-12-01', 1, [horse({ daysSinceLastRace: 10, form: '1111', bestTime: '1.09.00' })])];
  const evaluation = {
    signalEvaluation: {
      restFit: { validated: true, beatsBaseline: true, skillPValue: 0.01, pointBetter: true, eligibleRaces: 80, topOneHitRate: 0.31, baselineTopOneHitRate: 0.27 },
      form: { validated: true, beatsBaseline: false, skillPValue: 0.6, pointBetter: false, eligibleRaces: 80, topOneHitRate: 0.25, baselineTopOneHitRate: 0.27 },
      bestTimeFit: { validated: false, beatsBaseline: null, skillPValue: null, pointBetter: null, eligibleRaces: 12, topOneHitRate: null, baselineTopOneHitRate: null }
    }
  };
  const report = gate.run({
    rows,
    minHorses: 1,
    minRaces: 1,
    minDays: 1,
    buildWalkForward: () => ({ races: [{ date: '2026-12-01' }] }),
    evaluateWalkForward: () => evaluation
  });
  assert.equal(report.walkForwardRan, true);
  const byFeature = Object.fromEntries(report.signals.map((signal) => [signal.feature, signal]));
  assert.match(byFeature.restFit.verdict, /KANIT VAR/);
  assert.match(byFeature.form.verdict, /KANIT YOK/);
  assert.match(byFeature.bestTimeFit.verdict, /walk-forward yetersiz/);
  assert.equal(byFeature.restFit.evaluation.beatsBaseline, true);
});

test('fieldPresence counts races and distinct days for a field', () => {
  const rows = [
    row('2026-12-01', 1, [horse({ bestTime: '1.10.00' })]),
    row('2026-12-01', 2, [horse({ bestTime: '' })]),
    row('2026-12-02', 1, [horse({ bestTime: '1.12.00' })])
  ];
  const presence = gate.fieldPresence(rows, 'bestTime');
  assert.equal(presence.races, 2);
  assert.equal(presence.days, 2);
});
