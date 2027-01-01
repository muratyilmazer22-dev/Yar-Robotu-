(function (root, factory) {
  const parser = factory();
  if (typeof module === 'object' && module.exports) module.exports = parser;
  else root.RaceParser = parser;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  function fold(value) {
    return String(value || '').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/\s+/g, ' ').trim();
  }

  function parseNumber(value) {
    const tokenMatch = String(value ?? '').replace(/[\s\u00a0]/g, '').match(/-?\d[\d.,]*/);
    if (!tokenMatch) return null;
    let token = tokenMatch[0];
    const commas = (token.match(/,/g) || []).length;
    const dots = (token.match(/\./g) || []).length;
    if (commas && dots) {
      const decimalSeparator = token.lastIndexOf(',') > token.lastIndexOf('.') ? ',' : '.';
      const thousandsSeparator = decimalSeparator === ',' ? '.' : ',';
      token = token.split(thousandsSeparator).join('').replace(decimalSeparator, '.');
    } else if (commas > 1 || dots > 1) {
      token = token.replace(/[.,]/g, '');
    } else if (commas === 1) {
      token = token.replace(',', '.');
    }
    const number = Number(token);
    return Number.isFinite(number) ? number : null;
  }

  function parseOdds(value) {
    const text = String(value || '').trim();
    if (/^(?:evs|evens)$/i.test(text)) return 2;
    const mixedFraction = text.match(/^(\d+)\s+(\d+)\s*[/-]\s*(\d+)$/);
    if (mixedFraction && Number(mixedFraction[3]) > 0) {
      return Number(mixedFraction[1]) + Number(mixedFraction[2]) / Number(mixedFraction[3]) + 1;
    }
    const fractional = text.match(/^(\d+(?:[.,]\d+)?)\s*[/-]\s*(\d+(?:[.,]\d+)?)$/);
    if (fractional && Number(fractional[2].replace(',', '.')) > 0) {
      return Number(fractional[1].replace(',', '.')) / Number(fractional[2].replace(',', '.')) + 1;
    }
    const odds = parseNumber(text);
    // 999.99 / 999,99 gibi yer tutucular gerçek oran değildir; sayısal oran olarak işlenmez.
    return odds !== null && odds > 0 && odds < 900 ? odds : null;
  }

  function parseAgfValues(value) {
    const matches = [...String(value || '').matchAll(/%\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*%/g)]
      .map((match) => Number((match[1] || match[2]).replace(',', '.')))
      .filter((number) => Number.isFinite(number) && number >= 0 && number <= 100);
    if (matches.length) return matches;
    const fallback = parseNumber(value);
    return fallback !== null && fallback >= 0 && fallback <= 100 ? [fallback] : [];
  }

  function parseCompactStats(value) {
    const text = String(value || '').trim();
    const withHp = text.match(/(?:^|\s)(\d{1,2})(?:DS)?\s+(\d{1,3})\s+([0-9-]{3,6})\s+(\d{1,3})\s+(\d{1,2})(?:\s+(\d{1,2}[.:]\d{2}[.:]\d{2}))?(?:\s+(-|\d+(?:[.,]\d+)?))?(?:\s+(%?\d+(?:[.,]\d+)?(?:\(\d+\))?(?:\s+%?\d+(?:[.,]\d+)?(?:\(\d+\))?)?))?\s*$/);
    if (withHp) {
      return {
        index: withHp.index,
        start: withHp[1],
        hp: withHp[2],
        form: withHp[3],
        kgs: withHp[4],
        s20: withHp[5],
        bestTime: withHp[6] || '',
        odds: withHp[7] || '',
        agfText: withHp[8] || ''
      };
    }
    // TJK rows can omit HP while keeping the remaining compact columns.
    const withoutHp = text.match(/(?:^|\s)(\d{1,2})(?:DS)?\s+([0-9-]{2,6})\s+(\d{1,3})\s+(\d{1,2})(?:\s+(\d{1,2}[.:]\d{2}[.:]\d{2}))?(?:\s+(-|\d+(?:[.,]\d+)?))?(?:\s+(%?\d+(?:[.,]\d+)?(?:\(\d+\))?(?:\s+%?\d+(?:[.,]\d+)?(?:\(\d+\))?)?))?\s*$/);
    if (!withoutHp) return null;
    return {
      index: withoutHp.index,
      start: withoutHp[1],
      hp: '',
      form: withoutHp[2],
      kgs: withoutHp[3],
      s20: withoutHp[4],
      bestTime: withoutHp[5] || '',
      odds: withoutHp[6] || '',
      agfText: withoutHp[7] || ''
    };
  }

  function isUsableHorseName(value) {
    const name = String(value || '').trim();
    return Boolean(name) && !/^(?:%?\s*\d+(?:[.,]\d+)?\s*%?|[-–—]+)$/.test(name);
  }


  // v300 BAŞLIKSIZ SATIR İSTATİSTİKLERİ.
  // Başlıksız (sekme/pipe ile yapıştırılmış) satırın sırası şudur:
  //   N · At İsmi · Yaş · Orijin · Sıklet · Jokey · Sahip · Antrenör · St · HP · Son 6 · KGS · s20 · İdm · Gny · AGF
  // Eski kod Son 6'yı `/^\d{3,6}$/` ile arıyordu; 2 haneli "18" bu desene uymadığı için hem Son 6 hem de
  // ardından gelen KGS sessizce düşüyordu. Artık Gny/AGF hücresinden geriye doğru kısa tam sayı koşusu
  // (St · HP · Son 6 · KGS · s20) okunur: St = koşu[0], HP = koşu[1], Son 6 = koşu[2], KGS = koşu[3].
  // İdm derecesi (1.02.15) ve "-" yer tutucuları koşuyu bozmaz; boş s20 hücresi atlanır.
  const HEADERLESS_STAT = /^\d{1,6}$/;
  const WORKOUT_TIME = /^\d{1,2}[.:]\d{2}[.:]\d{2}$/;
  function headerlessStatRun(cells) {
    const list = Array.isArray(cells) ? cells : [];
    // Çapa AGF hücresidir: sıklet ("59,5") de ondalık göründüğü için Gny'yi ondan ayırmak gerekir.
    const stopIndex = list.findIndex((cell) => /%/.test(String(cell ?? '')));
    const stop = stopIndex > 0 ? stopIndex : list.length;
    const run = [];
    for (let index = stop - 1; index >= 0; index -= 1) {
      const cell = String(list[index] ?? '').trim();
      if (!cell) continue;
      if (HEADERLESS_STAT.test(cell)) { run.unshift(cell); continue; }
      if (/^\d{1,2}\s*DS$/i.test(cell)) { run.unshift(cell.replace(/\D/g, '')); continue; }
      // Gny (ondalık oran) ve İdm derecesi koşunun parçası değildir; "-" yer tutucusu da atlanır.
      if (/^\d{1,3}[.,]\d{1,2}$/.test(cell)) continue;
      if (WORKOUT_TIME.test(cell) || /^[-–—]+$/.test(cell)) continue;
      break;
    }
    // Tam TJK sırası (St · HP · Son 6 · KGS · s20) ancak 4+ hücre varsa güvenilir. Daha kısa
    // koşularda sıra belirsizdir (sıklet/HP/Son 6 birbirine karışır), bu yüzden çağıran eski
    // 3-6 haneli Son 6 aramasını kullanır ve uydurma alan yazılmaz.
    if (run.length >= 4) {
      return { start: run[0], hp: run[1], form: run[2], kgs: run[3], s20: run[4] ?? null };
    }
    return { start: null, hp: null, form: '', kgs: null, s20: null };
  }

  // A wrapped row can leave only value cells on a line of their own (odds, AGF, HP, time).
  // Such a line is a continuation fragment, never a horse row.
  const VALUE_FRAGMENT_CELL = /^(?:%?\s*\d+(?:[.,:]\d+)*(?:\(\d+\))?\s*%?(?:\s*\+\s*\d+(?:[.,]\d+)?)?|[-–—]+)?$/;
  function isValueFragmentCell(cell) {
    return VALUE_FRAGMENT_CELL.test(String(cell || '').trim());
  }
  function isValueFragmentLine(cells) {
    const items = (cells || []).filter((cell) => String(cell || '').trim() !== '');
    return items.length > 0 && items.every(isValueFragmentCell);
  }
  // The N-first shape of a TJK program table: a bare horse number followed by a name. A line
  // with this shape is a runner row even when it carries fewer cells than the header.
  function isRunnerRowShape(cells) {
    if (!cells || !cells.length) return false;
    const first = String(cells[0] || '').trim();
    const second = String(cells[1] || '').trim();
    return /^\d{1,3}$/.test(first) && Boolean(second) && !/^[%\d]/.test(second) && !isValueFragmentCell(second);
  }

  function stripMarkup(value) {
    return String(value || '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]*>/g, ' ')
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // The official TJK program CSV is semicolon-delimited, but its weight cell can carry a tab
  // between the kilos and the half ("59\t5" = 59.5 kg). Splitting on the tab would merge the
  // whole row into two cells, so the delimiter that occurs most often wins.
  function splitCells(line) {
    const delimiters = ['\t', '|', ';'];
    const counts = new Map(delimiters.map((delimiter) => [delimiter, line.split(delimiter).length - 1]));
    const delimiter = delimiters
      .filter((candidate) => counts.get(candidate) > 0)
      .sort((a, b) => counts.get(b) - counts.get(a) || delimiters.indexOf(a) - delimiters.indexOf(b))[0];
    if (!delimiter) return null;
    return line.split(delimiter).map((cell) => stripMarkup(delimiter === ';' ? joinHalfKilo(cell) : cell));
  }

  const TABLE_HEADER_LABELS = [/\bson\s*6\b/, /\bkgs\b/, /\bs20\b/, /\ben iyi\b/, /\beniyid\b/,
    /\bgny\b/, /\bagf\b/, /\bidm\b/, /\bidman\b/, /\bhp\b/, /\bst\b/];
  // Trailing empty cells are padding, not data: a row that ends with a tab is not "wider"
  // than its header, and a header that ends with an empty label is not "narrower".
  function trimTrailingEmptyCells(list) {
    const out = Array.isArray(list) ? [...list] : [];
    while (out.length && String(out[out.length - 1] ?? '').trim() === '') out.pop();
    return out;
  }
  function countTableHeaderLabels(line) {
    const folded = String(line || '').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return TABLE_HEADER_LABELS.filter((pattern) => pattern.test(folded)).length;
  }

  function joinHalfKilo(cell) {
    return String(cell || '').replace(/^(\d{1,3})\t(\d)$/, '$1.$2');
  }

  function normalizeHeader(value) {
    return fold(value).replace(/[.#°º]/g, '').replace(/\s+/g, ' ').trim();
  }

  function isFormHeader(header) {
    return header === 'form' || header === 'formlar' || header.includes('son 6') || header.includes('last 6') || header.includes('recent form');
  }

  function isBestTimeHeader(header) {
    // The new TJK program CSV prints "EnİyiDerece" without spaces.
    return header === 'en iyi d' || header.includes('en iyi') || header.includes('eniyiderece') || header === 'best time' || header === 'best';
  }

  function isStartNumberHeader(header) {
    return header === 'st' || header === 'start' || header === 'stall' || header === 'start no' || header === 'stall no' || header.includes('start no');
  }

  function isHorseNameHeader(header) {
    if (isHorseNumberHeader(header)) return false;
    return header.includes('at ismi') || header === 'at adi' || header === 'at'
      || header.includes('horse name') || header === 'horse' || header === 'runner' || header === 'runner name';
  }

  function isHorseNumberHeader(header) {
    return header === 'n' || header === 'no' || header === 'pp' || header === 'p.p.' || header.includes('at no') || header.includes('at numarasi') || header === 'numara' || header.includes('horse no') || header.includes('horse number') || header.includes('runner no') || header.includes('program no') || header.includes('program numarasi');
  }

  function isOddsHeader(header) {
    return ['gny', 'odds', 'win odds', 'starting price', 'sp', 'decimal odds', 'final odds'].includes(header)
      || header.includes('ganyan')
      || header.includes('starting odds');
  }

  function isPreviousOddsHeader(header) {
    return ['opening odds', 'previous odds', 'early odds', 'initial odds', 'morning line', 'opening price', 'opening sp'].includes(header);
  }

  function parseOrigin(origin) {
    const parts = String(origin || '').split(/\s*[-–—]\s*/);
    const sire = (parts[0] || '').trim();
    let damLine = parts.slice(1).join(' - ').trim();
    let damSire = '';
    if (damLine) {
      const slashParts = damLine.split(/\s*\/\s*/);
      damLine = (slashParts[0] || '').trim();
      damSire = (slashParts.slice(1).join(' / ') || '').trim();
      if (!damSire) {
        // TJK prints the dam's sire in the last parenthetical group:
        // "SIRE - DAM (DAM SIRE (COUNTRY))". Keep a dam country suffix such as "(GB)".
        const damMatch = damLine.match(/^(.*?)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*$/);
        if (damMatch && !/^[A-Z]{2,3}$/.test(damMatch[2].trim())) {
          damLine = damMatch[1].trim();
          damSire = damMatch[2].trim();
        }
      }
    }
    return { sire, dam: damLine, damSire };
  }

  // The official TJK program CSV uses the same equipment codes as the result CSV parser
  // (lib/tjk-csv.js); a code missing here stays glued to the horse name and breaks archive
  // matching, so both lists must agree.
  const TACK_CODES = new Set(['K', 'KG', 'DB', 'SK', 'SKG', 'G', 'GKR', 'YP', 'YPK', 'SG', 'SGK', 'BB', 'KB', 'GÖ', 'ÖG', 'DS', 'SGKR']);

  function parseTack(value) {
    return [...new Set(String(value || '').toLocaleUpperCase('tr-TR').match(/[A-ZÇĞİÖŞÜ]+/g) || [])]
      .filter((code) => TACK_CODES.has(code));
  }

  // TJK prints the jockey's overweight glued to the handicap weight ("54,5+2.00"). Only the
  // base weight is scored today; the allowance is kept so a future import can test it.
  function parseWeightExtra(value) {
    const match = String(value || '').match(/\d{1,3}(?:[.,]\d+)?\s*\+\s*(\d{1,2}(?:[.,]\d+)?)/);
    if (!match) return null;
    const extra = Number(String(match[1]).replace(',', '.'));
    return Number.isFinite(extra) && extra > 0 ? extra : null;
  }

  // Some bulletins print the owner placeholder in the trainer column ("At Sahibi"); storing it
  // would group every such horse under one fake stable in the trainer index.
  function cleanTrainerName(value) {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    return /^(at sahibi|sahibi|sahip|owner)$/i.test(text) ? '' : text;
  }

  function splitNameAndTack(value) {
    const words = String(value || '').trim().split(/\s+/);
    const tack = [];
    while (words.length && TACK_CODES.has(words.at(-1).toLocaleUpperCase('tr-TR'))) {
      tack.unshift(words.pop().toLocaleUpperCase('tr-TR'));
    }
    return { name: words.join(' ').trim(), tack: [...new Set(tack)] };
  }

  // TJK result tables append the tack legend to the horse-name cell
  // ("SECRET STORM(3) KG Kapalı gözlük ... ifade eder."). Keep only the name so the
  // result can be matched with the program bulletin and stored under a clean name.
  const TACK_NOTE_PATTERN = /\bifade\s+eder\b|\bkapali\s+gozluk\b|\bdilinin\s+baglanacagini\b|\bring\s+mahalinden\b|\bkulaklik\s+takilacagini\b/;

  function stripTackNotes(value) {
    const text = String(value || '')
      .replace(/\s+/g, ' ')
      .replace(/\bt\s*\d[\d.,]*\s*TL\b/gi, ' ')
      .replace(/\b\d[\d.,]*\s*TL\b/gi, ' ')
      // TJK "satılık" işareti (₺) metne tek başına "t" olarak düşer; at adının
      // parçası değildir ve arşiv eşleşmesini bozar.
      .replace(/\s+[t₺](?=\s|$)/gi, ' ')
      // Sayfa kopyasında satılık at "(Satılık)" olarak yazılır; ad ve takı kodları
      // bu ek yüzünden ayrıştırılamıyordu. Parantez zorunlu: "SATILIK" adın
      // parçası olabilir.
      .replace(/\s*[(\[]\s*sat[ıi]l[ıi]k\s*[)\]]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const match = TACK_NOTE_PATTERN.exec(fold(text));
    if (!match) return text;
    return text.slice(0, match.index).replace(/[\s,;/+-]+$/, '').trim();
  }

  function cleanRunnerName(value) {
    return stripMarkup(value)
      .replace(/^\s*#?\s*\d{1,2}\s*[-–.)]\s*/, ' ')
      .replace(/\s*\(\d{1,2}\)\s*/g, ' ')
      // The scratch marker is stripped only as a prefix, as a bracketed note or as a trailing
      // word. A bare "KOŞMAZ" inside a name ("KOŞMAZ AT") is part of the name and must survive.
      .replace(/^\s*[(\[]?\s*(?:koşmaz|kosmaz|scratched)\s*[)\]]?\s*[-–—:]?\s*/i, ' ')
      .replace(/\s*[(\[]\s*(?:koşmaz|kosmaz|scratched)\s*[)\]]\s*/gi, ' ')
      .replace(/\s+(?:koşmaz|kosmaz|scratched)\s*$/i, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Some result sources print the pedigree inside the horse-name cell
  // ("AT ADI KG SK (5) BABA - ANNE") and have no separate origin column. Split it so the
  // stored name stays identical to the program bulletin; otherwise the result can never
  // be matched with the saved prediction.
  const NAME_CELL_TACK = new Set([...TACK_CODES, 'D']);
  function splitNameCellOrigin(value) {
    const text = stripMarkup(value).trim();
    const match = text.match(/^(.*?)\s+([^\s()]+)\s*[-–—]\s*([^\s].*)$/);
    if (!match) return null;
    const [, beforeDash, lastWord, damPart] = match;
    if (!beforeDash.trim() || !/[a-zçğıöşü]/i.test(damPart)) return null;
    const tokens = beforeDash.split(/\s+/);
    const cleanOrigin = (parts) => parts.join(' ').replace(/\(\d{1,2}\)/g, ' ').replace(/\s+/g, ' ').trim();
    let tackIndex = -1;
    for (let index = tokens.length - 1; index >= 0; index -= 1) {
      if (NAME_CELL_TACK.has(tokens[index].toLocaleUpperCase('tr-TR'))) { tackIndex = index; break; }
    }
    if (tackIndex >= 0 && tackIndex < tokens.length - 1) {
      const nameTokens = tokens.slice(0, tackIndex + 1);
      while (nameTokens.length > 1 && NAME_CELL_TACK.has(nameTokens.at(-1).toLocaleUpperCase('tr-TR'))) nameTokens.pop();
      const origin = cleanOrigin([...tokens.slice(tackIndex + 1), lastWord, '-', damPart]);
      if (nameTokens.length && /[a-zçğıöşü]/i.test(origin)) return { name: nameTokens.join(' '), origin };
    }
    if (!/[a-zçğıöşü]/i.test(lastWord) || tokens.length < 2) return null;
    return { name: tokens.slice(0, -1).join(' '), origin: cleanOrigin([lastWord, '-', damPart]) };
  }

  function parseMargin(value) {
    const text = String(value || '').trim();
    const fraction = text.match(/^(\d+)?\s*(\d+)\s*\/\s*(\d+)/);
    if (fraction) {
      const whole = Number(fraction[1] || 0);
      const numerator = Number(fraction[2]);
      const denominator = Number(fraction[3]);
      return denominator > 0 ? whole + numerator / denominator : null;
    }
    return parseNumber(text);
  }

  function raceStatusFromText(value) {
    const text = fold(value);
    if (/\b(?:sonuc(?:lari|lu|landi)?|kosuldu|tamamlandi|bitti|finished|results?)\b/.test(text)) return 'finished';
    if (/\b(?:canli|devam(?: ediyor| eden)?|kosuyor|running|in progress)\b/.test(text)) return 'in-progress';
    return 'scheduled';
  }

  const RACECOURSES = ['Adana', 'Ankara', 'Antalya', 'Bursa', 'Diyarbakır', 'Elazığ', 'İstanbul', 'İzmir', 'Kocaeli', 'Şanlıurfa'];
  const COUNTRIES = [
    { code: 'TR', name: 'Türkiye', aliases: ['turkiye', 'turkey', 'tr'] },
    { code: 'DE', name: 'Almanya', aliases: ['almanya', 'germany', 'deutschland', 'de'] },
    { code: 'GB', name: 'Birleşik Krallık', aliases: ['birlesik krallik', 'united kingdom', 'great britain', 'uk', 'gb', 'england', 'scotland', 'wales'] },
    { code: 'IE', name: 'İrlanda', aliases: ['irlanda', 'ireland', 'ie'] },
    { code: 'FR', name: 'Fransa', aliases: ['fransa', 'france', 'fr'] },
    { code: 'US', name: 'ABD', aliases: ['abd', 'united states', 'usa', 'us'] },
    { code: 'HK', name: 'Hong Kong', aliases: ['hong kong', 'hk'] },
    { code: 'AE', name: 'Birleşik Arap Emirlikleri', aliases: ['birlesik arap emirlikleri', 'united arab emirates', 'uae', 'ae'] },
    { code: 'SA', name: 'Suudi Arabistan', aliases: ['suudi arabistan', 'saudi arabia', 'sa'] },
    { code: 'QA', name: 'Katar', aliases: ['katar', 'qatar', 'qa'] },
    { code: 'AU', name: 'Avustralya', aliases: ['avustralya', 'australia', 'au'] },
    { code: 'JP', name: 'Japonya', aliases: ['japonya', 'japan', 'jp'] },
    { code: 'ZA', name: 'Güney Afrika', aliases: ['guney afrika', 'south africa', 'za'] },
    { code: 'AR', name: 'Arjantin', aliases: ['arjantin', 'argentina'] },
    { code: 'CL', name: 'Şili', aliases: ['sili', 'chile'] },
    { code: 'SG', name: 'Singapur', aliases: ['singapur', 'singapore', 'sg'] },
    { code: 'MY', name: 'Malezya', aliases: ['malezya', 'malaysia', 'my'] },
    { code: 'CA', name: 'Kanada', aliases: ['kanada', 'canada', 'ca'] },
    { code: 'IT', name: 'İtalya', aliases: ['italya', 'italy', 'it'] },
    { code: 'ES', name: 'İspanya', aliases: ['ispanya', 'spain', 'es'] },
    { code: 'NL', name: 'Hollanda', aliases: ['hollanda', 'netherlands', 'nl'] },
    { code: 'NZ', name: 'Yeni Zelanda', aliases: ['yeni zelanda', 'new zealand', 'nz'] }
  ];
  const FOREIGN_VENUES = [
    { city: 'Dortmund', countryCode: 'DE', aliases: ['dortmund'] },
    { city: 'Baden-Baden', countryCode: 'DE', aliases: ['baden baden'] },
    { city: 'Hamburg', countryCode: 'DE', aliases: ['hamburg'] },
    { city: 'Ascot', countryCode: 'GB', aliases: ['ascot'] },
    { city: 'Kempton Park', countryCode: 'GB', aliases: ['kempton park', 'kempton'] },
    { city: 'Sandown', countryCode: 'GB', aliases: ['sandown'] },
    { city: 'Doncaster', countryCode: 'GB', aliases: ['doncaster'] },
    { city: 'Ayr', countryCode: 'GB', aliases: ['ayr racecourse'] },
    { city: 'Goodwood', countryCode: 'GB', aliases: ['goodwood'] },
    { city: 'Haydock', countryCode: 'GB', aliases: ['haydock'] },
    { city: 'Newmarket', countryCode: 'GB', aliases: ['newmarket'] },
    { city: 'Epsom', countryCode: 'GB', aliases: ['epsom'] },
    { city: 'York', countryCode: 'GB', aliases: ['york racecourse'] },
    { city: 'Cheltenham', countryCode: 'GB', aliases: ['cheltenham'] },
    { city: 'Curragh', countryCode: 'IE', aliases: ['curragh'] },
    { city: 'Leopardstown', countryCode: 'IE', aliases: ['leopardstown'] },
    { city: 'Longchamp', countryCode: 'FR', aliases: ['longchamp'] },
    { city: 'Chantilly', countryCode: 'FR', aliases: ['chantilly'] },
    { city: 'Deauville', countryCode: 'FR', aliases: ['deauville'] },
    { city: 'Vincennes', countryCode: 'FR', aliases: ['vincennes'] },
    { city: 'ParisLongchamp', countryCode: 'FR', aliases: ['paris longchamp', 'parislongchamp'] },
    { city: 'Saint-Cloud', countryCode: 'FR', aliases: ['saint cloud', 'saintcloud'] },
    { city: 'Auteuil', countryCode: 'FR', aliases: ['auteuil'] },
    { city: 'Cagnes-sur-Mer', countryCode: 'FR', aliases: ['cagnes sur mer', 'cagnessurmer'] },
    { city: 'Maisons-Laffitte', countryCode: 'FR', aliases: ['maisons laffitte', 'maisonslaffitte'] },
    { city: 'Compiègne', countryCode: 'FR', aliases: ['compiegne'] },
    { city: 'Fontainebleau', countryCode: 'FR', aliases: ['fontainebleau'] },
    { city: 'Pau', countryCode: 'FR', aliases: ['pau'] },
    { city: 'Toulouse', countryCode: 'FR', aliases: ['toulouse'] },
    { city: 'Marseille-Borély', countryCode: 'FR', aliases: ['marseille borely', 'marseille'] },
    { city: 'Lyon-Parilly', countryCode: 'FR', aliases: ['lyon parilly', 'lyon'] },
    { city: 'Nantes', countryCode: 'FR', aliases: ['nantes'] },
    { city: 'Strasbourg', countryCode: 'FR', aliases: ['strasbourg'] },
    { city: 'Bordeaux-Le Bouscat', countryCode: 'FR', aliases: ['bordeaux le bouscat', 'bordeaux'] },
    { city: 'Caen', countryCode: 'FR', aliases: ['caen'] },
    { city: 'Enghien', countryCode: 'FR', aliases: ['enghien'] },
    { city: 'Vichy', countryCode: 'FR', aliases: ['vichy'] },
    { city: 'Clairefontaine', countryCode: 'FR', aliases: ['clairefontaine'] },
    { city: 'Pornichet', countryCode: 'FR', aliases: ['pornichet'] },
    { city: 'Le Croisé-Laroche', countryCode: 'FR', aliases: ['le croise laroche', 'croise laroche'] },
    { city: 'Le Mans', countryCode: 'FR', aliases: ['le mans'] },
    { city: 'Angers', countryCode: 'FR', aliases: ['angers'] },
    { city: 'La Teste-de-Buch', countryCode: 'FR', aliases: ['la teste de buch', 'la teste'] },
    { city: 'Mont-de-Marsan', countryCode: 'FR', aliases: ['mont de marsan'] },
    { city: 'Tarbes', countryCode: 'FR', aliases: ['tarbes'] },
    { city: 'Graignes', countryCode: 'FR', aliases: ['graignes'] },
    { city: 'Cabourg', countryCode: 'FR', aliases: ['cabourg'] },
    { city: 'Reims', countryCode: 'FR', aliases: ['reims'] },
    { city: 'Moulins', countryCode: 'FR', aliases: ['moulins'] },
    { city: 'Salon-de-Provence', countryCode: 'FR', aliases: ['salon de provence'] },
    { city: 'Meydan', countryCode: 'AE', aliases: ['meydan'] },
    { city: 'Sha Tin', countryCode: 'HK', aliases: ['sha tin'] },
    { city: 'Happy Valley', countryCode: 'HK', aliases: ['happy valley'] },
    { city: 'Tokyo', countryCode: 'JP', aliases: ['tokyo racecourse'] },
    { city: 'Kyoto', countryCode: 'JP', aliases: ['kyoto racecourse'] },
    { city: 'Churchill Downs', countryCode: 'US', aliases: ['churchill downs'] },
    { city: 'Santa Anita', countryCode: 'US', aliases: ['santa anita'] },
    { city: 'Saratoga', countryCode: 'US', aliases: ['saratoga race course'] },
    { city: 'Keeneland', countryCode: 'US', aliases: ['keeneland'] },
    { city: 'Flemington', countryCode: 'AU', aliases: ['flemington'] },
    { city: 'Cranbourne', countryCode: 'AU', aliases: ['cranbourne'] },
    { city: 'Toowoomba', countryCode: 'AU', aliases: ['toowoomba'] },
    { city: 'Kenilworth', countryCode: 'ZA', aliases: ['kenilworth'] },
    { city: 'San Isidro', countryCode: 'AR', aliases: ['san isidro'] },
    { city: 'Palermo', countryCode: 'AR', aliases: ['palermo'] },
    { city: 'Hipódromo Chile', countryCode: 'CL', aliases: ['hipodromo chile'] },
    { city: 'Club Hípico', countryCode: 'CL', aliases: ['club hipico'] },
    { city: 'Newcastle', countryCode: 'GB', aliases: ['newcastle'] },
    { city: 'Belmont Park', countryCode: 'US', aliases: ['belmont park'] },
    { city: 'Gulfstream Park', countryCode: 'US', aliases: ['gulfstream park'] },
    { city: 'Fair Grounds', countryCode: 'US', aliases: ['fair grounds'] },
    { city: 'Oaklawn Park', countryCode: 'US', aliases: ['oaklawn park'] },
    { city: 'Penn National', countryCode: 'US', aliases: ['penn national'] },
    { city: 'Turfway Park', countryCode: 'US', aliases: ['turfway park'] },
    { city: 'Charles Town', countryCode: 'US', aliases: ['charles town'] },
    { city: 'Selangor', countryCode: 'MY', aliases: ['selangor turf club'] },
    { city: 'Wolverhampton', countryCode: 'GB', aliases: ['wolverhampton'] },
    { city: 'Lingfield', countryCode: 'GB', aliases: ['lingfield'] },
    { city: 'Chelmsford City', countryCode: 'GB', aliases: ['chelmsford city', 'chelmsford'] },
    { city: 'Catterick', countryCode: 'GB', aliases: ['catterick'] },
    { city: 'Ripon', countryCode: 'GB', aliases: ['ripon'] },
    { city: 'Thirsk', countryCode: 'GB', aliases: ['thirsk'] },
    { city: 'Beverley', countryCode: 'GB', aliases: ['beverley'] },
    { city: 'Redcar', countryCode: 'GB', aliases: ['redcar'] },
    { city: 'Windsor', countryCode: 'GB', aliases: ['windsor racecourse', 'windsor'] },
    { city: 'Salisbury', countryCode: 'GB', aliases: ['salisbury'] },
    { city: 'Brighton', countryCode: 'GB', aliases: ['brighton racecourse', 'brighton'] },
    { city: 'Leicester', countryCode: 'GB', aliases: ['leicester'] },
    { city: 'Nottingham', countryCode: 'GB', aliases: ['nottingham'] },
    { city: 'Southwell', countryCode: 'GB', aliases: ['southwell'] },
    { city: 'Aintree', countryCode: 'GB', aliases: ['aintree'] },
    { city: 'Carlisle', countryCode: 'GB', aliases: ['carlisle'] },
    { city: 'Musselburgh', countryCode: 'GB', aliases: ['musselburgh'] },
    { city: 'Hamilton Park', countryCode: 'GB', aliases: ['hamilton park'] },
    { city: 'Mahoning Valley', countryCode: 'US', aliases: ['mahoning valley'] },
    { city: 'Del Mar', countryCode: 'US', aliases: ['del mar'] },
    { city: 'Monmouth Park', countryCode: 'US', aliases: ['monmouth park'] },
    { city: 'Pimlico', countryCode: 'US', aliases: ['pimlico'] },
    { city: 'Laurel Park', countryCode: 'US', aliases: ['laurel park'] },
    { city: 'Aqueduct', countryCode: 'US', aliases: ['aqueduct'] },
    { city: 'Tampa Bay Downs', countryCode: 'US', aliases: ['tampa bay downs'] },
    { city: 'Remington Park', countryCode: 'US', aliases: ['remington park'] },
    { city: 'Lone Star Park', countryCode: 'US', aliases: ['lone star park'] },
    { city: 'Sam Houston', countryCode: 'US', aliases: ['sam houston'] },
    { city: 'Ellis Park', countryCode: 'US', aliases: ['ellis park'] },
    { city: 'Colonial Downs', countryCode: 'US', aliases: ['colonial downs'] },
    { city: 'Golden Gate Fields', countryCode: 'US', aliases: ['golden gate fields'] },
    { city: 'Los Alamitos', countryCode: 'US', aliases: ['los alamitos'] },
    { city: 'Woodbine', countryCode: 'CA', aliases: ['woodbine'] },
    { city: 'Fort Erie', countryCode: 'CA', aliases: ['fort erie'] },
    { city: 'Greyville', countryCode: 'ZA', aliases: ['greyville'] },
    { city: 'Turffontein', countryCode: 'ZA', aliases: ['turffontein'] },
    { city: 'Durbanville', countryCode: 'ZA', aliases: ['durbanville'] },
    { city: 'Fairview', countryCode: 'ZA', aliases: ['fairview racecourse'] },
    { city: 'Scottsville', countryCode: 'ZA', aliases: ['scottsville'] },
    { city: 'Randwick', countryCode: 'AU', aliases: ['randwick'] },
    { city: 'Rosehill', countryCode: 'AU', aliases: ['rosehill'] },
    { city: 'Caulfield', countryCode: 'AU', aliases: ['caulfield'] },
    { city: 'Moonee Valley', countryCode: 'AU', aliases: ['moonee valley'] },
    { city: 'Eagle Farm', countryCode: 'AU', aliases: ['eagle farm'] },
    { city: 'Doomben', countryCode: 'AU', aliases: ['doomben'] },
    { city: 'Morphettville', countryCode: 'AU', aliases: ['morphettville'] },
    { city: 'Jebel Ali', countryCode: 'AE', aliases: ['jebel ali'] },
    { city: 'La Plata', countryCode: 'AR', aliases: ['la plata'] }
  ];
  // Distinctive surfaces used only to disambiguate a race card when the bulletin
  // header lists several possible racecourses (for example TJK navigation tabs).
  const VENUE_SURFACE_HINTS = new Map([
    ['Turfway Park', ['tapeta']],
    ['Newcastle', ['tapeta']]
  ]);
  const TURKISH_MONTHS = new Map([
    ['ocak', 1], ['subat', 2], ['mart', 3], ['nisan', 4], ['mayis', 5], ['haziran', 6],
    ['temmuz', 7], ['agustos', 8], ['eylul', 9], ['ekim', 10], ['kasim', 11], ['aralik', 12]
  ]);
  const ENGLISH_MONTHS = new Map([
    ['january', 1], ['jan', 1], ['february', 2], ['feb', 2], ['march', 3], ['mar', 3],
    ['april', 4], ['apr', 4], ['may', 5], ['june', 6], ['jun', 6], ['july', 7], ['jul', 7],
    ['august', 8], ['aug', 8], ['september', 9], ['sep', 9], ['october', 10], ['oct', 10],
    ['november', 11], ['nov', 11], ['december', 12], ['dec', 12]
  ]);

  function makeIsoDate(year, month, day) {
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function parseDateFromLine(value) {
    const line = fold(value);
    const iso = line.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
    if (iso) return makeIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    const numeric = line.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/);
    if (numeric) {
      const year = Number(numeric[3]) < 100 ? 2000 + Number(numeric[3]) : Number(numeric[3]);
      return makeIsoDate(year, Number(numeric[2]), Number(numeric[1]));
    }
    const monthPattern = [...TURKISH_MONTHS.keys()].join('|');
    const dayFirst = line.match(new RegExp(`\\b(\\d{1,2})\\s+(${monthPattern})\\s+(\\d{4})\\b`));
    if (dayFirst) return makeIsoDate(Number(dayFirst[3]), TURKISH_MONTHS.get(dayFirst[2]), Number(dayFirst[1]));
    const monthFirst = line.match(new RegExp(`\\b(${monthPattern})\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`));
    if (monthFirst) return makeIsoDate(Number(monthFirst[3]), TURKISH_MONTHS.get(monthFirst[1]), Number(monthFirst[2]));
    const englishMonthPattern = [...ENGLISH_MONTHS.keys()].join('|');
    const englishDayFirst = line.match(new RegExp(`\\b(\\d{1,2})\\s+(${englishMonthPattern})\\s+(\\d{4})\\b`));
    if (englishDayFirst) return makeIsoDate(Number(englishDayFirst[3]), ENGLISH_MONTHS.get(englishDayFirst[2]), Number(englishDayFirst[1]));
    const englishMonthFirst = line.match(new RegExp(`\\b(${englishMonthPattern})\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`));
    if (englishMonthFirst) return makeIsoDate(Number(englishMonthFirst[3]), ENGLISH_MONTHS.get(englishMonthFirst[1]), Number(englishMonthFirst[2]));
    return null;
  }

  function parseCountry(value) {
    const normalized = fold(value).replace(/[^a-z0-9]+/g, ' ').trim();
    return COUNTRIES.find((country) => country.aliases.some((alias) => {
      const token = fold(alias).replace(/[^a-z0-9]+/g, ' ').trim();
      return new RegExp(`(^|[^a-z0-9])${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(normalized);
    })) || null;
  }

  function humanizeRaceText(value) {
    return String(value || '')
      .replace(/([a-zçğıöşü])([A-ZÇĞİÖŞÜ])/g, '$1 $2')
      .replace(/([A-ZÇĞİÖŞÜ])([A-ZÇĞİÖŞÜ][a-zçğıöşü])/g, '$1 $2')
      .replace(/(\d)([A-ZÇĞİÖŞÜ][a-zçğıöşü])/g, '$1 $2')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // TJK koşu başlığı saatle bitişik gelir ("1. Koşu 14.00ŞARTLI 1 , 1200 Kum") ve sınıf adının
  // önüne "--:--" (handikap ilan saati yer tutucusu) basar. `race.type` bu yüzden ham başlık
  // metni değil, tek bir kanonik sınıf etiketi olmalıdır: ŞARTLI 1, MAIDEN, HANDİKAP 14, KV-7 …
  // Eşleşme bulunamazsa "AÇIK" yazılır; hiçbir koşuda `race.type` boş kalmaz.
  const RACE_CLASS_RULES = [
    { key: 'MAIDEN', pattern: /\bmaiden\b|\bbakire\b/, numbered: null },
    { key: 'ŞARTLI', pattern: /\bsartli\b/, numbered: /\bsartli\s*[-/]?\s*(\d{1,2})/ },
    { key: 'HANDİKAP', pattern: /\bhandikap\b|\bhandicap\b/, numbered: /\b(?:handikap|handicap)\s*[-/]?\s*(\d{1,2})/ },
    // TJK grup koşusunu "G 1", "G 3/DHT" yazar.
    { key: 'GRUP', pattern: /\bgrup\b|\bgroup\b|\bg\s?[1-3]\b/, numbered: /\b(?:grup|group|g)\s*[-/]?\s*(\d{1,2})/ },
    { key: 'KV', pattern: /\bkv\b/, numbered: /\bkv\s*[-/]?\s*(\d{1,2})/ },
    { key: 'SATIŞ', pattern: /\bsatis\b|\bclaiming\b/, numbered: /\b(?:satis|claiming)\s*[-/]?\s*(\d{1,2})/ }
  ];

  function canonicalRaceType(value) {
    // TJK saati sınıf adına BİTİŞİK basar ("14.00ŞARTLI 1"): fold sonrası "14.00sartli" olur ve
    // `\bsartli\b` sözcük sınırı bulamaz. Rakam→harf sınırına boşluk koyarak ayırırız.
    const normalized = fold(value)
      .replace(/(\d)(?=[a-z])/g, '$1 ')
      .replace(/[()]/g, ' ');
    if (!normalized.trim()) return null;
    for (const rule of RACE_CLASS_RULES) {
      if (!rule.pattern.test(normalized)) continue;
      const numbered = rule.numbered ? normalized.match(rule.numbered) : null;
      if (!numbered) return rule.key;
      return rule.key === 'KV' ? `KV-${numbered[1]}` : `${rule.key} ${numbered[1]}`;
    }
    if (/\bacik\b|\bopen\b/.test(normalized)) return 'AÇIK';
    return null;
  }

  // Başlıktaki saat yer tutucusunu ("--:--") ve "devam" ekini temizler; sınıf adı kalmıyorsa
  // (ör. yalnız "1800 Çim") görünen başlık korunur ama `race.type` kanonik etiketten gelir.
  function cleanRaceTitle(value) {
    return humanizeRaceText(String(value || '')
      .replace(/^\s*(?:--?[:.]--?|--?\d{1,2}[:.]\d{2})\s*/, '')
      .replace(/\(\s*devam\s*\)/gi, '')
      .replace(/\s+/g, ' ')
      .trim());
  }

  function parseRaceDistanceSurface(detail) {
    const text = String(detail || '')
      .replace(/\b\d{4}-\d{1,2}-\d{1,2}\b/g, ' ')
      .replace(/\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/g, ' ');
    const metricMatches = [...text.matchAll(/(?<!\d)(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?|\d{1,2}\s+\d{3}|\d{3,4})(?![.,\d])(?:\s*m(?:et(?:er|re)s?)?)?\b/gi)];
    // Birimi yazılı sayı önce gelir: "HANDİKAP 47-150 … 1400m" başlığında puan aralığı mesafe sanılıyordu.
    const withUnit = metricMatches.filter((match) => /m(?:et(?:er|re)s?)?$/i.test(match[0]));
    const metricDistances = (withUnit.length ? withUnit : metricMatches)
      .map((match) => {
        const raw = match[1];
        const value = /^\d{1,3}(?:[.,]\d{3})+$/.test(raw) ? Number(raw.replace(/[.,]/g, '')) : parseNumber(raw);
        return Math.round(value);
      })
      .filter((distance) => Number.isFinite(distance) && distance >= 100 && distance <= 5000);
    const furlongs = text.match(/(?<!\d)(\d+(?:[.,]\d+)?)\s*(?:f|furlongs?)\b/i);
    const distance = metricDistances.length
      ? metricDistances[0]
      : furlongs ? Math.round(Number(furlongs[1].replace(',', '.')) * 201.168) : null;
    const normalized = fold(detail);
    const surface = /\b(?:all weather|all-weather|synthetic|polytrack|tapeta|sentetik|aw)\b/.test(normalized)
      ? 'Sentetik'
      : /\b(?:turf|grass|cim)\b/.test(normalized)
        ? 'Çim'
        : /\b(?:dirt|sand|kum)\b/.test(normalized) ? 'Kum' : 'Belirtilmedi';
    return { distance: Number.isFinite(distance) && distance > 0 ? distance : null, surface };
  }

  function parseBulletinVenues(text) {
    const lines = String(text || '').replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, '').split(/\r?\n/);
    const firstRaceIndex = lines.findIndex((line) => /^\s*\d{1,2}\.\s*(?:Koşu|Kosu|Race)\b/i.test(line));
    const headerLines = lines.slice(0, firstRaceIndex < 0 ? 30 : firstRaceIndex).slice(0, 30);
    const normalizedCourses = RACECOURSES.map((name) => ({ name, normalized: fold(name) }));
    const venues = [];
    const seen = new Set();
    const add = (city, countryCode) => {
      const key = `${fold(city)}|${countryCode}`;
      if (!city || seen.has(key)) return;
      seen.add(key);
      const country = COUNTRIES.find((entry) => entry.code === countryCode);
      venues.push({ city, country: country?.name || '', countryCode });
    };
    for (const line of headerLines) {
      const turkish = normalizedCourses.find((course) => new RegExp(`(^|[^a-z0-9])${course.normalized}([^a-z0-9]|$)`).test(fold(line)));
      if (turkish) add(turkish.name, 'TR');
      const foreign = FOREIGN_VENUES.find((course) => course.aliases.some((alias) => {
        const token = fold(alias).replace(/[^a-z0-9]+/g, ' ').trim();
        const normalized = fold(line).replace(/[^a-z0-9]+/g, ' ').trim();
        return new RegExp(`(^|[^a-z0-9])${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(normalized);
      }));
      if (foreign) add(foreign.city, foreign.countryCode);
    }
    return venues;
  }

  function raceCardSection(text) {
    const lines = String(text || '').replace(/\u00a0/g, ' ').split(/\r?\n/);
    const firstRaceIndex = lines.findIndex((line) => /^\s*\d{1,2}\.\s*(?:Koşu|Kosu|Race)\b/i.test(line));
    return lines.slice(firstRaceIndex < 0 ? 0 : firstRaceIndex).join('\n');
  }

  function inferVenueFromRaceCard(text, venues) {
    if (!venues.length) return null;
    const card = raceCardSection(text);
    if (!card) return null;
    // Fold before matching: TJK writes "İkramiye:" with a Turkish capital İ, which
    // does not match /ikramiye/i because JavaScript case folding maps İ to i + combining dot.
    const normalized = fold(card);
    const prizeSection = normalized.match(/(?:ikramiye|odul|prize)[\s\S]{0,400}/)?.[0] || '';
    // TJK prints the prize amount with a compact "t" (Türk Lirası) suffix, e.g.
    // "1.)545.000 t2.)218.000 t". Without this a domestic card has no detected
    // currency, so a foreign navigation track can be picked by mistake below.
    const currency = /\$/.test(prizeSection) ? '$'
      : /£/.test(prizeSection) ? '£'
        : /€/.test(prizeSection) ? '€'
          : /(?:₺|\btl\b)/.test(prizeSection) ? 'TL'
            : /\d[\d.,]*\s*t(?=\s*\d)/.test(prizeSection) ? 'TL' : '';
    const currencyCountries = currency === '$' ? ['US', 'CA', 'AU', 'HK', 'SG', 'MY', 'NZ']
      : currency === '£' ? ['GB', 'IE']
        : currency === '€' ? ['FR', 'DE', 'IE', 'BE', 'IT', 'ES']
          : currency === 'TL' ? ['TR'] : null;
    let candidates = currencyCountries
      ? venues.filter((venue) => currencyCountries.includes(venue.countryCode))
      : [...venues];
    if (!candidates.length) return null;
    const surface = /\b(?:tapeta|sentetik|synthetic|all weather|all-weather)\b/.test(normalized) ? 'tapeta'
      : /\b(?:polytrack|psf)\b/.test(normalized) ? 'polytrack'
        : /\b(?:dirt|kum|sand)\b/.test(normalized) ? 'dirt'
          : /\b(?:turf|cim|grass)\b/.test(normalized) ? 'turf' : '';
    // A surface hint may only break ties inside a trustworthy candidate set. Turkish tracks
    // also run on Sentetik (Tapeta), so on a mixed Turkish/foreign navigation list without a
    // detected currency the hint would promote a foreign track (e.g. Turfway Park) onto a
    // domestic card. Only use it when the currency narrowed the list, or when every candidate
    // is already foreign.
    const hasTurkishCandidate = candidates.some((venue) => venue.countryCode === 'TR');
    if (surface && (currencyCountries || !hasTurkishCandidate)) {
      const matched = candidates.filter((venue) => (VENUE_SURFACE_HINTS.get(venue.city) || []).includes(surface));
      if (matched.length === 1) return matched[0];
      if (matched.length > 1) candidates = matched;
    }
    return candidates.length === 1 ? candidates[0] : null;
  }

  // Header labels are folded before comparison so Turkish capitals (HİPODROM, ŞEHİR,
  // ÜLKE, YARIŞ YERİ) match their lowercase forms. The value keeps its original casing.
  const HEADER_LABELS = {
    venue: new Set(['racecourse', 'hipodrom', 'hipodromu', 'venue', 'track', 'city', 'sehir', 'il', 'yaris yeri']),
    country: new Set(['country', 'nation', 'ulke']),
    courseConfig: new Set(['course configuration', 'course config', 'track configuration', 'track config', 'pist konfigurasyonu', 'pist duzeni', 'course konfigurasyonu', 'track konfigurasyonu'])
  };

  function labeledHeaderValue(line, labels) {
    const text = String(line || '').replace(/^\s*[>#*|]+\s*/, '');
    const match = text.match(/^([^:：-]{1,60}?)\s*[:：-]\s*(.+?)\s*$/);
    if (!match) return '';
    const label = fold(match[1]).replace(/\s+/g, ' ');
    return labels.has(label) ? match[2].replace(/[*_`]+$/, '').trim() : '';
  }

  // Hipodrom çözümü TEK KAYNAK: lib/active-track.js "1. Koşu" satırının üstündeki bloğu okur ve
  // üst menüdeki diğer pistleri eler. Burada yalnız köprü kurulur (parser bu modülü import etmez);
  // modül yoksa/hata verirse aşağıdaki sezgisel yol aynen korunur.
  function resolveActiveVenue(text, venues) {
    let track = null;
    try {
      if (typeof require === 'function') track = require('./lib/active-track');
      else if (typeof globalThis !== 'undefined') track = globalThis.RaceActiveTrack;
    } catch (error) {
      track = null;
    }
    if (!track || typeof track.resolve !== 'function') return null;
    try {
      const active = track.resolve(text, { venues });
      if (!active || !active.city) return null;
      // Yalnız "toplantı satırı" kabul edilir: tarih, yıl veya ülke eki taşımalı. Aksi halde
      // başlıkta art arda yazılmış çıplak pist adları (Karma kartı) tek pist gibi okunurdu.
      const line = String(active.line || '');
      const meetingLine = /\d{1,2}[./]\d{1,2}[./]\d{2,4}|\b(?:19|20)\d{2}\b|\d{1,2}[:.]\d{2}/.test(line)
        || /\(\s*(?:\d+\.\s*Y\.?\s*G\.?|YD\s*\d+)\s*\)/i.test(line)
        || /\((?:ARG|USA|GB|FR|BRZ|BRA|URU|CHI|SAF|AUS|IRE|GER|ITY|CAN|JPN|NZ|PER|COL|MEX|SWE|DEN|NOR|POL|CZE|HUN|TUR)\)/i.test(line)
        || (active.countryCode && active.countryCode !== 'TR' && /\b(?:ABD|USA|İngiltere|Ingiltere|Fransa|Almanya|Kanada|Avustralya|Japonya|Arjantin|Şili|Sili|Dubai|Katar|Hong Kong|Singapur|Malezya|İtalya|Italya|İspanya|Ispanya|Hollanda|İrlanda|Irlanda|Güney Afrika|Guney Afrika)\b/i.test(line));
      return meetingLine ? active : null;
    } catch (error) {
      return null;
    }
  }

  function parseBulletinMetadata(text) {
    const lines = String(text || '').replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, '').split(/\r?\n/);
    const firstRaceIndex = lines.findIndex((line) => /^\s*\d{1,2}\.\s*(?:Koşu|Kosu|Race)\b/i.test(line));
    const headerLines = lines.slice(0, firstRaceIndex < 0 ? 30 : firstRaceIndex).slice(0, 30);
    const date = headerLines.map(parseDateFromLine).find(Boolean) || null;
    const explicitCountry = headerLines.map((line) => labeledHeaderValue(line, HEADER_LABELS.country)).find(Boolean);
    let country = explicitCountry ? parseCountry(explicitCountry) : null;

    const venueLine = headerLines.map((line) => labeledHeaderValue(line, HEADER_LABELS.venue)).find(Boolean) || '';
    const normalizedCourses = RACECOURSES.map((name) => ({ name, normalized: fold(name) }));
    const turkishCourseInLine = (line) => normalizedCourses.find((course) => new RegExp(`(^|[^a-z0-9])${course.normalized}([^a-z0-9]|$)`).test(fold(line))) || null;
    const foreignVenueInLine = (line) => FOREIGN_VENUES.find((course) => course.aliases.some((alias) => {
      const token = fold(alias).replace(/[^a-z0-9]+/g, ' ').trim();
      const normalized = fold(line).replace(/[^a-z0-9]+/g, ' ').trim();
      return new RegExp(`(^|[^a-z0-9])${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(normalized);
    })) || null;
    const venues = parseBulletinVenues(text);
    // Aktif pist bloğu (tek kaynak). Yalnız açık "Hipodrom:" etiketi ondan önce gelir; etiket
    // varsa kullanıcı/ayrıştırıcı zaten kesin konuşmuştur.
    const activeVenue = venueLine ? null : resolveActiveVenue(text, venues);
    let city = '';
    let venueCountry = null;
    if (venueLine) {
      const turkish = turkishCourseInLine(venueLine);
      const foreign = foreignVenueInLine(venueLine);
      city = turkish?.name || foreign?.city || venueLine.replace(/\s*\([^)]*\)\s*$/, '').trim();
      venueCountry = turkish
        ? COUNTRIES.find((entry) => entry.code === 'TR') || null
        : foreign ? COUNTRIES.find((entry) => entry.code === foreign.countryCode) || null : null;
    } else if (activeVenue && activeVenue.city) {
      city = activeVenue.city;
      venueCountry = COUNTRIES.find((entry) => entry.code === activeVenue.countryCode) || null;
    } else if (venues.length === 1) {
      city = venues[0].city;
      venueCountry = COUNTRIES.find((entry) => entry.code === venues[0].countryCode) || null;
    } else if (venues.length > 1) {
      // TJK headers list every racecourse as navigation. Picking the first one labels a
      // foreign race card as the first Turkish track. Only use a race-card inference;
      // otherwise leave the venue empty and let the user select it.
      const inferred = inferVenueFromRaceCard(text, venues);
      if (inferred) {
        city = inferred.city;
        venueCountry = COUNTRIES.find((entry) => entry.code === inferred.countryCode) || null;
      }
    } else {
      const venueMatch = headerLines
        .map((line) => ({ turkish: turkishCourseInLine(line), foreign: foreignVenueInLine(line) }))
        .find((match) => match.turkish || match.foreign);
      const turkishCity = venueMatch?.turkish?.name || '';
      const foreign = venueMatch?.foreign || null;
      city = turkishCity || foreign?.city || '';
      venueCountry = turkishCity
        ? COUNTRIES.find((entry) => entry.code === 'TR') || null
        : foreign ? COUNTRIES.find((entry) => entry.code === foreign.countryCode) || null : null;
    }
    if (!country && city) country = venueCountry || headerLines.map(parseCountry).find(Boolean) || null;
    const explicitCourseConfig = headerLines.map((line) => labeledHeaderValue(line, HEADER_LABELS.courseConfig)).find(Boolean) || '';
    const countryName = country?.name || (explicitCountry ? explicitCountry.trim() : '');
    return { date, city, country: countryName, countryCode: country?.code || '', venueConfig: explicitCourseConfig };
  }

  // Bültenin para birimi: yabancı kartların "İkramiye: 24.000 $" satırı ülke kodu okunamasa
  // bile kartın yurt dışı olduğunu gösterir (veri eksik modu için güvenli ikinci sinyal).
  function detectBulletinCurrency(text) {
    const folded = fold(text);
    const prize = folded.match(/(?:ikramiye|odul|prize)[\s\S]{0,400}/)?.[0] || '';
    const scan = (section) => (/\$/.test(section) ? '$'
      : /£/.test(section) ? '£'
        : /€/.test(section) ? '€'
          : /(?:₺|\btl\b)/.test(section) ? 'TL'
            : /\d[\d.,]*\s*t(?=\s*\d)/.test(section) ? 'TL' : '');
    const fromPrize = scan(prize);
    if (fromPrize) return fromPrize;
    // İkramiye satırı yoksa yalnızca döviz işaretlerine bakılır (TL varsayılanı uydurulmaz).
    if (/\$/.test(text)) return '$';
    if (/£/.test(text)) return '£';
    if (/€/.test(text)) return '€';
    return '';
  }

  function parseRaceConditions(text) {
    const lines = String(text || '').replace(/\u00a0/g, ' ').split(/\r?\n/).map(fold);
    const weatherMatch = lines.map((line) => line.match(/(?:hava durumu|hava)\s*[:：-]\s*(parcali bulutlu|az bulutlu|gunesli|acik|bulutlu|kapali|yagmurlu|saganak|sisli|ruzgarli|karli|kar yagisli)/)).find(Boolean);
    const trackMatch = lines.map((line) => line.match(/(?:pist durumu|pist zemini|hava\s*[/]\s*pist)\s*[:：-]?\s*(normal|islak|sulu|nemli|agir|hizli|yavas|cok agir)/)).find(Boolean);
    // Copied TJK program page: "Kum: Normal Hava: 6 C, Çok Bulutlu, Nem % 93" carries the surface,
    // the track condition and the weather in one line, none of which the labelled forms above read.
    const pageLine = lines.map((line) => line.match(/\b(kum|cim|sentetik|toprak)\s*[:：]\s*(normal|islak|sulu|nemli|agir|hizli|yavas|cok agir)\b/)).find(Boolean);
    const pageWeather = lines
      .map((line) => line.match(/\bhava\s*[:：]\s*([^|]{0,40}?)\b(parcali bulutlu|az bulutlu|cok bulutlu|bulutlu|gunesli|acik|kapali|yagmurlu|saganak|sisli|ruzgarli|kar yagisli|karli)\b/))
      .find(Boolean);
    const changeMatch = lines.map((line) => line.match(/(?:pist|zemin|yaris)\s+degisikligi\s*[:：-]\s*([^.!?]{2,120})/)).find(Boolean);
    return {
      weather: weatherMatch?.[1] || pageWeather?.[2] || '',
      trackCondition: trackMatch?.[1] || pageLine?.[2] || '',
      surfaceChange: changeMatch?.[1]?.trim() || ''
    };
  }

  const INLINE_RUNNER_CELL = /^(?:(\d{1,2})\.\s+)?(.+?)\s*\((?:(\d{1,2})|koşmaz|kosmaz)\)(.*)$/i;

  function parseInlineRunnerRow(cells, status) {
    if (cells.length < 3) return null;
    const match = cells[0].match(INLINE_RUNNER_CELL);
    if (!match) return null;
    const [, leadingNumber, rawName, printedNumberText, trailing] = match;
    const name = rawName.trim();
    if (!isUsableHorseName(name)) return null;
    const finished = status === 'finished';
    const printedNumber = printedNumberText ? Number(printedNumberText) : null;
    const origin = cells.slice(2).find((cell) => / [-–—] /.test(cell) && !/^(?:derece|gny|agf):/i.test(cell)) || '';
    const pedigree = parseOrigin(origin);
    const oddsCell = cells.find((cell) => /^gny:/i.test(cell)) || '';
    const agfCell = cells.find((cell) => /^agf:/i.test(cell)) || '';
    const agfValues = parseAgfValues(agfCell.replace(/^agf:\s*/i, ''));
    const scratched = /koşmaz|kosmaz|scratched/i.test(cells[0])
      || cells.some((cell) => /^\s*[(\[]?\s*(?:koşmaz|kosmaz|scratched)\s*[)\]]?\s*$/i.test(cell));
    const rank = finished && printedNumber ? printedNumber : 0;
    return {
      no: finished ? null : printedNumber,
      horseNumber: finished ? null : printedNumber,
      bulletinRowNumber: leadingNumber ? Number(leadingNumber) : null,
      parentheticalHorseNumber: finished ? null : printedNumber,
      name,
      sire: pedigree.sire,
      dam: pedigree.dam,
      damSire: pedigree.damSire,
      origin,
      age: '',
      weight: parseNumber(cells[1]),
      weightExtra: null,
      handicapPoints: null,
      programStartNumber: null,
      daysSinceLastRace: null,
      jockey: cells[2].trim(),
      trainer: '',
      form: '',
      agf: agfValues.at(-1) ?? null,
      agfPrevious: agfValues.length > 1 ? agfValues[0] : null,
      agfValues,
      odds: parseOdds(oddsCell.replace(/^gny:\s*/i, '')),
      oddsRaw: oddsCell.replace(/^gny:\s*/i, '').trim(),
      couplingGroup: '',
      tack: parseTack(trailing),
      margin: '',
      marginLengths: null,
      scratched,
      isScratched: scratched,
      rank: scratched ? 0 : rank
    };
  }

  function parseRacesDetailed(text, options = {}) {
    const races = [];
    const unreadableRaceNumbers = new Set();
    const suspiciousRowMerges = new Set();
    const shiftedRowRaces = new Set();
    const emptyRaceNumbers = [];
    const inferredRaceNumbers = [];
    const conditions = parseRaceConditions(text);
    const metadata = parseBulletinMetadata(text);
    const ekuriNotes = new Map();
    let current = null;
    let headers = null;
    let carriedHeaders = null;
    let headerlessTables = false;
    const createRace = (no, overrides = {}) => ({
      no,
      time: '',
      status: 'scheduled',
      title: 'Koşu',
      raceType: '',
      type: 'AÇIK',
      distance: null,
      surface: '',
      weather: conditions.weather,
      trackCondition: conditions.trackCondition,
      surfaceChange: conditions.surfaceChange,
      horses: [],
      ...overrides
    });

    let delimiterLost = false;
    const normalizedText = String(text || '').replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, '').replace(/(?<!\d)(?=\d{1,2}\.\s*(?:Koşu|Kosu|Race)(?![a-zçğıöşü]))/gi, '\n');
    const sourceLines = [];
    // TJK wraps the long trailing columns (Gny/AGF) onto the next line. Only a line that is
    // narrower than the row above it can be such a fragment: a line that carries as many cells
    // as the row above is a row of its own. A row whose first cell is a bare weight ("57\t…")
    // used to be swallowed by the row above, silently dropping the horse.
    const joinedLines = new Set();
    // A wrapped row is filled cell by cell. Text concatenation used to glue the wrapped value
    // onto the previous cell ("1.39.29\t1,65" → bestTime "1.39.29 1,65") and shift odds/AGF/St.
    const joinedCells = new Map();
    let lastRowCells = 0;
    let lastHeaderCells = 0;
    let lastRunnerLine = -1;
    for (const raw of normalizedText.split(/\r?\n/)) {
      const trimmed = raw.trim();
      const previous = sourceLines.at(-1);
      // Trailing tabs are empty cells, not padding: counting cells on the trimmed line would
      // make a row with empty trailing cells look like a wrapped fragment.
      const counted = raw.replace(/[ \u00a0]+$/, '');
      const fragment = counted ? splitCells(counted) : null;
      const fragmentCells = fragment ? fragment.length : 0;
      if (fragment) {
        const normalized = fragment.map(normalizeHeader);
        if (normalized.some(isHorseNameHeader) && normalized.some(isHorseNumberHeader)) {
          lastHeaderCells = fragment.length;
          lastRunnerLine = -1;
        }
      }
      const previousCells = previous ? (joinedCells.get(sourceLines.length - 1) || splitCells(previous)) : null;
      // A fragment that completes the header exactly is a wrapped row even when it starts with a
      // bare integer (St); otherwise only a value-looking fragment (odds, percent, dash) counts.
      const fragmentIsValueShaped = Array.isArray(fragment) && fragment.length > 0
        && fragment.every((cell) => /^(?:\d{1,3}(?:[.,]\d+)?|-|%\d+(?:\(\d+\))?|\d{1,2}\s*DS)$/i.test(String(cell).trim()));
      const completesHeader = Boolean(previousCells) && lastHeaderCells > 0
        && previousCells.length + fragmentCells === lastHeaderCells
        && fragmentIsValueShaped && isRunnerRowShape(previousCells);
      const valueFragmentStart = /^(?:\d{1,3}[.,]\d+|-|%\d+(?:\(\d+\))?)(?:\t|\||;|$)/.test(trimmed);
      if (trimmed && previous && fragmentCells < lastRowCells
        && /^\s*\d{1,2}\s*[\t|;]/.test(previous)
        && (valueFragmentStart || completesHeader)) {
        sourceLines[sourceLines.length - 1] = `${previous}\t${trimmed}`;
        // Cell filling applies only when the fragment completes the header width. A fragment that
        // belongs INSIDE the last cell (the second AGF line of a double-AGF card) must stay in that
        // cell, so it keeps the text behaviour and parseAgfValues reads both values.
        // A row that was itself text-joined inside a cell (long jockey/owner) no longer splits into
        // the same number of cells; filling on top of it would be off by one, so it keeps the text path.
        const previousWasTextJoined = joinedLines.has(sourceLines.length - 1) && !joinedCells.has(sourceLines.length - 1);
        const fillsHeaderCells = Array.isArray(previousCells) && previousCells.length
          && Array.isArray(fragment) && lastHeaderCells > 0 && !previousWasTextJoined
          && previousCells.length + fragment.length <= lastHeaderCells;
        if (fillsHeaderCells) {
          joinedCells.set(sourceLines.length - 1, previousCells.concat(fragment));
        }
        joinedLines.add(sourceLines.length - 1);
        continue;
      }
      // TJK also wraps inside a cell (a long jockey/owner name), so the rest of the row starts
      // with text, not a number. Join it back to the last incomplete runner row instead of
      // reading it as a second, unreadable row. A bare number is ambiguous (it can be the next
      // horse's N), so those fragments keep the stricter rule above.
      if (trimmed && fragment && lastHeaderCells && lastRunnerLine >= 0
        && !/^\d{1,3}$/.test(String(fragment[0] || '').trim())) {
        const runnerCells = splitCells(sourceLines[lastRunnerLine]) || [];
        if (runnerCells.length < lastHeaderCells
          && runnerCells.length + fragmentCells <= lastHeaderCells
          && isRunnerRowShape(runnerCells)) {
          sourceLines[lastRunnerLine] = `${sourceLines[lastRunnerLine]}\t${trimmed}`;
          joinedLines.add(lastRunnerLine);
          continue;
        }
      }
      sourceLines.push(raw);
      if (trimmed) {
        lastRowCells = Math.max(fragmentCells, 1);
        if (fragment && isRunnerRowShape(fragment)) lastRunnerLine = sourceLines.length - 1;
      }
    }
    for (let lineIndex = 0; lineIndex < sourceLines.length; lineIndex += 1) {
      const sourceLine = sourceLines[lineIndex];
      // Resmî CSV'de adı olan koşunun saati adından sonra, sınıfı ayrı hücrede gelir ("4. Kosu : ÖMER KAYA KOŞUSU
      // 14.30;KV-6;…"); sayfadaki düzene çevrilir, yoksa saat ada karışıyor ve sınıf okunmuyordu.
      const line = sourceLine.trim().replace(/^(\d{1,2}\.\s*Ko[sş]u\s*:)\s*(?!\d{1,2}[.:]\d{2}\s*;)([^;\s][^;]*?)\s+((?:[01]?\d|2[0-3])[.:][0-5]\d)\s*;\s*([^;]+);/i, '$1 $3 $2 /$4;');
      if (!line) continue;
      if ((line.match(/\d+\.\s*(?:Koşu|Kosu|Race)/gi) || []).length > 1) continue;
      const raceHeader = line.match(/^(\d+)\.\s*(?:Koşu|Kosu|Race)(?![a-zçğıöşü])\s*:?\s*(?:((?:[01]?\d|2[0-3])[.:][0-5]\d)(?!\d)\s*)?(.*)$/i);
      if (raceHeader) {
        if (current) {
          if (!current.horses.length) emptyRaceNumbers.push(current.no);
          races.push(current);
        }
        const rawTime = raceHeader[2] || '';
        const [hours, minutes] = rawTime.split(/[.:]/).map(Number);
        const timeIsValid = Boolean(rawTime) && hours <= 23 && minutes <= 59;
        const detail = humanizeRaceText(`${timeIsValid ? '' : rawTime} ${raceHeader[3] || ''}`.trim());
        const displayDetail = cleanRaceTitle(detail.replace(/^\s*\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\s*/, '').trim());
        const raceConditions = parseRaceDistanceSurface(detail);
        const rawTitle = displayDetail.split(/[;,]/).map((part) => part.trim()).find(Boolean) || 'Koşu';
        // Kanonik sınıf etiketi: başlıkta sınıf adı yoksa (ör. yalnız "1800 Çim") koşu türü
        // "AÇIK" olur; böylece `race.type` hiçbir TJK koşusunda boş kalmaz.
        const canonicalType = canonicalRaceType(rawTitle) || canonicalRaceType(detail) || 'AÇIK';
        const titleHasClass = Boolean(canonicalRaceType(rawTitle));
        const raceTitle = titleHasClass || canonicalType !== 'AÇIK' ? rawTitle : 'Açık';
        current = {
          no: Number(raceHeader[1]),
          time: timeIsValid ? rawTime : '',
          status: raceStatusFromText(detail) !== 'scheduled' ? raceStatusFromText(detail) : options.resultContext ? 'finished' : 'scheduled',
          title: raceTitle,
          raceType: raceTitle,
          type: canonicalType,
          distance: raceConditions.distance,
          surface: raceConditions.surface,
          weather: conditions.weather,
          trackCondition: conditions.trackCondition,
          surfaceChange: conditions.surfaceChange,
          horses: []
        };
        // Bulletins that print the horse-table header once (before the first race) must keep it
        // for the following races; a repeated header replaces it anyway.
        carriedHeaders = headers;
        headers = null;
        continue;
      }
      if (!current) {
        // A results page copied without its "N. Koşu" headings starts with the horse
        // table itself; the first table opens race 1 instead of being dropped.
        const leadingCells = splitCells(line);
        const leadingHeaders = leadingCells ? leadingCells.map(normalizeHeader) : [];
        if (!leadingHeaders.some(isHorseNameHeader)) continue;
        current = createRace(1, { inferredHeader: true });
        headerlessTables = true;
      }
      const ekuriNumbers = [...line.matchAll(/\((\d{1,2})\)/g)].map((match) => Number(match[1]));
      if (/\bek[üu]ri/i.test(line) && ekuriNumbers.length >= 2 && !/^\s*\d{1,2}\t/.test(sourceLine)) {
        // TJK prints one bracket per coupled entry: "[(4)A,(8)B],[(5)C,(11)D] eküridir."
        // Treating the whole line as one group would let a single pick cover four horses.
        const bracketedGroups = [...line.matchAll(/\[([^\]]+)\]/g)]
          .map((match) => [...match[1].matchAll(/\((\d{1,2})\)/g)].map((number) => Number(number[1])))
          .filter((numbers) => numbers.length >= 2);
        const groups = bracketedGroups.length >= 2 ? bracketedGroups : [ekuriNumbers];
        const notes = ekuriNotes.get(current.no) || [];
        for (const numbers of groups) {
          const uniqueNumbers = [...new Set(numbers)].filter((number) => number >= 1);
          if (uniqueNumbers.length >= 2) notes.push(uniqueNumbers);
        }
        if (notes.length) ekuriNotes.set(current.no, notes);
        continue;
      }
      let cells = joinedCells.get(lineIndex) || splitCells(sourceLine);
      // A joined line that is wider than the table header carries a whole extra row: the
      // merge was wrong and a horse is missing from this race.
      if (cells && headers && joinedLines.has(lineIndex) && cells.length > headers.length) {
        suspiciousRowMerges.add(current.no);
      }
      // "(Koşmaz) 1 | AT | …" prints the scratch marker inside the number cell; the marker is
      // removed and the row keeps its real number instead of being dropped as unreadable.
      let rowScratchMarker = false;
      if (Array.isArray(cells) && cells.length) {
        const firstCell = String(cells[0] || '').trim();
        const markerOnly = /^[(\[]?\s*(?:koşmaz|kosmaz|scratched)\s*[)\]]?$/i;
        const markerWithNumber = /^[(\[]?\s*(?:koşmaz|kosmaz|scratched)\s*[)\]]?\s*[-–—:]?\s*(\d{1,3})$/i;
        if (markerOnly.test(firstCell)) {
          cells = cells.slice(1);
          rowScratchMarker = true;
        } else if (markerWithNumber.test(firstCell)) {
          cells = [markerWithNumber.exec(firstCell)[1], ...cells.slice(1)];
          rowScratchMarker = true;
        }
      }
      // A table header copied out of Word/PDF keeps its labels but loses the tabs. The rows then
      // parse through the positional fallback and HP/St/KGS silently drop, which changes the
      // coupon; the plain-text TJK format ("N At İsmi Yaş Orijin Sıklet Jokey") has none of these
      // labels, so only a real table header trips this.
      if (!cells && !delimiterLost && countTableHeaderLabels(line) >= 3) delimiterLost = true;
      // A betting menu row ("7'Lİ GANYAN;7'Lİ PLASE;1. ÇİFTE …") has the same cell shape as a
      // runner row and even starts with a number, so only its content can reject it.
      if (cells && new Set(fold(line).match(/\b(?:ganyan|bahis|cifte|plase|ikili|uclu)\b/g) || []).size >= 2) continue;
      // An orphaned value fragment (a row that wrapped after a long cell) carries no horse;
      // counting it as an unreadable row used to block the whole bulletin.
      if (cells && isValueFragmentLine(cells)) continue;
      if (!cells) {
        // Status words ("canlı", "koşuyor") describe a free-text line. A horse row that
        // carries such a word in its name must not mark the race as in progress.
        const explicitStatus = raceStatusFromText(line);
        if (explicitStatus !== 'scheduled') {
          current.status = explicitStatus;
          continue;
        }
        // "(KOŞMAZ) 1 - MR JAMESON (AUS)" gibi satır başındaki işaret: at SİLİNMEZ,
        // isScratched=true olarak işaretlenir; puanlama ve kupon onu en başta süzer.
        const leadingScratchMatch = line.match(/^\s*[(\[]?\s*(?:koşmaz|kosmaz|scratched)\s*[)\]]?\s*[-–—:]?\s*(.+)$/i);
        if (leadingScratchMatch) {
          const rest = leadingScratchMatch[1].trim();
          const numbered = rest.match(/^(\d{1,2})\s*[-–—]?\s*(.+)$/);
          const rawName = (numbered ? numbered[2] : rest).trim();
          const parsedName = splitNameAndTack(cleanRunnerName(rawName));
          if (isUsableHorseName(parsedName.name)) {
            const horseNumber = numbered ? Number(numbered[1]) : null;
            current.horses.push({
              no: horseNumber,
              horseNumber,
              bulletinRowNumber: horseNumber,
              parentheticalHorseNumber: null,
              name: parsedName.name,
              sire: '',
              dam: '',
              damSire: '',
              origin: '',
              age: '',
              weight: null,
              weightExtra: null,
              handicapPoints: null,
              programStartNumber: null,
              daysSinceLastRace: null,
              jockey: '',
              trainer: '',
              form: '',
              agf: null,
              agfPrevious: null,
              agfValues: [],
              odds: null,
              couplingGroup: '',
              tack: parsedName.tack,
              margin: '',
              marginLengths: null,
              scratched: true,
              isScratched: true,
              rank: 0
            });
          }
          continue;
        }
        const plainNumberedHorseMatch = line.match(/^(\d{1,2})\s*(?:no(?:['’]?lu)?|numaral[ıi])\s+(.+?)(?:\s+at[ıi])?(?:\s+(ek[üu]ri)(?:\s+grubu)?(?:\s+([a-z0-9]+))?)?$/i);
        if (plainNumberedHorseMatch) {
          const horseNumber = Number(plainNumberedHorseMatch[1]);
          const name = cleanRunnerName(plainNumberedHorseMatch[2]);
          if (isUsableHorseName(name)) {
            current.horses.push({
              no: horseNumber,
              horseNumber,
              name,
              sire: '',
              dam: '',
              damSire: '',
              origin: '',
              age: '',
              weight: null,
              weightExtra: null,
              handicapPoints: null,
              programStartNumber: null,
          workoutTime: '',
              daysSinceLastRace: null,
              jockey: '',
              trainer: '',
              form: '',
              agf: null,
              agfPrevious: null,
              agfValues: [],
              odds: null,
              couplingGroup: plainNumberedHorseMatch[3]
                ? plainNumberedHorseMatch[4] ? plainNumberedHorseMatch[4].toLocaleUpperCase('tr-TR') : '__TEXT_EKURI_UNSPECIFIED__'
                : '',
              scratched: /koşmaz|kosmaz|scratched/i.test(plainNumberedHorseMatch[2]),
              isScratched: /koşmaz|kosmaz|scratched/i.test(plainNumberedHorseMatch[2]),
              rank: 0
            });
          }
          continue;
        }
        const plainHorseMatch = line.match(/^(\d{1,2})[.)]?\s+(.+?)\s+(\d{1,2}y\s+[a-z]\s+[a-z])(?:\s+(.*))?$/i);
        if (plainHorseMatch) {
          const horseNumber = Number(plainHorseMatch[1]);
          const parsedHorse = splitNameAndTack(cleanRunnerName(plainHorseMatch[2]));
          const name = parsedHorse.name;
          const trailingText = plainHorseMatch[4] || '';
          const pedigreeMatch = trailingText.match(/^(.+?\s*-\s*.+?\s*\/\s*.+?)\s+(\d{2}(?:[.,]\d)?)(?:\s*\+\s*\d+(?:[.,]\d+)?)?(?:\s+(.+))?$/);
          const origin = pedigreeMatch?.[1]?.trim() || '';
          const pedigree = parseOrigin(origin);
          const weight = pedigreeMatch ? parseNumber(pedigreeMatch[2]) : null;
          const jockeyText = pedigreeMatch?.[3]?.trim() || '';
          const compactStats = parseCompactStats(jockeyText);
          const peopleText = compactStats ? jockeyText.slice(0, compactStats.index).trim() : jockeyText;
          const jockey = peopleText.match(/^([A-ZÇĞİÖŞÜ.]+(?:\s+AP)?)/i)?.[1] || '';
          const agfValues = compactStats ? parseAgfValues(compactStats.agfText) : [];
          if (isUsableHorseName(name)) {
            current.horses.push({
              no: horseNumber,
              horseNumber,
              name,
              sire: pedigree.sire,
              dam: pedigree.dam,
              damSire: pedigree.damSire,
              origin,
              age: plainHorseMatch[3],
              weight,
              weightExtra: parseWeightExtra(trailingText),
              handicapPoints: compactStats ? parseNumber(compactStats.hp) : null,
              programStartNumber: compactStats ? parseNumber(compactStats.start) : null,
              daysSinceLastRace: compactStats ? parseNumber(compactStats.kgs) : null,
              s20: compactStats ? parseNumber(compactStats.s20) : null,
              workoutTime: '',
              jockey,
              trainer: '',
              form: compactStats?.form || '',
              bestTime: compactStats?.bestTime || '',
              tack: parsedHorse.tack,
              agf: agfValues.at(-1) ?? null,
              agfPrevious: agfValues.length > 1 ? agfValues[0] : null,
              agfValues,
              odds: compactStats ? parseOdds(compactStats.odds) : null,
              oddsRaw: compactStats?.odds || '',
              couplingGroup: '',
              scratched: /koşmaz|kosmaz|scratched/i.test(plainHorseMatch[2]),
              isScratched: /koşmaz|kosmaz|scratched/i.test(plainHorseMatch[2]),
              rank: 0
            });
          }
        }
        const plainRowCandidate = /^\d{1,2}[.)]?\s+\S/.test(line)
          && (/\b\d{1,2}y\s+[a-zçğıöşü]\s+[a-zçğıöşü]\b/i.test(line) || /[-–—].*\//.test(line));
        if ((plainHorseMatch && !isUsableHorseName(splitNameAndTack(plainHorseMatch[2]).name)) || (!plainHorseMatch && plainRowCandidate)) {
          unreadableRaceNumbers.add(current.no);
        }
        continue;
      }
      if (!headers) {
        const inlineRunner = parseInlineRunnerRow(cells, current.status);
        if (inlineRunner) {
          current.horses.push(inlineRunner);
          continue;
        }
        if (cells.length >= 3 && /\(\d{1,2}\)|\(koşmaz\)/i.test(cells[0])) {
          unreadableRaceNumbers.add(current.no);
          continue;
        }
      }
      if (!headers && carriedHeaders && cells.length === carriedHeaders.length) headers = carriedHeaders;
      const normalizedHeaders = cells.map(normalizeHeader);
      const nameIndex = normalizedHeaders.findIndex(isHorseNameHeader);
      if (nameIndex >= 0) {
        // A horse table that begins without its "N. Koşu" header (for example the last race of
        // a bulletin copied from a race-detail page) must not merge into the previous race.
        // A repeated horse-table header starts a new race: program bulletins repeat it with a
        // number column, and a result table always has exactly one rank-1 horse behind it.
        const startsNewTable = current && current.horses.length > 0
          && (normalizedHeaders.some(isHorseNumberHeader) || current.horses.some((horse) => Number(horse.rank) === 1));
        if (startsNewTable) {
          races.push(current);
          const inferredNo = current.no + 1;
          inferredRaceNumbers.push(inferredNo);
          current = createRace(inferredNo, { inferredHeader: true });
        }
        headers = normalizedHeaders;
        // A rank column plus a result-time column is a result table, even when the race
        // heading does not say "sonuçlandı"; such a leg must never enter a coupon.
        const hasResultRankHeader = normalizedHeaders.some((header) => header.includes('sira') || header === 's' || header.includes('sonuc') || header.includes('result') || header.includes('rank') || header.includes('placing') || header.includes('position'));
        const hasResultTimeHeader = normalizedHeaders.some((header) => ['derece', 'time', 'zaman', 'finish time'].includes(header));
        if (current && hasResultRankHeader && hasResultTimeHeader && current.status === 'scheduled') current.status = 'finished';
        continue;
      }
      if (cells.every((cell) => /^[-\s:]*$/.test(cell))) continue;

      let rowName = '';
      let horseNumber = null;
      let assumedRank = null;
      let legacyNo = null;
      if (headers) {
        const indexOf = (fragment) => headers.findIndex((header) => header === fragment || header.includes(fragment));
        const column = (fragment) => {
          const index = indexOf(fragment);
          return index >= 0 ? cells[index] || '' : '';
        };
        // Some headers are substrings of others ("Kg" ⊂ "KGS"); a weight header must match
        // exactly, otherwise the KGS cell is read as the weight.
        const columnExact = (names) => {
          const index = headers.findIndex((header) => names.includes(header));
          return index >= 0 ? cells[index] || '' : '';
        };
        const columnBy = (predicate) => {
          const index = headers.findIndex(predicate);
          return index >= 0 ? cells[index] || '' : '';
        };
        const horseCellIndex = headers.findIndex(isHorseNameHeader);
        rowName = cells[horseCellIndex] || '';
        const horseMatch = rowName.match(/\((\d{1,2})\)/) || rowName.match(/^\s*(\d{1,2})\s*[-–.)]\s*/);
        const hashNumberMatch = rowName.match(/^\s*#\s*(\d{1,2})\s+(.+)$/);
        const numberIndex = headers.findIndex(isHorseNumberHeader);
        const explicitRankIndex = headers.findIndex((header) => header.includes('sira') || header.includes('sonuc') || header.includes('result') || header.includes('rank') || header.includes('placing') || header.includes('position'));
        const shortRankIndex = headers.indexOf('s');
        const hasResultTimeColumn = headers.some((header) => ['derece', 'time', 'zaman', 'finish time'].includes(header));
        const hasExplicitRankColumn = explicitRankIndex >= 0 || (hasResultTimeColumn && shortRankIndex >= 0);
        // A "Derece" cell that holds a real race time is a result row; in such tables the
        // parenthetical next to the name is the finish position, not the gate number.
        if (current.status === 'scheduled' && hasResultTimeColumn && !hasExplicitRankColumn) {
          const timeIndex = headers.findIndex((header) => ['derece', 'time', 'zaman', 'finish time'].includes(header));
          if (/\b\d{1,2}[.:]\d{2}[.:]\d{2}\b/.test(String(cells[timeIndex] || '').trim())) current.status = 'finished';
        }
        const compactIndexIsRowOrdinal = current.status === 'finished' && numberIndex >= 0 && headers[numberIndex] === 'n' && !hasExplicitRankColumn;
        // TJK result tables put the program number in the horse-name parentheses and the finish
        // position in a separate "S" column; only treat parentheses as places when no such column exists.
        const parenthesesAreResultPlaces = current.status === 'finished' && numberIndex < 0 && !hasExplicitRankColumn;
        const combinedNumberMatch = horseCellIndex === 0 && /^(?:n|no|at no|at numarasi|horse no|horse number|runner no|program no|program numarasi)\s+at (?:ismi|adi|name)\b/.test(headers[0])
          ? rowName.match(/^\s*(\d{1,2})\s+(.+)$/)
          : null;
        // The parenthetical next to the name is the gate number on a card that prints a St column,
        // and the program number on a card that does not (newspapers). Using it as the program
        // number where a St column exists would silently bet on the wrong horses, so there a row
        // whose N cell is not a number is reported as unreadable instead of being guessed.
        const startColumnIndex = headers.findIndex(isStartNumberHeader);
        // On a result table the parenthetical is the program number (the finish position lives in
        // its own column); on a pre-race card with a St column it is the gate.
        const parentheticalIsProgramNumber = startColumnIndex < 0 || current.status === 'finished';
        const leadingNumberMatch = String(rowName).match(/^\s*(\d{1,2})\s*[-–.)]\s*/);
        const parentheticalMatch = String(rowName).match(/\((\d{1,2})\)/);
        // The N cell must be a number on its own: parseNumber would happily pull the 7 out of
        // "ERSELEFE (7) KG", which is how a row that lost its N column used to keep betting on
        // the gate number without a warning.
        const numberCellText = numberIndex >= 0 ? String(cells[numberIndex] ?? '').trim().replace(/\.$/, '') : '';
        let resolvedNumber = /^\d{1,3}$/.test(numberCellText) ? Number(numberCellText) : null;
        if (resolvedNumber === null && leadingNumberMatch) resolvedNumber = Number(leadingNumberMatch[1]);
        if (resolvedNumber === null && parentheticalIsProgramNumber && parentheticalMatch) resolvedNumber = Number(parentheticalMatch[1]);
        if (resolvedNumber === null && combinedNumberMatch) resolvedNumber = Number(combinedNumberMatch[1]);
        if (resolvedNumber === null && hashNumberMatch) resolvedNumber = Number(hashNumberMatch[1]);
        horseNumber = compactIndexIsRowOrdinal || parenthesesAreResultPlaces ? null : resolvedNumber;
        const hasHorseAttributes = headers.some((header, index) =>
          (header.includes('yas') && /^\d{1,2}y\s+[a-zçğıöşü]+\s+[a-zçğıöşü]+$/i.test(String(cells[index] || '').trim()))
          || (header.includes('orijin') && /[-–—].*\//.test(String(cells[index] || ''))));
        const numberCell = numberIndex >= 0 ? String(cells[numberIndex] || '').trim() : '';
        const rowCellsMatchHeaders = cells.length === headers.length;
        // A continuation fragment can start with a bare number; only treat it as a runner row when its shape or attributes match.
        const looksLikeHorseRow = Boolean(horseMatch || hashNumberMatch || hasHorseAttributes || (rowCellsMatchHeaders && numberCell));
        if (numberIndex >= 0 && !compactIndexIsRowOrdinal && (!Number.isSafeInteger(horseNumber) || horseNumber < 1)) {
          if (looksLikeHorseRow) unreadableRaceNumbers.add(current.no);
          continue;
        }
        const rankIndex = explicitRankIndex >= 0 ? explicitRankIndex : hasResultTimeColumn ? shortRankIndex : -1;
        assumedRank = rankIndex >= 0 ? parseNumber(cells[rankIndex]) : current.status === 'finished' && horseMatch ? Number(horseMatch[1]) : null;
        const marginIndex = headers.findIndex((header) => /boy fark|fark|margin|beaten distance/.test(header));
        const margin = marginIndex >= 0 ? String(cells[marginIndex] || '').trim() : '';
        // The new TJK program CSV separates the pedigree into "Orijin(Baba)" and
        // "Orijin(Anne)"; the older formats print both in one "Orijin" cell.
        const sireIndex = headers.findIndex((header) => header.includes('orijin') && (header.includes('baba') || header.includes('sire')));
        const damIndex = headers.findIndex((header) => header.includes('orijin') && (header.includes('anne') || header.includes('dam')));
        const originCell = column('orijin');
        const splitOrigin = sireIndex >= 0 && damIndex >= 0 && sireIndex !== damIndex
          ? `${String(cells[sireIndex] || '').trim()} - ${String(cells[damIndex] || '').trim()}`.trim()
          : '';
        const nameCellText = stripTackNotes(combinedNumberMatch ? combinedNumberMatch[2] : hashNumberMatch ? hashNumberMatch[2] : rowName);
        const combinedNameOrigin = originCell || splitOrigin ? null : splitNameCellOrigin(nameCellText);
        const origin = splitOrigin || originCell || combinedNameOrigin?.origin || '';
        const pedigree = parseOrigin(origin);
        const weightText = column('siklet') || column('kilo')
          || columnExact(['kg', 'wt', 'weight', 'lbs', 'sikleti']);
        const agfIndex = headers.findIndex((header) => header === 'agf' || header.includes('agf'));
        const extraAgf = agfIndex >= 0
          ? cells.slice(agfIndex + 1).filter((cell) => /%/.test(cell)).join(' ')
          : '';
        const agfText = [column('agf'), extraAgf].filter(Boolean).join(' ');
        const agfValues = parseAgfValues(agfText);
        const agf = agfValues.at(-1) ?? null;
        const form = columnBy(isFormHeader);
        const bestTime = columnBy(isBestTimeHeader);
        const age = (column('yas') || columnExact(['age', 'yaw'])).replace(/\s+/g, ' ').trim();
        const jockey = column('jokey') || columnExact(['jockey', 'rider', 'jockey name']);
        const trainer = column('antrenor') || column('trainer');
        const hpIndex = headers.findIndex((header) => header === 'hp' || header === 'h' || header.includes('handikap'));
        const handicapPoints = hpIndex >= 0 ? parseNumber(cells[hpIndex]) : null;
        const startCell = columnBy(isStartNumberHeader);
        const programStartNumber = parseNumber(startCell);
        const daysCell = column('kgs') || columnExact(['days', 'days since', 'days since last race', 'last race', 'layoff']);
        const daysSinceLastRace = parseNumber(daysCell);
        const s20 = parseNumber(column('s20'));
        // The bulletin's last column is the last workout (galop) time. It used to be dropped;
        // it is stored as data only (no score reads it yet).
        const idmIndex = headers.findIndex((header) => header === 'idm' || header === 'idman' || header.includes('idman') || header === 'galop');
        const workoutCell = idmIndex >= 0 ? String(cells[idmIndex] || '').trim() : '';
        const workoutTime = /^\d+[.:]\d{1,2}(?:[.:]\d{1,2})?$/.test(workoutCell) ? workoutCell : '';
        const owner = column('sahip') || column('owner');
        const oddsIndex = headers.findIndex(isOddsHeader);
        const oddsRaw = oddsIndex >= 0 ? String(cells[oddsIndex] || '').trim() : '';
        const odds = oddsIndex >= 0 ? parseOdds(cells[oddsIndex]) : null;
        const previousOddsIndex = headers.findIndex(isPreviousOddsHeader);
        const oddsPrevious = previousOddsIndex >= 0 ? parseOdds(cells[previousOddsIndex]) : null;
        const couplingGroup = column('ekuri') || column('ekuri grubu') || column('ekuri no');
        const weight = parseNumber(weightText);
        const weightExtra = parseWeightExtra(weightText);
        const tackText = column('takı') || column('taki') || column('aksesuar') || column('equipment');
        // The parenthetical after the name is the gate number; it is kept apart so a table
        // without an N column can be recognised instead of silently betting on gate numbers.
        const parentheticalNumber = (String(rowName).match(/\((\d{1,2})\)/) || [])[1];
        const rawName = cleanRunnerName(combinedNameOrigin?.name || nameCellText);
        const parsedHorse = splitNameAndTack(rawName);
        const name = parsedHorse.name;
        // Sütun kayması tip ile yakalanır: her hücre kendi sütununun biçimini taşımalı.
        // (Son 6 "123456" HP sütununa, "%20(1)" En İyi D. sütununa düşerse satır kaymıştır.)
        // Biçim tutmayan satır sessizce yanlış sütuna yazılmaz; reddedilir ve koşu bloklanır.
        const rawCell = (index) => (index >= 0 ? String(cells[index] ?? '').trim() : '');
        const s20Index = headers.findIndex((header) => header === 's20');
        const formIndex = headers.findIndex(isFormHeader);
        const bestIndex = headers.findIndex(isBestTimeHeader);
        const weightIndex = headers.findIndex((header) => header.includes('siklet') || header === 'kilo' || ['kg', 'wt', 'weight', 'lbs'].includes(header));
        // A text-joined line (in-cell continuation such as the second AGF line) legitimately
        // carries two values in one cell; the type check does not apply to it.
        const inCellContinuation = joinedLines.has(lineIndex) && !joinedCells.has(lineIndex);
        const columnTypeBroken = !inCellContinuation && ((startColumnIndex >= 0 && rawCell(startColumnIndex) && !/^\d{1,2}(?:\s*-?\s*DS)?$/i.test(rawCell(startColumnIndex)))
          || (hpIndex >= 0 && rawCell(hpIndex) && !/^\d{1,3}$/.test(rawCell(hpIndex)))
          || (s20Index >= 0 && rawCell(s20Index) && !/^\d{1,2}$/.test(rawCell(s20Index)))
          || (weightIndex >= 0 && rawCell(weightIndex) && !/^\d{1,3}(?:[.,]\d+)?(?:\s*\+\s*\d{1,2}(?:[.,]\d+)?)?$/.test(rawCell(weightIndex)))
          || (bestIndex >= 0 && rawCell(bestIndex) && !/^\d{1,2}[.:]\d{1,2}(?:[.:]\d{1,2})?$/.test(rawCell(bestIndex)))
          // Son 6 can carry surface letters ("K6K0K5", "Ç9Ç5K3", "4-71900"); a time, a percent
          // or a weight in that cell is a shifted column.
          || (formIndex >= 0 && rawCell(formIndex) && !/^[^\s%.,:]{0,14}$/.test(rawCell(formIndex)))
          || (agfIndex >= 0 && rawCell(agfIndex) && !/%/.test(rawCell(agfIndex)) && !/^\d{1,3}(?:[.,]\d+)?$/.test(rawCell(agfIndex))));
        if (columnTypeBroken) {
          shiftedRowRaces.add(current.no);
          continue;
        }
        // Aralık dışı değer kaymış sütunun işaretidir (ör. Son 6 "123456" → HP). Değeri
        // düzeltmeye çalışmak yerine satırı reddet ve koşuyu blokla.
        const valueOutOfRange = (Number.isFinite(handicapPoints) && (handicapPoints < 0 || handicapPoints > 150))
          || (Number.isFinite(s20) && (s20 < 0 || s20 > 60))
          || (Number.isFinite(weight) && (weight < 20 || weight > 90))
          || (Number.isFinite(programStartNumber) && (programStartNumber < 0 || programStartNumber > 40))
          || (Number.isFinite(odds) && odds > 2000);
        // Çekilen at ABD kartlarında "SCRATCHED · kilo 0 · St 98" diye basılır; o satır kaymış
        // sayılmaz (at zaten puanlanmaz) ve bütün kartı bloklamaz.
        if (valueOutOfRange && !/ko[şs]maz|\bscratched\b/i.test(String(rowName))) {
          shiftedRowRaces.add(current.no);
          continue;
        }
        if (!isUsableHorseName(name)) {
          if (looksLikeHorseRow) unreadableRaceNumbers.add(current.no);
          continue;
        }
        current.horses.push({
          no: horseNumber,
          horseNumber,
          bulletinRowNumber: /^\d{1,3}$/.test(String(numberIndex >= 0 ? cells[numberIndex] ?? '' : '').trim().replace(/\.$/, ''))
            ? Number(String(cells[numberIndex]).trim().replace(/\.$/, ''))
            : null,
          parentheticalHorseNumber: parentheticalNumber ? Number(parentheticalNumber) : null,
          name,
          sire: pedigree.sire,
          dam: pedigree.dam,
          damSire: pedigree.damSire,
          origin,
          age,
          weight,
          weightExtra,
          handicapPoints,
          programStartNumber,
          daysSinceLastRace,
          s20,
          workoutTime,
          owner,
          jockey,
          trainer: cleanTrainerName(trainer),
          form,
          bestTime,
          agf,
          agfPrevious: agfValues.length > 1 ? agfValues[0] : null,
          agfValues,
          odds,
          oddsRaw,
          oddsPrevious,
          couplingGroup: couplingGroup.trim(),
          tack: [...new Set([...parsedHorse.tack, ...parseTack(tackText), ...parseTack(startCell)])],
          margin,
          marginLengths: parseMargin(margin),
          scratched: rowScratchMarker || /koşmaz|kosmaz|scratched/i.test(rowName)
            || cells.some((cell) => /^\s*[(\[]?\s*(?:koşmaz|kosmaz|scratched)\s*[)\]]?\s*$/i.test(cell)),
          isScratched: rowScratchMarker || /koşmaz|kosmaz|scratched/i.test(rowName)
            || cells.some((cell) => /^\s*[(\[]?\s*(?:koşmaz|kosmaz|scratched)\s*[)\]]?\s*$/i.test(cell)),
          rank: Number.isFinite(assumedRank) ? assumedRank : 0
        });
        continue;
      }

      if (cells.length >= 3 && !cells[0] && /^\d{1,2}$/.test(cells[1] || '') && cells[2]) {
        assumedRank = Number(cells[1]);
        rowName = cells[2];
      } else if (/^\d{1,2}$/.test(cells[0] || '') && cells[1]) {
        legacyNo = Number(cells[0]);
        rowName = cells[1];
      } else {
        continue;
      }

      const horseMatch = rowName.match(/\((\d{1,2})\)/);
      // v300: satırın ilk hücresi gerçek program numarasıdır (N). Adın sonundaki parantez kapı/ÜGD
      // numarasıdır ve N varken program numarası sanılmaz; N yoksa parantez yedek kalır.
      const hasProgramNumber = Number.isSafeInteger(legacyNo) && legacyNo > 0;
      horseNumber = current.status === 'finished'
        ? null
        : hasProgramNumber
          ? legacyNo
          : horseMatch ? Number(horseMatch[1]) : null;
      if (current.status === 'finished' && horseMatch && !Number.isFinite(assumedRank)) assumedRank = Number(horseMatch[1]);
      if (current.status !== 'finished') assumedRank = null;
      const rawName = cleanRunnerName(stripTackNotes(rowName));
      const parsedHorse = splitNameAndTack(rawName);
      const name = parsedHorse.name;
      if (!isUsableHorseName(name)) continue;
      const origin = cells.find((cell, index) => index > 1 && /[-–—].*\//.test(cell)) || '';
      const pedigree = parseOrigin(origin);
      const weight = parseNumber(cells.find((cell) => /^\d{2}(?:[.,]\d)?(?:\s*\+\s*\d+(?:[.,]\d+)?)?/.test(cell)));
      const agfText = cells.find((cell) => /%\s*\d/.test(cell)) || '';
      const agfMatch = agfText.match(/%\s*(\d+(?:[.,]\d+)?)/);
      const age = cells.find((cell) => /^\d+y\s+[a-z]\s+[a-z]$/i.test(cell)) || '';
      // v300: Son 6 / KGS / HP / St / s20 tek bir kısa tam sayı koşusundan okunur (2 haneli "18" dahil).
      // Koşu kısa/başka düzenliyse eski 3-6 haneli arama korunur (uydurma alan yazılmaz).
      const stats = headerlessStatRun(cells);
      const form = stats.form || (cells.find((cell) => /^\d{3,6}$/.test(cell)) || '');
      const jockey = '';
      current.horses.push({
        no: horseNumber,
        horseNumber,
        parentheticalHorseNumber: horseMatch ? Number(horseMatch[1]) : null,
        name,
        sire: pedigree.sire,
        dam: pedigree.dam,
        damSire: pedigree.damSire,
        origin,
        age,
        weight,
        weightExtra: parseWeightExtra(cells.find((cell) => /^\d{2}(?:[.,]\d)?(?:\s*\+\s*\d+(?:[.,]\d+)?)?/.test(cell))),
        handicapPoints: stats.hp === null || stats.hp === undefined ? null : parseNumber(stats.hp),
        programStartNumber: stats.start === null || stats.start === undefined ? null : parseNumber(stats.start),
        daysSinceLastRace: stats.kgs === null || stats.kgs === undefined ? null : parseNumber(stats.kgs),
        s20: stats.s20 === null || stats.s20 === undefined ? null : parseNumber(stats.s20),
        jockey,
        trainer: '',
        form,
        tack: parsedHorse.tack,
        agf: agfMatch ? Number(agfMatch[1].replace(',', '.')) : null,
        odds: null,
        scratched: /koşmaz|scratched/i.test(rowName),
        rank: Number.isFinite(assumedRank) ? assumedRank : 0
      });
    }

    if (current) {
      if (!current.horses.length) emptyRaceNumbers.push(current.no);
      races.push(current);
    }
    for (const race of races) {
      (ekuriNotes.get(race.no) || []).forEach((numbers, index) => {
        const group = `TEXT_EKURI_${race.no}_${index + 1}`;
        for (const horse of race.horses) {
          if (!horse.couplingGroup && numbers.includes(Number(horse.horseNumber ?? horse.no))) {
            horse.couplingGroup = group;
          }
        }
      });
      const unlabelledEkuri = race.horses.filter((horse) => horse.couplingGroup === '__TEXT_EKURI_UNSPECIFIED__');
      for (const horse of unlabelledEkuri) {
        horse.couplingGroup = unlabelledEkuri.length === 2 ? 'TEXT_EKURI' : '';
      }
    }
    const bulletinCurrency = detectBulletinCurrency(text);
    for (const race of races) {
      race.date = metadata.date;
      race.city = metadata.city;
      race.country = metadata.country;
      race.countryCode = metadata.countryCode;
      race.venueConfig = metadata.venueConfig;
      race.currency = bulletinCurrency;
    }
    const parsedRaces = races.filter((race) => race.horses.length > 0);
    const parsedNumbers = new Set(parsedRaces.map((race) => race.no));
    const parsedRaceNumberCounts = new Map();
    for (const race of parsedRaces) parsedRaceNumberCounts.set(race.no, (parsedRaceNumberCounts.get(race.no) || 0) + 1);
    const duplicateRaceNumbers = [...parsedRaceNumberCounts.entries()].filter(([, count]) => count > 1).map(([number]) => number);
    const baseWarnings = [
      ...duplicateRaceNumbers.map((number) => `${number}. koşu numarası bültende birden fazla kez geçiyor; eksik ayakla analiz/kupon üretmeyin.`),
      ...emptyRaceNumbers
        .filter((number) => !parsedNumbers.has(number))
        .map((number) => `${number}. koşu başlığı bulundu ancak okunabilir at satırı bulunamadı.`),
      ...[...unreadableRaceNumbers].map((number) => `${number}. koşuda en az bir at satırı okunamadı; eksik atla analiz/kupon üretmeyin.`),
      ...[...suspiciousRowMerges].map((number) => `${number}. koşuda bir at satırı yanlışlıkla önceki ata birleştirilmiş görünüyor (satır, tablo başlığından daha geniş). Eksik atla analiz/kupon üretmeyin; bülteni satır sonlarını koruyarak yeniden yapıştırın.`)
    ];
    const unmappedColumns = parsedRaces
      .filter((race) => race.horses.length >= 3
        && race.horses.every((horse) => horse.handicapPoints == null && horse.odds == null && !horse.bestTime))
      .map((race) => race.no);
    // Sütun ayırıcıları kaybolduğunda (Word/PDF yapıştırması) at adları okunur ama
    // hiçbir sayısal alan eşleşmez; bu hâlde puanlama anlamsızdır ve bloklanmalıdır.
    const blindRaces = parsedRaces
      .filter((race) => race.horses.length >= 3
        && race.horses.every((horse) => horse.weight == null && horse.handicapPoints == null
          && horse.agf == null && horse.odds == null))
      .map((race) => race.no);
    const blindNumbers = new Set(blindRaces);
    const partialColumns = unmappedColumns.filter((number) => !blindNumbers.has(number));
    // Kupon at numarasıyla oynanır. Numara sütunu (N) yoksa parser numarayı adın yanındaki
    // parantezden — yani KAPI numarasından — alır; bu hâlde üretilen kupon yanlış atlara oynanır.
    const gateNumberRaces = parsedRaces
      .filter((race) => race.horses.length >= 3 && race.status !== 'finished')
      .filter((race) => {
        // Yalnızca N sütunu GERÇEKTEN okunamadıysa kapı numarası tuzağı vardır. Küçük sahalı
        // (4-6 at) geçerli bültende kapı numarası ile program numarası çoğu zaman aynıdır;
        // bu, N sütunu varken kuponu bloklamamalı.
        const numbered = race.horses.filter((horse) => horse.bulletinRowNumber != null).length;
        if (numbered >= Math.ceil(race.horses.length / 2)) return false;
        const fromGate = race.horses.filter((horse) => horse.parentheticalHorseNumber != null
          && Number(horse.no) === Number(horse.parentheticalHorseNumber)).length;
        return fromGate >= 2 && fromGate >= race.horses.length / 2;
      })
      .map((race) => race.no);
    const warnings = [
      ...(delimiterLost
        ? ['Bültende tablo başlığı var ama sütunlar ayrılamadı (sekme, "|" veya ";" kaybolmuş). Bu hâlde HP, St, KGS gibi alanlar sessizce düşer ve kupon değişir; bülteni sekmeleri koruyarak yeniden yapıştırın.']
        : []),
      ...(shiftedRowRaces.size
        ? [`${[...shiftedRowRaces].join(', ')}. koşuda hücre sayısı tablo başlığıyla uyuşmayan at satırı var; sütunlar kaymış olabilir (Son 6 → HP, En İyi D. → AGF gibi). Yanlış atlara kupon üretmemek için bu bültenle kupon oluşturulmadı. Satırı/başlığı eksiksiz kopyalayıp yeniden yapıştırın.`]
        : []),
      ...(gateNumberRaces.length
        ? [`${gateNumberRaces.join(', ')}. koşuda at numarası sütunu (N) okunamadı; numaralar adın yanındaki parantezden (kapı numarası) alındı. Kupon at numarasıyla oynanır, bu yüzden bu bültenle kupon üretilmedi. Tablo başlığını (N · At İsmi · …) ve N sütununu koruyarak yeniden yapıştırın.`]
        : []),
      ...(blindRaces.length
        ? [`${blindRaces.join(', ')}. koşuda at adları okundu ancak hiçbir sayısal sütun (sıklet/HP/AGF/oran) eşleşmedi. Tablo ayırıcıları (sekme) kaybolmuş olabilir; bu hâliyle puanlama anlamsızdır. Bülteni sekmeleri koruyarak yeniden yapıştırın.`]
        : []),
      ...baseWarnings
    ];
    const notes = [
      ...(partialColumns.length
        ? [`${partialColumns.join(', ')}. koşuda tablo sütunları (HP/oran/derece) okunamadı; analiz yalnızca eşleşen AGF ve sıkletle yapılır. Bülteni tablo başlığıyla birlikte yapıştırın.`]
        : []),
      ...inferredRaceNumbers
        .filter((number) => parsedNumbers.has(number))
        .map((number) => `${number}. koşunun başlığı bulunamadı; koşu numarası önceki koşudan sırayla tahmin edildi. Bülteni kontrol edin.`),
      ...(headerlessTables ? ['Koşu başlıkları okunamadı; at tabloları sırayla koşu numarasıyla okundu. Numaraları doğrulamak için koşu başlıklarını da yapıştırın.'] : [])
    ];
    // Tek bayrak kuralı: `scratched` ve `isScratched` her atta aynı değeri taşır. Puanlama
    // `scratched` alanını süzer; yeni kod `isScratched` okuyabilir.
    for (const race of parsedRaces) {
      for (const horse of race.horses) {
        const flag = horse.scratched === true || horse.isScratched === true;
        horse.scratched = flag;
        horse.isScratched = flag;
      }
    }
    return { races: parsedRaces, warnings: [...new Set(warnings)], notes: [...new Set(notes)] };
  }

  function parseRaces(text, options = {}) {
    return parseRacesDetailed(text, options).races;
  }

  return { parseRaces, parseRacesDetailed, parseRaceConditions, parseBulletinMetadata, parseBulletinVenues, parseTack, parseMargin, parseOdds, parseRaceDistanceSurface, detectBulletinCurrency, canonicalRaceType, cleanRaceTitle, COUNTRIES, FOREIGN_VENUES };
});
