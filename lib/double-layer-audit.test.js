// v311 — Çift katmanlı kalkan uçtan uca denetimi. Gerçek altın kart (İstanbul 15.11.2026)
// üzerinde parser → analiz → kupon → master zinciri hiçbir kuralı tetiklemez; altın plan
// 432 kolon / 540 TL birebir korunur. Ayrıca kasıtlı hatalı senaryolar her katmanda yakalanır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const ekuri = require('./ekuri.js');
const protection = require('./coupon-protection.js');
const parserGuard = require('./parser-guard.js');
const analysisGuard = require('./analysis-guard.js');
const couponEngine = require('./coupon-engine.js');
const masterGate = require('./master-audit-gate.js');
const auditReport = require('./audit-report.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const PASS = { signal: 'LOCAL_GUARD_PASS' };

function goldenPicks() {
  const detailed = parser.parseRacesDetailed(read('fixtures/istanbul-2026-11-15-r1-r6.txt'));
  const races = detailed.races;
  const legs = races.map((race) => ({
    race,
    ranked: ekuri.selectionUnits(scoring.analyzeRace(race, { disableDynamicWeights: true }))
  }));
  return { races, picks: protection.legsToPicks(legs) };
}

test('golden card: parser → analysis → coupon → master all pass and the 432/540 plan is unchanged', () => {
  const { races, picks } = goldenPicks();

  const parsed = parserGuard.guard({ races }, { unitPrice: 1.25, foreign: false });
  assert.equal(parsed.ok, true, parsed.errors.join(' '));
  assert.equal(parsed.signal, 'LOCAL_GUARD_PASS');

  // Analiz kalkanı: form/KGS boş olduğu için hiçbir kural tetiklenmez; skorlar değişmez.
  for (const race of parsed.races) {
    const ranked = ekuri.selectionUnits(scoring.analyzeRace(race, { disableDynamicWeights: true }));
    const guarded = analysisGuard.guardRanking(race, ranked, { coreScores: ranked });
    assert.equal(guarded.report.ok, true);
    assert.equal(guarded.report.changes.length, 0, `${race.no}. koşuda beklenmeyen puan değişikliği`);
  }

  const planned = protection.planCoupon(picks, 600, 1.25);
  assert.equal(planned.ok, true);
  assert.deepEqual(planned.plan.counts, [3, 3, 2, 4, 2, 3]);
  assert.equal(planned.plan.columns, 432);
  assert.equal(planned.plan.total, 540);

  const coupon = couponEngine.audit(picks, planned.plan, 600, 1.25);
  assert.equal(coupon.ok, true, coupon.errors.join(' '));
  assert.deepEqual(coupon.plan.counts, [3, 3, 2, 4, 2, 3]);
  assert.equal(coupon.plan.columns, 432);
  assert.equal(coupon.plan.total, 540);

  const master = masterGate.evaluate({
    picks: coupon.picks,
    plan: coupon.plan,
    budget: 600,
    unit: 1.25,
    guards: { parser: parsed, analysis: PASS, coupon }
  });
  assert.equal(master.ok, true, master.failures.map((failure) => failure.code).join(' '));

  const report = auditReport.build({ parser: parsed, analysis: PASS, coupon, master });
  assert.equal(report.ok, true);
  assert.equal(report.badge.key, 'pass');
  assert.equal(report.layers.length, 4);
  assert.deepEqual(report.layers.map((layer) => layer.key), ['parser', 'analysis', 'coupon', 'master']);
});

test('deliberate faults: scratched leak, wrong unit price, NaN score, KGS 191 narrow, double ekuri, budget overrun', () => {
  // 1) Parser: (Koşmaz) sızması ve yanlış birim fiyat.
  const dirtyParse = parserGuard.guard({
    races: [{ no: 1, horses: [{ number: 1, name: 'A', scratched: true }, { number: 2, name: 'B' }] }]
  }, { unitPrice: 1.0, foreign: false });
  assert.equal(dirtyParse.ok, false);
  assert.match(dirtyParse.errors.join(' '), /1\.25 TL olmalı/);
  assert.equal(dirtyParse.races[0].horses.length, 1);

  // 2) Analiz: NaN skor 50'ye çekilir, modelShare 1'e normalize edilir.
  const nanRanked = analysisGuard.guardRanking({ no: 1, type: 'Handikap' }, [
    { number: 1, name: 'A', score: NaN, modelShare: 2, features: { rating: 70, market: 60 }, coverage: 50 },
    { number: 2, name: 'B', score: 60, modelShare: 2, features: { rating: 60, market: 50 }, coverage: 50 }
  ], { annotate: false });
  assert.equal(nanRanked.report.ok, true);
  assert.equal(nanRanked.ranked[0].score, 50);
  const sum = nanRanked.ranked.reduce((total, horse) => total + horse.modelShare, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);

  // 3) Kupon: dar ayakta KGS 191 + çift eküri onarılır; geniş planda bütçe aşımı düşürülür.
  const dirtyPicks = [
    {
      no: 1,
      raceType: 'Handikap',
      ranked: [
        { number: 1, name: 'A', score: 80, modelShare: 0.4, agf: 20, daysSinceLastRace: 191, couplingGroup: 'G1' },
        { number: 2, name: 'B', score: 70, modelShare: 0.3, agf: 30, couplingGroup: 'G1' },
        { number: 3, name: 'C', score: 60, modelShare: 0.2, agf: 25, couplingGroup: 'G2' },
        { number: 4, name: 'D', score: 50, modelShare: 0.1, agf: 15, couplingGroup: 'G3' }
      ]
    },
    ...Array.from({ length: 5 }, (_, index) => ({
      no: index + 2,
      raceType: 'Handikap',
      ranked: [
        { number: 1, name: `E${index}`, score: 80, modelShare: 0.4, agf: 40, couplingGroup: `H${index}` },
        { number: 2, name: `F${index}`, score: 70, modelShare: 0.3, agf: 30, couplingGroup: `I${index}` },
        { number: 3, name: `G${index}`, score: 60, modelShare: 0.2, agf: 20, couplingGroup: `J${index}` }
      ]
    }))
  ];
  const narrowPlan = { counts: [2, 2, 2, 2, 2, 2], columns: 64, total: 80 };
  const repaired = couponEngine.audit(dirtyPicks, narrowPlan, 80, 1.25);
  assert.equal(repaired.ok, true, repaired.errors.join(' '));
  assert.ok(repaired.plan.total <= 80 + 1e-9);
  const firstSelected = repaired.picks[0].ranked.slice(0, repaired.plan.counts[0]);
  assert.ok(!firstSelected.some((horse) => horse.number === 1), 'KGS 191 horse removed from a narrow leg');
  const groups = firstSelected.map((horse) => horse.couplingGroup);
  assert.equal(new Set(groups).size, groups.length, 'double ekuri removed');

  const widePlan = { counts: [5, 5, 5, 5, 5, 5], columns: 15625, total: 19531.25 };
  const budgetRepaired = couponEngine.audit(dirtyPicks, widePlan, 300, 1.25);
  assert.equal(budgetRepaired.ok, true, budgetRepaired.errors.join(' '));
  assert.ok(budgetRepaired.plan.total <= 300 + 1e-9, 'budget overrun reduced');

  // 4) Master: onarılmış plan geçer; kasıtlı FAIL sinyali reddedilir.
  const masterPass = masterGate.evaluate({
    picks: repaired.picks,
    plan: repaired.plan,
    budget: 80,
    unit: 1.25,
    guards: { parser: PASS, analysis: PASS, coupon: repaired }
  });
  assert.equal(masterPass.ok, true, masterPass.failures.map((failure) => failure.code).join(' '));

  const masterFail = masterGate.evaluate({
    picks: repaired.picks,
    plan: repaired.plan,
    budget: 80,
    unit: 1.25,
    guards: { parser: PASS, analysis: { signal: 'LOCAL_GUARD_FAIL', errors: ['NaN'] }, coupon: repaired }
  });
  assert.equal(masterFail.ok, false);
  assert.ok(masterFail.failures.some((failure) => failure.code === 'GUARD_NOT_PASS'));
});

test('master self-healing: unrepaired locks keep the plan and show a warning badge', () => {
  // v320.0: 1 at/ayak "Güvenli Yedek Mod" kaldırıldı. Onarım tutmazsa plan korunur.
  const picks = [{ no: 1, raceType: 'Handikap', difficulty: { key: 'chaos', label: 'Kaos ayak' }, ranked: [
    { number: 1, name: 'A', score: 60, agf: 30 },
    { number: 2, name: 'B', score: 55, agf: 20 },
    { number: 3, name: 'C', score: 50, agf: 15 },
    { number: 4, name: 'D', score: 45, agf: 10 }
  ] }];
  const plan = { counts: [2], columns: 2, total: 2.5 };
  const result = masterGate.run({
    picks,
    plan,
    budget: 0,
    unit: 1.25,
    guards: { parser: PASS, analysis: PASS, coupon: PASS },
    repair: () => ({ picks, plan: { counts: [1], columns: 1, total: 1.25 } }),
    maxAttempts: 3
  });
  assert.equal(result.safeFallback, false);
  assert.equal(result.degraded, true);
  assert.equal(result.badge.key, 'warn');
  assert.deepEqual(result.plan.counts, [2], 'the AGF-ordered plan must not collapse to one horse per leg');
  const report = auditReport.build({ parser: PASS, analysis: PASS, coupon: PASS, master: result });
  assert.equal(report.safeFallback, false);
  assert.equal(report.degraded, true);
  assert.equal(report.badge.key, 'warn');
  assert.ok(auditReport.lines(report).some((line) => /UYARI \(plan korundu\)/.test(line)));
});
