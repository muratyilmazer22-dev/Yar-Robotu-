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
  const UNIT_PRICE_VERSION = 'unit-price-1.3.0';

  // Türkçe büyük harf katlaması: JS `/i` bayrağı "İ" (U+0130) harfini "i" ile eşleştirmez.
  // TJK pist adını BÜYÜK harfle bastığı için ("İZMİR 12.09.2026") yerli işareti ASCII'ye katlarız;
  // aksi hâlde gerçek yerli kart (İZMİR + çoğunlukla (USA) aygır orijini) yabancı sanılıp
  // 1,00 TL'ye düşüyordu (para hatası: 1,25 TL olması gerekirken %20 eksik).
  function foldTurkish(value) {
    return String(value ?? '')
      .replace(/İ/g, 'i')
      .replace(/I/g, 'i')
      .toLocaleLowerCase('tr-TR')
      .replace(/ı/g, 'i')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ş/g, 's')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c');
  }
  // Türkçe pist/para işareti: kart yerli (katlanmış metin üzerinde aranır).
  const DOMESTIC_MARKER = /\b(?:tjk|turkiye|istanbul|ankara|izmir|bursa|adana|antalya|elazig|diyarbakir|sanliurfa|kocaeli)\b|₺/;
  function hasDomesticMarker(value) {
    return DOMESTIC_MARKER.test(foldTurkish(value));
  }
  // Yabancı atın adından sonra basılan orijin ülkesi: "3 AMAIA MASK (ARG)(1)".
  const FOREIGN_COUNTRY_TOKEN = /\((?:ARG|USA|GB|FR|BRZ|BRA|URU|CHI|SAF|AUS|IRE|GER|ITY|CAN|JPN|NZ|PER|COL|MEX|SWE|DEN|NOR|POL|CZE|HUN|TUR)\)/gi;
  const FOREIGN_CURRENCY = /[$£€]|\d\s*(?:AED|SAR|QAR|HKD|SGD|MYR|ZAR)(?=[;\s]|$)/;
  // TJK her toplantıyı aynı sırayla menü olarak basar: "(6. Y.G.)", "(YD 8)". Menü satırındaki
  // yerli pist adı KARTIN pisti değildir; fiyat kararına giremez (v300: yabancı karttaki yerli
  // menü yüzünden 1,25 TL'de kalan kartlar).
  const MENU_LINE = /\(\s*(?:\d+\.\s*Y\.?\s*G\.?|YD\s*\d+)\s*\)/i;
  // TJK sayfa kopyasının en altındaki site menüsü/footer satırları: pist ve fiyat tespitinde
  // YOK SAYILIR. Aksi hâlde "TJK AT HASTANELERİ" satırı `\btjk\b` yerli işaretini üretiyor ve
  // yabancı kart (başlıksız yapıştırma) 1,00 TL yerine 1,25 TL'ye düşüyordu (para hatası).
  // Ayrıca footer'daki "TL" ibaresi TL ikramiyesi sayılıp kartı yerli yapıyordu.
  const FOOTER_NOISE = /(?:uluslararasi at nakil rehberi|beyaz masa|sosyal medya|at hastaneleri|atla terapi|tjk yayinlari|pony club|kurumsal|yarissever|gizlilik politikasi|cerez politikasi|kvkk|bulten aboneligi|hizli erisim|\biletisim\b|\bkariyer\b)/;
  // TJK imza satırı: "TJK | 2026" / "© 2026 TJK".
  const FOOTER_SIGNATURE = /^(?:©\s*)?tjk\s*[|·•-]?\s*\d{4}\s*$|^\d{4}\s*©?\s*tjk\s*$/;
  function isFooterNoise(line) {
    const value = String(line || '').trim();
    if (!value) return false;
    const folded = foldTurkish(value);
    return FOOTER_NOISE.test(folded) || FOOTER_SIGNATURE.test(folded);
  }
  // Footer satırlarını atar; metinde footer yoksa metni AYNI referansla döndürür.
  function stripFooterNoise(value) {
    const text = String(value ?? '');
    const lines = text.split(/\r?\n/);
    if (!lines.some(isFooterNoise)) return text;
    return lines.filter((line) => !isFooterNoise(line)).join('\n');
  }
  // Yerli ikramiye: "İkramiye: 1.)545.000 t2.)218.000 t" · "₺" · "TL".
  const DOMESTIC_PRIZE = /₺|\btl\b|\d[\d.,]*\s*t(?=\s*\d|\s*$)/i;

  function configuredPrice(kind) {
    const prices = typeof rulesConfig?.unitPrices === 'function'
      ? rulesConfig.unitPrices()
      : (rulesConfig?.unitPrices || {});
    const value = Number(kind === 'foreign' ? prices?.foreign : prices?.domestic);
    if (Number.isFinite(value) && value > 0) return value;
    return kind === 'foreign' ? 1 : 1.25;
  }

  // `lib/active-track.js` (Node) / `RaceActiveTrack` (tarayıcı) — pist adı satırını ülke ekiyle
  // birlikte okur. Geç yüklenirse (test) çağrı anında çözülür, modül açılışında değil.
  function activeTrack() {
    if (typeof module === 'object' && module.exports) {
      try { return require('./active-track'); } catch { return null; }
    }
    return globalThis.RaceActiveTrack || null;
  }

  function isMenuLine(line) {
    return MENU_LINE.test(String(line || ''));
  }

  // At satırı/tablo satırı: en az iki ayırıcı (|, sekme, ;) taşır.
  function isTableRow(line) {
    return (String(line || '').match(/[|\t;]/g) || []).length >= 2;
  }

  // Menü dışı bir PİST ADI satırı yabancı pisti gösteriyorsa yabancı kart.
  // Ülke eki ("Zia Park ABD 14.12.2026") active-track ile, pist adı ise optimizer listesiyle okunur.
  // Footer/menü satırları pist adı sayılmaz (v314).
  function foreignVenueHeader(value) {
    const track = activeTrack();
    const lines = stripFooterNoise(value).split(/\r?\n/).slice(0, 25);
    return lines.some((line) => {
      const value = String(line || '').trim();
      if (!value || isMenuLine(value) || isTableRow(value)) return false;
      const venue = track?.venueFromLine?.(value, []);
      if (venue?.countryCode) return String(venue.countryCode).toUpperCase() !== 'TR';
      return Boolean(couponOptimizer?.isForeignVenueText?.(value));
    });
  }

  // Başlıksız yapıştırmada (hipodrom satırı yok) kartın yabancı olduğunu satırlardan okur.
  //
  // SIRA ÖNEMLİ (v300 onarımı):
  //  0) TJK site menüsü/footer satırları ATILIR (v314): "TJK AT HASTANELERİ" gibi satırlar ne
  //     yerli pist adı ne TL ikramiyesi sayılır; aksi hâlde yabancı kart 1,25 TL'ye düşüyordu.
  //  1) $ / £ / € veya AED gibi yabancı para kodu → yabancı (yabancı bültenin ikramiyesi dövizle basılır; kesin kanıt).
  //  2) MENÜ DIŞI satırlarda yerli pist adı ya da TL ikramiyesi → yerli (kesin).
  //  3) Menü dışı bir pist adı satırı yabancı pisti gösteriyor → yabancı.
  //  4) Son çare ülke kodları: TEK ülke (tüm atlar "(ARG)") yabancı; KARIŞIK ülkeler
  //     (yerli kartta ithal aygır orijinleri "(USA)" + "(IRE)") kartı yabancı YAPMAZ.
  function looksForeignBulletin(value) {
    const text = stripFooterNoise(value);
    if (!text.trim()) return false;
    if (FOREIGN_CURRENCY.test(text)) return true;
    const cardText = text.split(/\r?\n/).filter((line) => !isMenuLine(line)).join('\n');
    if (hasDomesticMarker(cardText) || DOMESTIC_PRIZE.test(text)) return false;
    if (foreignVenueHeader(text)) return true;
    const tokens = (text.match(FOREIGN_COUNTRY_TOKEN) || []).map((token) => token.toUpperCase());
    if (tokens.length < 2) return false;
    const counts = new Map();
    tokens.forEach((token) => counts.set(token, (counts.get(token) || 0) + 1));
    const dominant = Math.max(...counts.values());
    // Yabancı kartta ülke kodu ATIN kendisini işaretler ve aynı ülke tekrar eder (San Isidro:
    // 19×"(ARG)" + 1×"(USA)" = %95). Yerli kartta kod AYGIR orijinidir ve dağılım karışıktır
    // ("(USA)" + "(IRE)" = %50). Eşik bu yüzden "baskın ülke ≥ %60".
    return dominant / tokens.length >= 0.6;
  }

  function isForeignCard(options = {}) {
    if (options.foreign === true) return true;
    // Footer satırları pist metni sayılmaz (v314): "TJK AT HASTANELERİ" yerli işareti üretemez.
    const venueText = stripFooterNoise(options.venueText || '').trim();
    const rawText = String(options.rawText || '');
    if (venueText) {
      const decision = couponOptimizer?.recommendedUnitPrice?.(venueText, { foreign: false });
      if (decision && /Yabanc/i.test(String(decision.label || ''))) return true;
      if (hasDomesticMarker(venueText)) return false;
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
    // Footer satırları etiketi de yanıltmasın (v314): "TJK AT HASTANELERİ" → yerli etiketi üretemez.
    const hintText = stripFooterNoise(venueText.trim() || rawText.slice(0, 4000));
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
    hasDomesticMarker,
    DOMESTIC_PRIZE,
    MENU_LINE,
    FOOTER_NOISE,
    FOOTER_SIGNATURE,
    FOREIGN_COUNTRY_TOKEN,
    isMenuLine,
    isTableRow,
    isFooterNoise,
    stripFooterNoise,
    foreignVenueHeader,
    configuredPrice,
    looksForeignBulletin,
    isForeignCard,
    resolveUnitPrice
  };
});
