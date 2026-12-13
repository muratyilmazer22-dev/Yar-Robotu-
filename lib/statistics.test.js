const test = require('node:test');
const assert = require('node:assert/strict');
const { pairedSkillPValue } = require('./statistics');
const { signalBeatsBaseline } = require('./advanced-model-evaluation');

test('paired skill p-value is one-sided, exact, and never proves skill from a tie', () => {
  assert.equal(pairedSkillPValue([], []), 1);
  assert.equal(pairedSkillPValue([true, false], [true, false]), 1);
  assert.equal(pairedSkillPValue(null, [true]), 1);
  assert.ok(pairedSkillPValue(Array(24).fill(true), Array(24).fill(false)) < 1e-6);
  assert.ok(pairedSkillPValue([true, false, true, false], [false, true, false, true]) > 0.5);
  assert.ok(pairedSkillPValue([true, true, true, false], [false, false, false, false]) > 0.05);
});

test('a signal only counts as beating the baseline when the paired test is significant', () => {
  // Nokta üstünlük var (0.40 > 0.35) ama ayrışma anlamsız → geçti sayılmaz.
  const weakSignal = { topOneHitRate: 0.40, outcomes: [true, true, true, true, false, false, false, false, false, false] };
  const weakBaseline = { topOneHitRate: 0.35, outcomes: [false, false, true, false, true, false, false, false, false, true] };
  assert.equal(signalBeatsBaseline(weakSignal, weakBaseline), false);

  // Güçlü ve anlamlı ayrışma → geçti.
  const strongSignal = { topOneHitRate: 0.80, outcomes: [...Array(20).fill(true), ...Array(5).fill(false)] };
  const strongBaseline = { topOneHitRate: 0.28, outcomes: [...Array(5).fill(true), ...Array(20).fill(false)] };
  assert.equal(signalBeatsBaseline(strongSignal, strongBaseline), true);

  // Eksik metrik → null (rapor "geçti" demez).
  assert.equal(signalBeatsBaseline({ topOneHitRate: null, outcomes: [] }, strongBaseline), null);
});
