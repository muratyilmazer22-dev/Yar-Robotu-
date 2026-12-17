// KÖR ARŞİV ENTEGRASYON TESTİ (gerçek arşiv, küçük dilim).
// Amaç: üç yapılandırmanın uçtan uca çalıştığını, sızıntı olmadığını, sonucun deterministik
// olduğunu ve bütçe doldurmanın gerçekten dolduğunu kanıtlamak. Ölçüm raporu ayrı betiktedir
// (`blindBacktest.ts` CLI, 1.349 koşu).

import test from 'node:test';
import assert from 'node:assert/strict';
import { runBacktest } from './blindBacktest.ts';

const options = { modes: ['v308', 'v309-baseline', 'v309.1'], budgets: [96, 180, 300], unit: 1.25, limit: 120 };
const report = runBacktest(options);

test('all three configurations score the same races and leak nothing', () => {
  const modes = Object.values(report.modes);
  assert.equal(modes.length, 3);
  assert.ok(report.modes.v308.evaluated > 50, `puanlanan koşu: ${report.modes.v308.evaluated}`);
  for (const mode of modes) {
    assert.equal(mode.leakageMismatches, 0, 'sonuç alanları sıralamayı değiştirmemeli');
    assert.equal(mode.evaluated, report.modes.v308.evaluated);
    assert.ok(mode.top1 > 10 && mode.top1 < 60);
    assert.ok(mode.top5 >= mode.top3 && mode.top3 >= mode.top1);
  }
});

test('the ambush robot only exists once the archive fix is on', () => {
  assert.equal(report.modes.v308.ambush.racesWithCandidates, 0, 'v308 bülten formu arşivde boş');
  assert.ok(report.modes['v309.1'].ambush.coverage > 50, `kapsam: ${report.modes['v309.1'].ambush.coverage}`);
  assert.ok(report.modes['v309.1'].ambush.top5Hit > 30, `pusu top-5: ${report.modes['v309.1'].ambush.top5Hit}`);
});

test('the 300 TL coupon is filled further than the v308 plan without breaking the budget', () => {
  const v308 = report.modes.v308.budgets[300];
  const union = report.modes['v309.1'].budgets[300];
  assert.ok(union.averageColumns > v308.averageColumns, `${union.averageColumns} > ${v308.averageColumns}`);
  assert.ok(union.averageFill >= 0.9, `doluluk: ${union.averageFill}`);
  assert.ok(union.averageFill <= 1, `bütçe aşıldı: ${union.averageFill}`);
  assert.equal(union.unbuildablePools, 0);
  assert.ok(union.pools >= v308.pools);
});

test('the whole backtest is deterministic', () => {
  const again = runBacktest(options);
  assert.deepEqual(JSON.parse(JSON.stringify(again)), JSON.parse(JSON.stringify(report)));
});
