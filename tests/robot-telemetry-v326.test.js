// v326.0 — Karar defteri / robot telemetrisi testleri.
// Kapsam: 29 robot etiketi, özellik eşlemesi, izole robot deltaları (gerçek
// orkestratör), Baş Orkestratör kupon snapshot'ı, tekilleştirme, sınırlar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

globalThis.RACE_BOTS_ENABLED = true;
const telemetry = require('../lib/robot-telemetry.js');
const orchestrator = require('../lib/autonomous-mesh/orchestrator.js');
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function race(no = 1) {
  return { no, type: 'Maiden', raceType: 'Maiden', distance: 1200, surface: 'Kum', city: 'İzmir', horses: [] };
}

function ranked() {
  return [1, 2, 3, 4].map((number) => ({
    number,
    name: `AT ${number}`,
    score: 60 + number,
    agf: number === 1 ? 40 : 20,
    form: number === 1 ? '123' : '000',
    features: { market: number === 1 ? 90 : 40, rating: 60, form: 50, timeFit: 50, workoutFit: 50, pedigree: 50, classHistory: 50, groupFit: 50, venueFit: 50, trackFit: 50, distanceFit: 50, jockeyFit: 50, weightFit: 50, restFit: 50, tackFit: 50, rivalFit: 50, weatherFit: 50, drawFit: 50 }
  }));
}

test('v326.0 karar defteri 29 robotun tamamını adlandırır ve özellik eşlemesi geçerlidir', () => {
  assert.equal(Object.keys(telemetry.BOT_LABELS).length, 29);
  assert.equal(telemetry.BOT_LABELS.maiden, 'Maiden Uzmanı');
  for (const [botId, feature] of Object.entries(telemetry.BOT_FEATURE_MAP)) {
    assert.equal(telemetry.BOT_LABELS[botId] !== undefined, true, `${botId} etiketi yok`);
    assert.equal(telemetry.FEATURE_KEYS.includes(feature), true, `${botId} özelliği geçersiz: ${feature}`);
  }
});

test('v326.0 izole tekrar oynatma her robotun ham deltasını üretir ve girdiyi değiştirmez', () => {
  const horses = ranked();
  const before = JSON.stringify(horses);
  const deltas = telemetry.captureBotDeltas({ race: race(), ranked: horses, master: orchestrator });
  assert.equal(JSON.stringify(horses), before);
  assert.equal(Object.keys(deltas).length > 0, true);
  assert.equal(deltas.maiden !== undefined, true);
  const maiden = deltas.maiden;
  assert.equal(typeof maiden.byHorse, 'object');
  assert.equal(Object.values(maiden.byHorse).some((value) => value > 0), true);
  assert.equal(Array.isArray(maiden.labels), true);
});

test('v326.0 analiz kaydı koşu, at ve robot sinyallerini deftere yazar', () => {
  const ledger = telemetry.recordAnalysis({
    races: [race()],
    rankedByRace: { 1: ranked() },
    master: orchestrator,
    runId: 'run-1',
    date: '2026-12-20',
    city: 'İzmir',
    now: 1766000000000
  });
  assert.equal(ledger.entries.length, 1);
  const entry = ledger.entries[0];
  assert.equal(entry.raceNo, 1);
  assert.equal(entry.raceType, 'Maiden');
  assert.equal(entry.horses.length, 4);
  assert.equal(entry.horses[0].features.market !== null, true);
  assert.equal(Object.keys(entry.bots).length > 0, true);
  assert.equal(ledger.updatedAt, new Date(1766000000000).toISOString());
});

test('v326.0 Baş Orkestratör kupon kararları (tek/banko/bütçe) deftere yazılır', () => {
  const ledger = telemetry.recordCoupons({
    ledger: telemetry.emptyLedger(),
    coupons: [{
      picks: [
        { no: 1, count: 1, bankoLocked: true, ranked: [{ number: 3, name: 'A' }] },
        { no: 2, count: 2, ranked: [{ number: 4, name: 'B' }, { number: 5, name: 'C' }] }
      ],
      columns: 2,
      total: 2.5,
      budget: 2.5,
      unit: 1.25,
      mode: 'guarded'
    }],
    runId: 'run-1',
    date: '2026-12-20',
    city: 'İzmir',
    now: 1766000000000
  });
  assert.equal(ledger.coupons.length, 1);
  const record = ledger.coupons[0];
  assert.deepEqual(record.singles, [1]);
  assert.deepEqual(record.bankos, [1]);
  assert.deepEqual(record.budgetAllocation, [{ raceNo: 1, count: 1 }, { raceNo: 2, count: 2 }]);
  assert.equal(record.picks[1].horses.length, 2);
  assert.equal(record.columns, 2);
});

test('v326.0 defter sınırlıdır ve özet/findEntry deterministiktir', () => {
  const entries = Array.from({ length: 700 }, (_, index) => ({ id: `e${index}`, raceNo: index + 1, date: '2026-12-20', city: 'İzmir', bots: {} }));
  const normalized = telemetry.normalizeLedger({ entries });
  assert.equal(normalized.entries.length, 600);
  assert.equal(normalized.entries.at(-1).id, 'e699');
  const summary = telemetry.summarize({ entries: [{ id: 'a', raceNo: 1, date: '2026-12-20', city: 'İzmir', bots: { maiden: { label: 'Maiden Uzmanı', positive: 2, negative: 1, labels: ['x'] } } }] });
  assert.equal(summary.races, 1);
  assert.equal(summary.bots[0].botId, 'maiden');
  assert.equal(summary.bots[0].positive, 2);
  assert.equal(telemetry.findEntry({ entries: [{ date: '2026-12-20', city: 'İzmir', raceNo: 3 }] }, '2026-12-20', 'İzmir', 3)?.raceNo, 3);
  assert.equal(telemetry.findEntry({ entries: [] }, '2026-12-20', 'İzmir', 3), null);
});

test('v326.0 telemetri kaynağı puanlama/kupon çekirdeğini değiştirmez', () => {
  const source = read('lib/robot-telemetry.js');
  assert.doesNotMatch(source, /Math\.random/);
  assert.doesNotMatch(source, /document\./);
  assert.match(source, /captureBotDeltas/);
  assert.match(source, /recordCoupons/);
  assert.match(source, /orchestratorSnapshot/);
});
