// v304 — Dört koşu sınıfı dinamiği, kademeli idman-jokey katkısı ve yorum uyarısı.
const test = require('node:test');
const assert = require('node:assert/strict');
const dynamics = require('./race-class-dynamics.js');
const edge = require('./race-edge-protection.js');
const commentary = require('./race-commentary.js');
const allocation = require('./column-allocation.js');

function race(title, horses) {
  return { no: 1, title, distance: 1200, surface: 'Çim', horses };
}
function matched(overrides = {}) {
  return {
    number: 1,
    name: 'TEST AT',
    jockey: 'B.M.MIRIK',
    workoutJockey: 'BEKİR MERT MIRIK',
    jockeyWorkoutMatch: true,
    workoutType: 'Galop',
    workoutDistance: 1000,
    workoutTime: '1.03.70',
    workoutDate: '2026-12-15',
    workoutRecencyDays: 2,
    agf: 20,
    weight: 55,
    ...overrides
  };
}
function rival(overrides = {}) {
  return { number: 2, name: 'RAKİP', jockey: 'H.AKYOL', agf: 30, weight: 58, ...overrides };
}
function rankedOf(horses) {
  return horses.map((horse, index) => ({ ...horse, score: 70 - index * 4, modelShare: 0.5, features: {} }));
}

test('v304: four race classes are classified deterministically', () => {
  assert.equal(dynamics.classifyRace(race('Maiden 3 Yaşlı İngilizler')), 'maiden');
  assert.equal(dynamics.classifyRace(race('Şartlı 1 / DHÖW')), 'maiden');
  assert.equal(dynamics.classifyRace(race('Handikap 15')), 'handicap');
  assert.equal(dynamics.classifyRace(race('Şartlı 3')), 'conditional');
  assert.equal(dynamics.classifyRace(race('KV-7')), 'open');
  assert.equal(dynamics.classifyRace(race('Grup 3')), 'open');
});

test('v304: jockey-workout cap is graduated by race class', () => {
  const cases = [
    ['Maiden', 4],
    ['Handikap 15', 3],
    ['Şartlı 3', 2],
    ['KV-7', 1.5]
  ];
  for (const [title, cap] of cases) {
    const bonus = dynamics.jockeyWorkoutBonus(race(title, [matched()]), matched());
    assert.equal(bonus.points, cap, title);
  }
});

test('v304: class profiles choose wide/insurance/balanced/narrow allocation only with a match', () => {
  const maiden = dynamics.profileFor(race('Maiden', [matched({ agf: 10 }), rival({ agf: 20 })]), [matched({ agf: 10 }), rival({ agf: 20 })]);
  assert.equal(maiden.key, 'maiden');
  assert.equal(maiden.allocation.riskLeg, true);
  assert.equal(maiden.allocation.noSingle, true);

  const handicap = dynamics.profileFor(race('Handikap 15', [matched({ agf: 12, weight: 51 }), rival({ agf: 30, weight: 58 })]), [matched({ agf: 12, weight: 51 }), rival({ agf: 30, weight: 58 })]);
  assert.equal(handicap.key, 'handicap');
  assert.equal(handicap.allocation.riskLeg, true);
  assert.equal(handicap.allocation.noSingle, true);

  const conditional = dynamics.profileFor(race('Şartlı 3', [matched({ agf: 45 }), rival({ agf: 20 })]), [matched({ agf: 45 }), rival({ agf: 20 })]);
  assert.equal(conditional.key, 'conditional');
  assert.equal(conditional.allocation.bankoCandidate, true);
  assert.equal(conditional.allocation.noSingle, true);

  const open = dynamics.profileFor(race('Grup 3', [matched({ agf: 45 }), rival({ agf: 20 })]), [matched({ agf: 45 }), rival({ agf: 20 })]);
  assert.equal(open.key, 'open');
  assert.equal(open.allocation.bankoCandidate, true);

  const noMatch = dynamics.profileFor(race('Handikap 15', [rival()]), [rival()]);
  assert.equal(noMatch.hasJockeyWorkout, false);
  assert.equal(noMatch.allocation.riskLeg, false);
  assert.equal(noMatch.allocation.bankoCandidate, false);
  assert.equal(noMatch.allocation.noSingle, false);
});

test('v304: matched leg never becomes a single and carries class flags', () => {
  const horses = [matched({ agf: 12, weight: 51 }), rival({ agf: 30, weight: 58 })];
  const raceObj = race('Handikap 15', horses);
  const leg = edge.protectLeg(raceObj, { race: raceObj, ranked: rankedOf(horses) }, { weights: require('../scoring').BASE_WEIGHTS });
  assert.equal(leg.noSingle, true);
  assert.equal(leg.raceClass, 'handicap');
  assert.match(leg.raceClassLabel, /Handikap/);
  assert.ok(leg.riskLeg === true || leg.bankoCandidate === true);
});

test('v304: commentary adds class strategy and the graduated warning wording', () => {
  const maidenHorses = [matched({ agf: 20 }), rival({ agf: 30 })];
  const maiden = commentary.raceSummary(race('Maiden', maidenHorses), rankedOf(maidenHorses));
  assert.match(maiden.intro, /Maiden\/Şartlı 1:/);
  assert.match(maiden.horses[0].comment, /Dikkat: Son galobunu \(1000m 1\.03\.70\)/);

  const handicapHorses = [matched({ agf: 12, weight: 51 }), rival({ agf: 30, weight: 58 })];
  const handicap = commentary.raceSummary(race('Handikap 15', handicapHorses), rankedOf(handicapHorses));
  assert.match(handicap.intro, /Handikap:/);
  assert.match(handicap.horses[0].comment, /Önlem sinyali: Son galobunu \(1000m 1\.03\.70\)/);
});

test('v304: no idman-jokey match produces no class allocation or warning', () => {
  const horses = [rival({ agf: 20 }), rival({ number: 3, name: 'ÜÇÜNCÜ', agf: 30 })];
  const profile = dynamics.profileFor(race('Maiden', horses), horses);
  assert.equal(profile.hasJockeyWorkout, false);
  assert.equal(profile.allocation.riskLeg, false);
  const summary = commentary.raceSummary(race('Maiden', horses), rankedOf(horses));
  assert.doesNotMatch(summary.plainText, /Dikkat:|Önlem sinyali:/);
});

test('v304: class flags keep KURAL A monotonic across budgets', () => {
  const legs = Array.from({ length: 6 }, (_, index) => ({
    ranked: Array.from({ length: 6 }, (_, horse) => ({
      number: horse + 1,
      name: `AT ${index}-${horse}`,
      agf: 30 - horse * 3,
      score: 80 - horse * 3,
      modelShare: 0.2
    })),
    riskLeg: index === 0,
    bankoCandidate: index === 1,
    noSingle: true
  }));
  const budgets = [60, 80, 120, 180, 300, 600, 1200, 2400];
  let previous = null;
  for (const budget of budgets) {
    const plan = allocation.allocate(legs, Math.floor(budget / 1.25), [1, 1, 1, 1, 1, 1]);
    assert.ok(plan, `plan for ${budget}`);
    assert.ok(plan.columns * 1.25 <= budget + 1e-9, `budget ${budget}`);
    if (previous) {
      plan.counts.forEach((count, index) => assert.ok(count >= previous[index], `monotonic ${budget} leg ${index}`));
    }
    previous = plan.counts;
  }
});
