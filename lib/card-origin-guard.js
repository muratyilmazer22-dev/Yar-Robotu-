// ============================================================================
// v322.0 — YERLİ/YABANCI TEK KAYNAK DOĞRULAYICI (window.RaceCardOriginGuard)
// ----------------------------------------------------------------------------
// Üç bağımsız sinyali çapraz doğrular:
//   1) Birim fiyat kararı (`unit-price.resolveUnitPrice` -> foreign)
//   2) Skorlama kararı (`venueIsForeign` -> bulletinIsForeign)
//   3) Karttaki at ülke kodları (race.countryCode)
// Çelişki varsa kupon bloklanır ve "Kart kökeni belirsiz" uyarısı üretilir.
// Saf modül: DOM, ağ, depolama, Math.random YOKTUR.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceCardOriginGuard = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'card-origin-guard-1.0.0';
  const LABEL = 'Kart kökeni belirsiz';
  const DOMESTIC_PRICE = 1.25;
  const FOREIGN_PRICE = 1.0;

  function code(value) {
    return String(value || '').trim().toLocaleUpperCase('tr-TR');
  }

  function isForeignCode(value) {
    const text = code(value);
    return Boolean(text) && text !== 'TR' && text !== 'TÜRKİYE' && text !== 'TURKIYE' && text !== 'TURKEY';
  }

  // races: [{ no, countryCode, country }]
  function raceCodes(races) {
    const list = Array.isArray(races) ? races : [];
    const codes = new Set();
    let known = 0;
    for (const race of list) {
      const value = code(race?.countryCode || race?.country);
      if (!value) continue;
      known += 1;
      codes.add(value);
    }
    return { codes: [...codes], known, foreign: [...codes].some((value) => isForeignCode(value)) };
  }

  function evaluate({ priceDecision = null, bulletinIsForeign = false, races = [], unitPrice = null } = {}) {
    const reasons = [];
    const price = priceDecision && typeof priceDecision === 'object' ? priceDecision : null;
    const priceForeign = price ? price.foreign === true : null;
    const scoringForeign = bulletinIsForeign === true;
    const scan = raceCodes(races);
    const priceValue = Number(unitPrice ?? price?.price);
    const expectedPrice = scoringForeign ? FOREIGN_PRICE : DOMESTIC_PRICE;

    if (priceForeign !== null && priceForeign !== scoringForeign) {
      reasons.push(`Birim fiyat kararı ${priceForeign ? 'yabancı' : 'yerli'}, skorlama kararı ${scoringForeign ? 'yabancı' : 'yerli'}.`);
    }
    if (!scoringForeign && scan.foreign) {
      reasons.push(`Skorlama yerli seçildi ancak kartta yabancı ülke kodu var: ${scan.codes.join(', ')}.`);
    }
    if (scoringForeign && scan.known > 0 && !scan.foreign) {
      reasons.push(`Skorlama yabancı seçildi ancak karttaki ülke kodları yerli: ${scan.codes.join(', ')}.`);
    }
    if (Number.isFinite(priceValue) && Math.abs(priceValue - expectedPrice) > 1e-9) {
      reasons.push(`Birim fiyat ${priceValue.toFixed(2)} TL; bu kart için ${expectedPrice.toFixed(2)} TL olmalı.`);
    }

    const ok = reasons.length === 0;
    return {
      version: VERSION,
      ok,
      conflict: !ok,
      reasons,
      label: ok ? 'Kart kökeni doğrulandı' : LABEL,
      priceForeign,
      scoringForeign,
      raceForeign: scan.foreign,
      countryCodes: scan.codes,
      expectedPrice
    };
  }

  return { VERSION, LABEL, DOMESTIC_PRICE, FOREIGN_PRICE, evaluate, raceCodes, isForeignCode };
});
