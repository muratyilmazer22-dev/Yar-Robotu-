// v310 — Düşük bütçede boş ekran yok: bütçe güvenli tabanın altındaysa Bütçe İçi Kurgu ve
// Önerilen Güvenli Taban Kuponu birlikte üretilir. Cranbourne (yabancı, 1.00 TL) kartında
// güvenli taban 144 kolon = 144.00 TL; 80 TL bütçe bütçe içi 80 kolonluk kurgu verir.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const ekuri = require('./ekuri.js');
const protection = require('./coupon-protection.js');
const pipeline = require('./pipeline.js');
const edge = require('./race-edge-protection.js');
const banko = require('./banko-cap.js');
const budgetFit = require('./budget-fit-coupon.js');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function cranbournePicks() {
  const detailed = parser.parseRacesDetailed(read('fixtures/cranbourne-2026-12-18-sim.txt'));
  assert.equal(detailed.races.length, 6);
  assert.deepEqual(detailed.blockingWarnings || [], []);
  const legs = detailed.races.map((race) => edge.protectLeg(race, pipeline.buildCouponLeg(
    race,
    ekuri.selectionUnits(scoring.analyzeRace(race, { disableDynamicWeights: true }))
  )));
  let picks = protection.legsToPicks(legs);
  picks = edge.applyToPicks(legs, picks);
  return { detailed, picks: banko.cap(picks) };
}

test('80 TL on the Cranbourne card yields a budget-fit coupon and the 144 TL safe-floor coupon', () => {
  const { detailed, picks } = cranbournePicks();
  const unit = 1;
  const floor = protection.getMinimumSafeColumns(picks);
  assert.equal(floor, 144);
  assert.equal(protection.planCoupon(picks, 144, unit, {}).ok, true);

  // Korumalı planlayıcı 80 TL'de reddeder (güvenli taban 144 kolon).
  const refused = protection.planCoupon(picks, 80, unit, {});
  assert.equal(refused.ok, false);
  assert.match(refused.error, /144\.00 TL/);
  assert.equal(refused.minimumColumns, 144);

  // Bütçe içi kurgu: boş ekran yok, bütçeye tam sığar, model sırası korunur.
  const fit = budgetFit.build(picks, 80, unit);
  assert.equal(fit.ok, true);
  assert.equal(fit.plan.columns, 80);
  assert.equal(fit.plan.total, 80);
  assert.ok(fit.plan.columns <= 80);
  fit.plan.counts.forEach((count, index) => {
    assert.ok(count >= 1);
    assert.ok(count <= picks[index].ranked.length);
  });
  assert.equal(fit.plan.counts.reduce((product, count) => product * count, 1), 80);
  assert.equal(fit.plan.counts[0], 5);
  assert.equal(fit.plan.counts[1], 1);

  // Güvenli taban kuponu: aynı seçimler, korumalı planlayıcı, tam 144.00 TL.
  const safe = protection.planCoupon(picks.map((pick) => ({ ...pick })), 144, unit, {});
  assert.equal(safe.ok, true);
  assert.equal(safe.plan.columns, 144);
  assert.equal(safe.plan.total, 144);
  assert.equal(safe.verification.ok, true);
  assert.equal(detailed.races.length, 6);
});

test('the coupon screen wires the budget-fit and safe-floor cards', () => {
  const script = read('script.js');
  assert.match(script, /window\.RaceBudgetFit\.build\(picks, budget, unit\)/);
  assert.match(script, /safeCoupon/);
  assert.match(script, /Girilen bütçe güvenli tabanın/);
  assert.match(script, /data-budget-fit="1"/);
  assert.match(script, /Önerilen Güvenli Taban Kuponu/);
  assert.match(read('index.html'), /lib\/budget-fit-coupon\.js/);
  assert.match(read('service-worker.js'), /\.\/lib\/budget-fit-coupon\.js/);
});

test('the budget-fit module stays pure and deterministic', () => {
  const source = read('lib/budget-fit-coupon.js');
  assert.ok(!/\bdocument\b|\bwindow\b|\blocalStorage\b|\bfetch\b|Math\.random|Date\.now/.test(source));
  const { picks } = cranbournePicks();
  const first = JSON.stringify(budgetFit.build(picks, 80, 1));
  for (let run = 0; run < 4; run += 1) assert.equal(JSON.stringify(budgetFit.build(picks, 80, 1)), first);
});
