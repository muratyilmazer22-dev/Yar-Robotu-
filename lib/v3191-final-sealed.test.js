// v319.1 — iki ince ayarın sıfır-bozulma regresyonu:
//   1) KALİBRASYON TABAN KİLİDİ — hiçbir uzman robotun katsayısı 0.60'ın altına inemez.
//   2) KÜÇÜK BÜTÇE MAIDEN KORUMASI — bankosuz Maiden ayağı 2 seçime düşmez; net favori
//      ayağından 1 slot devredilir ve 3. slot robot terfisi (#11) küçük bütçede de çalışır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

globalThis.RACE_BOTS_ENABLED = true;

const scoring = require('../scoring');
const pipeline = require('../lib/pipeline');
const protection = require('../lib/coupon-protection');
const budgetFit = require('../lib/budget-fit-coupon');
const couponEngine = require('../lib/coupon-engine');
const mesh = require('../lib/autonomous-mesh/orchestrator');
const blind = require('../lib/autonomous-mesh/blind-trainer-bot');
const circuit = require('../lib/autonomous-mesh/circuit-guardian-bot');
const budget = require('../lib/autonomous-mesh/budget-balancer-bot');
const { createArchiveIndexes, buildScoringRace } = require('../lib/archive-scoring');

const ROOT = path.join(__dirname, '..');
const FIXTURE = path.join(ROOT, 'fixtures', 'izmir-2026-12-18-r3-sim.json');

function fixturePicks() {
  const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  const archive = JSON.parse(fs.readFileSync(path.join(ROOT, 'tmp', 'archive-before-import.json'), 'utf8'));
  const indexes = createArchiveIndexes(archive.filter((row) => String(row.race_date) < fixture.date));
  const openLegs = fixture.races.map((row) => {
    const { scoringRace } = buildScoringRace({ ...row, results: undefined }, indexes);
    const base = scoring.analyzeRace(scoringRace);
    const bot = mesh.apply(scoringRace, base, {});
    return pipeline.buildCouponLeg(scoringRace, bot, { foreignContext: false });
  });
  return protection.legsToPicks(openLegs);
}

test('kalibrasyon taban kilidi: sinyal robotları 0.60 altına inemez, handikap/değer serbest', () => {
  assert.equal(blind.MIN_SOFTEN, 0.6);
  assert.equal(circuit.MIN_SOFTEN, 0.6);
  const raw = { maiden: 0, 'track-weather': 0, handicap: 0, 'value-hunter': 0, 'form-momentum': 1, 'equipment-pedigree': 0.4, 'jockey-apprentice': 0.2 };
  const floored = blind.floorSoften(raw);
  for (const id of ['maiden', 'track-weather', 'equipment-pedigree', 'jockey-apprentice']) assert.equal(floored[id], 0.6, id);
  assert.equal(floored.handicap, 0);
  assert.equal(floored['value-hunter'], 0);
  assert.equal(floored['form-momentum'], 1);
  assert.equal(circuit.floorFactor(0, 'maiden'), 0.6);
  assert.equal(circuit.floorFactor(0, 'handicap'), 0);
  assert.equal(circuit.floorFactor(0, 'value-hunter'), 0);
  assert.equal(circuit.floorFactor(0.75, 'maiden'), 0.75);
  assert.equal(circuit.floorFactor(1, 'maiden'), 1);
  assert.equal(circuit.floorFactor(undefined, 'maiden'), 1);
  assert.deepEqual(circuit.floorSoften(raw), floored);
});

test('handikap ve değer avcısı doğal kalibrasyonda kalır (0 serbest)', () => {
  const race = { no: 1, raceType: 'Handikap 15', type: 'Handikap 15', distance: 1200, surface: 'Kum' };
  const light = { number: 1, name: 'HAFİF AT', score: 50, weight: 53, form: '12', agf: 6, workoutFit: 70, features: { weightFit: 70, rating: 80, pedigree: 60 } };
  const heavy = { number: 2, name: 'AĞIR AT', score: 45, weight: 56, form: '55', agf: 20, features: { weightFit: 40, rating: 40, pedigree: 40 } };
  const on = mesh.apply(race, [{ ...light }, { ...heavy }], { soften: { handicap: 1, 'value-hunter': 1 } });
  const off = mesh.apply(race, [{ ...light }, { ...heavy }], { soften: { handicap: 0, 'value-hunter': 0 } });
  assert.ok((on[0]?.botLabels || []).includes('Handikap sıklet avantajı (1.5x)'));
  assert.ok((on[0]?.botLabels || []).some((label) => label.startsWith('Gizli değer')));
  assert.ok(!(off[0]?.botLabels || []).some((label) => /Handikap sıklet|Gizli değer/.test(label)));
  // v322.0: toplam yan sinyal ±4'e kilitlendi; fark etiketlerde ve >= delta'da görünür.
  assert.ok(Number(on[0]?.botDelta) >= Number(off[0]?.botDelta || 0));
  assert.ok((on[0]?.botLabels || []).length > (off[0]?.botLabels || []).length);
});

test('maiden sinyali soften:0 verilse bile canlıda açık kalır', () => {
  const race = { no: 1, raceType: 'Maiden', type: 'Maiden', distance: 1200, surface: 'Kum' };
  const horse = {
    number: 5,
    name: 'YÜKSELEN TAY',
    score: 50,
    form: '9895',
    workoutTime: '0.55.50',
    workoutDistance: 800,
    workoutFit: 75,
    agf: 8,
    features: { pedigree: 55 }
  };
  const forcedOff = mesh.apply(race, [horse], { soften: { maiden: 0 } });
  const normal = mesh.apply(race, [horse], {});
  assert.ok(Number(forcedOff[0]?.botDelta) > 0, `botDelta=${forcedOff[0]?.botDelta}`);
  assert.equal(Number(forcedOff[0]?.botDelta), Number(normal[0]?.botDelta));
  assert.ok((forcedOff[0]?.botLabels || []).includes('Yükselen Maiden Tay'));
});

test('küçük bütçede bankosuz Maiden ayağı 3 seçim alır ve #11 3. slota terfi eder', () => {
  const picks = fixturePicks();
  const floored = budget.withRiskFloor(picks);
  assert.ok(floored.changed >= 1);
  assert.ok(floored.donors >= 1, 'net favori donor ayağı işaretlenmeli');
  const donor = floored.picks.find((pick) => pick.riskDonor === true);
  assert.ok(donor, 'riskDonor bulunmalı');
  assert.equal(protection.singleFloorOf(donor, false), 1);
  assert.equal(protection.isValidatedSingle(donor), true);
  const risk = floored.picks.filter((pick) => pick.riskFloor3 === true);
  assert.ok(risk.length >= 1);
  for (const pick of risk) assert.equal(protection.singleFloorOf(pick, false), 3);

  // 120 TL: korumalı plan kurulur, Maiden ayağı tam 3 seçim, 3. slot #11.
  const planned = mesh.plan(picks, 120, 1.25, {});
  assert.equal(planned.ok, true, planned.error);
  assert.equal(planned.plan.counts[2], 3);
  const leg3 = planned.picks[2].ranked.slice(0, 3).map((horse) => Number(horse.number));
  assert.deepEqual(leg3, [7, 3, 11]);
  assert.ok(planned.plan.total <= 120);

  // 80 TL: güvenli taban (72 kolon = 90 TL) yetmez; bütçe içi kurgu Maiden'ı 3'te tutar.
  const refused = mesh.plan(picks, 80, 1.25, {});
  assert.equal(refused.ok, false);
  assert.equal(refused.minimumColumns, 72);
  const fit = budgetFit.build(refused.picks, 80, 1.25);
  assert.equal(fit.ok, true);
  assert.ok(fit.plan.columns <= 64);
  assert.equal(fit.plan.counts[2], 3);
  const audited = couponEngine.audit(refused.picks, fit.plan, 80, 1.25, { requireBudgetUse: false });
  assert.equal(audited.ok, true, JSON.stringify(audited.errors));
  const economyLeg3 = audited.picks[2].ranked.slice(0, 3).map((horse) => Number(horse.number));
  assert.deepEqual(economyLeg3, [7, 3, 11]);
});

test('KURAL A: 120-1200 TL arasında hiçbir ayak küçülmez (donor relief dahil)', () => {
  const picks = fixturePicks();
  const budgets = [120, 160, 200, 240, 300, 480, 600, 900, 1200];
  let previous = null;
  for (const budget of budgets) {
    const planned = mesh.plan(picks, budget, 1.25, {});
    assert.equal(planned.ok, true, `${budget} TL: ${planned.error}`);
    const counts = planned.plan.counts;
    if (previous) {
      counts.forEach((count, index) => {
        assert.ok(count >= previous[index], `${budget} TL ${index + 1}. ayak ${previous[index]} -> ${count}`);
      });
    }
    previous = counts;
  }
});

test('risk tabanı olmayan kartta bütçe içi kurgu birebir korunur', () => {
  const picks = [
    { no: 1, raceType: 'Handikap 13', ranked: [{ number: 1, agf: 40 }, { number: 2, agf: 25 }] },
    { no: 2, raceType: 'Handikap 13', ranked: [{ number: 3, agf: 35 }, { number: 4, agf: 20 }] },
    { no: 3, raceType: 'Handikap 13', ranked: [{ number: 5, agf: 30 }, { number: 6, agf: 18 }] },
    { no: 4, raceType: 'Handikap 13', ranked: [{ number: 7, agf: 32 }, { number: 8, agf: 16 }] },
    { no: 5, raceType: 'Handikap 13', ranked: [{ number: 9, agf: 28 }, { number: 10, agf: 14 }] },
    { no: 6, raceType: 'Handikap 13', ranked: [{ number: 11, agf: 26 }, { number: 12, agf: 12 }] }
  ];
  const floored = budget.withRiskFloor(picks);
  assert.equal(floored.changed, 0);
  assert.equal(floored.donors, 0);
  const fit = budgetFit.build(picks, 8, 1);
  assert.equal(fit.ok, true);
  assert.equal(fit.plan.counts.reduce((product, count) => product * count, 1), 8);
  assert.ok(fit.plan.counts.every((count) => count >= 1));
});
