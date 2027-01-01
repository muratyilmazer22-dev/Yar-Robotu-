// AKILLI AYRIŞTIRICI ROBOT (window.RaceBulletinNormalizer) — çekirdek parser'dan ÖNCE çalışan ön işleme katmanı.
//
// Yapıştırılan metni koşulara, tablolara ve at satırlarına ayırır; her hücreyi değerinin biçimine göre (derece, kilo,
// ganyan, AGF, HP, Son 6 …) sütununa oturtur; parçalı, tekrarlı ve sağ-sol bölünmüş tabloları birleştirir.
//
// • Çekirdeğe dokunmaz: çekirdek bir koşuyu zaten aynı okuyorsa o koşunun metni BAYTI BAYTINA kalır; hiçbir koşu
//   değişmediyse girdinin kendisi döner.
// • Uydurma yok: hangi sütuna ait olduğu kesinleşmeyen değer BOŞ bırakılır ve sayılır. At numarası ve koşu numarası
//   yalnız metindeki kanıttan (idman tablosu, saat, gezinme satırı, komşu numaralar) bulunur, yoksa koşu ayrılır.
// • İdman / karşılaştırma / istatistik tabloları olduğu gibi geçer; yalnız koşu numarası için tanık olarak okunur.
// • Saf modül: DOM, ağ, depolama, saat ve rastgelelik yoktur.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceBulletinNormalizer = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'bulletin-normalizer-1.0.1';
  const INVALID = Infinity;
  // İki yerleşim arasındaki maliyet farkı bundan küçükse değer hiçbirine yazılmaz.
  const CERTAIN_MARGIN = 0.45;
  // Veri sağlığı bekçisinin yarım koşu eşiğiyle aynıdır (lib/data-sanity-bot.js MIN_FIELD_AGF).
  const MIN_FIELD_AGF = 50;
  // Hücresi eksik satırda yan yana duran sayı sütunları birbirinin yerine geçebilir; daha açık fark aranır.
  const CHAIN = new Set(['st', 'hp', 'form', 'kgs', 's20']);
  const SHORT_MARGIN = 0.95;
  const MAX_FIELD = 40;

  const WEB_HEADER = ['N', 'At İsmi', 'Yaş', 'Orijin(Baba - Anne)', 'Sıklet', 'Jokey', 'Sahip', 'Antrenör', 'St', 'HP', 'Son 6 Y.', 'KGS', 's20', 'En İyi D.', 'Gny', 'AGF', 'İdm'];
  const CSV_HEADER = ['At No', 'At İsmi', 'Yaş', 'Orijin(Baba)', 'Orijin(Anne)', 'Kilo', 'Jokey Adı', 'Sahip Adı', 'Antrenör Adı', 'St', 'AGF', 'H', 'Son 6 Yarış', 'KGS'];
  const KNOWN_HEADERS = [WEB_HEADER, WEB_HEADER.filter((label) => label !== 'En İyi D.'), CSV_HEADER, [...CSV_HEADER, 's20', 'EnİyiDerece']];

  // Aynı satır ve hücre bir okumada onlarca kez sorulur; sonuç o okuma boyunca saklanır.
  const FOLDED_LIMIT = 20000;
  const folded = new Map();
  function fold(value) {
    const text = String(value ?? '');
    const known = folded.get(text);
    if (known !== undefined) return known;
    const result = text
      .replace(/[İIı]/g, 'i')
      .toLocaleLowerCase('tr-TR')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (folded.size >= FOLDED_LIMIT) folded.clear();
    folded.set(text, result);
    return result;
  }

  const clean = (value) => String(value ?? '').replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim();

  // ---------------------------------------------------------------- sütun başlıkları
  const LABELS = [
    ['no', /^(n|no|at no|at numarasi|numara|program no|horse no)$/],
    ['name', /^(at ismi|at adi|at|atin adi|atin ismi|horse|horse name)$/],
    ['age', /^(yas|yasi|age)$/],
    ['sire', /^orijin ?\(baba\)$/],
    ['dam', /^orijin ?\(anne\)$/],
    ['origin', /^(orijin|orijini|origin|pedigri)( ?\(baba ?- ?anne\))?$/],
    ['weight', /^(siklet|sikleti|kilo|kg|weight|wt)( ?\(kg\))?$/],
    ['jockey', /^(jokey|jokeyi|jockey)( adi)?$/],
    ['owner', /^(sahip|sahibi|at sahibi|owner)( adi)?$/],
    ['trainer', /^(antrenor|antrenoru|trainer)( adi)?$/],
    ['st', /^(st|start|start no|stall)$/],
    ['hp', /^(hp|h|handikap|handikap puani)$/],
    ['form', /^(son ?6( ?y| yaris| yarisi)?|form)$/],
    ['kgs', /^kgs$/],
    ['s20', /^s ?20$/],
    ['best', /^(en ?iyi ?d|en ?iyi ?derece|en iyi derecesi)$/],
    ['odds', /^(gny|ganyan|odds)$/],
    ['agf', /^agf$/],
    ['idm', /^(idm|idman|galop)$/]
  ];
  const VALUE_TYPES = new Set(['st', 'hp', 'form', 'kgs', 's20', 'best', 'odds', 'agf']);
  const TEXT_TYPES = new Set(['name', 'origin', 'sire', 'dam', 'jockey', 'owner', 'trainer']);

  function labelType(cell) {
    const text = fold(cell).replace(/[.#°º:*"]/g, '').replace(/\s+/g, ' ').trim();
    if (!text) return null;
    const hit = LABELS.find(([, pattern]) => pattern.test(text));
    return hit ? hit[0] : null;
  }

  function delimiterOf(line) {
    const [mark, count] = ['\t', '|', ';'].map((item) => [item, line.split(item).length - 1])
      .reduce((best, entry) => (entry[1] > best[1] ? entry : best));
    return count ? mark : '';
  }

  // Markdown/PSQL tablosu: "| 1 | AT |" satırının başındaki ve sonundaki çizgi hücre değildir.
  function hardCells(line, mark) {
    const body = mark === '|' ? line.replace(/^\s*\|/, '').replace(/\|\s*$/, '') : line;
    return body.split(mark);
  }

  function commaCells(line) {
    const cells = [];
    let value = '';
    let quoted = false;
    for (const char of line) {
      if (char === '"') { quoted = !quoted; value += '"'; } else if (char === ',' && !quoted) { cells.push(value); value = ''; } else value += char;
    }
    cells.push(value);
    return cells;
  }

  // "N At İsmi Yaş Orijin(Baba - Anne) … AGF İdm": Word/PDF kopyasında sekmesi kaybolmuş başlık.
  const SPACED_LABEL = /^(at ismi|at adi|at no|orijin ?\(baba ?- ?anne\)|orijin ?\(baba\)|orijin ?\(anne\)|orijin|yas|siklet|kilo|jokey adi|jokey|sahip adi|sahip|antrenor adi|antrenor|son 6 y\.?|son 6 yaris|son 6|en iyi d\.?|kgs|s20|gny|ganyan|agf|idm|idman|hp|st|no|n|h)(?=\s|$)/;
  function spacedHeader(line) {
    let rest = fold(line);
    const labels = [];
    while (rest) {
      const match = rest.match(SPACED_LABEL);
      if (!match) return null;
      labels.push(match[1]);
      rest = rest.slice(match[0].length).trim();
    }
    return labels;
  }

  function headerKind(cells) {
    const texts = cells.map((cell) => fold(cell).replace(/[.:]/g, ''));
    const has = (pattern) => texts.some((text) => pattern.test(text));
    const types = cells.map(labelType);
    const known = new Set(types.filter(Boolean));
    if (known.has('name') || known.has('no')) {
      if (has(/^\d{3,4} ?m$/) || has(/^idman (tarihi|turu|jokeyi|hipodromu)/) || has(/^i tarihi/)) return 'helper';
      if (has(/^tarih/) || has(/kazanc|incilik|uncu|kosu sayisi/)) return 'helper';
      if (known.has('name') && has(/^(derece|derecesi|fark|s|sira|sira no|sonuc)$/)) return 'result';
    }
    if (has(/^tarih/) && has(/hipodrom|sehir|pist|mesafe/)) return 'helper';
    if (known.has('name') && known.size >= 4) return 'program';
    if ((known.has('name') || known.has('no')) && known.size >= 3 && [...known].some((type) => VALUE_TYPES.has(type) || type === 'weight')) return 'program';
    // Sağ yarı: at adı ve numarası kopyalanmamış değer sütunları.
    if ([...known].filter((type) => VALUE_TYPES.has(type)).length >= 3 && types.filter(Boolean).length === cells.filter((cell) => clean(cell)).length) return 'program';
    return null;
  }

  // Satırdaki tablo başlığı; satır sonunda kırılmış ("Son 6⏎Y.") ve alt alta dizilmiş başlık da okunur.
  function headerAt(lines, index) {
    const line = lines[index];
    if (!line.trim()) return null;
    const mark = delimiterOf(line);
    if (mark) {
      let cells = hardCells(line, mark);
      while (cells.length > 1 && !clean(cells[cells.length - 1])) cells.pop();
      if (cells.filter((cell) => labelType(cell)).length < 2) return null;
      let end = index;
      for (let next = index + 1; next < lines.length && next <= index + 6; next += 1) {
        if (!lines[next].trim()) continue;
        const more = hardCells(lines[next], delimiterOf(lines[next]) || mark);
        while (more.length > 1 && !clean(more[more.length - 1])) more.pop();
        const joined = `${clean(cells[cells.length - 1])} ${clean(more[0])}`;
        const glue = !labelType(more[0]) && labelType(joined);
        if (!more.every((cell, order) => labelType(cell) || (order === 0 && glue))) break;
        // Tek başına "GANYAN" bahis menüsüdür, başlığın devamı değildir.
        if (cells.length + more.length > 20 || (more.length === 1 && !glue && headerKind(cells) === 'program' && cells.length >= 14)) break;
        cells = glue ? [...cells.slice(0, -1), joined, ...more.slice(1)] : [...cells, ...more];
        end = next;
      }
      const kind = headerKind(cells);
      return kind ? { kind, end, mark, spaced: false, labels: cells.map(clean), types: cells.map(labelType) } : null;
    }
    const comma = line.includes(',') ? commaCells(line).map((cell) => cell.replace(/"/g, '')) : [];
    if (comma.length >= 5 && comma.filter((cell) => labelType(cell)).length >= 4) {
      const kind = headerKind(comma);
      return kind ? { kind, end: index, mark: ',', spaced: false, labels: comma.map(clean), types: comma.map(labelType) } : null;
    }
    const spaced = spacedHeader(line);
    if (spaced && spaced.length >= 5) {
      const types = spaced.map(labelType);
      // Az etiketli düz metin tablosunu çekirdek kendisi okur; burada yalnız değer sütunu taşıyan başlık ele alınır.
      if (types.includes('name') && types.filter((type) => VALUE_TYPES.has(type)).length >= 3) {
        return { kind: 'program', end: index, mark: '', spaced: true, labels: types.map((type) => labelFor(type)), types };
      }
      return null;
    }
    // Her hücresi ayrı satırda: N / At İsmi / Yaş / …
    if (!labelType(line)) return null;
    const stacked = [];
    let end = index;
    for (let next = index; next < lines.length && next < index + 60; next += 1) {
      const text = clean(lines[next]);
      if (!text) continue;
      const type = labelType(text);
      if (!type || stacked.some((entry) => entry.type === type)) break;
      stacked.push({ type, text });
      end = next;
    }
    if (stacked.length < 6 || !stacked.some((entry) => entry.type === 'name') || headerKind(stacked.map((entry) => entry.text)) !== 'program') return null;
    return { kind: 'program', end, mark: '', spaced: false, stacked: true, labels: stacked.map((entry) => entry.text), types: stacked.map((entry) => entry.type) };
  }

  function labelFor(type) {
    return WEB_HEADER[WEB_HEADER.findIndex((label) => labelType(label) === type)]
      || { sire: 'Orijin(Baba)', dam: 'Orijin(Anne)' }[type] || type;
  }

  // ---------------------------------------------------------------- hücre tipleri
  const AGE = /^-?\d{1,2}\s*y(\s+[a-zçğıöşü]{1,2}){0,3}$/i;
  const TIME = /^\d{1,2}[.:,]\d{2}[.:,]\d{2}$/;
  const DASH = /^[-–—.]+$/;
  const DOTTED = /^[\p{L}&]{1,6}\.\s?[\p{L}]/u;
  const PERCENT = /^(?:(?:%\s*\d{1,3}(?:[.,]\d+)?|\d{1,3}(?:[.,]\d+)?\s*%)\s*(?:\(\s*\d{1,2}\s*\))?\s*)+$/;
  const letters = (value) => (value.match(/\p{L}/gu) || []).length;

  // Tablonun sağlam satırlarında o sütunda görülen yazım biçimleri: "9.99" → "9.9", "%12(3)" → "%9(9)".
  const shapeOf = (value) => value.replace(/\d+/g, '9').replace(/\p{L}+/gu, 'A');
  const SHAPED = new Set(['weight', 'st', 'hp', 'form', 'kgs', 's20', 'best', 'odds', 'agf', 'idm']);

  function profileOf(values, types) {
    if (values.length < 3) return null;
    const profile = {};
    types.forEach((type, index) => {
      if (!SHAPED.has(type)) return;
      const filled = values.map((row) => row[index]).filter(Boolean);
      profile[type] = { fill: filled.length / values.length, shapes: new Set(filled.map(shapeOf)) };
    });
    return profile;
  }

  function fit(type, value, style = {}) {
    const cost = typeFit(type, value, style);
    const seen = value && style.profile?.[type];
    if (!seen || cost === INVALID) return cost;
    if (!seen.shapes.size) return cost + 0.4;
    return seen.shapes.has(shapeOf(value)) ? Math.min(cost, 0.1) : cost + (seen.shapes.size <= 2 ? 0.5 : 0.2);
  }

  // Değerin sütuna uyma maliyeti: 0 tam uyar, Infinity bu sütunda olamaz.
  function typeFit(type, value, style = {}) {
    if (!value) return type === 'name' ? 4 : type === 'no' ? 2 : 0;
    const number = /^\d{1,4}$/.test(value) ? Number(value) : null;
    switch (type) {
      case 'no': return /^\d{1,2}[.)]?$/.test(value) && parseInt(value, 10) >= 1 && parseInt(value, 10) <= MAX_FIELD ? 0 : INVALID;
      case 'age': return AGE.test(value) ? 0 : number !== null && number >= 2 && number <= 20 ? 0.4 : INVALID;
      case 'weight': {
        if (DASH.test(value)) return 0.4;
        const match = value.match(/^(\d{1,3}(?:[.,]\d+)?)(?:\s*\+\s*\d{1,2}(?:[.,]\d+)?)?(?:\s*kg)?$/i);
        if (!match) return INVALID;
        const kilos = Number(match[1].replace(',', '.'));
        return kilos >= 45 && kilos <= 75 ? 0 : kilos === 0 || (kilos >= 20 && kilos <= 90) ? 0.8 : INVALID;
      }
      case 'st': return DASH.test(value) ? 0.4 : /^\d{1,2}(\s*-?\s*DS)?$/i.test(value) ? (parseInt(value, 10) >= 1 && parseInt(value, 10) <= 24 ? 0 : 0.3) : INVALID;
      case 'hp': return DASH.test(value) ? 0.4 : number === null || value.length > 3 || number > 150 || /^0\d/.test(value) ? INVALID : number >= 10 || number === 0 ? 0 : 0.5;
      case 'form':
        if (/[^\dA-ZÇŞĞİÖÜ-]/i.test(value) || value.length > 14) return INVALID;
        return /^[\dA-ZÇŞĞİÖÜ-]+$/i.test(value) && /\d/.test(value) ? (value.length >= 3 ? 0 : 0.3) : letters(value) <= 2 ? 0.6 : 2;
      case 'kgs': return DASH.test(value) ? 0.4 : number === null || /^0\d/.test(value) ? INVALID : number <= 500 ? 0 : 0.3;
      case 's20': return DASH.test(value) ? 0.4 : number === null || value.length > 2 || number > 60 ? INVALID : number <= 30 ? 0 : 0.3;
      case 'best': return DASH.test(value) ? 0.4 : TIME.test(value) ? 0 : /^\d{1,2}[.:]\d{1,2}$/.test(value) ? 1.5 : INVALID;
      case 'odds': return DASH.test(value) ? 0 : /^\d{1,4}[.,]\d{1,2}$/.test(value) ? 0 : number !== null ? 0.7 : INVALID;
      case 'agf': return DASH.test(value) ? 0 : PERCENT.test(value) ? 0 : /^\d{1,3}([.,]\d+)?$/.test(value) ? 1 : INVALID;
      case 'idm': return /%/.test(value) || number !== null ? INVALID : TIME.test(value) || /^\d{1,2}[.:]\d{1,2}$/.test(value) ? 0 : 0.8;
      default: break;
    }
    if (!TEXT_TYPES.has(type)) return 0.3;
    if (/%/.test(value) || AGE.test(value) || TIME.test(value) || /\d{1,2}y\s+[a-zçğıöşü]\s+[a-zçğıöşü](?![a-zçğıöşü])/.test(value)) return INVALID;
    if (type === 'name') {
      if (letters(value) < 2) return INVALID;
      return (DOTTED.test(value) && style.dotted ? 0.4 : 0) + (/^\d/.test(value) ? 0.4 : 0) + (/\s\/\s/.test(value) ? 0.6 : 0);
    }
    if (type === 'origin') return letters(value) < 2 ? INVALID : (/[-–/(]/.test(value) ? 0 : 0.6) + (/\s\d{2}/.test(value) ? 3 : /\d/.test(value) ? 1.5 : 0);
    if (!letters(value) && !DASH.test(value) && !/^[\d.,]+$/.test(value)) return INVALID;
    if (/^\d+([.,]\d+)?$/.test(value)) return type === 'owner' && value.length >= 3 ? 1.2 : INVALID;
    if (type === 'sire' || type === 'dam') return /\d/.test(value) ? 0.4 : 0;
    const words = value.split(' ').length;
    const dotted = DOTTED.test(value);
    const digits = /\d/.test(value) ? 1 : 0;
    // "BABA- ANNE / DEDE" kişi adı değildir.
    const pedigree = /\s\/\s/.test(value) || /\p{L}{3}- \p{L}/u.test(value) ? 1.5 : 0;
    if (type === 'owner') return digits + pedigree + (style.dotted && dotted ? 0.6 : 0) + (/^AP(\s|$)/.test(value) ? 1 : 0);
    const people = digits + pedigree + (style.dotted && !dotted && !/^\.?$/.test(value) ? 0.6 : 0);
    // "F.S.M.SANSAR R.İLAYDA": iki kısaltmalı ad tek kişi değildir.
    const pair = style.dotted && !/\//.test(value) && value.split(' ').filter((word) => DOTTED.test(word)).length > 1 ? 1.5
      : style.dotted && /^\S*\p{L}\.\p{L}{2,} (?!AP$)/u.test(value) ? 0.6 : 0;
    if (type === 'jockey') return people + pair + (style.dotted ? Math.min(1, Math.max(0, words - 3) * 0.4) : 0) + (/^AP$/.test(value) ? 1 : 0);
    return people + pair + (style.dotted ? Math.max(0, words - 2) * 0.4 : 0);
  }

  // Aynı değerin çekirdeğin beklediği yazımı. Yeni bilgi eklenmez; "-" boş hücredir.
  function tidy(type, value) {
    if (!value) return '';
    if (['weight', 'st', 'hp', 'kgs', 's20', 'best', 'agf'].includes(type) && DASH.test(value)) return '';
    if (type === 'weight') return value.replace(/\s*kg$/i, '');
    if (type === 'best') return value.replace(/,/g, '.');
    if (type === 'agf') return value.replace(/(\d{1,3}(?:[.,]\d+)?)\s*%/g, (match, digits, offset, all) => (all[offset - 1] === '%' ? match : `%${digits}`));
    if (type === 'no') return value.replace(/[.)]$/, '');
    return value;
  }

  // ---------------------------------------------------------------- sütun hizalama
  const MAX_SPAN = { no: 1, age: 4, weight: 4, st: 3, hp: 1, form: 1, kgs: 1, s20: 1, best: 1, odds: 2, agf: 6, idm: 2, name: 11, origin: 18, sire: 8, dam: 12, jockey: 8, owner: 11, trainer: 8 };
  // Ayırıcı sınırında: [ayırma maliyeti, birleştirme maliyeti, birleştirme işareti]
  const GAPS = {
    sep: [0, 3, ' '],
    comma: [0, 0.35, ','],
    nl: [0.1, 0.1, ' '],
    wide: [0.05, 0.4, ' '],
    space: [1, 0, ' '],
    loose: [0.1, 0, ' ']
  };

  function insertCost(type, fill) {
    if (type === 'name') return 5;
    if (type === 'no') return 2;
    const base = type === 'idm' || type === 'best' || type === null ? 0.6 : 1;
    if (!fill) return base;
    return 0.6 + 0.6 * (fill[type] ?? 0.5);
  }

  // Sırayı bozmadan sözcükleri sütunlara dağıtan en ucuz yerleşim. Her sütun için en iyi yerleşimle, o sütuna başka
  // değer koyan en iyi yerleşim arasındaki fark da döner: fark küçükse değer kesin değildir.
  function align(tokens, types, { style, fill } = {}) {
    const rows = tokens.length;
    const columns = types.length;
    const steps = [];
    const cache = new Map();
    const fitOf = (type, value) => {
      const key = `${type}|${value}`;
      if (!cache.has(key)) cache.set(key, fit(type, value, style));
      return cache.get(key);
    };
    // Hiçbir sütuna benzemeyen hücre ("???", bozuk oran) komşusuna yapıştırılmaz; yeri boş kalır.
    const unreadable = tokens.map((token) => Boolean(token.text) && !DASH.test(token.text) && types.every((type) => !type || fitOf(type, token.text) >= 1));
    const table = () => Array.from({ length: rows + 1 }, () => new Float64Array(columns + 1).fill(INVALID));
    const forward = table();
    const back = table();
    forward[0][0] = 0;
    for (let at = 0; at <= rows; at += 1) {
      for (let column = 0; column <= columns; column += 1) {
        const push = (toRow, toColumn, cost, value) => {
          if (cost === INVALID) return;
          steps.push({ at, column, toRow, toColumn, cost, value });
          const total = forward[at][column] + cost;
          if (total < forward[toRow][toColumn]) forward[toRow][toColumn] = total;
        };
        if (forward[at][column] === INVALID) continue;
        if (column < columns) push(at, column + 1, at === rows ? (types[column] === 'name' || types[column] === 'no' ? insertCost(types[column]) : 0.02) : insertCost(types[column], fill), '');
        if (at < rows && !tokens[at].text) push(at + 1, column, column === columns ? 0.02 : 1, null);
        if (at < rows && column === columns && tokens[at].text && /^(detay|video|idman|galop)$/.test(fold(tokens[at].text))) push(at + 1, column, 0.1, null);
        if (at < rows && tokens[at].text) {
          const skip = unreadable[at] ? 2.4 : 4.5;
          push(at + 1, column, skip + 0.4, null);
          if (column < columns && types[column] !== 'name' && types[column] !== 'no') push(at + 1, column + 1, skip, '');
        }
        if (column === columns || at === rows) continue;
        const type = types[column];
        const open = at === 0 ? 0 : GAPS[tokens[at].gap][0];
        let cost = open;
        let value = '';
        const limit = Math.min(rows, at + (MAX_SPAN[type] || 6));
        for (let last = at; last < limit; last += 1) {
          if (last > at) {
            const [, join, glue] = GAPS[tokens[last].gap];
            if (tokens[last].gap === 'sep' && (!tokens[last].text || !value)) break;
            cost += join;
            value = value && tokens[last].text ? value + glue + tokens[last].text : value || tokens[last].text;
          } else value = tokens[at].text;
          push(last + 1, column + 1, cost + fitOf(type, value), value);
        }
      }
    }
    const best = forward[rows][columns];
    if (best === INVALID) return null;
    back[rows][columns] = 0;
    for (let index = steps.length - 1; index >= 0; index -= 1) {
      const step = steps[index];
      const total = step.cost + back[step.toRow][step.toColumn];
      if (total < back[step.at][step.column]) back[step.at][step.column] = total;
    }
    const options = types.map(() => new Map());
    for (const step of steps) {
      if (step.value === null || step.toColumn === step.column) continue;
      const total = forward[step.at][step.column] + step.cost + back[step.toRow][step.toColumn];
      const known = options[step.column].get(step.value);
      if (known === undefined || total < known) options[step.column].set(step.value, total);
    }
    const values = [];
    const margins = [];
    for (const map of options) {
      const ranked = [...map].sort((left, right) => left[1] - right[1]);
      values.push(ranked[0][0]);
      margins.push(ranked.length > 1 ? ranked[1][1] - ranked[0][1] : INVALID);
    }
    return { cost: best, values, margins };
  }

  // ---------------------------------------------------------------- satırlar
  function lineTokens(line, table) {
    const text = line.replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, '');
    let cells;
    let gap = 'sep';
    if (table.mark === ',' && !/[\t|;]/.test(text)) {
      cells = commaCells(text).map((cell) => cell.replace(/"/g, ''));
      gap = 'comma';
    } else {
      const mark = delimiterOf(text);
      if (mark) cells = hardCells(text, mark).map((cell) => cell.replace(/^\s*"|"\s*$/g, ''));
      else {
        // "4y a  a" ve "%29.4(1)  %24.94(2)" kaynağın kendi çift boşluğudur; hücre sınırı değildir.
        const joined = text.trim().replace(/(\d{1,2}y) +(\p{L}) +(\p{L})(?!\p{L})/gu, '$1 $2 $3').replace(/(%[\d.,]+\(\d+\)) +(?=%)/g, '$1 ');
        cells = joined.split(/\t| {2,}/);
        gap = 'wide';
      }
    }
    return cells.map((cell, index) => ({ text: clean(cell), gap: index ? gap : 'start' }));
  }

  // Hücreleri sözcüklere ayırır; hücre içindeki boşluk "space" sınırıdır.
  function wordTokens(cells, spaced) {
    return cells.flatMap((cell) => {
      const words = cell.text.split(' ');
      return words.map((word, index) => ({ text: word, gap: index ? (spaced ? 'loose' : 'space') : cell.gap }));
    });
  }

  const SCRATCH = '(?:[(\\[]?\\s*(?:ko[şs]maz|scratched)\\s*[)\\]]?\\s*[-–:]?\\s*)?';
  const ROW_START = new RegExp(`^[\\s|"]*${SCRATCH}(\\d{1,2})\\s*[.)]?"?(?:\\s*[\\t|;,]\\s*|\\s+)"?(?=[^\\t|;,]*\\p{L}{2})(?!DS(?![\\p{L}])|\\d{1,2}y\\s)([^\\t|;]*)`, 'iu');
  const LOWER = /[a-zçğıöşü]/g;
  const MENU = /^(\d{1,2}\. ?)?(ganyan|ikili|sirali ikili|plase|plase ikili|cifte|uclu( bahis)?|dortlu( bahis)?|besli( bahis)?|tabela( bahis)?( sirasiz)?|sabit (ganyan|ikili|sirali ikili|ilk \d|kim gecer).*|.*kosudan baslar.*|\d{1,2} ?['’`´]? ?l[iu] (ganyan|plase|bahis).*)$/;
  const LINK = /^(kosu bilgisi|(detayli )?(at|jokey|sahip|antrenor) karsilastirma|idman bilgileri|formalari goster|gunluk yaris programi|son \d+ yaris|detay|video|paylas|yazdir|reklam|canli izle|tahminler)$/;
  const LIVE_BUTTON = /^canli (izle|yayin|yayini izle|bahis|skor|skorlar|sonuclar|destek)$/;
  const PRIZE = /^(ikramiye|yetistirici primi|at sahibi primi)|^\d\.\)\s*[\d.]+/;
  const CHROME = /^(ana sayfa|kurumsal|sosyal medya|gazi \| tjk)/;

  const rowNumber = (line) => { const number = Number((line.match(ROW_START) || [])[1]); return number >= 1 && number <= MAX_FIELD ? number : 0; };
  // Koşunun bittiğini ya da koşulduğunu söyleyen satır atılmaz; bitmiş koşuya kupon üretilmesini o satır engeller.
  const STATUS = /\b(sonuclandi|kosuldu|tamamlandi|bitti|devam ediyor|devam eden|kosuyor|resmi sonuc)\b/;
  const isStatus = (line) => !/\t/.test(line) && line.trim().length <= 80 && STATUS.test(fold(line));
  const isMenu = (line) => !/[\t]/.test(line) && MENU.test(fold(line).replace(/;.*/, ''));
  const isEkuri = (line) => /\bek[üu]ri/i.test(line) && (line.match(/\(\d{1,2}\)/g) || []).length >= 2;
  const isBetRow = (line) => new Set(fold(line).match(/\b(?:ganyan|bahis|cifte|plase|ikili|uclu)\b/g) || []).size >= 2;

  // Küçük harfli cümle, menü ya da bağlantı yazısı at satırının parçası olamaz.
  function isJunk(line) {
    const text = clean(line.replace(/[\t|;]/g, ' '));
    if (!text) return true;
    if (/^[-\s:|=]+$/.test(line)) return true;
    if (LINK.test(fold(text)) || CHROME.test(fold(line)) || PRIZE.test(fold(text)) || isMenu(line) || isEkuri(line) || isBetRow(line)) return true;
    const body = text.replace(/\((?:ko[şs]maz|sat[ıi]l[ıi]k)\)/gi, '').replace(/\b\d{1,2}y(\s+[a-zçğıöşü]{1,2}){0,3}(?=\s|$)/g, '').replace(/(?<=\s)[a-z](?=\s|$)/g, '');
    const total = letters(body);
    return total >= 3 && (body.match(LOWER) || []).length / total >= 0.4;
  }

  const looksAge = (cell) => AGE.test(cell.text);
  const looksName = (cell) => letters(cell.text) >= 2 && !AGE.test(cell.text) && !/%/.test(cell.text) && !labelType(cell.text);

  // Aynı satıra yapışmış iki at: numara, ad, yaş üçlüsü satırın ortasında yeniden başlar.
  function splitGluedRows(cells) {
    const parts = [];
    let start = 0;
    for (let index = start + 3; index < cells.length - 2; index += 1) {
      if (/^\d{1,2}$/.test(cells[index].text) && looksName(cells[index + 1]) && looksAge(cells[index + 2])
        && Number(cells[index].text) === Number(cells[start].text) + 1) {
        parts.push(cells.slice(start, index));
        start = index;
      }
    }
    parts.push(cells.slice(start).map((cell, index) => (index ? cell : { ...cell, gap: 'start' })));
    return parts;
  }

  function startsRow(lines, index, table) {
    const line = lines[index];
    const { types } = table;
    if (isBetRow(line)) return false;
    const cells = lineTokens(line, table);
    const filled = cells.filter((cell) => cell.text);
    if (!filled.length) return false;
    if (!types.includes('name')) {
      if (types.includes('no')) return /^\d{1,2}$/.test(filled[0].text) && cells.length > 1 && filled.length >= 2;
      return cells.length >= types.length - 2 && filled.length >= 2;
    }
    if (types.includes('no')) {
      if (rowNumber(line)) return !isJunk(line) || filled.slice(1, 5).some(looksAge);
      // Numara kendi satırında: sonraki dolu satırlar ad ve yaştır.
      if (filled.length === 1 && /^\d{1,2}[.)]?$/.test(filled[0].text)) {
        const next = [];
        for (let step = index + 1; step < lines.length && next.length < 2; step += 1) if (lines[step].trim()) next.push(lineTokens(lines[step], table).filter((cell) => cell.text));
        const ahead = next.flat();
        return ahead.length >= 2 && looksName(ahead[0]) && (looksAge(ahead[1]) || !types.includes('age'));
      }
    }
    // Numarası kaybolmuş satır: ad, hemen ardından yaş.
    return types.includes('age') && filled.length >= 3 && looksName(filled[0]) && looksAge(filled[1]);
  }

  function complete(row, table) {
    if (table.types.includes('agf') && row.cells.some((cell) => /%/.test(cell.text))) return true;
    return row.cells.length >= table.types.length;
  }

  function collectRows(table) {
    const { body } = table;
    const rows = [];
    let current = null;
    let extra = 0;
    table.rest = [];
    for (let index = 0; index < body.length; index += 1) {
      const line = body[index];
      if (!line.trim()) {
        if (current?.stack) current.stack.push('');
        continue;
      }
      if (startsRow(body, index, table)) {
        const parts = splitGluedRows(lineTokens(line, table));
        for (const cells of parts) rows.push({ cells, lines: [line], breaks: 0, glued: parts.length > 1 });
        current = rows[rows.length - 1];
        current.stack = current.cells.length === 1 ? [current.cells[0].text] : null;
        continue;
      }
      // Çift AGF'li kartta ikinci yüzde bir alt satıra düşer; ilk yüzdenin hücresine aittir.
      const second = current && PERCENT.test(clean(line.replace(/[\t|;]/g, ' '))) ? current.cells.map((cell) => /%/.test(cell.text)).lastIndexOf(true) : -1;
      if (second >= 0) {
        if (current.stack) current.stack[current.stack.length - 1] += ` ${clean(line)}`;
        current.cells[second] = { ...current.cells[second], text: `${current.cells[second].text} ${clean(line.replace(/[\t|;]/g, ' '))}` };
        if (second === current.cells.length - 1) current.cells.push(...lineTokens(line, table).filter((cell, order) => order > 0));
        current.lines.push(line);
        continue;
      }
      if (current && !isJunk(line) && !isStatus(line) && !complete(current, table)) {
        const more = lineTokens(line, table);
        if (current.stack && more.length === 1) current.stack.push(more[0].text);
        else current.stack = null;
        current.cells = [...current.cells, { ...more[0], gap: 'nl' }, ...more.slice(1)];
        current.breaks += 1;
        continue;
      }
      if (isEkuri(line) || isMenu(line) || isBetRow(line) || isStatus(line)) table.rest.push(line);
      else if (!PRIZE.test(fold(line))) extra += 1;
    }
    table.junk = extra;
    return rows;
  }

  // Satır sonlarının hangisi sütun sınırı, hangisi hücre içi boşluk: başlıkla sayısı ve tipi tutan tek çözüm aranır.
  function placeBreaks(cells, table, style) {
    const breaks = cells.map((cell, index) => (cell.gap === 'nl' ? index : -1)).filter((index) => index >= 0);
    if (cells.some((cell) => cell.gap === 'comma' || cell.gap === 'wide') || breaks.length > 6) return null;
    const { types } = table;
    let best = null;
    let tie = false;
    for (let mask = 0; mask < 2 ** breaks.length; mask += 1) {
      const values = [];
      let inner = 0;
      cells.forEach((cell, index) => {
        const order = breaks.indexOf(index);
        if (order >= 0 && (mask >> order) & 1) {
          const last = values.length - 1;
          if (values[last] && cell.text && types[last] !== 'agf') inner += 1;
          values[last] = [values[last], cell.text].filter(Boolean).join(' ');
        } else values.push(cell.text);
      });
      while (values.length > types.length && !values[values.length - 1]) values.pop();
      if (values.length > types.length) continue;
      while (values.length < types.length) values.push('');
      const cost = values.reduce((sum, value, index) => sum + fit(types[index], value, style), 0);
      if (cost === INVALID) continue;
      if (best && Math.abs(cost - best.cost) < CERTAIN_MARGIN && values.join('\t') !== best.values.join('\t')) tie = true;
      if (!best || cost < best.cost - 1e-9) {
        if (best && best.cost - cost >= CERTAIN_MARGIN) tie = false;
        best = { cost, values, inner, joined: mask > 0 };
      }
    }
    return best && !tie && best.cost < (breaks.length ? 1.5 : 2.5) ? best : null;
  }

  // Alt alta kopyada her satır bir hücredir ve boş satır boş hücredir; sayı ve tipler başlığı tutuyorsa sıra kesindir.
  function placeStack(stack, table, style) {
    if (!stack || stack.length < 6) return null;
    const values = [...stack];
    while (values.length > table.types.length && !values[values.length - 1]) values.pop();
    if (values.length > table.types.length || values.length < table.types.length - 1) return null;
    while (values.length < table.types.length) values.push('');
    const cost = values.reduce((sum, value, index) => sum + fit(table.types[index], value, style), 0);
    return cost < 1.5 ? { cost, values, inner: 0 } : null;
  }

  function styleOf(rows) {
    const dotted = rows.filter((row) => row.cells.filter((cell) => /(?:^|\s)\p{Lu}[\p{L}&]{0,5}\.\s?\p{Lu}/u.test(cell.text)).length > 0).length;
    return { dotted: rows.length > 0 && dotted / rows.length >= 0.6 };
  }

  function resolveRows(table, known = new Set()) {
    const rows = collectRows(table);
    const { types } = table;
    const style = styleOf(rows);
    // Hücre sayısı tablonun geneliyle aynı olan satır başlığa göre okunur; eksik hücreli satır tiplerine göre oturtulur.
    const counts = rows.map((row) => row.cells.length);
    const usual = [...counts].sort((left, right) => counts.filter((count) => count === right).length - counts.filter((count) => count === left).length || right - left)[0];
    const natural = (row) => {
      if (row.breaks || row.glued) return false;
      const filled = row.cells.map((cell) => Boolean(cell.text)).lastIndexOf(true) + 1;
      return filled <= types.length && (row.cells.length === usual || row.cells.length === types.length) && row.cells.every((cell) => cell.gap === 'sep' || cell.gap === 'start');
    };
    for (const row of rows) {
      row.natural = natural(row);
      const short = !row.breaks && row.cells.length < types.length && row.cells.length !== usual;
      row.short = short;
      const placed = short ? null : placeStack(row.stack, table, style) || placeBreaks(row.cells, table, style);
      // Web kopyasında En İyi D. ile Gny arasındaki sekme satır sonudur; çekirdek bu kırılmayı kendisi okur.
      const broken = row.cells.map((cell, index) => (cell.gap === 'nl' ? types[index] : '')).filter(Boolean);
      row.direct = Boolean(placed) && !placed.joined && !row.glued && !row.stack && row.cells.length === usual && broken.length === 1 && broken[0] === 'odds' && types.includes('best');
      if (placed) Object.assign(row, { values: placed.values, blank: [], fix: placed.inner || row.glued ? 'shift' : row.breaks ? 'wrap' : '' });
    }
    const sound = rows.filter((row) => row.values);
    style.profile = profileOf(sound.map((row) => row.values), types);
    const fill = sound.length >= 3
      ? Object.fromEntries(types.map((type, index) => [type, sound.filter((row) => row.values[index]).length / sound.length]))
      : null;
    for (const row of rows) {
      if (row.values) continue;
      const tokens = wordTokens(row.cells, table.spaced || row.cells.some((cell) => cell.gap === 'wide'));
      const placed = align(tokens, types, { style, fill });
      if (!placed) { row.failed = true; continue; }
      row.fix = 'shift';
      row.blank = [];
      row.values = placed.values.map((value, index) => {
        const needed = row.short && CHAIN.has(types[index]) ? SHORT_MARGIN : CERTAIN_MARGIN;
        if (placed.margins[index] >= needed || (!value && placed.margins[index] === INVALID)) return value;
        row.blank.push(types[index]);
        return '';
      });
      // Jokey, sahip ve antrenör aynı biçimdedir: üçünden biri eksikse hangisinin eksik olduğu bilinemez.
      const people = ['jockey', 'owner', 'trainer'].map((type) => types.indexOf(type)).filter((index) => index >= 0);
      // Tek hücreden iki kişi çıktıysa ("İ.EROL KURAL") sınır ancak jokey ya da antrenör kartta başka yerde de geçiyorsa bilinir.
      if (row.cells.length * 2 > types.length) {
        for (const [first, second, sure] of [['jockey', 'owner', 'jockey'], ['owner', 'trainer', 'trainer']]) {
          const [before, after] = [types.indexOf(first), types.indexOf(second)];
          const joined = `${row.values[before] || ''} ${row.values[after] || ''}`;
          if (before < 0 || after < 0 || !row.values[before] || !row.values[after] || !row.cells.some((cell) => cell.text.includes(joined))) continue;
          const person = row.values[types.indexOf(sure)];
          if (known.has(fold(person)) || (sure === 'jockey' && / AP$/.test(person))) continue;
          row.blank.push(first, second);
          row.values[before] = '';
          row.values[after] = '';
        }
      }
      if (people.some((index) => !row.values[index]) && people.some((index) => row.values[index]) && people.every((index) => !fill || fill[types[index]] >= 0.8)) {
        for (const index of people) if (row.values[index]) { row.blank.push(types[index]); row.values[index] = ''; }
      }
    }
    for (const row of rows) {
      const cell = (type) => (row.values && types.includes(type) ? row.values[types.indexOf(type)] : '');
      // "(Koşmaz) 1": işaret numara hücresinde basılmış olabilir.
      row.number = /^\d{1,2}[.)]?$/.test(cell('no')) ? parseInt(cell('no'), 10) : null;
      row.name = cell('name');
      if (row.values && ((types.includes('no') && row.blank.includes('no')) || (types.includes('name') && !row.name))) row.failed = true;
    }
    return rows;
  }

  // ---------------------------------------------------------------- metnin bölümleri
  const NAV = /(\d{1,2})\s*\.\s*ko[sş]u\s*(\d{1,2}[.:]\d{2})?/gi;
  const TIME_OF = /^\s*:?\s*((?:[01]?\d|2[0-3])[.:][0-5]\d)(?!\d)/;
  const RACE_TEXT = /\d{3,4}\s*m?\s*(kum|çim|cim|sentetik|tapeta)|yaşl[ıi]|yukar[ıi]|handikap|maiden|şartl[ıi]|kv-|satış|grup|\bg ?\d\b/i;

  function headingOf(line, strictOnly) {
    const text = line.replace(/\u00a0/g, ' ');
    const strict = text.match(/^\s*["*#|]*\s*(\d{1,2})\s*\.\s*(?:ko[sş]u|race)(?![a-zçğıöşü])\s*(.*)$/i);
    const standard = /^\s*\d{1,2}\.\s*(?:ko[sş]u|race)/i.test(text);
    if (strict) return { no: Number(strict[1]), rest: strict[2], standard };
    if (strictOnly || /[\t]/.test(text)) return null;
    const loose = text.match(/^\s*["*#|]*\s*(\d{1,2})\s*(?:[)\-–:]|\.?\s*(?:inci|nci|ıncı|ncı|üncü|uncu|ncü|ncu))?\s*ko[sş]u(?![a-zçğıöşü])\s*[:\-–]?\s*(.*)$/i)
      || text.match(/^\s*["*#|]*\s*ko[sş]u\s*(?:no\.?|numaras[ıi])?\s*[:#\-–]?\s*(\d{1,2})(?![.:]?\d)\s*[:\-–,]?\s*(.*)$/i);
    if (loose && (!loose[2] || TIME_OF.test(loose[2]) || RACE_TEXT.test(loose[2]))) return { no: Number(loose[1]), rest: loose[2], standard: false };
    // Numarası kopyada kalmamış başlık: "Koşu 21.00Maiden/Dişi , 2 Yaşlı İngilizler, … 1500 Sentetik".
    const headless = text.match(/^\s*[.)]?\s*ko[sş]u\s*((?:[01]?\d|2[0-3])[.:][0-5]\d.*)$/i) || text.match(/^\s*((?:[01]?\d|2[0-3])[.:][0-5]\d\s*\D.*)$/);
    if (headless && RACE_TEXT.test(headless[1]) && /\d{3,4}\s*m?\s*(kum|çim|cim|sentetik|tapeta)/i.test(headless[1])) return { no: null, rest: headless[1], standard: false };
    return null;
  }

  const timeOf = (rest) => (String(rest || '').match(TIME_OF) || [])[1]?.replace(':', '.') || '';
  const titleOf = (rest) => fold(String(rest || '').replace(TIME_OF, '')).replace(/[^a-z0-9]+/g, '').slice(0, 60);

  const HELPER_TITLE = /^(detayli at karsilastirma|idman bilgileri|at karsilastirma)$/;
  const HISTORY_CONTEXT = /^\s*[A-Za-zÇĞİÖŞÜçğıöşü. ]{3,30}?\s*[|\t]\s*\d{3,4}\s*m?\s*[|\t]\s*(kum|çim|cim|sentetik|tapeta)/i;

  function preSplit(text) {
    return text.replace(/\r\n?/g, '\n').split('\n').flatMap((line) => {
      // Başlık önceki yazıya yapışmışsa ("Tüm Koşular2. Koşu 14.30Maiden") çekirdek gibi satır başına alınır.
      const hits = [...line.matchAll(/(?<!\d)\d{1,2}\.\s*(?:ko[sş]u|race)(?![a-zçğıöşü])/gi)];
      if (hits.length !== 1 || !line.slice(0, hits[0].index).trim() || !RACE_TEXT.test(line.slice(hits[0].index))) return [line];
      return [line.slice(0, hits[0].index), line.slice(hits[0].index)];
    });
  }

  function headerFollows(lines, from) {
    for (let index = from; index < Math.min(lines.length, from + 12); index += 1) {
      if (headingOf(lines[index])) return false;
      const header = headerAt(lines, index);
      if (header) return header.kind === 'program';
    }
    return false;
  }

  // Araya giren sayfa yazısından sonra aynı tablonun bir sonraki numaralı atı geliyor mu?
  function continues(lines, from, table) {
    const last = table.body.reduce((best, line) => rowNumber(line) || best, 0);
    for (let index = from; index < Math.min(lines.length, from + 6); index += 1) {
      if (!lines[index].trim() || (CHROME.test(fold(lines[index])) || isJunk(lines[index]))) continue;
      return (last ? rowNumber(lines[index]) === last + 1 : rowNumber(lines[index]) > 0) && startsRow(lines, index, table) && Boolean(delimiterOf(lines[index]));
    }
    return false;
  }

  function segment(lines) {
    const blocks = [];
    const outside = [];
    const helpers = [];
    const schedule = new Map();
    let block = null;
    let region = 'outside';
    let helper = null;
    const open = (heading, line) => {
      block = { no: heading?.no ?? null, heading, line, order: blocks.length, pre: [], tables: [], other: [], helperOnly: false };
      blocks.push(block);
      region = 'pre';
    };
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const races = [...line.matchAll(NAV)];
      if (races.length > 1) {
        for (const match of races) if (match[2]) schedule.set(match[2].replace(':', '.'), Number(match[1]));
        block = null;
        region = 'outside';
        outside.push(line);
        continue;
      }
      if (CHROME.test(fold(line))) {
        if (region === 'pre' && headerFollows(lines, index + 1)) continue;
        if (region === 'table' && continues(lines, index + 1, block.tables[block.tables.length - 1])) continue;
        block = null;
        region = 'outside';
        outside.push(line);
        continue;
      }
      const heading = headingOf(line);
      if (heading && (heading.standard || region !== 'helper')) {
        open(heading, line);
        continue;
      }
      const header = headerAt(lines, index);
      if (header) {
        const source = lines.slice(index, header.end + 1);
        if (header.kind === 'program') {
          if (!block) open(null, null);
          block.tables.push({ ...header, source, body: [], order: block.tables.length });
          region = 'table';
        } else if (header.kind === 'helper') {
          // Karşılaştırma tablosunun at adı ve "Adana | 1900 | Kum" satırları başlığın üstündedir.
          const from = region === 'table' ? block.tables[block.tables.length - 1].body : region === 'pre' ? block.pre : region === 'outside' ? outside : null;
          const above = [];
          while (from?.length && above.length < 4) {
            const last = from[from.length - 1];
            if (last.trim() && !HISTORY_CONTEXT.test(last) && !HELPER_TITLE.test(fold(last)) && !(/^[A-ZÇĞİÖŞÜ .'()-]{3,40}$/.test(last.trim()) && !isMenu(last))) break;
            above.unshift(from.pop());
          }
          if (region !== 'helper') { helper = { no: block?.no ?? null, lines: [], names: [] }; helpers.push(helper); }
          helper.lines.push(...above, ...source);
          helper.types = header.types;
          helper.mark = header.mark;
          if (block && !block.tables.length) block.helperOnly = true;
          region = 'helper';
        } else {
          if (!block) open(null, null);
          block.other.push(...source);
          block.result = true;
          region = 'other';
        }
        index = header.end;
        continue;
      }
      if (region === 'helper') {
        helper.lines.push(line);
        const cells = line.split(helper.mark || '\t').map(clean);
        const name = helper.types.indexOf('name');
        const no = helper.types.indexOf('no');
        if (name >= 0 && cells.length >= 3 && letters(cells[name] || '') >= 2) helper.names.push({ number: no >= 0 && /^\d{1,2}$/.test(cells[no]) ? Number(cells[no]) : null, name: cells[name] });
      } else if (region === 'table') block.tables[block.tables.length - 1].body.push(line);
      else if (region === 'pre') block.pre.push(line);
      else if (region === 'other') block.other.push(line);
      else outside.push(line);
    }
    return { blocks, outside, helpers, schedule };
  }

  // Başlık satırı kopyalanmamış at satırları: sütunlar bilinen TJK düzenlerinden hepsine uyan TEK düzenle okunur.
  function adoptHeaderlessRows(block, previousLabels) {
    if (block.tables.length || block.result) return;
    const first = block.pre.findIndex((line) => {
      const mark = delimiterOf(line);
      if (!mark || !ROW_START.test(line)) return false;
      return hardCells(line, mark).slice(0, 4).some((cell) => AGE.test(clean(cell)));
    });
    if (first < 0) return;
    const body = block.pre.slice(first);
    const candidates = previousLabels ? [previousLabels, ...KNOWN_HEADERS] : KNOWN_HEADERS;
    let best = null;
    for (const labels of candidates) {
      const table = { kind: 'program', mark: delimiterOf(body[0]), spaced: false, labels, types: labels.map(labelType), body, source: [], order: 0, inferred: true };
      const rows = resolveRows(table);
      const cost = rows.filter((row) => row.failed || row.fix === 'shift' || row.blank?.length).length;
      if (rows.length && (!best || cost < best.cost)) best = { cost, table, rows: rows.length };
      if (best?.cost === 0) break;
    }
    if (!best || best.cost > best.rows * 0.2) return;
    block.pre = block.pre.slice(0, first);
    block.tables.push(best.table);
  }

  // ---------------------------------------------------------------- koşular
  const TACK = new Set(['kg', 'k', 'db', 'skg', 'sk', 'sgkr', 'gkr', 'og', 'yp', 'ypk', 'bb', 'kb', 'go', 'ds', 'sg', 'sgk', 'g', 't']);
  function nameKey(value) {
    const words = fold(value).replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/);
    while (words.length > 1 && TACK.has(words[words.length - 1])) words.pop();
    return words.join(' ');
  }
  function displayName(value) {
    const words = clean(String(value).replace(/\([^)]*\)/g, ' ')).split(' ');
    while (words.length > 1 && TACK.has(fold(words[words.length - 1]))) words.pop();
    return words.join(' ');
  }
  const sameName = (left, right) => {
    const a = nameKey(left);
    const b = nameKey(right);
    return Boolean(a && b) && (a === b || (Math.min(a.length, b.length) >= 6 && (a.startsWith(b) || b.startsWith(a))));
  };
  function overlap(left, right) {
    const a = new Set(left.map((item) => nameKey(item.name)).filter(Boolean));
    const b = new Set(right.map((item) => nameKey(item.name)).filter(Boolean));
    const shared = [...a].filter((key) => b.has(key)).length;
    return { shared, ratio: shared / Math.max(1, Math.min(a.size, b.size)) };
  }

  // Karttaki sağlam satırlarda geçen jokey ve antrenör adları.
  function knownPeople(tables) {
    const known = new Set();
    for (const { types, mark, body } of tables) {
      const columns = ['jockey', 'trainer'].map((type) => types.indexOf(type)).filter((index) => index >= 0);
      for (const line of body) {
        const cells = line.split(mark || '\t').map(clean);
        if (cells.length >= types.length - 1 && AGE.test(cells[types.indexOf('age')] || '')) for (const index of columns) if (DOTTED.test(cells[index] || '')) known.add(fold(cells[index]));
      }
    }
    return known;
  }

  function unitOf(block, table, known) {
    const rows = resolveRows(table, known);
    return {
      no: block.no, heading: block.heading, line: block.line, order: [block.order, table.order],
      pre: table.order === 0 ? block.pre : [], labels: table.labels, types: table.types, source: table.source, body: table.body,
      rest: table.rest, rows, junk: table.junk, inferredHeader: Boolean(table.inferred), stacked: Boolean(table.stacked || table.spaced || table.mark === ','), touched: false
    };
  }

  // Numarası olmayan parça: idman tablosu, aynı atları taşıyan koşu, aynı saatli başlık ya da gezinme satırı.
  function identify(unit, units, helpers, blocks, schedule, menusReliable) {
    const named = unit.rows.filter((row) => row.name);
    const votes = new Map();
    const vote = (no, reason) => { if (no && !votes.has(no)) votes.set(no, reason); };
    for (const helper of helpers) {
      if (!helper.no || !helper.names.length) continue;
      const { shared, ratio } = overlap(named, helper.names);
      if (shared >= Math.min(3, named.length) && ratio >= 0.6) vote(helper.no, 'idman tablosundaki at adları');
    }
    for (const other of units) {
      if (other === unit || !other.no) continue;
      const { shared, ratio } = overlap(named, other.rows);
      if (shared >= Math.min(3, named.length) && shared > 0 && ratio >= 0.6) vote(other.no, 'aynı atları taşıyan koşu');
    }
    const time = timeOf(unit.heading?.rest);
    if (time) {
      const twins = blocks.filter((block) => block.no && timeOf(block.heading?.rest) === time && titleOf(block.heading.rest) === titleOf(unit.heading.rest));
      for (const twin of twins) vote(twin.no, 'aynı saat ve şartları taşıyan koşu başlığı');
      if (schedule.has(time)) vote(schedule.get(time), 'sayfadaki koşu saatleri');
    }
    if (menusReliable) {
      const menu = unit.rest.map((line) => line.match(/^\s*(\d{1,2})\.\s*ÇİFTE\s+Bu\s+koşudan\s+başlar/i)).find(Boolean);
      if (menu) vote(Number(menu[1]), 'çifte bahis satırı');
    }
    return votes.size === 1 ? { no: [...votes.keys()][0], reason: [...votes.values()][0] } : null;
  }

  const columnValue = (unit, row, type) => (unit.types.includes(type) ? row.values[unit.types.indexOf(type)] : '');

  function relationOf(left, right) {
    const { shared, ratio } = overlap(left.rows, right.rows);
    const extra = right.types.filter((type) => type && !left.types.includes(type));
    const missing = left.types.filter((type) => type && !right.types.includes(type));
    const numbersOf = (unit) => unit.rows.map((row) => row.number).filter(Boolean);
    const leftNumbers = numbersOf(left);
    const rightNumbers = numbersOf(right);
    const half = extra.length && missing.length;
    if (shared && ratio >= 0.5) return half ? 'columns' : 'copy';
    if (half && !right.types.includes('name') && rightNumbers.length && rightNumbers.every((no) => leftNumbers.includes(no))) return 'columns';
    if (half && !right.types.includes('name') && !right.types.includes('no') && right.rows.length === left.rows.length
      && leftNumbers.length === left.rows.length && leftNumbers.every((no, index) => no === index + 1)) return 'columns';
    const sameHeading = !left.heading || !right.heading || (timeOf(left.heading.rest) === timeOf(right.heading.rest) && titleOf(left.heading.rest) === titleOf(right.heading.rest))
      || !titleOf(left.heading.rest) || !titleOf(right.heading.rest);
    const disjoint = !rightNumbers.some((no) => leftNumbers.includes(no));
    if (!shared && disjoint && sameHeading && rightNumbers.length && !half) {
      // Aynı koşunun devamı numarayı kaldığı yerden sürdürür.
      const [low, high] = Math.min(...leftNumbers) < Math.min(...rightNumbers) ? [leftNumbers, rightNumbers] : [rightNumbers, leftNumbers];
      if (Math.min(...high) === Math.max(...low) + 1) return 'rows';
    }
    return 'conflict';
  }

  const rowScore = (row) => (row.failed ? 0 : row.values.filter(Boolean).length);

  function mergeUnits(left, right, relation) {
    const base = { ...left, touched: true, junk: left.junk + right.junk, rest: left.rest.length ? left.rest : right.rest };
    if (!left.heading || (!left.heading.rest && right.heading?.rest)) Object.assign(base, { heading: right.heading, line: right.line, pre: right.pre });
    if (relation === 'columns') {
      const extra = right.types.map((type, index) => ({ type, index })).filter(({ type }) => type && !left.types.includes(type));
      const keyed = right.types.includes('name') || right.types.includes('no');
      base.labels = [...left.labels, ...extra.map(({ index }) => right.labels[index])];
      base.types = [...left.types, ...extra.map(({ type }) => type)];
      base.unmatched = 0;
      base.rows = left.rows.map((row, order) => {
        if (row.failed) return row;
        const twin = keyed
          ? right.rows.find((item) => !item.failed && (item.name ? sameName(item.name, row.name) && (!item.number || !row.number || item.number === row.number) : item.number === row.number))
          : right.rows[order];
        if (!twin || twin.failed) base.unmatched += 1;
        const values = left.types.map((type, index) => row.values[index] || (twin && !twin.failed ? columnValue(right, twin, type) : ''));
        return { ...row, values: [...values, ...extra.map(({ index }) => (twin && !twin.failed ? twin.values[index] : ''))], fix: row.fix || twin?.fix || '', blank: [...(row.blank || []), ...(twin?.blank || [])] };
      });
      return base;
    }
    // Aynı koşunun iki kopyası: daha dolu olan esas alınır, eşitse sonra yapıştırılan yenidir. Fiyatlar karıştırılmaz.
    const total = (unit) => unit.rows.reduce((sum, row) => sum + (row.failed ? 0 : 1), 0);
    const [main, spare] = relation === 'copy' && total(left) > total(right) ? [left, right] : [right, left];
    const rows = main.rows.filter((row) => !row.failed).map((row) => ({ ...row }));
    const project = (row) => ({ ...row, values: main.types.map((type) => (type ? columnValue(spare, row, type) : '')) });
    for (const row of spare.rows) {
      if (row.failed) continue;
      const twin = rows.find((item) => sameName(item.name, row.name) || (!item.name && item.number === row.number));
      if (!twin) rows.push(project(row));
      else if (rowScore(twin) < rowScore(row) - 2) Object.assign(twin, project(row));
    }
    const failed = main.rows.filter((row) => row.failed && !(row.number && rows.some((item) => item.number === row.number)));
    return { ...base, labels: main.labels, types: main.types, rows: [...rows, ...failed] };
  }

  // Numarası okunamayan tek at: idman tablosundaki numarası ya da iki komşu numara arasındaki tek boşluk.
  function recoverNumbers(unit, helpers) {
    const at = unit.types.indexOf('no');
    if (at < 0) return 0;
    let found = 0;
    const set = (row, number) => {
      if (!number || unit.rows.some((item) => item.number === number)) return;
      row.number = number;
      row.values[at] = String(number);
      row.fix = 'shift';
      found += 1;
    };
    const open = (row) => row && !row.failed && !row.number && row.name;
    const names = helpers.filter((helper) => !helper.no || helper.no === unit.no).flatMap((helper) => helper.names).filter((item) => item.number);
    for (const row of unit.rows) {
      if (!open(row)) continue;
      const witness = new Set(names.filter((item) => sameName(item.name, row.name)).map((item) => item.number));
      if (witness.size === 1) set(row, [...witness][0]);
    }
    const known = unit.rows.map((row) => row.number).filter(Boolean);
    if (known.every((number, index) => !index || number > known[index - 1])) {
      for (let index = 0; index < unit.rows.length; index += 1) {
        if (!open(unit.rows[index])) continue;
        let end = index;
        while (open(unit.rows[end])) end += 1;
        const before = index ? unit.rows[index - 1].number : 0;
        const after = unit.rows[end]?.number;
        if (after && Number.isInteger(before) && after - before - 1 === end - index) unit.rows.slice(index, end).forEach((row, step) => set(row, before + 1 + step));
        index = end;
      }
    }
    for (const row of unit.rows) if (!row.failed && !row.number) row.failed = true;
    return found;
  }

  function agfMass(unit) {
    const index = unit.types.indexOf('agf');
    if (index < 0) return null;
    let empty = 0;
    let scratched = false;
    const sums = [0, 0];
    for (const row of unit.rows) {
      if (row.failed) continue;
      if (/ko[şs]maz|scratched/i.test(row.name)) scratched = true;
      const shares = [...String(row.values[index] || '').matchAll(/%\s*(\d+(?:[.,]\d+)?)/g)].map((match) => Number(match[1].replace(',', '.')));
      if (!shares.length) { empty += 1; continue; }
      sums[0] += shares[0];
      sums[1] += shares[shares.length - 1];
    }
    const mass = Math.max(...sums);
    return mass ? { mass, explained: scratched || empty > 1 } : null;
  }

  const standardHeading = (unit) => {
    const rest = clean(unit.heading?.rest || '');
    return `${unit.no}. Koşu${rest ? ` ${rest}` : ''}`;
  };
  const rowLine = (unit, row) => (row.values
    ? unit.types.map((type, index) => tidy(type, row.values[index] || ''))
    : row.cells.map((cell) => cell.text)).join('\t');

  function unitLines(unit) {
    const heading = unit.no ? (unit.heading?.standard && Number(unit.heading.no) === unit.no ? unit.line : standardHeading(unit)) : null;
    const pre = unit.pre.filter((line) => line.trim() && !LINK.test(fold(line)));
    return [heading, ...pre, unit.labels.join('\t'), ...unit.rows.map((row) => rowLine(unit, row)), ...unit.rest].filter((line) => line !== null);
  }

  const isPlain = (unit) => !unit.touched && !unit.inferredHeader && !unit.stacked && unit.rows.every((row) => ((row.natural && !row.fix) || row.direct) && !row.failed
    && row.number && unit.types.every((type, index) => tidy(type, row.values[index] || '') === (row.values[index] || '')))
    && new Set(unit.rows.map((row) => row.number)).size === unit.rows.length;
  const plainLines = (unit) => (unit.inferredHeader ? []
    : [unit.line, ...unit.pre, ...unit.source, ...unit.rows.filter((row) => row.natural).flatMap((row) => row.lines)].filter((line) => line !== null && line !== undefined));
  const verbatimLines = (unit) => [unit.line, ...unit.pre, ...unit.source, ...unit.body].filter((line) => line !== null && line !== undefined);

  // Çekirdek koşuyu uyarısız okuduysa: başlığa uyan satırların çekirdekteki değerleri değişmez, yalnız boş kalan alan
  // dolabilir. Bölünmüş, kaymış ya da çekirdeğin sessizce atladığı satır yeniden yazılır. `plain`, çekirdeğin yalnız
  // başlığa uyan satırlardan okuduğudur: bozuk satır, komşusunun okunmasını da bozabilir.
  function improves(unit, before, plain, after) {
    const [old, next] = [before.races || [], after.races || []];
    if (after.warnings?.length || old.length !== 1 || next.length !== 1 || unit.rows.some((row) => row.failed)) return false;
    const empty = (value) => value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length);
    // At satırının parçası olan bir sözcük ("CANLI HABER" soyu) koşuyu sürüyor gösterebilir; gerçek durum satırı saklanır.
    const covers = (left, right) => Object.keys(left).every((key) => key === 'horses' || key === 'inferredHeader' || key === 'status'
      || JSON.stringify(left[key]) === JSON.stringify(right[key]) || (empty(left[key]) && !empty(right[key])));
    const twin = (horse) => next[0].horses.find((item) => item.horseNumber === horse.horseNumber);
    return covers(old[0], next[0]) && old[0].horses.every(twin)
      && (plain?.races?.[0]?.horses || []).every((horse) => twin(horse) && covers(horse, twin(horse)));
  }

  // Çekirdeğin sessizce atladığı, robotun da numarasını bulamadığı at.
  const lostRows = (unit) => unit.rows.filter((row) => row.name && row.values.filter(Boolean).length >= 5
    && !unit.read.races.some((race) => race.horses.some((horse) => (row.number && horse.horseNumber === row.number) || sameName(horse.name, row.name))));

  // Koşular tek metin olarak okunur; uyarı çıkarsa hangisine ait olduğu bilinsin diye tek tek okunur.
  function readEach(list, parse) {
    if (!list.length) return [];
    // Şehir, tarih ve hava kartın tamamından okunur; koşu karşılaştırmasına girmez.
    const own = ({ city, country, countryCode, date, weather, trackCondition, currency, venueConfig, ...race }) => race;
    const whole = parse(list.map((lines) => lines.join('\n')).join('\n\n'));
    if (!whole.warnings?.length && whole.races.length === list.length) return whole.races.map((race) => ({ races: [own(race)], warnings: [] }));
    return list.map((lines) => {
      const detailed = parse(lines.join('\n'));
      return { races: (detailed.races || []).map(own), warnings: detailed.warnings || [] };
    });
  }

  const CARD_LINE = /\(\s*\d{1,3}\s*\.\s*(?:y\s*\.?\s*g\s*\.?|yaris gunu)\s*\)|\d{1,2}[./]\d{1,2}[./]\d{4}|hipodrom|hava\s*:/;
  const DAY_LINE = /yaris (programi|gunu)/;

  function cardDays(lines) {
    const days = new Set();
    for (const line of lines) {
      const text = fold(line);
      if (!DAY_LINE.test(text)) continue;
      const date = text.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/);
      if (!date) continue;
      const day = date.slice(1).map(Number).join('.');
      days.add(/\)\s*;/.test(text) ? `${text.split(';')[0]}|${day}` : day);
    }
    return days;
  }

  // ---------------------------------------------------------------- ana akış
  function emptyReport() {
    return {
      version: VERSION, changed: false, races: 0, rows: 0, named: 0, shifts: 0, wraps: 0, blanked: 0, merged: [], duplicates: [], renumbered: [],
      junk: 0, missing: [], withheld: [], conflicts: [], details: []
    };
  }

  // TJK'nın yabancı CSV'si son sütunu (KGS, son koşudan bu yana geçen gün) adsız bırakır: başlık 13, satır 14 hücredir.
  // Ad yazılmazsa sağlam satırların hepsi kaymış görünür ve "Son 6" boş bırakılır. Kör kapı da aynı adı ekler
  // (scripts/foreign-cards.js). Satırların çoğunda 14. hücre yoksa ya da sayı değilse başlığa dokunulmaz.
  const UNNAMED_TYPES = CSV_HEADER.slice(0, -1).map(labelType).join();
  function nameLastColumn(text, report) {
    const lines = text.split('\n');
    return lines.map((line, index) => {
      const mark = delimiterOf(line);
      const header = mark ? line.replace(/[\t|;\s]+$/, '') : '';
      if (!header || hardCells(header, mark).map(labelType).join() !== UNNAMED_TYPES) return line;
      const tails = [];
      for (let next = index + 1; next < lines.length && !/^\s*\d{1,2}\s*\.\s*ko[sş]u/i.test(lines[next]); next += 1) {
        if (rowNumber(lines[next])) tails.push(hardCells(lines[next], mark)[CSV_HEADER.length - 1]?.trim());
      }
      if (!tails.some(Boolean) || tails.filter((tail) => /^\d{0,4}$/.test(tail ?? '-')).length * 2 <= tails.length) return line;
      report.named += 1;
      return `${header}${mark}KGS`;
    }).join('\n');
  }

  function htmlToText(text) {
    if (!/<t[rdh][\s>]/i.test(text)) return text;
    return text.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/[\r\n\t]+/g, ' ')
      .replace(/<\/t[dh]>\s*(?=<t[dh][\s>])/gi, '\t').replace(/<\/(tr|p|div|h\d|li)>|<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&#0?39;|&apos;/gi, "'").replace(/&quot;/gi, '"')
      .split('\n').map((line) => line.replace(/^ +| +$/g, '').replace(/ *\t */g, '\t')).join('\n');
  }

  // Altılının hangi koşudan başladığı bahis menüsünde yazar. Yardımcı tablolar başlıksız kaldığı için menüleri
  // koşu numarasıyla ayrıca verilir; at tablosu olmayan koşunun menüsü de sayılır.
  function menusOf(units, blocks, helpers) {
    const menus = new Map();
    // CSV'de eküri notu ile menü aynı satırdadır ("[(1)A,(5)B,] eküridir.GANYAN;İKİLİ;…"); o satır da menüdür.
    const add = (no, lines) => { if (no && !menus.get(no)?.length) menus.set(no, lines.filter((line) => isMenu(line.trim()) || (isEkuri(line) && isBetRow(line)))); };
    for (const unit of units) add(unit.no, [...unit.pre, ...unit.rest]);
    for (const block of blocks) add(block.no, [...block.pre, ...block.tables.flatMap((table) => table.body), ...block.other]);
    for (const helper of helpers) add(helper.no, helper.lines);
    return menus;
  }

  // parse(metin) → çekirdek parser'ın ayrıntılı çıktısı. Koşunun yeniden yazılıp yazılmayacağına onun okuması karar verir.
  function normalize(input, { parse } = {}) {
    folded.clear();
    const original = String(input ?? '');
    const report = emptyReport();
    const untouched = (extra = {}) => ({ text: original, report: { ...report, ...extra }, clean: () => '' });
    if (!original.trim() || typeof parse !== 'function') return untouched();
    // "Canlı İzle" düğmesi durum yazısı değildir; satır kalırsa çekirdek koşuyu "sürüyor" sayıp tahmin dışı bırakır.
    const visible = htmlToText(original).split('\n').filter((line) => !LIVE_BUTTON.test(fold(line))).join('\n');
    const source = nameLastColumn(visible, report);
    const lines = preSplit(source);
    // Kutuda iki ayrı yarış günü varsa birleştirme yapılmaz; mevcut denetimler kartı durdurur.
    if (cardDays(lines).size > 1) return untouched({ mixed: true });
    const { blocks, outside, helpers, schedule } = segment(lines);
    let labels = null;
    for (const block of blocks) {
      adoptHeaderlessRows(block, labels);
      if (block.tables.length) labels = block.tables[block.tables.length - 1].labels;
    }
    const known = knownPeople(blocks.flatMap((block) => block.tables));
    let units = blocks.flatMap((block) => block.tables.map((table) => unitOf(block, table, known))).filter((unit) => unit.rows.length);
    if (!units.length || blocks.some((block) => block.result)) return untouched();

    // Aynı başlığın altındaki ikinci tablo önce kendi koşusuyla karşılaştırılır.
    const merged = [];
    for (const unit of units) {
      const previous = merged[merged.length - 1];
      if (previous && unit.order[1] > 0 && previous.order[0] === unit.order[0]) {
        const relation = relationOf(previous, unit);
        if (relation !== 'conflict') {
          merged[merged.length - 1] = mergeUnits(previous, unit, relation);
          (relation === 'copy' ? report.duplicates : report.merged).push({ no: previous.no, relation });
          continue;
        }
        Object.assign(unit, { no: null, heading: null, line: null, pre: [] });
      }
      merged.push(unit);
    }
    units = merged;

    const chifte = units.filter((unit) => unit.no).map((unit) => [unit.no, unit.rest.map((line) => line.match(/^\s*(\d{1,2})\.\s*ÇİFTE\s+Bu\s+koşudan\s+başlar/i)).find(Boolean)]).filter(([, match]) => match);
    const menusReliable = chifte.length >= 2 && chifte.every(([no, match]) => Number(match[1]) === no);
    for (const unit of units) {
      if (unit.no) continue;
      const found = identify(unit, units, helpers, blocks, schedule, menusReliable);
      if (!found) continue;
      Object.assign(unit, { no: found.no, touched: true });
      report.renumbered.push(found);
      // Aynı numaralı boş başlık koşunun mesafesini ve saatini taşır.
      if (!unit.heading?.rest) {
        const twin = blocks.find((block) => block.no === found.no && block.heading?.rest);
        if (twin) unit.heading = { ...twin.heading, standard: false };
      }
    }

    const byNumber = new Map();
    const loose = [];
    for (const unit of units) {
      if (!unit.no) { loose.push(unit); continue; }
      const list = byNumber.get(unit.no) || [];
      let target = list.length ? 'conflict' : '';
      for (let index = 0; index < list.length; index += 1) {
        const relation = relationOf(list[index], unit);
        if (relation === 'conflict') continue;
        list[index] = mergeUnits(list[index], unit, relation);
        (relation === 'copy' ? report.duplicates : report.merged).push({ no: unit.no, relation });
        target = 'merged';
        break;
      }
      if (target !== 'merged') list.push(unit);
      if (target === 'conflict') report.conflicts.push(unit.no);
      byNumber.set(unit.no, list);
    }
    units = [...[...byNumber.values()].flat().sort((a, b) => a.no - b.no), ...loose];

    for (const unit of units) {
      recoverNumbers(unit, helpers);
      if (unit.touched) unit.rows.sort((a, b) => (a.number || 99) - (b.number || 99));
    }

    // Yeniden yazma kararı: çekirdek koşuyu zaten aynı okuyorsa metnine dokunulmaz.
    // Bütün satırları başlığa uyan koşu çekirdeğe sorulmadan geçer.
    const intact = units.filter((unit) => !unit.touched && !isPlain(unit));
    for (const unit of units) if (!isPlain(unit)) unit.canonical = unitLines(unit);
    const before = readEach(intact.map(verbatimLines), parse);
    const after = readEach(intact.map((unit) => unit.canonical), parse);
    for (const unit of units) {
      const index = intact.indexOf(unit);
      if (index < 0) { unit.rebuilt = Boolean(unit.touched); continue; }
      unit.read = before[index];
      unit.sound = !unit.read.warnings.length;
      unit.exact = unit.sound && JSON.stringify(unit.read.races) === JSON.stringify(after[index].races);
      unit.rebuilt = !unit.exact && (!unit.sound || improves(unit, unit.read, parse(plainLines(unit).join('\n')), after[index]));
    }

    const menus = menusOf(units, blocks, helpers);
    const starts = outside.filter((line) => /\d{1,2}\. ?(kosudan|yaristan) baslar/.test(fold(line)));
    const pools = [...starts, ...[...menus.keys()].sort((left, right) => left - right).flatMap((no) => [`${no}. Koşu`, ...menus.get(no)])].join('\n');

    // Okunamayan ya da yarım kalan koşu tek başına ayrılır; diğer koşular analiz edilir.
    const kept = [];
    for (const unit of units) {
      const failed = isPlain(unit) ? [] : unit.sound && !unit.rebuilt ? lostRows(unit) : unit.rows.filter((row) => row.failed);
      const mass = agfMass(unit);
      const half = mass && !mass.explained && mass.mass < MIN_FIELD_AGF && !failed.length;
      if (unit.no && (failed.length || half)) {
        report.withheld.push({ no: unit.no, rows: unit.rows.length, reason: failed.length ? 'unreadable' : 'half', mass: mass ? Math.round(mass.mass) : null, unreadable: failed.length });
      } else kept.push(unit);
    }
    // Ayrılacak koşudan başka koşu yoksa kararı çekirdek verir.
    if (!kept.some((unit) => unit.no) && !kept.length) return untouched();
    units = kept;

    const present = new Set(units.map((unit) => unit.no).filter(Boolean));
    const withheld = new Set(report.withheld.map((item) => item.no));
    for (const block of blocks) {
      if (!block.no || present.has(block.no) || withheld.has(block.no) || report.missing.includes(block.no)) continue;
      report.missing.push(block.no);
    }
    report.missing.sort((a, b) => a - b);

    const kinds = { columns: 'sağ ve sol yarısı at adına göre birleştirildi', rows: 'iki parçası birleştirildi' };
    const note = (no, text) => report.details.push(`${no}. koşu: ${text}.`);
    for (const unit of units) {
      report.races += 1;
      report.rows += unit.read && unit.sound && !unit.rebuilt ? unit.read.races.reduce((sum, race) => sum + race.horses.length, 0) : unit.rows.length;
      if (!unit.rebuilt) continue;
      report.junk += unit.junk;
      if (unit.inferredHeader) note(unit.no || '?', 'sütun başlığı kopyada yoktu; TJK sütun düzeninden okundu');
      const wraps = unit.rows.filter((row) => row.fix === 'wrap').length;
      if (wraps) note(unit.no || '?', `${wraps} bölünmüş at satırı tek satıra indirildi`);
      for (const row of unit.rows) {
        const blank = row.blank || [];
        report.blanked += blank.length;
        if (row.fix === 'shift') {
          report.shifts += 1;
          note(unit.no || '?', `#${row.number} ${displayName(row.name)} satırı sütunlarına oturtuldu${blank.length ? `; ${blank.map(labelFor).join(', ')} kesinleşmediği için boş bırakıldı` : ''}`);
        } else if (row.fix === 'wrap') report.wraps += 1;
      }
    }
    for (const item of report.renumbered) note(item.no, `numarası kopyada yoktu; ${item.reason} ile bulundu`);
    for (const item of report.merged) note(item.no || '?', kinds[item.relation]);
    for (const item of report.duplicates) note(item.no || '?', 'iki kez yapıştırılmıştı; daha çok at taşıyan kopya, eşitse sonra yapıştırılan kullanıldı');

    const structural = report.merged.length || report.duplicates.length || report.renumbered.length || report.missing.length || report.withheld.length;
    const rewritten = Boolean(structural || units.some((unit) => unit.rebuilt) || visible !== original);
    report.changed = rewritten || source !== original;
    const card = [];
    const cardLines = (list) => list.forEach((line) => {
      if (!line.trim() || delimiterOf(line) === '\t' || !CARD_LINE.test(fold(line))) return;
      if (!card.includes(line)) card.push(line);
    });
    cardLines(outside);
    cardLines(blocks.flatMap((block) => (block.tables.length ? [] : block.pre)));
    const compose = (pick) => units.map((unit) => pick(unit).join('\n')).join('\n\n');
    const cleanCopy = () => {
      // Çekirdeğin okuduğu düzen farklıysa temiz çıktıda da koşunun kendi satırları durur.
      const asked = units.filter((unit) => !unit.rebuilt && unit.exact === undefined);
      const [read, table] = [readEach(asked.map(verbatimLines), parse), readEach(asked.map(unitLines), parse)];
      asked.forEach((unit, index) => { unit.exact = JSON.stringify(read[index].races) === JSON.stringify(table[index].races); });
      // Bahis menüsü tek satıra iner: altılının hangi koşudan başladığı oradan okunur.
      const cleanLines = (unit) => [...(unit.rebuilt || unit.exact
        ? [unit.no ? standardHeading(unit) : null, unit.labels.join('\t'), ...unit.rows.map((row) => rowLine(unit, row)), ...unit.rest.filter((line) => isEkuri(line) || isStatus(line))].filter((line) => line !== null)
        : verbatimLines(unit).filter((line) => line.trim() && !LINK.test(fold(line)) && (!isMenu(line) || isEkuri(line)))),
      ...[(menus.get(unit.no) || []).filter((line) => !isEkuri(line)).map(clean).join(';')].filter(Boolean)];
      // İdman ayırıcı (lib/workout-bulletin.js) ilk koşudan önceki satırları atar; hava ve pist satırı bu yüzden sonda durur.
      const weather = card.filter((line) => /hava\s*:/.test(fold(line)));
      return [card.filter((line) => !weather.includes(line)).join('\n'), compose(cleanLines), weather.join('\n')].filter(Boolean).join('\n\n');
    };
    if (!report.changed) return { text: original, report, clean: cleanCopy };
    // Tek fark sütunun adıysa kart yerinden oynamaz: tarih ve hipodrom satırı ilk koşunun önünde kalır.
    if (!rewritten) return { text: source, pools: source, report, clean: cleanCopy };
    const program = [compose((unit) => (unit.rebuilt ? unit.canonical : verbatimLines(unit))), card.join('\n')].filter(Boolean).join('\n\n');
    const text = [program, ...helpers.map((helper) => helper.lines.join('\n'))].join('\n\n');
    return { text, pools, report, clean: cleanCopy };
  }

  function summary(report) {
    if (!report?.rows) return '';
    if (!report.changed) return `${report.rows} satır okundu, düzeltme gerekmedi`;
    const parts = [`${report.rows} satır hizalandı`];
    if (report.named) parts.push('adsız son sütun KGS olarak adlandırıldı');
    if (report.shifts) parts.push(`${report.shifts} sütun kayması onarıldı`);
    if (report.wraps) parts.push(`${report.wraps} bölünmüş satır birleştirildi`);
    if (report.merged.length) parts.push(`${report.merged.length} parça koşusuyla birleştirildi`);
    if (report.duplicates.length) parts.push(`${report.duplicates.length} tekrar silindi`);
    if (report.renumbered.length) parts.push(`${report.renumbered.length} koşu numarası bulundu`);
    if (report.blanked) parts.push(`${report.blanked} belirsiz hücre boş bırakıldı`);
    return parts.join(', ');
  }

  // Analizi durdurmayan bilgi satırları.
  function notices(report) {
    const list = [];
    const legs = 'Diğer koşular analiz edilir; bu koşudan geçen altılı kurulmaz.';
    const missing = report?.missing || [];
    if (missing.length === 1) list.push(`${missing[0]}. koşunun at tablosu bültende yok. ${legs}`);
    else if (missing.length) list.push(`${missing.slice(0, -1).join(', ')} ve ${missing[missing.length - 1]}. koşuların at tablosu bültende yok. Diğer koşular analiz edilir; bu koşulardan geçen altılı kurulmaz.`);
    for (const item of report?.withheld || []) {
      list.push(item.reason === 'half'
        ? `${item.no}. koşu yarım okunmuş: ${item.rows} atın AGF toplamı yalnız %${item.mass}. Koşu ayrıldı. ${legs}`
        : `${item.no}. koşuda ${item.unreadable} atın numarası veya adı okunamadı. Koşu ayrıldı. ${legs}`);
    }
    return list;
  }

  // Kupon ve altılı planı, okunmayan koşunun yerini bilmek zorundadır.
  const absentRaces = (report) => [...(report?.missing || []), ...(report?.withheld || []).map((item) => item.no)].sort((left, right) => left - right);

  return { VERSION, normalize, summary, notices, absentRaces, align, fit, headerAt, labelType, nameKey };
});
