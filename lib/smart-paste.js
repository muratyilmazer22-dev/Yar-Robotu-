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
      current = { start, end: lines.length, raceNo, kind: null, horses: [], nameIndex: -1 };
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

  function collapse(text) {
    return normalizeText(text).replace(/\s+/g, ' ').trim();
  }

  // Yeni yapıştırmayı kutudaki metnin ÜSTÜNE ekler. Aynı veri ikinci kez eklenmez; aynı
  // koşunun güncel kopyası (atların en az yarısı ortak) eskisinin yerine geçer.
  // identify(metin) → { date, city }: farklı tarih/hipodrom "başka kart" uyarısı üretir.
  function accumulate(existing, incoming, identify) {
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

  return { repairSplitWeights, splitResults, accumulate, headerKind };
});
