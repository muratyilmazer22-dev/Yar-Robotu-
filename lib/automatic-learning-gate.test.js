const test = require('node:test');
const assert = require('node:assert/strict');
const learning = require('./automatic-learning');

// Öğrenme mekanizması iki yönde de sınanır: becerisiz modeli terfi ettirmemeli,
// gerçek beceriyi kaçırmamalı. Eski kapı yalnız "kötüleşmeme" arıyordu; sinyalsiz veride
// düzleştirilmiş model Brier'i düşürüp isabeti eşit tutarak terfi edebiliyordu (12 setin 2'si).

function syntheticRaces({ signal, seed = 42, dates = 60, perDate = 2, fieldSize = 6 }) {
  let state = seed;
  const random = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
  const races = [];
  for (let day = 0; day < dates; day += 1) {
    const date = `2026-01-${String(day + 1).padStart(2, '0')}`;
    for (let index = 0; index < perDate; index += 1) {
      const horses = [];
      for (let number = 1; number <= fieldSize; number += 1) {
        const strong = number === 1 ? 95 : 40 + Math.floor(random() * 20);
        horses.push({
          number,
          features: {
            rating: 40 + Math.floor(random() * 30),
            form: 40 + Math.floor(random() * 30),
            market: 30 + Math.floor(random() * 30),
            weightFit: 50, pedigree: 50, classHistory: 50, timeFit: 50,
            venueFit: 40 + Math.floor(random() * 50),
            speed: signal === 'speed' ? strong : 40 + Math.floor(random() * 50),
            trackFit: 50, jockeyFit: 50, distanceFit: 50, restFit: 50,
            tackFit: 50, groupFit: 50, rivalFit: 50, weatherFit: 50
          },
          marketAgreement: 70
        });
      }
      races.push({ date, winner: signal === 'speed' ? 1 : 1 + Math.floor(random() * fieldSize), horses });
    }
  }
  return races;
}

test('the promotion gate refuses a model that only flattens its probabilities', () => {
  // Tam bu kusur: Brier iyileşti, isabet değişmedi. "Kötüleşmemek" beceri değildir.
  const evaluation = {
    learned: { races: 24, brier: 0.20, hitRate: 0.30, topThreeRate: 0.70, lowRankWinnerRate: 0.30, outcomes: [] },
    fixed: { races: 24, brier: 0.24, hitRate: 0.30, topThreeRate: 0.70, lowRankWinnerRate: 0.30, outcomes: [] },
    protected: { races: 24, brier: 0.24, hitRate: 0.30, topThreeRate: 0.70, lowRankWinnerRate: 0.30, outcomes: [] }
  };
  const verdict = learning.assessHoldoutPromotion(evaluation);
  assert.equal(verdict.passed, false);
  assert.ok(verdict.reasons.some((reason) => /istatistiksel olarak kanıtlanmadı/.test(reason)));
});

test('the promotion gate accepts a challenger that demonstrably beats the baseline', () => {
  const learnedOutcomes = [...Array(24).fill(true)];
  const baselineOutcomes = [...Array(8).fill(true), ...Array(16).fill(false)];
  const evaluation = {
    learned: { races: 24, brier: 0.20, hitRate: 1, topThreeRate: 1, lowRankWinnerRate: 0, outcomes: learnedOutcomes },
    fixed: { races: 24, brier: 0.30, hitRate: 8 / 24, topThreeRate: 0.6, lowRankWinnerRate: 0.4, outcomes: baselineOutcomes },
    protected: { races: 24, brier: 0.30, hitRate: 8 / 24, topThreeRate: 0.6, lowRankWinnerRate: 0.4, outcomes: baselineOutcomes }
  };
  assert.equal(learning.assessHoldoutPromotion(evaluation).passed, true);
});

test('a noise-only archive never promotes a learned model', () => {
  for (const seed of [3, 4, 42]) {
    const result = learning.fitModel(syntheticRaces({ signal: 'random', seed }));
    assert.equal(result.updated, false, `sinyalsiz set (seed ${seed}) terfi etmemeli`);
  }
});

test('a real signal in a low-weight feature is promoted end to end', () => {
  // speed taban ağırlıkta %0,5 (v292: venueFit ağırlığı 0'a alındığı için öğrenme yolu kapalı);
  // taban model bu sinyali neredeyse kullanamaz, öğrenilen model kullanır.
  const result = learning.fitModel(syntheticRaces({ signal: 'speed', seed: 42 }));
  assert.equal(result.verification?.passed ?? true, true);
  assert.equal(result.updated, true);
  assert.ok(result.promotionEvaluation.learned.hitRate > result.promotionEvaluation.fixed.hitRate);
  assert.ok(result.weights.speed > 0.5, 'öğrenilen ağırlık sinyale yığılmalı');
});

test('paired skill p-value is one-sided and exact', () => {
  assert.equal(learning.pairedSkillPValue([], []), 1);
  assert.equal(learning.pairedSkillPValue([true, false], [true, false]), 1);
  const allBetter = learning.pairedSkillPValue(Array(24).fill(true), Array(24).fill(false));
  assert.ok(allBetter < 1e-6, `24/24 için p çok küçük olmalı (${allBetter})`);
  // b = c = 2 → tek yönlü p = P(X>=2) = 11/16; kanıt yok.
  const tie = learning.pairedSkillPValue([true, false, true, false], [false, true, false, true]);
  assert.ok(tie > 0.5, `eşit ayrışmada kanıt olmamalı (${tie})`);
  const mixed = learning.pairedSkillPValue([true, true, true, false], [false, false, false, false]);
  assert.ok(mixed > 0.05, 'küçük örneklemde anlamlılık iddia edilmemeli');
});
