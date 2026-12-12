const test = require('node:test');
const assert = require('node:assert/strict');
const confidence = require('./pool-confidence');

const concentratedLeg = [{ agf: 40 }, { agf: 30 }, { agf: 20 }, { agf: 10 }];
const diffuseLeg = [{ agf: 22 }, { agf: 21 }, { agf: 20 }, { agf: 19 }, { agf: 18 }];
const poolOf = (leg) => Array.from({ length: 6 }, () => leg);

test('the concentration threshold and its measured reference table are pinned', () => {
  assert.equal(confidence.THRESHOLD, 55);
  assert.equal(confidence.MINIMUM_AGF_MASS, 50);
  assert.equal(confidence.MEASURED.pools, 207);
  assert.equal(confidence.MEASURED.rows.length, 4);
  for (const row of confidence.MEASURED.rows) {
    assert.equal(row.concentrated.pools, 78);
    assert.equal(row.diffuse.pools, 129);
    assert.ok(row.concentrated.fourOrBetter > row.diffuse.fourOrBetter + 20, `${row.budget} TL ayrımı en az 20 puan olmalı`);
  }
});

test('leg share is the two largest AGF values over the printed AGF mass', () => {
  assert.equal(confidence.legShare(concentratedLeg), 70);
  assert.equal(confidence.legShare([{ agf: 50 }, { agf: 50 }]), 100);
  assert.equal(confidence.legShare([{ agf: 60 }]), null, 'tek fiyatlı ayakta oran hesaplanmaz');
  assert.equal(confidence.legShare([{ agf: 10 }, { agf: 5 }]), null, 'AGF kütlesi 50 altında hesaplanmaz');
  assert.equal(confidence.legShare([{ agf: null }, { agf: 20 }, { agf: 30 }]), 100);
});

test('pool concentration averages the legs and refuses an incomplete market', () => {
  assert.equal(confidence.concentration(poolOf(concentratedLeg)), 70);
  assert.equal(confidence.concentration([concentratedLeg, diffuseLeg]), 70 + (confidence.legShare(diffuseLeg) - 70) / 2);
  assert.equal(confidence.concentration([concentratedLeg, [{ agf: 5 }, { agf: 5 }]]), null);
  assert.equal(confidence.concentration([]), null);
});

test('the label names the market shape and the archived 4/6+ rate at the nearest budget', () => {
  const concentrated = confidence.label(poolOf(concentratedLeg), 300);
  assert.match(concentrated, /^Piyasa derişik \(ilk-2 AGF ort\. %70\.0\)/);
  assert.match(concentrated, /arşivde 300 TL'de 4\/6\+ %71\.8 \(78 havuz\)/);

  const diffuse = confidence.label(poolOf(diffuseLeg), 300);
  assert.match(diffuse, /^Piyasa dağınık/);
  assert.match(diffuse, /4\/6\+ %41\.9 \(129 havuz\)/);

  assert.match(confidence.label(poolOf(concentratedLeg), 240), /arşivde 300 TL'de/);
  assert.match(confidence.label(poolOf(concentratedLeg), 100), /arşivde 80 TL'de/);
  assert.match(confidence.label(poolOf(concentratedLeg), 900), /arşivde 600 TL'de/);
});

test('a value just under the threshold is shown as diffuse without rounding up to it', () => {
  const edge = [{ agf: 30 }, { agf: 24.6 }, { agf: 24.4 }, { agf: 21 }];
  const label = confidence.label(poolOf(edge), 300);
  assert.match(label, /^Piyasa dağınık \(ilk-2 AGF ort\. %54\.6\)/);
});

test('no label without a complete market or a budget', () => {
  assert.equal(confidence.label([concentratedLeg, [{ agf: 5 }, { agf: 5 }]], 300), '');
  assert.equal(confidence.label(poolOf(concentratedLeg), 0), '');
  assert.equal(confidence.label(null, 300), '');
  assert.equal(confidence.referenceRow(null), null);
  assert.equal(confidence.referenceRow(240).budget, 300);
  assert.equal(confidence.referenceRow(100).budget, 80);
});
