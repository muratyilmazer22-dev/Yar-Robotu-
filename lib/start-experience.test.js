const test = require('node:test');
const assert = require('node:assert/strict');
const { careerStarts, describe, horseExperience, summarizeHorses, couponRisk, riskLabel, LOW_START_LIMIT } = require('./start-experience');

test('career starts come from the Son 6 digit count and cap at six', () => {
  assert.deepEqual(careerStarts('5'), { starts: 1, capped: false, known: true });
  assert.deepEqual(careerStarts('82'), { starts: 2, capped: false, known: true });
  assert.deepEqual(careerStarts('641'), { starts: 3, capped: false, known: true });
  // PUAN yolu (kör kapı onayına dek): "0" sayılmaz. Gerçek sayım: tests/v358-form-zero.test.js.
  assert.deepEqual(careerStarts('00'), { starts: 0, capped: false, known: true });
  assert.deepEqual(careerStarts('000000'), { starts: 0, capped: false, known: true });
  assert.deepEqual(careerStarts('005'), { starts: 1, capped: false, known: true });
  assert.deepEqual(careerStarts('7-71137'), { starts: 6, capped: true, known: true });
  assert.deepEqual(careerStarts('111866'), { starts: 6, capped: true, known: true });
  assert.deepEqual(careerStarts(''), { starts: 0, capped: false, known: false });
  assert.deepEqual(careerStarts(null), { starts: 0, capped: false, known: false });
});

test('the low-start band is the first three career races', () => {
  assert.equal(LOW_START_LIMIT, 2);
  assert.deepEqual(describe(0), { key: 'debut', label: 'İlk start', low: true });
  assert.deepEqual(describe(1), { key: 'second', label: '2. start', low: true });
  assert.deepEqual(describe(2), { key: 'third', label: '3. start', low: true });
  assert.deepEqual(describe(3), { key: 'fourth', label: '4. start', low: false });
  assert.deepEqual(describe(4), { key: 'developing', label: '5. start', low: false });
  assert.deepEqual(describe(5), { key: 'developing', label: '6. start', low: false });
  assert.deepEqual(describe(6), { key: 'experienced', label: '6+ start', low: false });
});

test('a horse without a form cell is flagged as a first start with no form data', () => {
  const experience = horseExperience({ form: '' });
  assert.equal(experience.known, false);
  assert.equal(experience.low, true);
  assert.equal(experience.label, 'İlk start · form yok');
  assert.equal(horseExperience({ form: '5' }).label, '2. start');
});

test('race summary lists low-start horses by rank and separates unknown form cells', () => {
  const summary = summarizeHorses([
    { number: 1, name: 'BİRİNCİ', form: '111866', agf: 10 },
    { number: 2, name: 'İKİNCİ', form: '5', agf: 3 },
    { number: 3, name: 'ÜÇÜNCÜ', form: '', agf: 2 },
    { number: 4, name: 'DÖRDÜNCÜ', form: '641', agf: 20 }
  ]);
  assert.equal(summary.available, true);
  assert.equal(summary.fieldSize, 4);
  assert.equal(summary.totalLow, 1);
  assert.equal(summary.unknown, 1);
  assert.deepEqual(summary.low.map((entry) => entry.number), [2]);
  assert.equal(summary.low[0].rank, 2);
  assert.equal(summary.low[0].label, '2. start');
});

test('a bulletin with no form column anywhere produces no summary instead of guessing', () => {
  const summary = summarizeHorses([{ number: 1, form: '' }, { number: 2, form: '' }]);
  assert.equal(summary.available, false);
  assert.equal(summary.totalLow, 0);
  assert.deepEqual(summary.low, []);
});

const couponFixture = () => ({
  columns: 240,
  total: 300,
  counts: [2, 2, 2, 2, 2, 2],
  picks: [1, 2, 3, 4, 5, 6].map((no) => ({
    no,
    ranked: [
      { number: no * 10 + 1, name: `A${no}`, form: '111866', agf: 20 },
      { number: no * 10 + 2, name: `B${no}`, form: '5', agf: 12 },
      { number: no * 10 + 3, name: `C${no}`, form: '82', agf: 12 }
    ]
  }))
});

test('coupon risk counts low-start horses and their coverage', () => {
  const risk = couponRisk(couponFixture(), 1.25);
  assert.ok(risk);
  assert.equal(risk.totalLow, 12); // 6 legs × 2 low-start horses
  assert.equal(risk.coveredLow, 6); // the 1-start horse sits at rank 2 and is covered
  assert.equal(risk.uncoveredCount, 6);
  assert.equal(risk.uncovered[0].legNo, 1);
  assert.equal(risk.uncovered[0].number, 13);
  assert.equal(risk.uncovered[0].rank, 3);
});

test('the cheapest widening is priced from the coupon own columns and unit', () => {
  const risk = couponRisk(couponFixture(), 1.25);
  // 240 columns / 2 picks × 3 picks = 360 columns → 450 TL; all legs cost the same, first wins.
  assert.deepEqual(
    { legNo: risk.widen.legNo, needPicks: risk.widen.needPicks, columns: risk.widen.columns, total: risk.widen.total },
    { legNo: 1, needPicks: 3, columns: 360, total: 450 }
  );
});

test('the risk label names the uncovered horses and the cost of covering the nearest one', () => {
  const label = riskLabel(couponFixture(), 1.25, (agf) => `%${agf}`);
  assert.match(label, /Az startlı at \(2 start ve altı/);
  assert.match(label, /kupon kapsamı 6\/12/);
  assert.match(label, /Kapsanmayan: 1\. ayak #13 C1 \(3\. start, AGF %12, sıra 3\)/);
  assert.match(label, /1\. ayağı 3 at yapmak 360 kolon \/ 450\.00 TL/);
  assert.match(label, /0,98–1,08x/);
});

test('an uncovered low-start horse with a tiny AGF is reported without a widening suggestion', () => {
  const coupon = couponFixture();
  coupon.picks.forEach((pick) => { pick.ranked[2].agf = 2; });
  const risk = couponRisk(coupon, 1.25);
  assert.equal(risk.widen, null);
  assert.equal(risk.highestUncoveredAgf, 2);
  const label = riskLabel(coupon, 1.25, (agf) => `%${agf}`);
  assert.match(label, /en yüksek AGF'si %2/);
  assert.match(label, /ek at önerilmiyor/);
  assert.doesNotMatch(label, /kolon \/ /);
});

test('a coupon with no low-start horses produces no label', () => {
  const coupon = couponFixture();
  coupon.picks.forEach((pick) => pick.ranked.forEach((horse) => { horse.form = '111866'; }));
  assert.equal(riskLabel(coupon, 1.25), '');
  assert.equal(couponRisk(coupon, 1.25).totalLow, 0);
});

test('a malformed coupon returns null instead of throwing', () => {
  assert.equal(couponRisk(null, 1.25), null);
  assert.equal(couponRisk({ picks: [], counts: [] }, 1.25), null);
  assert.equal(riskLabel({}, 1.25), '');
});

test('a missing AGF stays unknown instead of becoming zero', () => {
  // Number(null) is 0; a horse with no market data must not read as "AGF %0".
  const summary = summarizeHorses([{ number: 1, name: 'A', form: '5', agf: null }, { number: 2, name: 'B', form: '82' }]);
  assert.equal(summary.low[0].agf, null);
  assert.equal(summary.low[1].agf, null);
  const coupon = {
    columns: 240,
    total: 300,
    counts: [1, 1, 1, 1, 1, 1],
    picks: [1, 2, 3, 4, 5, 6].map((no) => ({
      no,
      ranked: [
        { number: 8, name: 'Y', form: '111866', agf: 20 },
        { number: 9, name: 'X', form: '5', agf: null }
      ]
    }))
  };
  const risk = couponRisk(coupon, 1.25);
  assert.equal(risk.totalLow, 6);
  assert.equal(risk.widen, null); // no AGF means no evidence it is worth covering
  assert.match(riskLabel(coupon, 1.25), /AGF yok/);
  assert.doesNotMatch(riskLabel(coupon, 1.25), /AGF %0/);
});

test('per-leg counts are read from the picks when the coupon object has none', () => {
  // buildCoupon() keeps counts on pick.count; only a plan object carries coupon.counts.
  const coupon = couponFixture();
  delete coupon.counts;
  coupon.picks.forEach((pick) => { pick.count = 2; });
  const risk = couponRisk(coupon, 1.25);
  assert.ok(risk);
  assert.equal(risk.coveredLow, 6);
  assert.equal(risk.uncoveredCount, 6);
  assert.match(riskLabel(coupon, 1.25), /kupon kapsamı 6\/12/);
});
