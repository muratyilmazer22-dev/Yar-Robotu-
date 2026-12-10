const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SAFE_SHARE,
  SAFE_FIELD,
  SIX_PATTERN,
  legProfile,
  isSafeLeg,
  planSmallKurgu,
  planSixLeg,
  buildDecision,
  formatDecision,
  expectedEconomics,
  formatEconomics
} = require('./decision-card');

function leg(no, agfs, type = 'Şartlı') {
  return {
    no,
    raceType: type,
    ranked: agfs.map((agf, index) => ({ number: index + 1, name: `H${no}-${index + 1}`, agf }))
  };
}

const safeA = leg(1, [40, 30, 12, 8, 6, 4]);
const safeB = leg(2, [35, 30, 15, 10, 6, 4]);
const wide = leg(3, [20, 18, 17, 15, 15, 15]);
const kv = leg(4, [40, 30, 12, 8, 6, 4], 'KV');
const bigField = leg(5, [20, 18, 6, 6, 5, 5, 5, 5, 5, 5, 5, 5]);

test('leg profile computes top-2 AGF share over the AGF mass', () => {
  const profile = legProfile(safeA);
  assert.equal(profile.field, 6);
  assert.equal(profile.top2Share, 0.7);
  assert.equal(profile.leaderAgf, 40);
  assert.equal(profile.type, 'ŞARTLI');
});

test('safe leg requires share, field and type', () => {
  assert.equal(isSafeLeg(legProfile(safeA)), true);
  assert.equal(isSafeLeg(legProfile(wide)), false);
  assert.equal(isSafeLeg(legProfile(kv)), false);
  assert.equal(isSafeLeg(legProfile(bigField)), false);
  assert.equal(SAFE_SHARE, 0.6);
  assert.equal(SAFE_FIELD, 10);
});

test('two safe legs produce a 2+5 plan and ten columns', () => {
  const plan = planSmallKurgu([safeA, safeB, wide], { unit: 1.25 });
  assert.equal(plan.verdict, 'play');
  assert.equal(plan.mode, '2+5');
  assert.deepEqual(plan.legs.map((entry) => entry.no), [1, 2]);
  assert.deepEqual(plan.legs.map((entry) => entry.picks), [2, 5]);
  assert.equal(plan.columns, 10);
  assert.equal(plan.cost, 12.5);
});

test('one safe leg skips the small kurgu', () => {
  const plan = planSmallKurgu([safeA, wide, kv], { unit: 1.25 });
  assert.equal(plan.verdict, 'skip');
  assert.match(plan.reason, /İki güvenli ayak yok/);
});

test('six-leg plan assigns 2/2/3/3/4/4 by top-2 share', () => {
  const legs = [
    leg(1, [10, 8, 6, 5, 4, 3]),
    leg(2, [40, 30, 12, 8, 6, 4]),
    leg(3, [25, 20, 15, 12, 10, 8]),
    leg(4, [35, 30, 15, 10, 6, 4]),
    leg(5, [15, 12, 10, 8, 6, 5]),
    leg(6, [30, 25, 15, 10, 8, 6])
  ];
  const plan = planSixLeg(legs, { unit: 1.25 });
  assert.equal(plan.verdict, 'play');
  assert.equal(plan.mode, '6/6');
  assert.deepEqual(SIX_PATTERN, [2, 2, 3, 3, 4, 4]);
  assert.equal(plan.columns, 576);
  assert.equal(plan.cost, 720);
  const byNo = Object.fromEntries(plan.legs.map((entry) => [entry.no, entry.picks]));
  assert.equal(byNo[2], 2);
  assert.equal(byNo[4], 2);
  assert.equal(byNo[3], 3);
  assert.equal(byNo[6], 3);
  assert.equal(byNo[1], 4);
  assert.equal(byNo[5], 4);
});

test('six-leg plan skips when fewer than six legs exist', () => {
  const plan = planSixLeg([safeA, safeB], { unit: 1.25 });
  assert.equal(plan.verdict, 'skip');
  assert.match(plan.reason, /Altı ayak yok/);
});

test('small kurgu caps the five-pick leg to the available field', () => {
  const shortA = leg(1, [40, 30, 20, 10]);
  const shortB = leg(2, [50, 20, 15, 10, 5]);
  const plan = planSmallKurgu([shortA, shortB], { unit: 1.25 });
  assert.equal(plan.verdict, 'play');
  assert.deepEqual(plan.legs.map((entry) => entry.picks), [2, 4]);
  assert.equal(plan.columns, 8);
  assert.equal(plan.cost, 10);
  assert.equal(plan.capped, true);
  assert.match(formatDecision({ recommended: plan }), /kapsama kısıtlı/);
});

test('six-leg plan caps a four-pick leg to the available field', () => {
  const short = leg(1, [10, 8, 7]);
  const strong = [2, 3, 4, 5, 6].map((no) => leg(no, [45, 30, 10, 8, 4, 3]));
  const plan = planSixLeg([short, ...strong], { unit: 1.25 });
  assert.equal(plan.verdict, 'play');
  assert.equal(plan.capped, true);
  assert.equal(plan.legs.find((entry) => entry.no === 1).picks, 3);
  assert.ok(plan.columns < 576);
});

test('decision prefers the small kurgu when it is playable', () => {
  const decision = buildDecision([safeA, safeB, wide], { unit: 1.25 });
  assert.equal(decision.recommended.mode, '2+5');
  assert.equal(decision.six.verdict, 'skip');
  assert.match(formatDecision(decision), /OYNA · 2\+5/);
  assert.match(formatDecision(decision), /10 kolon · 12\.50 TL/);
});

test('decision stays on skip when no small kurgu exists and offers 6/6 separately', () => {
  const legs = [
    leg(1, [10, 8, 6, 5, 4, 3]),
    leg(2, [12, 10, 8, 7, 6, 5]),
    leg(3, [14, 12, 10, 8, 6, 5]),
    leg(4, [16, 14, 12, 10, 8, 6]),
    leg(5, [18, 16, 14, 12, 10, 8]),
    leg(6, [20, 18, 16, 14, 12, 10])
  ];
  const decision = buildDecision(legs, { unit: 1.25 });
  assert.equal(decision.small.verdict, 'skip');
  assert.equal(decision.recommended.verdict, 'skip');
  assert.match(formatDecision(decision), /^GEÇ/);
  assert.equal(decision.sixEligible, true);
  assert.equal(decision.six.columns, 576);
});

test('karar kartı beklenen getiriyi kapsama kararının yanında yazar', () => {
  const global = globalThis;
  const before = global.RacePoolValue;
  global.RacePoolValue = { STAKE_TAKEOUT: 0.525 };
  try {
    const decision = buildDecision([safeA, safeB, wide], { unit: 1.25 });
    const economics = decision.recommended.economics;
    assert.equal(economics.source, 'structural');
    assert.equal(economics.positive, false);
    assert.equal(economics.cost, 12.5);
    assert.ok(Math.abs(economics.expectedReturn - 12.5 * 0.475) < 1e-9);
    assert.match(formatDecision(decision), /beklenen getiri 5\.94 TL · kayıp −6\.56 TL/);
    assert.match(formatDecision(decision), /devirsiz havuzda maliyetin %47\.5'i döner/);
  } finally {
    global.RacePoolValue = before;
  }
});

test('havuz verisi pozitifse kart kazancı yazar', () => {
  const plan = { cost: 100 };
  const economics = expectedEconomics(plan, { expectedReturn: 160 });
  assert.equal(economics.positive, true);
  assert.equal(economics.difference, 60);
  assert.match(formatEconomics(economics), /kazanç \+60\.00 TL/);
});

test('havuz verisi negatifse kart kaybı yazar', () => {
  const economics = expectedEconomics({ cost: 100 }, { expectedReturn: 47.5 });
  assert.equal(economics.positive, false);
  assert.match(formatEconomics(economics), /kayıp −52\.50 TL/);
});

test('devirli havuz maliyeti karşılıyorsa pozitif sayılır', () => {
  const economics = expectedEconomics({ cost: 300 }, { expectedReturn: 300 });
  assert.equal(economics.positive, true);
  assert.equal(economics.difference, 0);
});

test('geçersiz maliyet için ekonomi satırı üretilmez', () => {
  assert.equal(expectedEconomics({ cost: 0 }, {}), null);
  assert.equal(expectedEconomics(null, {}), null);
  assert.equal(formatEconomics(null), '');
});
