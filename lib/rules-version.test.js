const test = require('node:test');
const assert = require('node:assert/strict');
const scoring = require('../scoring');
const rulesVersion = require('./rules-version');

// Bu iki değer, üretimdeki ağırlık kümesinin parmak izidir. Ağırlıklardan biri kasıtlı olarak
// değişirse bu test KIRMIZI olur; doğru akış: yeni parmak izini buraya yaz, `RULES_VERSION`'ı
// artır ve gerekçeyi commit mesajına/AGENTS.md'ye not düş. Böylece sessiz ağırlık kayması
// (ör. v250'deki market 17->34 denemesi) yayına sızamaz.
// v292: gürültü temizliği (9 ölçüt 0) + aktif ölçütlerin 100 puana ölçeklenmesi.
const PINNED_WEIGHT_FINGERPRINT = '254ccbee7223607d';
const PINNED_WEIGHT_TOTAL = 100;

test('the live weight set matches its pinned fingerprint (a weight change must be deliberate)', () => {
  const current = rulesVersion.currentWeightFingerprint();
  assert.equal(
    current,
    PINNED_WEIGHT_FINGERPRINT,
    `Ağırlıklar değişti (${current}). Bu kasıtlıysa PINNED_WEIGHT_FINGERPRINT'i güncelle ve RULES_VERSION'ı artır.`
  );
  assert.equal(rulesVersion.describeRulesVersion().weightTotal, PINNED_WEIGHT_TOTAL);
});

test('RULES_VERSION is a non-empty, dated rule stamp', () => {
  assert.match(rulesVersion.RULES_VERSION, /^rules-\d{4}-\d{2}-\d{2}$/);
});

test('the fingerprint is order-independent and changes when any weight moves', () => {
  const a = { rating: 22, form: 19, market: 17 };
  const reordered = { market: 17, form: 19, rating: 22 };
  assert.equal(rulesVersion.weightFingerprint(a), rulesVersion.weightFingerprint(reordered));
  const changed = { ...a, market: 34 };
  assert.notEqual(rulesVersion.weightFingerprint(a), rulesVersion.weightFingerprint(changed));
  assert.notEqual(rulesVersion.weightFingerprint(a), rulesVersion.weightFingerprint({ ...a, rating: 22.0001 }));
});

test('describeRulesVersion reports the live rule version, fingerprint and total', () => {
  const described = rulesVersion.describeRulesVersion();
  assert.equal(described.rulesVersion, rulesVersion.RULES_VERSION);
  assert.equal(described.weightFingerprint, rulesVersion.currentWeightFingerprint());
  assert.ok(Number.isFinite(described.weightTotal) && described.weightTotal > 0);
  // Fingerprint canlı BASE_WEIGHT_POINTS'ten türetilmeli, sabit bir kopyadan değil.
  assert.equal(described.weightFingerprint, rulesVersion.weightFingerprint(scoring.BASE_WEIGHT_POINTS));
});
