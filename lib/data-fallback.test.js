const test = require('node:test');
const assert = require('node:assert/strict');

const guard = require('./data-fallback');
const edge = require('./race-edge-protection');
const scoring = require('../scoring');

function unit(number, agf, extra = {}) {
  return { number, name: `AT ${number}`, agf, odds: agf > 0 ? 100 / agf : null, score: 50, modelShare: 0.1, ...extra };
}

test('foreign country, foreign currency and a data-thin field each switch the guard on', () => {
  const field = [unit(1, 20), unit(2, 15), unit(3, 10), unit(4, 5)];
  assert.equal(guard.isThinRace({ countryCode: 'US' }, field), true);
  assert.equal(guard.isThinRace({ country: 'ABD' }, field), true);
  assert.equal(guard.isThinRace({ currency: '$' }, field), true);
  assert.equal(guard.isThinRace({ currency: '£' }, field), true);
  assert.equal(guard.isThinRace({ foreignCard: true }, field), true);
  // Veri dolu yerli kart: ne yabancı ne verisiz.
  const data = [1, 2, 3, 4].map((number) => unit(number, 20, { hp: 40, bestTime: '1.24.00' }));
  assert.equal(guard.isThinRace({ countryCode: 'TR', currency: 'TL' }, data), false);
});

test('a domestic field without HP and timing data is thin, a field with HP is not', () => {
  const thin = [1, 2, 3, 4].map((number) => unit(number, 20, { hp: null, bestTime: '', timePace: null, workoutTime: '' }));
  assert.equal(guard.isThinRace({ countryCode: 'TR' }, thin), true);
  const withHp = [1, 2, 3, 4].map((number) => unit(number, 20, { hp: 45 }));
  assert.equal(guard.isThinRace({ countryCode: 'TR' }, withHp), false);
  const coverage = guard.coverage({}, thin);
  assert.equal(coverage.field, 4);
  assert.equal(coverage.thinShare, 1);
  assert.equal(coverage.missingShares.hp, 1);
});

test('missingSignals reports HP, derece, idman and s20 independently', () => {
  assert.deepEqual(guard.missingSignals({ hp: 50, bestTime: '1.20.00', workoutTime: '1.02.00', s20: 15 }), []);
  assert.deepEqual(guard.missingSignals({ hp: 0, bestTime: '', timePace: null, s20: null }), ['hp', 'time', 'workout', 's20']);
  assert.deepEqual(guard.missingSignals({ hp: 50, bestTime: '', timePace: 12, s20: 0 }), ['workout', 's20']);
});

test('anchorAgfTop pulls the two AGF favourites into the top two and never mutates input', () => {
  const list = [
    unit(1, 12, { score: 70 }),
    unit(2, 10, { score: 68 }),
    unit(3, 9, { score: 66 }),
    unit(4, 8, { score: 64 }),
    unit(5, 26, { score: 40 }),
    unit(6, 6, { score: 62 }),
    unit(7, 4, { score: 60 }),
    unit(8, 25, { score: 38 })
  ];
  const snapshot = JSON.stringify(list);
  const result = guard.anchorAgfTop(list, 2);
  assert.equal(JSON.stringify(list), snapshot, 'girdi değişmemeli');
  assert.deepEqual(result.ranked.slice(0, 2).map((entry) => entry.number).sort((a, b) => a - b), [5, 8]);
  assert.deepEqual(result.anchored.slice().sort((a, b) => a - b), [5, 8]);
  assert.equal(result.ranked[0].dataFallback, 'agf-top');
  // Sıra zaten doğruysa hiçbir puan değişmez.
  const ordered = [unit(1, 30, { score: 70 }), unit(2, 20, { score: 60 }), unit(3, 10, { score: 50 })];
  const untouched = guard.anchorAgfTop(ordered, 2);
  assert.deepEqual(untouched.anchored, []);
  assert.equal(untouched.ranked[0].score, 70);
});

test('legProfile marks a >=45% AGF leader as banko and a tight/claiming leg as risky', () => {
  const banko = guard.legProfile({ raceType: 'Claiming' }, [unit(5, 61), unit(1, 9), unit(2, 7), unit(3, 5)]);
  assert.equal(banko.bankoCandidate, true);
  assert.equal(banko.riskLeg, false, 'banko adayı aynı zamanda riskli ayak sayılmaz');
  assert.ok(banko.topAgf >= 45, `AGF %45 üzerinde olmalı, gelen ${banko.topAgf}`);
  const claiming = guard.legProfile({ raceType: 'Satış' }, [unit(1, 30), unit(2, 25), unit(3, 20), unit(4, 15), unit(5, 10)]);
  assert.equal(claiming.bankoCandidate, false);
  assert.equal(claiming.riskLeg, true);
  assert.equal(claiming.claiming, true);
  const tight = guard.legProfile({ raceType: 'Maiden' }, [unit(1, 26), unit(2, 25), unit(3, 13), unit(4, 12), unit(5, 11), unit(6, 8)]);
  assert.equal(tight.riskLeg, true);
  assert.equal(tight.tightBand, true);
  const normal = guard.legProfile({ raceType: 'Maiden' }, [unit(1, 40), unit(2, 10), unit(3, 5), unit(4, 5), unit(5, 5)]);
  assert.equal(normal.bankoCandidate, false);
  assert.equal(normal.riskLeg, false);
});

test('foreignWeights moves the mass to AGF/Ganyan, form, jockey/trainer and weight, and drops s20 when absent', () => {
  const withS20 = edge.foreignWeights(scoring.BASE_WEIGHTS, { hasS20: true });
  const withoutS20 = edge.foreignWeights(scoring.BASE_WEIGHTS, { hasS20: false });
  const total = (weights) => Object.values(weights).reduce((sum, value) => sum + value, 0);
  assert.ok(Math.abs(total(withS20) - total(scoring.BASE_WEIGHTS)) < 1e-9);
  assert.ok(Math.abs(total(withoutS20) - total(scoring.BASE_WEIGHTS)) < 1e-9);
  for (const key of edge.FOREIGN_REMOVED_WEIGHTS) {
    assert.equal(withS20[key], 0, `${key} sıfır olmalı`);
  }
  assert.ok(withS20.jockeyFit > scoring.BASE_WEIGHTS.jockeyFit, 'jokey/antrenör ağırlığı artmalı');
  assert.ok(withS20.market > withS20.form, 'piyasa en büyük pay olmalı');
  assert.ok(withoutS20.s20Fit === scoring.BASE_WEIGHTS.s20Fit, 's20 verisi yoksa payı artırılmaz');
  assert.ok(withoutS20.market > withS20.market, 's20 payı piyasaya/formuna aktarılmalı');
});

test('the edge layer reports thin data and anchors the AGF top two', () => {
  const race = { no: 1, countryCode: 'US', raceType: 'Maiden' };
  const agfByNumber = { 1: 12, 2: 10, 3: 9, 4: 8, 5: 26, 8: 25 };
  const list = Object.keys(agfByNumber).map(Number).map((number) => ({
    number,
    name: `AT ${number}`,
    agf: agfByNumber[number],
    odds: 100 / agfByNumber[number],
    score: number === 5 || number === 8 ? 40 : 70,
    modelShare: 1 / 6,
    // Özellikler AGF ile ÇELİŞİK: veri eksik modunda yeniden puanlama favorileri dibe atar,
    // AGF ilk-2 çapası olmasa kupon onları dışarıda bırakırdı.
    features: number === 5 || number === 8 ? { market: 10, form: 10 } : { market: 90, form: 90 }
  }));
  const result = edge.protectRanking(race, list, {});
  assert.equal(result.edgeProtection.foreignMode, true);
  assert.equal(result.edgeProtection.thinData, true);
  assert.equal(result.edgeProtection.anchoredAgf, 2);
  assert.deepEqual(result.slice(0, 2).map((entry) => entry.number).sort((a, b) => a - b), [5, 8]);
  assert.ok(result.edgeProtection.labels.some((label) => /Veri eksik modu/.test(label)));
});
