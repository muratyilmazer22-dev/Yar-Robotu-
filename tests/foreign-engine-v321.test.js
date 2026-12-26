// v321.0 — İZOLE YABANCI YARIŞ MOTORU (FOREIGN_ENGINE_LOCK) regresyon testi.
//
// 18.12.2026 Oaklawn Park (3-8), Penn National (1-6) ve Turfway Park (1-6) kartları.
// SİMÜLASYON: TJK program sayfası bu ortamdan alınamadı (HTTP 429). Kullanıcının verdiği
// GERÇEK satırlar korunur (Oaklawn 3 (1) DIAMONDINTHEROUGH Gny 3.00; Oaklawn 5 (5) SPLIT
// SUCCESS KGS 132 / Gny 4.80; Penn 2 (2) ITWILLBEFUN AGF %49 / Gny 2.85 / HP 0; Turfway 1
// (13) SHESASCHTICKLER HP 0 / Gny 4.15 ve (7) TALLAHASSEE LASSIE HP 0 / Gny 2.30).
// Diğer at adları/sayısal alanlar temsilîdir; uydurma sonuç yoktur.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const parserGuard = require('../lib/parser-guard.js');
const unitPrice = require('../lib/unit-price.js');
const scoring = require('../scoring.js');
const ekuri = require('../lib/ekuri.js');
const protection = require('../lib/coupon-protection.js');
const engine = require('../lib/foreign-engine.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const FIXTURES = {
  oaklawn: 'fixtures/oaklawn-park-2026-12-18-v321-sim.txt',
  penn: 'fixtures/penn-national-2026-12-18-v321-sim.txt',
  turfway: 'fixtures/turfway-park-2026-12-18-v321-sim.txt'
};

function parseFixture(file) {
  const text = read(file);
  const detailed = parser.parseRacesDetailed(text);
  const unit = unitPrice.resolveUnitPrice({ rawText: text, foreign: true });
  const guarded = parserGuard.guard(detailed, { unitPrice: unit, foreign: true });
  return { text, detailed, guarded, unit };
}

function buildForeignPool(races, budget) {
  const legs = races.map((race) => protection.buildLeg(
    race,
    ekuri.selectionUnits(engine.applyToRanked(race, scoring.analyzeRace(race, { disableDynamicWeights: true }), {})),
    { foreignContext: true, marketFirst: true }
  ));
  let picks = protection.legsToPicks(legs);
  engine.applyToPicks(legs, picks, { maxColumns: Math.floor(budget) });
  const planned = protection.planCoupon(picks, budget, 1, 'auto', {});
  if (planned.ok) engine.applyPlanPolicy(picks);
  return { legs, picks, planned };
}

function couponEntry(picks, plan, name) {
  for (let index = 0; index < picks.length; index += 1) {
    const rank = picks[index].ranked.findIndex((unit) => String(unit.name || '').includes(name));
    if (rank >= 0) return { leg: index, rank: rank + 1, count: plan.counts[index], inside: rank < plan.counts[index] };
  }
  return null;
}

test('v321 foreign engine: three overseas cards parse, price 1.00 TL and the named horses enter the coupon', () => {
  for (const [key, file] of Object.entries(FIXTURES)) {
    const { detailed, guarded, unit } = parseFixture(file);
    assert.equal(detailed.races.length, 6, `${key}: 6 races`);
    assert.equal(detailed.warnings.length, 0, `${key}: no parse warning`);
    assert.equal(guarded.ok, true, `${key}: ${guarded.errors.join(' ')}`);
    assert.equal(unit.price, 1.0, `${key}: foreign unit price`);
    assert.equal(unit.foreign, true, `${key}: foreign card`);
    assert.equal(engine.isForeignRace(guarded.races[0]), true, `${key}: isForeign === true`);
  }

  const oaklawn = buildForeignPool(parseFixture(FIXTURES.oaklawn).guarded.races, 300);
  assert.equal(oaklawn.planned.ok, true, oaklawn.planned.error);
  const diamond = couponEntry(oaklawn.picks, oaklawn.planned.plan, 'DIAMONDINTHEROUGH');
  const split = couponEntry(oaklawn.picks, oaklawn.planned.plan, 'SPLIT SUCCESS');
  // v346 — Gny <= 3.50 atı ZORLA en üste çekilmez; yalnız sınırlı (+6) terfi alır. Bu yüzden
  // 300 TL'de ilk ayak 3 at taşır ve DIAMOND (sıra 4) kapsam dışıdır; ayak 4 ata çıkınca (2400 TL) kapsanır.
  assert.ok(diamond, 'DIAMONDINTHEROUGH havuzda olmalı');
  assert.equal(diamond.inside, false, 'zorla terfi kaldırıldı: 300 TL ilk ayakta ilk 3 dışında');
  const bigOaklawn = buildForeignPool(parseFixture(FIXTURES.oaklawn).guarded.races, 2400);
  assert.equal(bigOaklawn.planned.ok, true, bigOaklawn.planned.error);
  assert.ok(couponEntry(bigOaklawn.picks, bigOaklawn.planned.plan, 'DIAMONDINTHEROUGH')?.inside,
    'geniş bütçede DIAMONDINTHEROUGH kupona girmeli');
  assert.ok(split?.inside, 'Oaklawn 5 (5) SPLIT SUCCESS kuponda olmalı');

  const penn = buildForeignPool(parseFixture(FIXTURES.penn).guarded.races, 300);
  assert.equal(penn.planned.ok, true, penn.planned.error);
  const itwill = couponEntry(penn.picks, penn.planned.plan, 'ITWILLBEFUN');
  assert.ok(itwill?.inside, 'Penn National 2 (2) ITWILLBEFUN kuponda olmalı');

  const turfway = buildForeignPool(parseFixture(FIXTURES.turfway).guarded.races, 300);
  assert.equal(turfway.planned.ok, true, turfway.planned.error);
  const shes = couponEntry(turfway.picks, turfway.planned.plan, 'SHESASCHTICKLER');
  const talla = couponEntry(turfway.picks, turfway.planned.plan, 'TALLAHASSEE LASSIE');
  assert.ok(shes?.inside, 'Turfway 1 (13) SHESASCHTICKLER kuponda olmalı');
  assert.ok(talla?.inside, 'Turfway 1 (7) TALLAHASSEE LASSIE kuponda olmalı');
});

test('v321 rule 1: HP weight drops 60%, Gny <= 3.50 takes the top base, Gny <= 5.50 lifts into the pool top', () => {
  const adjusted = engine.adjustedWeights(scoring.BASE_WEIGHTS);
  assert.ok(Math.abs(adjusted.rating - scoring.BASE_WEIGHTS.rating * 0.4) < 1e-9, 'HP ağırlığı %60 düşmeli');
  assert.ok(adjusted.market > scoring.BASE_WEIGHTS.market, 'kalan kütle piyasaya gitmeli');
  assert.ok(adjusted.form > scoring.BASE_WEIGHTS.form, 'kalan kütle Son 6 formuna gitmeli');

  const { guarded } = parseFixture(FIXTURES.oaklawn);
  const race3 = guarded.races.find((race) => race.no === 3);
  const ranked3 = engine.applyToRanked(race3, scoring.analyzeRace(race3, { disableDynamicWeights: true }), {});
  const diamond = ranked3.find((horse) => String(horse.name).includes('DIAMONDINTHEROUGH'));
  assert.equal(diamond.foreignEngine.gnyTier, 'primary');
  // v346 — "Zorla en üste çekme" kaldırıldı: terfi en fazla +RULE_TOTAL_CAP (5) puandır ve
  // saha liderini ezmez. Gny 3.00 atı havuzda kalır ama model sıralaması korunur.
  const base = scoring.weightedFeatureScore(diamond.features, scoring.BASE_WEIGHTS, scoring.BASE_WEIGHTS, diamond.marketAgreement).score;
  assert.ok(diamond.score - base <= 5.01, `terfi sınırlı olmalı (baz ${base.toFixed(1)} → ${diamond.score})`);
  assert.ok(ranked3.indexOf(diamond) < 5, 'Gny 3.00 atı ilk 5 içinde kalmalı');

  const race5 = guarded.races.find((race) => race.no === 5);
  const ranked5 = engine.applyToRanked(race5, scoring.analyzeRace(race5, { disableDynamicWeights: true }), {});
  const split = ranked5.find((horse) => String(horse.name).includes('SPLIT SUCCESS'));
  assert.equal(split.foreignEngine.gnyTier, 'secondary');
  assert.ok(ranked5.indexOf(split) < 3, 'Gny 4.80 atı (AGF 4./5. olsa bile) havuzun ilk 3 sırasına girmeli');
});

test('v321 rule 1/2: 999.99 is "odds not open yet" (no penalty) and HP 0 + Gny <= 4.50 gets the ready bonus', () => {
  const penn = parseFixture(FIXTURES.penn).guarded.races;
  const race4 = penn.find((race) => race.no === 4);
  const pending = race4.horses.find((horse) => String(horse.name).includes('PENDING PRICE'));
  assert.equal(pending.odds, null, '999.99 oran null olmalı');
  assert.equal(String(pending.oddsRaw), '999.99');
  const ranked4 = engine.applyToRanked(race4, scoring.analyzeRace(race4, { disableDynamicWeights: true }), {});
  const pendingRanked = ranked4.find((horse) => String(horse.name).includes('PENDING PRICE'));
  assert.equal(pendingRanked.foreignEngine.oddsPending, true);
  assert.equal(pendingRanked.foreignEngine.gnyTier, 'none');
  assert.ok(pendingRanked.foreignEngine.reasons.includes('gny-pending'));

  const turfway = parseFixture(FIXTURES.turfway).guarded.races;
  const race1 = turfway.find((race) => race.no === 1);
  const ranked1 = engine.applyToRanked(race1, scoring.analyzeRace(race1, { disableDynamicWeights: true }), {});
  for (const name of ['SHESASCHTICKLER', 'TALLAHASSEE LASSIE']) {
    const horse = ranked1.find((entry) => String(entry.name).includes(name));
    assert.equal(horse.foreignEngine.hpZero, true, `${name}: HP 0 korunmalı`);
    assert.ok(horse.foreignEngine.reasons.includes('hp-zero-no-penalty'), `${name}: HP 0 ceza almamalı`);
  }
  const shes = ranked1.find((entry) => String(entry.name).includes('SHESASCHTICKLER'));
  assert.ok(shes.foreignEngine.reasons.includes('hp-zero-ready'), 'HP 0 + Gny 4.15 hazır tay bonusu almalı');
});

test('v321 rule 3: 60+ day KGS is softened 75% and 60-180 days with Gny <= 6.00 carries no penalty', () => {
  const turfway = parseFixture(FIXTURES.turfway).guarded.races;
  const race2 = turfway.find((race) => race.no === 2);
  const longBreak = race2.horses.find((horse) => String(horse.name).includes('LONG BREAK LADY'));
  const soft = engine.scoreHorse(longBreak, engine.adjustedWeights(scoring.BASE_WEIGHTS));
  assert.equal(soft.kgsPolicy, 'soft-window');
  assert.ok(soft.reasons.includes('kgs-no-penalty'));

  const race3 = turfway.find((race) => race.no === 3);
  const rested = race3.horses.find((horse) => String(horse.name).includes('RESTED RUNNER'));
  const softened = engine.scoreHorse(rested, engine.adjustedWeights(scoring.BASE_WEIGHTS));
  assert.equal(softened.kgsPolicy, 'softened');
  assert.ok(softened.reasons.includes('kgs-75-softened'));

  // 60 günden kısa arada ceza yok.
  const shortRest = engine.scoreHorse({ daysSinceLastRace: 20, odds: 8, features: { market: 50 } }, engine.adjustedWeights(scoring.BASE_WEIGHTS));
  assert.equal(shortRest.kgsPolicy, 'none');
});

test('v321 rule 4: data-missing/claiming legs never read "Daha net ayak"/"Tek" and get 3-4 picks when the budget allows', () => {
  const { guarded } = parseFixture(FIXTURES.oaklawn);
  const pool = buildForeignPool(guarded.races, 300);
  assert.equal(pool.planned.ok, true, pool.planned.error);
  const labels = pool.picks.map((pick) => pick.difficulty?.label || '');
  assert.equal(labels.some((label) => /Daha net ayak/.test(label)), false, 'kalkan ayağı "Daha net ayak" yazmamalı');
  assert.equal(labels.some((label) => /^Tek/.test(label) || /Banko ayak/.test(label)), false, 'kalkan ayağı "Tek/Banko" yazmamalı');
  for (let index = 0; index < pool.picks.length; index += 1) {
    assert.ok(pool.planned.plan.counts[index] >= 2, `${index + 1}. ayak en az 2 at taşımalı`);
    if (pool.picks[index].foreignDominant) {
      assert.equal(pool.picks[index].singleEligible, true, 'baskın lider Tek/Banko adayı olabilir');
      continue;
    }
    assert.equal(pool.picks[index].noSingle, true);
    assert.equal(pool.picks[index].singleEligible, false);
  }
  const wide = pool.planned.plan.counts.filter((count) => count >= 3).length;
  assert.ok(wide >= 2, `bütçe elverdiğince 3-4 atlık tarama olmalı (bulunan ${wide})`);

  // v350: baskın lider yalnız AGF payı %55 ve üstündeyse Tek/Banko adayıdır (Gny şartı kör testte tutmadı).
  const race7 = guarded.races.find((race) => race.no === 7);
  const ranked7 = engine.applyToRanked(race7, scoring.analyzeRace(race7, { disableDynamicWeights: true }), {});
  const claim = ranked7.find((horse) => String(horse.name).includes('CLAIM KING'));
  assert.equal(claim.foreignEngine.gnyTier, 'primary');
  assert.ok(Number(claim.agf) >= 35 && Number(claim.odds) <= 2.2);
  const claimPick = pool.picks.find((pick) => pick.no === 7);
  assert.notEqual(claimPick.foreignDominant, true, 'Gny 1.90 olsa da AGF %40 tek at için yetmez');
  assert.ok(pool.planned.plan.counts[pool.picks.indexOf(claimPick)] >= 2);
  const strong = { ...claimPick, ranked: claimPick.ranked.map((unit, index) => ({ ...unit, agf: index ? 5 : 80 })) };
  engine.applyToPicks([{ race: race7 }], [strong], { maxColumns: 300 });
  assert.equal(strong.foreignDominant, true, 'AGF payı %55 üstü lider tek at olabilir');
  assert.equal(strong.minPicks, 1);
});

test('v321 isolation: the domestic card is returned by reference and 999.99 never throws', () => {
  const domestic = parseFixture('fixtures/istanbul-2026-11-15-r1-r6.txt');
  const race = domestic.guarded?.races?.[0] || domestic.detailed.races[0];
  const ranked = scoring.analyzeRace(race, { disableDynamicWeights: true });
  assert.equal(engine.isForeignRace(race), false);
  assert.equal(engine.applyToRanked(race, ranked, {}), ranked, 'yerli kartta sıralama AYNI referansla dönmeli');
  const picks = [{ ranked }];
  assert.equal(engine.applyToPicks([race], picks, { maxColumns: 300 }), picks, 'yerli kartta picks AYNI referansla dönmeli');

  for (const file of Object.values(FIXTURES)) {
    const { guarded } = parseFixture(file);
    for (const entry of guarded.races) {
      const result = engine.applyToRanked(entry, scoring.analyzeRace(entry, { disableDynamicWeights: true }), {});
      for (const horse of result) {
        assert.ok(Number.isFinite(horse.score), 'skor NaN olmamalı');
        assert.ok(Number.isFinite(horse.modelShare), 'modelShare NaN olmamalı');
      }
    }
  }
});

test('v321 determinism: two runs produce identical counts, labels and picks', () => {
  const first = buildForeignPool(parseFixture(FIXTURES.penn).guarded.races, 300);
  const second = buildForeignPool(parseFixture(FIXTURES.penn).guarded.races, 300);
  assert.deepEqual(first.planned.plan.counts, second.planned.plan.counts);
  assert.deepEqual(first.picks.map((pick) => pick.difficulty?.label), second.picks.map((pick) => pick.difficulty?.label));
  assert.deepEqual(
    first.picks.map((pick) => pick.ranked.map((unit) => unit.name)),
    second.picks.map((pick) => pick.ranked.map((unit) => unit.name))
  );
});
