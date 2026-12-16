// Kural ve ağırlık sürümleme (Node-only).
//
// Ağırlıklar tek kaynakta (scoring.BASE_WEIGHT_POINTS) duruyor ve dondurulmuş çekirdekte hash'le
// korunuyor. Eksik olan parça, bir kaydın HANGİ ağırlık/kural kümesiyle üretildiğini söyleyen
// izlenebilir bir sürümdü. `weightFingerprint` doğrudan canlı ağırlıklardan türetilir; bu yüzden
// ağırlık değişince parmak izi de değişir ve `lib/rules-version.test.js` sabitlenmiş değere
// bakarak değişikliği KASITLI olarak onaylatır. `RULES_VERSION` ise eşik/kural değişimlerinde
// elle artırılır; ikisi birlikte "kasıtlı fark vs regresyon" kapısını oluşturur.
const crypto = require('node:crypto');
const scoring = require('../scoring');

// v292: gürültü temizliği (9 ölçüt ağırlığı 0) + restFit hayalet ceza düzeltmesi.
const RULES_VERSION = 'rules-2026-12-16';

// Anahtar sırasından bağımsız, kararlı bir metin üretir; iki eşit ağırlık kümesi aynı parmak izini
// verir, tek bir sayı değişse bile farklılaşır.
function canonicalize(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function weightFingerprint(points) {
  const canonical = canonicalize(points || {});
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}

function currentWeightFingerprint() {
  return weightFingerprint(scoring.BASE_WEIGHT_POINTS);
}

function describeRulesVersion() {
  return {
    rulesVersion: RULES_VERSION,
    weightFingerprint: currentWeightFingerprint(),
    weightTotal: Number(Object.values(scoring.BASE_WEIGHT_POINTS).reduce((sum, value) => sum + value, 0).toFixed(4))
  };
}

module.exports = { RULES_VERSION, canonicalize, weightFingerprint, currentWeightFingerprint, describeRulesVersion };
