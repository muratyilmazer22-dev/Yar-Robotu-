// v311.1 — 18.12.2026 Cranbourne (Avustralya) Golden Regression.
// Kullanıcının verdiği gerçek satırlar (3. koşu 2/3/6/11 Koşmaz, 7-TORZANNIE %4 AGF;
// 4. koşu 10-PARI MOI KGS=191; 5. koşu 3-WHAT ABOUT JUNIOR KGS=254, 5-IRON TYCOON %37,
// 4-EXCELAMIDAS %21; 7. koşu 9-CHURCHILL LANE Gny 1.85 / AGF %5) korunur; kartın diğer
// atları kuponu uçtan uca çalıştırmak için temsilîdir ve bu dosyada açıkça işaretlidir.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const ekuri = require('../lib/ekuri.js');
const couponEngine = require('../lib/coupon-engine.js');
const masterGate = require('../lib/master-audit-gate.js');
const edgeProtection = require('../lib/race-edge-protection.js');
const parserGuard = require('../lib/parser-guard.js');
const unitPrice = require('../lib/unit-price.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const PASS = { signal: 'LOCAL_GUARD_PASS' };

function cranbourne() {
  const text = read('fixtures/cranbourne-2026-12-18-real.txt');
  const detailed = parser.parseRacesDetailed(text);
  return { text, detailed, meta: parser.parseBulletinMetadata(text) };
}

function pickFor(race) {
  return {
    no: race.no,
    raceType: race.type,
    ranked: ekuri.selectionUnits(scoring.analyzeRace(race, { disableDynamicWeights: true }))
  };
}

test('Cranbourne 18.12.2026: foreign card locks 1.00 TL and AGF 90% / Gny 10% market weight', () => {
  const { text, meta } = cranbourne();
  assert.equal(meta.countryCode, 'AU');
  assert.equal(meta.city, 'Cranbourne');
  const resolved = unitPrice.resolveUnitPrice({ rawText: text, foreign: true });
  assert.equal(resolved.price, 1.0);
  assert.equal(resolved.foreign, true);
  assert.deepEqual(scoring.marketWeightsFor({ countryCode: 'AU' }), { agf: 0.9, odds: 0.1, foreign: true });
  assert.deepEqual(scoring.marketWeightsFor({ countryCode: 'TR' }), { agf: 0.35, odds: 0.65, foreign: false });
});

test('1) Race 3: (Koşmaz) 2/3/6/11 removed; a 2-horse leg picks from AGF top-3, never 7-TORZANNIE', () => {
  const { detailed } = cranbourne();
  const guarded = parserGuard.guard(detailed, { unitPrice: 1.0, foreign: true });
  assert.equal(guarded.ok, true, guarded.errors.join(' '));
  const race = guarded.races.find((entry) => entry.no === 3);
  assert.equal(race.horses.length, 8);
  assert.ok(!race.horses.some((horse) => [2, 3, 6, 11].includes(Number(horse.number ?? horse.no))));
  assert.ok(!race.horses.some((horse) => horse.scratched));

  const pick = pickFor(race);
  const result = couponEngine.audit([pick], { counts: [2], columns: 2, total: 2 }, 1000, 1.0, { requireBudgetUse: false });
  assert.equal(result.ok, true, result.errors.join(' '));
  const selected = result.picks[0].ranked.slice(0, 2).map((horse) => Number(horse.number));
  assert.ok(selected.includes(1));
  assert.ok(selected.every((number) => [1, 5, 12].includes(number)), `selected ${selected} must come from AGF top-3 (1, 5, 12)`);
  assert.ok(!selected.includes(7), 'TORZANNIE (%4 AGF) must not enter a 2-horse leg');
});

test('2) Race 4: KGS=191 10-PARI MOI is never in a 1-3 horse narrow leg', () => {
  const { detailed } = cranbourne();
  const guarded = parserGuard.guard(detailed, { unitPrice: 1.0, foreign: true });
  const race = guarded.races.find((entry) => entry.no === 4);
  const pick = pickFor(race);
  const result = couponEngine.audit([pick], { counts: [3], columns: 3, total: 3 }, 1000, 1.0, { requireBudgetUse: false });
  assert.equal(result.ok, true, result.errors.join(' '));
  const selected = result.picks[0].ranked.slice(0, 3).map((horse) => Number(horse.number));
  assert.ok(!selected.includes(10), `PARI MOI KGS=191 must not enter a 3-horse leg: ${selected}`);
  assert.ok(selected.every((number) => number !== 10));
});

test('3) Race 5: KGS=254 3-WHAT ABOUT JUNIOR is excluded; 5-IRON TYCOON and 4-EXCELAMIDAS stay in', () => {
  const { detailed } = cranbourne();
  const guarded = parserGuard.guard(detailed, { unitPrice: 1.0, foreign: true });
  const race = guarded.races.find((entry) => entry.no === 5);
  const pick = pickFor(race);
  const result = couponEngine.audit([pick], { counts: [2], columns: 2, total: 2 }, 1000, 1.0, { requireBudgetUse: false });
  assert.equal(result.ok, true, result.errors.join(' '));
  const selected = result.picks[0].ranked.slice(0, 2).map((horse) => Number(horse.number));
  assert.ok(!selected.includes(3), `WHAT ABOUT JUNIOR KGS=254 must not enter: ${selected}`);
  assert.ok(selected.includes(5), 'IRON TYCOON (%37 AGF) must stay in');
  assert.ok(selected.includes(4), 'EXCELAMIDAS (%21 AGF) must stay in');
});

test('4) Race 7: Gny 1.85 / AGF %5 9-CHURCHILL LANE is never the market favourite or primary slot', () => {
  const { detailed } = cranbourne();
  const guarded = parserGuard.guard(detailed, { unitPrice: 1.0, foreign: true });
  const race = guarded.races.find((entry) => entry.no === 7);
  const scored = scoring.analyzeRace(race, { disableDynamicWeights: true });
  const churchill = scored.find((horse) => horse.name.includes('CHURCHILL LANE'));
  assert.equal(Number(churchill.agf), 5);
  assert.equal(Number(churchill.odds), 1.85);
  assert.notEqual(churchill.marketRank, 1, 'AGF %5 must not be market rank 1');
  assert.equal(Number(scoring.sortByMarketRank(scored)[0].number), 1, 'AGF %35 horse is the market favourite');
  const protectedRanked = edgeProtection.protectRanking(race, scored, {});
  assert.notEqual(Number(protectedRanked[0].number), 9, 'foreign edge protection must not anchor Gny 1.85 / AGF %5 to rank 1');
  assert.ok(protectedRanked.slice(0, 2).every((horse) => Number(horse.agf) >= 10));

  const pick = pickFor(race);
  const slots = couponEngine.slotHorses(pick, 1);
  assert.equal(slots.selected.length, 1);
  assert.notEqual(Number(slots.selected[0].number), 9);
  assert.ok(Number(slots.selected[0].agf) >= 10, 'primary slot requires AGF >= 10%');
});

test('master audit passes the repaired Cranbourne legs and rejects the unrepaired KGS risk', () => {
  const { detailed } = cranbourne();
  const guarded = parserGuard.guard(detailed, { unitPrice: 1.0, foreign: true });
  const picks = [3, 4, 5].map((no) => pickFor(guarded.races.find((race) => race.no === no)));
  const counts = [2, 3, 2];
  const plan = { counts, columns: 12, total: 12 };
  const coupon = couponEngine.audit(picks, plan, 1000, 1.0, { requireBudgetUse: false });
  assert.equal(coupon.ok, true, coupon.errors.join(' '));
  const master = masterGate.evaluate({
    picks: coupon.picks,
    plan: coupon.plan,
    budget: coupon.plan.total,
    unit: 1.0,
    guards: { parser: guarded, analysis: PASS, coupon }
  });
  assert.equal(master.ok, true, master.failures.map((failure) => failure.code).join(' '));

  // KGS riskli atı (10-PARI MOI, KGS 191 · AGF %8) dar ayağa ZORLA koyduğumuzda kalkan reddeder.
  // v346: form yönü düzeltildiği için bu at artık ilk-3'te değil; risk kuralı sıralamaya bağlı değil.
  const legFour = pickFor(guarded.races.find((race) => race.no === 4));
  const riskyUnit = legFour.ranked.find((unit) => Number(unit.daysSinceLastRace) >= 120);
  assert.ok(riskyUnit, 'KGS 191 atı kartta bulunmalı');
  const raw = [{ ...legFour, ranked: [riskyUnit, ...legFour.ranked.filter((unit) => unit !== riskyUnit)] }];
  const rejected = masterGate.evaluate({
    picks: raw,
    plan: { counts: [3], columns: 3, total: 3 },
    budget: 0,
    unit: 1.0,
    guards: { parser: PASS, analysis: PASS, coupon: PASS }
  });
  assert.equal(rejected.ok, false);
  assert.ok(rejected.failures.some((failure) => failure.code === 'NARROW_KGS_RISK'));
});

test('Cranbourne scoring is deterministic', () => {
  const { detailed } = cranbourne();
  const race = detailed.races.find((entry) => entry.no === 7);
  const first = scoring.analyzeRace(race, { disableDynamicWeights: true }).map((horse) => [horse.number, horse.score, horse.modelShare]);
  const second = scoring.analyzeRace(race, { disableDynamicWeights: true }).map((horse) => [horse.number, horse.score, horse.modelShare]);
  assert.deepEqual(first, second);
});
