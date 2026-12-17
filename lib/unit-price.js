// ============================================================================
// Birim fiyat ve yabancı kart algılama (izole, deterministik, ağsız).
//
// NEDEN: yurt dışı kartı yapıştırıldığında hipodrom başlığı yoksa `parser.js` şehir/ülke
// çözemiyor, kart yerli sayılıyor ve birim fiyat 1,25 TL'ye düşüyordu (yabancı 6'lı 1,00 TL).
// Artık satırlardaki ülke kodları ("(ARG)", "(USA)", …) veya "$ / £ / €" de sinyal sayılır.
//
// TEK KAYNAK: fiyatlar `config/rules.json` → `unitPrices`; karar (yerli/yabancı) burada.
// Yerli kartta Türkçe pist adı/₺ varsa kart ASLA yabancı sayılmaz (yanlış fiyat yanlış
// maliyet üretir).
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./rules-config'), require('./coupon-optimizer'));
  } else {
    root.RaceUnitPrice = factory(root.RaceRulesConfig, root.CouponOptimizer);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (rulesConfig, couponOptimizer) {
  const UNIT_PRICE_VERSION = 'unit-price-1.0.0';

  // Türkçe pist/para işareti: kart yerli.
  const DOMESTIC_MARKER = /\b(?:tjk|turkiye|türkiye|istanbul|ankara|izmir|bursa|adana|antalya|elazig|elazığ|diyarbakir|diyarbakır|sanliurfa|şanlıurfa|kocaeli)\b|₺/i;
  // Yabancı atın adından sonra basılan orijin ülkesi: "3 AMAIA MASK (ARG)(1)".
  const FOREIGN_COUNTRY_TOKEN = /\((?:ARG|USA|GB|FR|BRZ|BRA|URU|CHI|SAF|AUS|IRE|GER|ITY|CAN|JPN|NZ|PER|COL|MEX|SWE|DEN|NOR|POL|CZE|HUN|TUR)\)/gi;
  const FOREIGN_CURRENCY = /[$£€]/;

  function configuredPrice(kind) {
    const prices = typeof rulesConfig?.unitPrices === 'function'
      ? rulesConfig.unitPrices()
      : (rulesConfig?.unitPrices || {});
    const value = Number(kind === 'foreign' ? prices?.foreign : prices?.domestic);
    if (Number.isFinite(value) && value > 0) return value;
    return kind === 'foreign' ? 1 : 1.25;
  }

  // Başlıksız yapıştırmada (hipodrom satırı yok) kartın yabancı olduğunu satırlardan okur.
  // Tek bir "(USA)" orijin kaydı yetmez: en az 2 ülke kodu ya da döviz işareti gerekir.
  function looksForeignBulletin(value) {
    const text = String(value || '');
    if (!text.trim()) return false;
    if (DOMESTIC_MARKER.test(text)) return false;
    if (FOREIGN_CURRENCY.test(text)) return true;
    const tokens = text.match(FOREIGN_COUNTRY_TOKEN) || [];
    return tokens.length >= 2;
  }

  // Yerli/yabancı kararı: parser ülke kodu > açık pist metni > bülten satırları.
  // TEK KURAL: tek bir orijin ülkesi ("(USA)") kartı yabancı YAPMAZ; ya döviz işareti, ya en az
  // iki ülke kodu, ya da bir PİST ADI satırı (tablo satırı değil) gerekir. Önce `recommendedUnitPrice`
  // etiket yoluna bırakıldığı için başlıksız tek "(USA)" kartı 1,00 TL oluyordu (ölçüldü).
  function foreignVenueHeader(text) {
    const lines = String(text || '').split(/\r?\n/).slice(0, 20);
    return lines.some((line) => {
      const value = String(line || '').trim();
      if (!value || /[|\t;]/.test(value)) return false;
      return Boolean(couponOptimizer?.isForeignVenueText?.(value));
    });
  }

  function isForeignCard(options = {}) {
    if (options.foreign === true) return true;
    const venueText = String(options.venueText || '').trim();
    const rawText = String(options.rawText || '');
    if (venueText) {
      const decision = couponOptimizer?.recommendedUnitPrice?.(venueText, { foreign: false });
      if (decision && /Yabanc/i.test(String(decision.label || ''))) return true;
      if (DOMESTIC_MARKER.test(venueText)) return false;
    }
    if (looksForeignBulletin(rawText)) return true;
    return foreignVenueHeader(rawText);
  }

  // Arayüz ipucu: fiyat `config/rules.json`dan, etiket mevcut otomatik algılama etiketinden.
  function resolveUnitPrice(options = {}) {
    const venueText = String(options.venueText || '');
    const rawText = String(options.rawText || '');
    const foreign = isForeignCard({ ...options, venueText, rawText });
    // Etiket için ipucu metni: pist adı varsa o, yoksa ham bülten (yalnız ETİKET amaçlı).
    const hintText = venueText.trim() || rawText.slice(0, 4000);
    const decision = couponOptimizer?.recommendedUnitPrice?.(hintText, { foreign });
    const decisionForeign = /Yabanc/i.test(String(decision?.label || ''));
    // Karar TEK yerden: isForeignCard. Etiket yolu yalnız isimlendirir, fiyatı çeviremez.
    const kind = foreign ? 'foreign' : 'domestic';
    const price = configuredPrice(kind);
    const label = (kind === 'foreign' ? decisionForeign : !decisionForeign && decision?.label)
      ? decision.label
      : (kind === 'foreign' ? "TJK Yabancı 6'lı Ganyan (otomatik algılandı)" : "TJK Yerli 6'lı Ganyan (otomatik algılandı)");
    return { price, label, foreign: kind === 'foreign' };
  }

  return {
    UNIT_PRICE_VERSION,
    DOMESTIC_MARKER,
    FOREIGN_COUNTRY_TOKEN,
    configuredPrice,
    looksForeignBulletin,
    isForeignCard,
    resolveUnitPrice
  };
});
