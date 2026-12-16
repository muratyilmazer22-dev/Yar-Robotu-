// ============================================================================
// Merkezi kural ve ayar kitabı okuyucusu (izole, deterministik, ağsız).
//
// TEK KAYNAK: config/rules.json. Bu dosya o kitabı okur; hiçbir modül kendi
// içinde parametre sabitlemez. Node/test yolunda JSON dosyası doğrudan
// require edilir, tarayıcıda `config/rules.json`dan üretilen MIRROR kullanılır.
// MIRROR `npm run rules:sync` ile yeniden üretilir ve `lib/rules-config.test.js`
// iki tarafın birebir aynı olduğunu doğrular; böylece kitap sessizce kaymaz.
//
// Katman sözleşmesi: bu modül yalnızca AYAR okur. Puanlama, koruma ve kupon
// matematiği değişmez; parametreler ilgili katmanda (parser / scoring /
// maiden-protection / column-allocation / unit-price) tüketilir.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    let file = null;
    try {
      file = require('../config/rules.json');
    } catch (error) {
      file = null;
    }
    module.exports = factory(file);
  } else {
    root.RaceRulesConfig = factory(root.RACE_RULES || null);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (source) {
  // --- rules:sync başlangıç (bu blok config/rules.json'dan üretilir) ---
  const MIRROR = {
    "unitPrices": {
      "domestic": 1.25,
      "foreign": 1
    },
    "shortFormProtection": {
      "enabled": true,
      "minStarts": 1,
      "maxStarts": 3,
      "requireWinOrPlace": true,
      "applyToAllRaceTypes": true,
      "forceIncludeInPool": true,
      "freshWinnerBonus": 8,
      "maxPerRace": 1
    },
    "foreignRaceAdjustments": {
      "agfWeightCap": 0.3,
      "stripDoubleParentheses": true
    }
  };
  // --- rules:sync bitiş ---

  const VERSION = 'rules-1.0.0';
  const DEFAULT_UNIT_PRICES = { domestic: 1.25, foreign: 1.0 };

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function number(value, fallback) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function bool(value, fallback) {
    return typeof value === 'boolean' ? value : fallback;
  }

  // Eksik/bozuk alan kitabı kilitlemez: güvenli varsayılana düşer.
  function normalize(raw) {
    const input = raw && typeof raw === 'object' ? raw : {};
    const prices = input.unitPrices && typeof input.unitPrices === 'object' ? input.unitPrices : {};
    const shortForm = input.shortFormProtection && typeof input.shortFormProtection === 'object' ? input.shortFormProtection : {};
    const foreign = input.foreignRaceAdjustments && typeof input.foreignRaceAdjustments === 'object' ? input.foreignRaceAdjustments : {};
    return {
      unitPrices: {
        domestic: number(prices.domestic, DEFAULT_UNIT_PRICES.domestic),
        foreign: number(prices.foreign, DEFAULT_UNIT_PRICES.foreign)
      },
      shortFormProtection: {
        enabled: bool(shortForm.enabled, true),
        minStarts: number(shortForm.minStarts, 1),
        maxStarts: number(shortForm.maxStarts, 3),
        requireWinOrPlace: bool(shortForm.requireWinOrPlace, true),
        applyToAllRaceTypes: bool(shortForm.applyToAllRaceTypes, true),
        forceIncludeInPool: bool(shortForm.forceIncludeInPool, true),
        freshWinnerBonus: number(shortForm.freshWinnerBonus, 8),
        // 0 = sınırsız. Varsayılan 1: Maiden'de alanın yarısı 1-3 startlı olabildiği için
        // sınırsız kural koruma havuzunu doldurup korunacak atı 2 atlık tabandan dışarı atıyor
        // (ölçüldü: Adana R2'de 4 at hak kazandı, SILENT DEEP kupondan düştü).
        maxPerRace: number(shortForm.maxPerRace, 1)
      },
      foreignRaceAdjustments: {
        agfWeightCap: number(foreign.agfWeightCap, 0.3),
        stripDoubleParentheses: bool(foreign.stripDoubleParentheses, true)
      }
    };
  }

  const rules = Object.freeze(normalize(source || MIRROR));

  function unitPrice(kind) {
    return kind === 'foreign' ? rules.unitPrices.foreign : rules.unitPrices.domestic;
  }

  return {
    VERSION,
    MIRROR: clone(MIRROR),
    rules: () => clone(rules),
    unitPrices: () => clone(rules.unitPrices),
    unitPrice,
    shortFormProtection: () => clone(rules.shortFormProtection),
    foreignRaceAdjustments: () => clone(rules.foreignRaceAdjustments)
  };
});
