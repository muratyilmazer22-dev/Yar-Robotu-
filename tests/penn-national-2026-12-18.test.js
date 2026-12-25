// v320.0 — 18.12.2026 Penn National (ABD) Golden Regression.
// Kullanıcının verdiği kart yapısı korunur: 8 koşu, orta ayaklarda ÇİFT AGF satırı
// (üst = 1. Altılı, alt = 2. Altılı), 999.99 yer tutucu oranlar ve Koşmaz atlar
// (3. koşu #7, 6. koşu #3-#4, 7. koşu #2). Kartın at adları/sayıları uçtan uca kupon
// testi için temsilîdir; bu dosyada açıkça SİMÜLASYON olarak işaretlidir.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const foreign = require('../lib/intelligence/foreignRaceAnalyzer.js');
const parserGuard = require('../lib/parser-guard.js');
const unitPrice = require('../lib/unit-price.js');
const scoring = require('../scoring.js');
const ekuri = require('../lib/ekuri.js');
const protection = require('../lib/coupon-protection.js');
const couponOptimizer = require('../lib/coupon-optimizer.js');
const couponEngine = require('../lib/coupon-engine.js');
const masterGate = require('../lib/master-audit-gate.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const FIXTURE = 'fixtures/penn-national-2026-12-18-sim.txt';

function penn() {
  const text = read(FIXTURE);
  const merged = foreign.mergeAgfContinuationLines(text);
  const detailed = parser.parseRacesDetailed(merged);
  const unit = unitPrice.resolveUnitPrice({ rawText: text, foreign: true });
  const guarded = parserGuard.guard(detailed, { unitPrice: unit, foreign: true });
  return { text, detailed, guarded, unit };
}

function cloneRaces(races) {
  return JSON.parse(JSON.stringify(races));
}

function buildPool(races, ordinal) {
  // 1. Altılı 1–6, 2. Altılı 3–8 (8 koşulu kartın son altı kuralı).
  const start = ordinal === 1 ? 1 : 3;
  const poolRaces = cloneRaces(races.filter((race) => race.no >= start && race.no < start + 6));
  foreign.applyPoolAgf(poolRaces, ordinal);
  const legs = poolRaces.map((race) => protection.buildLeg(
    race,
    ekuri.selectionUnits(scoring.analyzeRace(race, { disableDynamicWeights: true })),
    { foreignContext: true, marketFirst: true }
  ));
  return { poolRaces, legs, picks: protection.legsToPicks(legs) };
}

function planPool(pool, budget, unit) {
  const planned = protection.planCoupon(pool.picks, budget, unit, 'auto', {});
  assert.equal(planned.ok, true, planned.error);
  let picks = pool.picks;
  let plan = planned.plan;
  const audit = couponEngine.audit(picks, plan, budget, unit, { requireBudgetUse: true });
  if (audit.ok) { picks = audit.picks; plan = audit.plan; }
  const master = masterGate.run({
    picks,
    plan,
    budget,
    unit,
    guards: { parser: { signal: 'LOCAL_GUARD_PASS' }, analysis: { signal: 'LOCAL_GUARD_PASS' }, coupon: audit },
    repair: (failures, attempt, state) => {
      const repaired = couponEngine.repair(state.picks, state.plan, failures, budget, unit);
      return repaired?.ok ? { picks: repaired.picks, plan: repaired.plan } : null;
    },
    maxAttempts: 3
  });
  return { planned, audit, master, picks, plan };
}

test('Penn National 18.12.2026: 8 races, foreign 1.00 TL, two six-race pools (1-6 and 3-8)', () => {
  const { text, detailed, guarded, unit } = penn();
  assert.equal(detailed.races.length, 8);
  assert.equal(guarded.ok, true, guarded.errors.join(' '));
  assert.equal(unit.price, 1.0);
  assert.equal(unit.foreign, true);
  assert.equal(parser.parseBulletinMetadata(text).countryCode, 'US');
  const pools = couponOptimizer.getPoolPlan(guarded.races, text);
  assert.deepEqual(pools.map((pool) => pool.start), [1, 3]);
  assert.deepEqual(pools.map((pool) => pool.ordinal), [1, 2]);
  for (const pool of pools) assert.equal(pool.complete !== false, true);
});

test('double AGF: 1st Altılı uses the upper row, 2nd Altılı uses the lower row', () => {
  const { guarded } = penn();
  const first = buildPool(guarded.races, 1);
  const second = buildPool(guarded.races, 2);
  const horseOf = (pool, raceNo, number) => pool.poolRaces
    .find((race) => race.no === raceNo).horses.find((horse) => Number(horse.number ?? horse.no) === number);

  // 4. koşu #1: üst satır %30, alt satır %8. 4. koşu #4: üst %10, alt %30.
  assert.deepEqual(horseOf(first, 4, 1).agfValues, [30, 8]);
  assert.equal(horseOf(first, 4, 1).agf, 30, '1. Altılı üst AGF satırını kullanmalı');
  assert.equal(horseOf(first, 4, 4).agf, 10);
  assert.equal(horseOf(second, 4, 1).agf, 8, '2. Altılı alt AGF satırını kullanmalı');
  assert.equal(horseOf(second, 4, 4).agf, 30);
  // Havuz dışındaki koşularda (1-2 ve 7-8) tek AGF satırı vardır.
  assert.equal(horseOf(first, 1, 1).agf, 30);
  assert.equal(horseOf(second, 8, 1).agf, 30);
});

test('scratched runners (3/7, 6/3, 6/4, 7/2) never appear in analysis or coupon pools', () => {
  const { guarded } = penn();
  const scratched = [[3, 7], [6, 3], [6, 4], [7, 2]];
  for (const [raceNo, number] of scratched) {
    const race = guarded.races.find((entry) => entry.no === raceNo);
    assert.equal(race.horses.some((horse) => Number(horse.number ?? horse.no) === number), false,
      `${raceNo}. koşu #${number} analiz havuzunda kalmamalı`);
  }
  // 6. koşu #4 yalnız ganyan "-" ile işaretliydi; normalizer onu da çıkardı.
  assert.equal(guarded.report.stats.scratchedByOdds >= 1, true);
  for (const ordinal of [1, 2]) {
    const pool = buildPool(guarded.races, ordinal);
    for (const [raceNo, number] of scratched) {
      const raceNumbers = pool.poolRaces.find((race) => race.no === raceNo)?.horses.map((horse) => Number(horse.number ?? horse.no)) || [];
      assert.equal(raceNumbers.includes(number), false, `${ordinal}. havuz ${raceNo}. koşu #${number} içermemeli`);
    }
    for (const pick of pool.picks) {
      const selected = (pick.ranked || []).slice(0, Number(pick.count) || pick.ranked.length)
        .map((unit) => Number(unit.number ?? unit.no));
      for (const [raceNo, number] of scratched) {
        if (Number(pick.no) !== raceNo) continue;
        assert.equal(selected.includes(number), false, `${ordinal}. havuz ${raceNo}. ayak #${number} seçilmemeli: ${selected}`);
      }
    }
  }
});

test('999.99 placeholder odds are null, never numeric odds', () => {
  const { guarded } = penn();
  const race2 = guarded.races.find((race) => race.no === 2);
  const race8 = guarded.races.find((race) => race.no === 8);
  assert.equal(race2.horses.find((horse) => Number(horse.number ?? horse.no) === 9).odds, null);
  assert.equal(race8.horses.find((horse) => Number(horse.number ?? horse.no) === 10).odds, null);
  // Gerçek oranlar korunur.
  assert.equal(race2.horses.find((horse) => Number(horse.number ?? horse.no) === 1).odds, 4);
});

test('2nd Altılı never falls back to one horse per leg and passes the master gate', () => {
  const { guarded, unit } = penn();
  for (const ordinal of [1, 2]) {
    const pool = buildPool(guarded.races, ordinal);
    const result = planPool(pool, 240, unit.price);
    assert.equal(result.master.safeFallback, false, `${ordinal}. havuz güvenli yedek moda düşmemeli`);
    assert.equal(result.master.degraded, false, `${ordinal}. havuz kalkan uyarısına düşmemeli: ${result.master.failures.map((failure) => failure.code).join(' ')}`);
    assert.equal(result.master.ok, true);
    assert.equal(result.plan.counts.length, 6);
    // v346.1: tek at YASAK yalnız kaos / noSingle ayaklar için geçerlidir. Doğrulanmış banko
    // (model lideri + 2. atla anlamlı fark) tek ata inebilir; bunun dışında taban 2'dir.
    const bankoDecision = require('../lib/banko-decision');
    result.picks.forEach((pick, index) => {
      if (result.plan.counts[index] >= 2) return;
      assert.equal(Boolean(pick.chaosLeg), false, `${ordinal}. havuz ${index + 1}. ayak kaos ve tek at`);
      assert.equal(Boolean(pick.noSingle), false, `${ordinal}. havuz ${index + 1}. ayak noSingle ve tek at`);
      const lock = pick.bankoLock || {};
      assert.equal(lock.locked, true, `${ordinal}. havuz ${index + 1}. ayak tek at ama banko kanıtı yok`);
      assert.ok(Number(lock.gap) >= bankoDecision.CONFIG.SINGLE_GAP, `${ordinal}. havuz ${index + 1}. ayak banko farkı yetersiz: ${lock.gap}`);
    });
    assert.ok(result.plan.columns * unit.price <= 240 + 1e-9);
  }
});

test('the Penn National coupon is deterministic across two runs', () => {
  const first = penn();
  const second = penn();
  const a = planPool(buildPool(first.guarded.races, 2), 240, 1);
  const b = planPool(buildPool(second.guarded.races, 2), 240, 1);
  assert.deepEqual(a.plan.counts, b.plan.counts);
  assert.equal(a.plan.columns, b.plan.columns);
  assert.deepEqual(
    a.picks.map((pick) => (pick.ranked || []).slice(0, Number(pick.count)).map((unit) => Number(unit.number ?? unit.no))),
    b.picks.map((pick) => (pick.ranked || []).slice(0, Number(pick.count)).map((unit) => Number(unit.number ?? unit.no)))
  );
});
