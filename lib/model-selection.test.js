const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveActiveModel, hasCandidate } = require('./model-selection');
const { approved } = require('./approved-weights');
const { BASE_WEIGHTS } = require('../scoring');

const learned = Object.fromEntries(Object.keys(BASE_WEIGHTS).map((key, index) => [key, BASE_WEIGHTS[key] * (index % 2 ? 2 : 1)]));
const approval = { approvedAt: '2026-12-27', modelWeights: learned, contextWeights: { 'Çim|HANDIKAP|orta': learned } };
const select = (value) => resolveActiveModel({ approved: value, baseWeights: BASE_WEIGHTS });

test('onay yoksa canlı ağırlık sabit temel ağırlıktır', () => {
  assert.deepEqual(select(null), { source: 'base', modelWeights: BASE_WEIGHTS, contextWeights: {}, approvedAt: null });
});

test('kişisel ya da ortak ağırlık verilse bile kapıdan geçmez', () => {
  const active = resolveActiveModel({
    approved: null, baseWeights: BASE_WEIGHTS, personalWeights: learned, personalContextWeights: { x: learned },
    sharedModel: { model: 'm', weights: learned, lastAcceptedValidation: { from: '2026-11-01', validationBrier: 0.8 } }, expectedVersion: 'm'
  });
  assert.equal(active.source, 'base');
  assert.deepEqual(active.modelWeights, BASE_WEIGHTS);
  assert.deepEqual(active.contextWeights, {});
});

test('kör testten geçmiş ağırlık etkinleşir; bozuk bağlam ayıklanır', () => {
  const active = select({ ...approval, contextWeights: { ...approval.contextWeights, bozuk: { ...learned, rating: null } } });
  assert.equal(active.source, 'blind-gate-approved');
  assert.deepEqual(active.modelWeights, learned);
  assert.deepEqual(active.contextWeights, approval.contextWeights);
});

test('eksik, boş, negatif veya tarihsiz onay reddedilir', () => {
  const first = Object.keys(BASE_WEIGHTS)[0];
  for (const bad of [undefined, null, -1, NaN]) assert.equal(select({ ...approval, modelWeights: { ...learned, [first]: bad } }).source, 'base');
  assert.equal(select({ ...approval, approvedAt: null }).source, 'base');
});

test('aday yalnız temel ağırlıktan farklıysa vardır', () => {
  assert.equal(hasCandidate({ modelWeights: { ...BASE_WEIGHTS }, contextWeights: {}, baseWeights: BASE_WEIGHTS }), false);
  assert.equal(hasCandidate({ modelWeights: learned, contextWeights: {}, baseWeights: BASE_WEIGHTS }), true);
});

test('yayındaki onay dosyası boş ya da eksiksizdir', () => {
  assert.equal(select(approved).source, approved ? 'blind-gate-approved' : 'base');
});
