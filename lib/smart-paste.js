// Tek okuma kutusu: yapıştırmaları biriktirir, sekmeli kopyada ikiye bölünen kiloyu
// (59<tab>5 → 59.5) birleştirir ve sonuç tablolarını bülten koşularından ayırır.
// Saf modül (DOM / ağ / depolama / saat yok). Puanlama ve çekirdek ayrıştırıcı DEĞİŞMEZ.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceSmartPaste = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const RACE_HEADING = /^\s*(\d{1,2})\s*\.\s*ko[sş]u(?![a-zçğıöşü])/i;
  const HELPER_TITLE = /^(detayli at karsilastirma|idman bilgileri|at karsilastirma)$/;

  function fold(value) {
    return String(value ?? '')
      .replace(/[İIı]/g, 'i')
      .toLocaleLowerCase('tr-TR')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeText(text) {
    return String(text || '').replace(/\r\n?/g, '\n');
  }

  // Yalnız boş satırları kırpar: son satırın sondaki sekmeleri boş sütundur, silinmez.
  function trimBlankLines(text) {
    return String(text).replace(/^(?:[ \t]*\n)+/, '').replace(/(?:\n[ \t]*)+$/, '');
  }

  // BOZUK TÜRKÇE KARAKTER (v364.6): UTF-8 metin tek baytlı kodlamayla okununca "Koşu" → "KoÅŸu" olur. Sütun başlıkları
  // ve (Koşmaz) işareti tanınmıyor, koşmayan at sahaya giriyordu. Yalnız bu kalıba uyan diziler geri çevrilir.
  const CP1252 = '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178';
  const TAIL = `[\\u0080-\\u00bf${CP1252}]`;
  const MOJIBAKE = new RegExp(`[\\u00c2-\\u00c5]${TAIL}|[\\u00e2\\u00ef]${TAIL}{2}|[\\u00f0\\u011f]${TAIL}{3}`, 'g');
  const LATIN5 = { '\u00fd': 'ı', '\u00fe': 'ş', '\u00f0': 'ğ', '\u00dd': 'İ', '\u00de': 'Ş', '\u00d0': 'Ğ' };
  function byteOf(char) {
    const index = CP1252.indexOf(char);
    if (index >= 0) return 0x80 + index;
    return char === '\u011f' ? 0xf0 : char.charCodeAt(0);
  }
  function decodeSequence(sequence) {
    const bytes = [...sequence].map(byteOf);
    const lead = bytes[0] & (0xff >> (bytes.length + 1));
    return String.fromCodePoint(bytes.slice(1).reduce((value, byte) => value * 64 + (byte & 0x3f), lead));
  }
  function repairEncoding(text) {
    let value = String(text ?? '');
    let repaired = 0;
    // İki kez bozulmuş metin ("ÃƒÂ¼") ikinci turda düzelir.
    for (let pass = 0; pass < 3; pass += 1) {
      let changed = 0;
      value = value.replace(MOJIBAKE, (sequence) => { changed += 1; return decodeSequence(sequence); });
      if (!changed) break;
      repaired += changed;
    }
    // Windows-1254 metni Latin-1 okunmuş: "Koþu", "Ýzmir". Bu harfler yabancı adda da geçer; kanıt "koþu/koþmaz"dır.
    if (/ko\u00fe(?:u|maz)/i.test(value)) {
      value = value.replace(/[\u00fd\u00fe\u00f0\u00dd\u00de\u00d0]/g, (char) => { repaired += 1; return LATIN5[char]; });
    }
    // Harfi kaybolmuş ama anlamı tek olan iki sözcük.
    value = value.replace(/(\d\s*\.\s*ko|\(\s*ko)\ufffd(u|maz)/gi, (match, head, tail) => { repaired += 1; return `${head}ş${tail}`; });
    return { text: value, repaired, lost: (value.match(/\ufffd/g) || []).length };
  }

  function cellsOf(line) {
    // Satırın ayırıcısı en sık geçendir: CSV'de bölünmüş kilo ("53<tab>5") sekme taşır ama satır CSV'dir.
    const [separator, count] = ['\t', '|', ';'].map((mark) => [mark, line.split(mark).length - 1])
      .reduce((best, entry) => (entry[1] > best[1] ? entry : best));
    return count ? { separator, cells: line.split(separator) } : { separator: '', cells: [line] };
  }

  // 'program' | 'result' | 'other' (idman, karşılaştırma vb.) | null (tablo başlığı değil)
  function headerKind(line) {
    const cells = cellsOf(line).cells.map(fold);
    if (cells.length < 3) return null;
    const has = (pattern) => cells.some((cell) => pattern.test(cell));
    if (!has(/^at( (ismi|adi|no))?$/)) return null;
    // Tarih sütunu olan tablo atın eski koşularını listeler (karşılaştırma); kart kimliği taşımaz.
    if (has(/^tarih/)) return 'other';
    const lastSix = has(/son ?6/);
    if (!lastSix && has(/^derece(si)?$/) && has(/^(s|sira|sira no|sonuc|fark)$/)) return 'result';
    if (has(/(siklet|kilo)/) && (lastSix || has(/^(agf|gny|hp|jokey( adi)?)$/))) return 'program';
    return 'other';
  }

  function repairSplitWeights(text) {
    const lines = normalizeText(text).split('\n');
    let columns = null;
    let repaired = 0;
    const out = lines.map((line) => {
      const { separator, cells } = cellsOf(line);
      if (cells.length < 3) return line;
      if (headerKind(line)) {
        const names = cells.map(fold);
        const weight = names.findIndex((cell) => /^(siklet|kilo)( \(kg\))?$/.test(cell));
        columns = weight < 0 ? null : { weight, next: names[weight + 1] || '' };
        return line;
      }
      if (!columns) return line;
      const index = columns.weight;
      const kilos = String(cells[index] ?? '').trim();
      // Aynı hücrede boşlukla bölünmüş: "59 5".
      const spaced = kilos.match(/^([3-7]\d)\s+(\d)$/);
      if (spaced) {
        cells[index] = `${spaced[1]}.${spaced[2]}`;
        repaired += 1;
        return cells.join(separator);
      }
      // Ayrı hücreye bölünmüş: sıradaki sütun ad/metin beklerken tek rakam gelmiş.
      const half = String(cells[index + 1] ?? '').trim();
      if (separator !== ';' && /(jokey|sahip|orijin|antrenor)/.test(columns.next)
        && /^[3-7]\d$/.test(kilos) && /^\d(\s*\+\s*\d+([.,]\d+)?)?$/.test(half)) {
        cells.splice(index, 2, `${kilos}.${half.replace(/\s+/g, '')}`);
        repaired += 1;
        return cells.join(separator);
      }
      return line;
    });
    return { text: out.join('\n'), repaired };
  }

  // KOŞUDAN ÇIKAN AT (v364.6): parser yalnız "(Koşmaz)" işaretini tanır. "ÇIKTI / ÇEKİLDİ" yazan at sahada kalıyor ve
  // kupona girebiliyordu. Yalnız at satırında ve sözcük tek başına dururken çevrilir; arşivdeki 5.045 at adının hiçbirinde
  // bu sözcükler yok. EKÜRİ koşudan çıkma işareti değildir. Çevrilen atlar kullanıcıya adıyla bildirilir.
  const WITHDRAWN = '(?:[ÇçCc][IıİiI][Kk][Tt][IıİiI]|[ÇçCc][IıİiI][Kk][Aa][Rr][IıİiI][Ll][Dd][IıİiI]|[ÇçCc][Ee][Kk][IıİiI][Ll][Dd][IıİiI]|[Kk][Oo][ŞşSs](?:[Mm][Aa][Yy][Aa][Cc][Aa][Kk]|[Mm][Uu][Yy][Oo][Rr]))';
  const WITHDRAWN_MARK = new RegExp(`(^|[\\s;|(\\[*–—-])[(\\[*–—-]*\\s*${WITHDRAWN}\\s*[)\\]*]*(?=$|[\\s;|])`);
  function markWithdrawn(text) {
    const horses = [];
    let raceNo = null;
    let alone = null;
    const out = normalizeText(text).split('\n').map((line) => {
      const heading = line.match(RACE_HEADING);
      if (heading) { raceNo = Number(heading[1]); return line; }
      // Bazı kopyalarda at numarası kendi satırındadır; ad bir sonraki satıra düşer.
      const stacked = alone;
      alone = line.trim() ? line.match(/^\s*(\d{1,2})\s*$/) : alone;
      const row = line.match(/^\s*"?(\d{1,2})\s*[.)]?\s*(?=[\s;|"])/) || (stacked && ['', stacked[1]]);
      if (!row || !WITHDRAWN_MARK.test(line) || /ko[şs]maz/i.test(line)) return line;
      const name = line.slice(row[0].length).replace(/^[\s;|"]+/, '').split(/[;\t|]/)[0].replace(WITHDRAWN_MARK, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
      horses.push({ raceNo, number: Number(row[1]), name });
      return line.replace(WITHDRAWN_MARK, (match, before) => `${/[\s;|]/.test(before) ? before : ' '}(Koşmaz)`);
    });
    return { text: horses.length ? out.join('\n') : String(text ?? ''), horses };
  }

  // Web sayfası takı kodlarını adın yanına basar, CSV basmaz; karşılaştırmada kod atılır.
  const TACK = new Set(['kg', 'k', 'db', 'skg', 'sk', 'sgkr', 'gkr', 'og', 'yp', 'bb', 'kb', 'go', 'ds', 'd', 'tg', 't']);
  function horseName(line, nameIndex) {
    const cells = cellsOf(line).cells;
    const value = fold(cells[nameIndex] ?? '').replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').trim();
    const words = value.split(/\s+/);
    while (words.length > 1 && TACK.has(words[words.length - 1])) words.pop();
    return /[a-z]{2}/.test(value) ? words.slice(0, 2).join(' ') : '';
  }

  // TJK sayfası her program tablosunun üstüne "Detaylı At Karşılaştırma" ve "İdman Bilgileri"
  // bağlantılarını basar. Altında program/sonuç tablosu gelen bu satır yardımcı tablo değildir.
  function isTableLink(lines, index) {
    for (let next = index + 1; next < lines.length; next += 1) {
      const kind = headerKind(lines[next]);
      if (kind) return kind !== 'other';
      if (RACE_HEADING.test(lines[next]) || cellsOf(lines[next]).cells.length >= 3) return false;
    }
    return false;
  }

  // Koşu başlığından (veya başlıksız tablo başlığından) sonraki başlığa kadar olan dilimler.
  function sections(lines) {
    const list = [];
    let current = null;
    const open = (start, raceNo) => {
      if (current) current.end = start;
      current = { start, end: lines.length, raceNo, kind: null, horses: [], numbers: [], columns: [], heading: collapse(lines[start]), nameIndex: -1 };
      list.push(current);
    };
    lines.forEach((line, index) => {
      const heading = line.match(RACE_HEADING);
      // "1. Koşu 14.00 2. Koşu 14.30 …" gezinme satırı başlık değildir.
      // Adı olan koşu ("6. Koşu : LARA KOŞUSU 20.30") başlıktır; "koşu" sözcüğü değil koşu numarası sayılır.
      if (heading && (line.match(/\d\s*\.\s*ko[sş]u/gi) || []).length === 1) {
        open(index, Number(heading[1]));
        return;
      }
      if (HELPER_TITLE.test(fold(line))) {
        if (current && !current.kind && isTableLink(lines, index)) return;
        if (current) current.end = index;
        current = null;
        return;
      }
      const kind = headerKind(line);
      if (kind === 'program' || kind === 'result') {
        if (!current || current.kind) open(index, null);
        current.kind = kind;
        current.columns = cellsOf(line).cells.map(fold);
        current.nameIndex = cellsOf(line).cells.map(fold).findIndex((cell) => /^at( (ismi|adi))?$/.test(cell));
        return;
      }
      if (kind === 'other') {
        if (current) current.end = index;
        current = null;
        return;
      }
      if (current?.kind && current.nameIndex >= 0) {
        const name = horseName(line, current.nameIndex);
        if (name) current.horses.push(name);
        const number = cellsOf(line).cells[0].match(/^\s*(\d{1,2})\s*$/);
        if (name && number) current.numbers.push(Number(number[1]));
      }
    });
    return list;
  }

  // Sonuç tabloları öğrenme akışına gider. Aynı koşu bültende de varsa sonuç bölümü
  // bültenden çıkarılır (yoksa koşu iki kez sayılır); yalnız sonucu olan koşu bültende kalır.
  function splitResults(text) {
    const lines = normalizeText(text).split('\n');
    const all = sections(lines);
    const results = all.filter((section) => section.kind === 'result');
    if (!results.length) return { programText: lines.join('\n'), resultText: '', resultRaces: 0 };
    const programs = all.filter((section) => section.kind === 'program');
    const programNos = new Set(programs.map((section) => section.raceNo).filter(Boolean));
    const drop = new Set();
    for (const section of results) {
      if (!programs.length || (section.raceNo && programNos.has(section.raceNo))) {
        for (let index = section.start; index < section.end; index += 1) drop.add(index);
      }
    }
    // Tarih / hipodrom satırı: kartın başındaki ya da sonuç tablosunun hemen üstündeki.
    const isCardLine = (line) => /\d{1,2}[./]\d{1,2}[./]\d{4}|hipodrom/i.test(line) && !/[\t|]/.test(line);
    const context = new Set();
    for (let index = 0; index < all[0].start; index += 1) if (isCardLine(lines[index])) context.add(index);
    for (let index = results[0].start - 1; index >= 0 && index >= results[0].start - 3; index -= 1) {
      if (isCardLine(lines[index])) context.add(index);
      else if (lines[index].trim()) break;
    }
    const picked = [...context].sort((a, b) => a - b).map((index) => lines[index]);
    const resultText = trimBlankLines([...picked, ...results.flatMap((section) => lines.slice(section.start, section.end))].join('\n'));
    return {
      programText: programs.length ? lines.filter((line, index) => !drop.has(index)).join('\n') : '',
      resultText,
      resultRaces: results.length
    };
  }

  // İki dilim aynı koşunun parçası mı, yoksa ikincisi güncel kopya mı? Ortak at yoksa başlık aynı ve at numaraları
  // ayrık olmalıdır (1-5. atlar, sonra 6-10.). Ortak at varsa ya her dilimde ötekinde olmayan en az iki sütun vardır
  // (sağ ve sol yarı) ya da yeni dilimde en az üç at eksiktir; bir iki eksik at koşudan çekilmiş olabilir.
  function isFragment(left, right, shared) {
    if (left.kind !== 'program') return false;
    if (!shared) {
      const bare = /^\d+\s*\.\s*ko[şs]u$/i;
      return left.numbers.length > 0 && right.numbers.length > 0
        && (left.heading === right.heading || bare.test(left.heading) || bare.test(right.heading))
        && !right.numbers.some((number) => left.numbers.includes(number));
    }
    const lacks = (from, other) => from.columns.filter((column) => column && !other.columns.includes(column)).length;
    return (lacks(left, right) >= 2 && lacks(right, left) >= 2) || new Set(left.horses).size - shared >= 3;
  }

  function collapse(text) {
    return normalizeText(text).replace(/\s+/g, ' ').trim();
  }

  // Yeni yapıştırmayı kutudaki metnin ÜSTÜNE ekler. Aynı veri ikinci kez eklenmez; aynı
  // koşunun güncel kopyası (atların en az yarısı ortak) eskisinin yerine geçer.
  // identify(metin) → { date, city }: farklı tarih/hipodrom "başka kart" uyarısı üretir.
  // `fragments`: ayrıştırıcı robot açıksa bir koşunun parçaları (1-5. atlar, sonra 6-10.) kutuda yan yana kalır;
  // birleştirmeyi lib/bulletin-normalizer.js yapar.
  function accumulate(existing, incoming, identify, { fragments = false } = {}) {
    const added = repairSplitWeights(incoming);
    const base = trimBlankLines(normalizeText(existing));
    const next = trimBlankLines(added.text);
    const done = (text, action, extra = {}) => ({ text, action, repaired: added.repaired, updatedRaces: [], conflict: null, ...extra });
    if (!next.trim()) return done(base, 'duplicate');
    if (!base.trim()) return done(next, 'added');
    if (collapse(base).includes(collapse(next))) return done(base, 'duplicate');
    if (collapse(next).includes(collapse(base))) return done(next, 'added');

    const lines = base.split('\n');
    const old = sections(lines).filter((section) => section.kind);
    const fresh = sections(next.split('\n')).filter((section) => section.kind);
    const drop = new Set();
    const updatedRaces = [];
    let conflict = null;
    for (const section of fresh) {
      if (!section.raceNo) continue;
      for (const previous of old) {
        if (previous.raceNo !== section.raceNo || previous.kind !== section.kind) continue;
        const names = new Set(previous.horses);
        const shared = section.horses.filter((name) => names.has(name)).length;
        const smaller = Math.min(names.size, new Set(section.horses).size);
        if (fragments && smaller && (!shared || shared * 2 >= smaller) && isFragment(previous, section, shared)) continue;
        if (smaller && shared * 2 >= smaller) {
          for (let index = previous.start; index < previous.end; index += 1) drop.add(index);
          updatedRaces.push(section.raceNo);
        } else if (smaller) {
          conflict = { reason: 'race', raceNo: section.raceNo };
        }
      }
    }
    // İdman ve karşılaştırma tablolarının içindeki tarihler atın ESKİ koşularıdır; kart kimliği
    // sayılmaz. Kimlik yalnız koşu programı veya sonuç tablosu taşıyan yapıştırmada sorulur.
    if (typeof identify === 'function' && fresh.length && old.length && !updatedRaces.length) {
      const left = identify(base) || {};
      const right = identify(next) || {};
      const differs = (key) => left[key] && right[key] && fold(left[key]) !== fold(right[key]);
      if (differs('date') || differs('city')) conflict = { reason: 'card', previous: left, next: right };
    }
    const kept = trimBlankLines(lines.filter((line, index) => !drop.has(index)).join('\n'));
    return done([kept, next].filter(Boolean).join('\n\n'), updatedRaces.length ? 'updated' : 'added', {
      updatedRaces: [...new Set(updatedRaces)],
      conflict
    });
  }

  return { repairEncoding, markWithdrawn, repairSplitWeights, splitResults, accumulate, headerKind };
});
