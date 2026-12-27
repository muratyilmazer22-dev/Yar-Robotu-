// TJK prints every meeting of the day as a navigation tab, so the first venue in a full-page
// copy is not the card. The active meeting is the block directly above the first "1. Koşu" line.
// This module reads that block (and the prize currency) without touching parser.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceActiveTrack = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DOMESTIC = ['Adana', 'Ankara', 'Antalya', 'Bursa', 'Diyarbakır', 'Elazığ', 'İstanbul', 'İzmir', 'Kocaeli', 'Şanlıurfa'];
  const MENU_LINE = /\(\s*(?:\d+\.\s*Y\.?\s*G\.?|YD\s*\d+)\s*\)/i;
  const COUNTRY_ALIASES = [
    { code: 'US', name: 'ABD', aliases: ['abd', 'usa', 'united states', 'amerika'] },
    { code: 'GB', name: 'Birleşik Krallık', aliases: ['birlesik krallik', 'united kingdom', 'great britain', 'england', 'scotland', 'wales'] },
    { code: 'IE', name: 'İrlanda', aliases: ['irlanda', 'ireland'] },
    { code: 'FR', name: 'Fransa', aliases: ['fransa', 'france'] },
    { code: 'DE', name: 'Almanya', aliases: ['almanya', 'germany', 'deutschland'] },
    { code: 'HK', name: 'Hong Kong', aliases: ['hong kong'] },
    { code: 'AE', name: 'Birleşik Arap Emirlikleri', aliases: ['birlesik arap emirlikleri', 'united arab emirates', 'dubai'] },
    { code: 'SA', name: 'Suudi Arabistan', aliases: ['suudi arabistan', 'saudi arabia'] },
    { code: 'QA', name: 'Katar', aliases: ['katar', 'qatar'] },
    { code: 'AU', name: 'Avustralya', aliases: ['avustralya', 'australia'] },
    { code: 'JP', name: 'Japonya', aliases: ['japonya', 'japan'] },
    { code: 'ZA', name: 'Güney Afrika', aliases: ['guney afrika', 'south africa'] },
    { code: 'AR', name: 'Arjantin', aliases: ['arjantin', 'argentina'] },
    { code: 'CL', name: 'Şili', aliases: ['sili', 'chile'] },
    { code: 'BR', name: 'Brezilya', aliases: ['brezilya', 'brazil'] },
    { code: 'SG', name: 'Singapur', aliases: ['singapur', 'singapore'] },
    { code: 'MY', name: 'Malezya', aliases: ['malezya', 'malaysia'] },
    { code: 'CA', name: 'Kanada', aliases: ['kanada', 'canada'] },
    { code: 'IT', name: 'İtalya', aliases: ['italya', 'italy'] },
    { code: 'ES', name: 'İspanya', aliases: ['ispanya', 'spain'] },
    { code: 'NL', name: 'Hollanda', aliases: ['hollanda', 'netherlands'] },
    { code: 'NZ', name: 'Yeni Zelanda', aliases: ['yeni zelanda', 'new zealand'] }
  ];
  const CODE_NAMES = new Map(COUNTRY_ALIASES.map((entry) => [entry.code, entry.name]));

  function fold(value) {
    return String(value || '')
      .toLocaleUpperCase('tr-TR')
      .replace(/İ/g, 'I')
      .replace(/Ş/g, 'S')
      .replace(/Ğ/g, 'G')
      .replace(/Ü/g, 'U')
      .replace(/Ö/g, 'O')
      .replace(/Ç/g, 'C')
      .replace(/[^A-Z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Harf sayısını koruyan sadeleştirme: "Birleşik Krallık", "İrlanda", "Şili" ekleri takma adlarla
  // eşleşsin, eşleşmenin yeri özgün metinde aynı kalsın.
  function plain(value) {
    return String(value || '').replace(/[İIıŞşĞğÜüÖöÇç]/g, (letter) => 'iiissgguuoocc'['İIıŞşĞğÜüÖöÇç'.indexOf(letter)]);
  }

  function escape(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function linesOf(text) {
    return String(text || '').replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, '').split(/\r?\n/);
  }

  function firstRaceIndex(lines) {
    return lines.findIndex((line) => /^\s*\d{1,2}\.\s*(?:Koşu|Kosu|Race)\b/i.test(line));
  }

  function isMenuLine(line) {
    return MENU_LINE.test(line);
  }

  // Karşılaştırma ve idman tablolarının satırı atın GEÇMİŞ koşusudur ("GÜRSELHAN 08.12.2024 İzmir …");
  // hipodromu ve tarihi kartınki değildir.
  function isTableRow(line) {
    return String(line || '').split(/[\t|]/).length >= 6;
  }

  // Hipodrom ve tarih okunmadan önce tablo satırları çıkarılır; karşılaştırma tablosu bültenden önce
  // yapıştırılınca bugünün kartı tablonun ilk satırındaki eski tarihle analiz ediliyordu.
  function headerText(text) {
    return linesOf(text).filter((line) => !isTableRow(line)).join('\n');
  }

  function isNoiseLine(line) {
    const text = String(line || '').replace(/^[\s>#*|]+/, '').trim();
    if (!text || isMenuLine(text) || isTableRow(line)) return true;
    if (/^\d{1,2}\.\s*(?:Koşu|Kosu|Race)\b/i.test(text)) return true;
    if (/^\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/.test(text)) return true;
    if (/^(?:tarih|date|saat|time)\s*[:：]/i.test(text)) return true;
    return false;
  }

  function detectCurrency(text) {
    const raw = String(text || '');
    const folded = fold(text);
    const prize = folded.match(/(?:ikramiye|odul|prize)[\s\S]{0,500}/i)?.[0] || folded;
    if (/\$/.test(raw)) return '$';
    if (/£/.test(raw)) return '£';
    if (/€/.test(raw)) return '€';
    if (/(?:₺|\btl\b)/i.test(prize) || /(?:₺|\btl\b)/i.test(raw)) return 'TL';
    if (/\d[\d.,]*\s*t(?=\s*\d)/i.test(raw)) return 'TL';
    return '';
  }

  function knownDomestic(line) {
    const folded = fold(line);
    return DOMESTIC.find((city) => new RegExp(`(^|[^a-z0-9])${fold(city)}([^a-z0-9]|$)`).test(folded)) || '';
  }

  function knownForeign(line, venues) {
    const folded = fold(line);
    for (const venue of Array.isArray(venues) ? venues : []) {
      if (!venue?.city || !venue.countryCode || String(venue.countryCode).toUpperCase() === 'TR') continue;
      if (new RegExp(`(^|[^a-z0-9])${escape(fold(venue.city))}([^a-z0-9]|$)`).test(folded)) {
        return { city: venue.city, country: venue.country || CODE_NAMES.get(String(venue.countryCode).toUpperCase()) || '', countryCode: String(venue.countryCode).toUpperCase() };
      }
    }
    return null;
  }

  function countryFromSuffix(line) {
    // TJK program CSV'si pisti "Finger Lakes ABD;(0. Yarış Günü);01/09/2026" diye basar; yalnız ilk
    // hücre pist adıdır. Aksi hâlde gerçek yabancı kartların çoğunda hipodrom boş kalıyordu.
    const text = String(line || '').split(/;(?=\s*\(\s*\d+\.\s*Yar[ıi]ş\s+Günü)/i)[0]
      .replace(/^[\s>#*|]+/, '').replace(/[*_`]+$/, '').trim();
    if (!text) return null;
    const tailAllowed = (tail) => !tail || /^(?:\d{1,2}[./]\d{1,2}[./]\d{2,4}|\d{1,2}[:.]\d{2}|pazar|pazartesi|sali|çarşamba|carsamba|perşembe|persembe|cuma|cumartesi|bugun|today)\b/i.test(tail);
    for (const entry of COUNTRY_ALIASES) {
      for (const alias of entry.aliases) {
        if (alias.length < 3) continue;
        const match = plain(text).match(new RegExp(`(^|\\s)[\\(\\[]?${escape(alias)}[\\)\\]]?(?=\\s|$)`, 'i'));
        if (!match) continue;
        const before = text.slice(0, match.index).trim();
        const after = text.slice(match.index + match[0].length).trim();
        if (!tailAllowed(after)) continue;
        const city = before.replace(/[\s,;:·|\-–—]+$/, '').trim();
        if (city.length < 3 || /\d/.test(city)) continue;
        if (/^(?:yaris|program|sonuc|kosu|gunluk|at|horse|race)$/i.test(fold(city))) continue;
        return { city, country: entry.name, countryCode: entry.code };
      }
    }
    const parenthetical = text.match(/\(([A-Z]{2,3})\)\s*$/i);
    if (parenthetical) {
      const code = parenthetical[1].toUpperCase();
      if (CODE_NAMES.has(code)) {
        const city = text.slice(0, parenthetical.index).replace(/[\s,;:·|\-–—]+$/, '').trim();
        if (city.length >= 3 && !/\d/.test(city)) return { city, country: CODE_NAMES.get(code), countryCode: code };
      }
    }
    return null;
  }

  function venueFromLine(line, venues) {
    const domestic = knownDomestic(line);
    if (domestic) return { city: domestic, country: 'Türkiye', countryCode: 'TR', source: 'active-block' };
    const foreign = knownForeign(line, venues) || countryFromSuffix(line);
    if (foreign) return { ...foreign, source: 'active-block-foreign' };
    return null;
  }

  function activeBlockLines(text, radius = 15) {
    const lines = linesOf(text);
    const first = firstRaceIndex(lines);
    if (first < 0) return [];
    return lines.slice(Math.max(0, first - radius), first + 4);
  }

  function trackRecords() {
    if (typeof module === 'object' && module.exports) return require('./track-records');
    return globalThis.RaceTrackRecords || null;
  }

  // Returns the meeting printed directly above the first race. It never falls back to the
  // navigation menu: a menu-only copy is resolved from the track records printed in the race
  // headings, and stays unresolved without them, which is safer than pricing a foreign card as
  // domestic (or the reverse).
  function resolve(text, options = {}) {
    const lines = linesOf(text);
    const first = firstRaceIndex(lines);
    if (first < 0) return null;
    const start = Math.max(0, first - (Number(options.radius) || 15));
    const above = lines.slice(start, first);
    for (let index = above.length - 1; index >= 0; index -= 1) {
      const line = above[index];
      if (isNoiseLine(line)) continue;
      const venue = venueFromLine(line, options.venues);
      if (venue) {
        return {
          ...venue,
          currency: detectCurrency(text),
          line: String(line).trim()
        };
      }
    }
    const record = trackRecords()?.resolve(text);
    if (!record) return null;
    return { city: record.city, country: 'Türkiye', countryCode: 'TR', source: 'track-records', currency: 'TL', line: record.line };
  }

  return { resolve, detectCurrency, venueFromLine, activeBlockLines, isMenuLine, headerText };
});
