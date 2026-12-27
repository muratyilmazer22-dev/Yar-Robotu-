// v325.1.1 — OMNI_PASTE_PARSER · tek kutuda sıra bağımsız çoklu veri ayrıştırıcı.
//
// Dört bloğu (Günlük Yarış Programı · Detaylı At Karşılaştırma · İdman/Galop · At Karşılaştırma)
// aynı metinde hangi sırada olursa olsun tanır ve ayırır. Program bloğu mevcut parser'a verilir;
// geçmiş/idman/istatistik satırları ayrı ayrı normalize edilip atlara bağlanır.
//
// • Bugünkü tarih sızıntısı: `attachToRaces(..., { raceDate })` yalnız `date < raceDate`
//   satırlarını bağlar; aynı gün/gelecek tarihli satırlar geçmiş analizine girmez.
// • Tek geçiş: `analyze` metni bir kez tarar, sonucu hash ile memoize eder (en fazla 6 metin).
// • Saf modül: DOM / ağ / depolama / rastgelelik / saat YOKTUR. Hata hâlinde `ok:false`.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceOmniPaste = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'v347.0';
  const CACHE_LIMIT = 6;
  const cache = new Map();

  function fold(value) {
    return String(value ?? '')
      .replace(/İ/g, 'i').replace(/I/g, 'i')
      .toLocaleLowerCase('tr-TR')
      .replace(/ı/g, 'i')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u')
      .replace(/ö/g, 'o').replace(/ç/g, 'c')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function num(value) {
    if (value === null || value === undefined || value === '') return null;
    const text = String(value).replace(/[^\d,.\-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.');
    if (!text) return null;
    const parsed = Number(text);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function hash(text) {
    let value = 2166136261;
    for (let index = 0; index < text.length; index += 1) {
      value ^= text.charCodeAt(index);
      value = Math.imul(value, 16777619);
    }
    return (value >>> 0).toString(16);
  }

  function linesOf(text) {
    return String(text || '').replace(/\r\n?/g, '\n').split('\n');
  }

  function cellsOf(line) {
    const raw = String(line || '');
    for (const separator of ['\t', '|', ';']) {
      if (raw.includes(separator)) return raw.split(separator).map((cell) => cell.trim());
    }
    return [raw.trim()];
  }

  function isSeparator(line) {
    return /^[-\s:|]*$/.test(String(line || ''));
  }

  const BLOCK_TITLE = /^(detayli at karsilastirma|idman bilgileri|at karsilastirma|gunluk yaris programi)$/;
  const HELPER_TITLE = /^(detayli at karsilastirma|idman bilgileri|at karsilastirma)$/;

  function isBlockTitle(line) {
    return BLOCK_TITLE.test(fold(line));
  }

  function isHelperTitle(line) {
    return HELPER_TITLE.test(fold(line));
  }

  // "Adana | 1900 | Kum | Tüm Yıllar" gibi alt tablo başlığı: altındaki satırların hipodrom,
  // mesafe ve pist bilgisi burada yazar.
  function contextOf(line) {
    const match = String(line || '').match(/^\s*([A-Za-zÇĞİÖŞÜçğıöşü. ]{3,30}?)\s*[|\t]\s*(\d{3,4})\s*m?\s*[|\t]\s*(kum|çim|cim|sentetik|tapeta)(?![a-zçğıöşü])/i);
    return match ? { city: match[1].trim(), distance: Number(match[2]), surface: match[3] } : null;
  }

  // Satır bir tablo başlığı mı? Alt tablo başlığının hemen altındaki "Derece/Tarih" tablosu,
  // hipodrom/mesafe sütunu olmasa da (veya solu kırpılmış olsa da) geçmiş tablosudur.
  function typeAt(lines, index) {
    const type = headerType(lines[index]);
    if (type === 'history' || type === 'workouts' || type === 'stats') return type;
    for (let back = index - 1; back >= 0 && back >= index - 2; back -= 1) {
      if (!String(lines[back] || '').trim()) continue;
      if (!contextOf(lines[back])) break;
      const text = fold(lines[index]);
      if (cellsOf(lines[index]).length >= 3 && /(derece|tarih)/.test(text) && !/son\s*6/.test(text)) return 'history';
      break;
    }
    return type;
  }

  // Yardımcı tablolar (geçmiş / idman / istatistik) bülten metninden TAMAMEN çıkarılır.
  // Blok başlığı tanınmasa bile başlık satırından sonraki tüm satırlar temizlenir; böylece
  // içindeki `ŞARTLI 5` / `Handikap 15` gibi ifadeler çekirdek parser'a koşu satırı olarak gitmez.
  function helperRanges(lines) {
    const ranges = [];
    for (let index = 0; index < lines.length; index += 1) {
      const type = typeAt(lines, index);
      const helperHeader = type === 'history' || type === 'workouts' || type === 'stats';
      if (!helperHeader && !isHelperTitle(lines[index])) continue;
      let start = index;
      if (helperHeader) {
        if (start > 0 && isHelperTitle(lines[start - 1])) start -= 1;
        else if (type === 'history' && start > 0) {
          const previous = String(lines[start - 1] || '').trim();
          if (previous && !isSeparator(previous) && !headerType(previous) && !isBlockTitle(previous) && !/\d{4}/.test(previous)) start -= 1;
          if (start > 0 && isHelperTitle(lines[start - 1])) start -= 1;
        }
        while (start > 0 && (contextOf(lines[start - 1]) || (!String(lines[start - 1]).trim() && start > 1 && contextOf(lines[start - 2])))) start -= 1;
      }
      let end = index + 1;
      while (end < lines.length) {
        const nextType = typeAt(lines, end);
        if (nextType === 'program' || isHelperTitle(lines[end])) break;
        if (nextType === 'history' || nextType === 'workouts' || nextType === 'stats') break;
        if (/^\d+\.\s*kosu\b/.test(fold(lines[end]))) break;
        end += 1;
      }
      ranges.push([start, end]);
      index = end - 1;
    }
    return ranges.concat(emptyRaceHeadings(lines, ranges));
  }

  // İdman sekmesi aynı koşu başlığını bir kez daha basar. Altında yalnız yardımcı tablo kalan
  // başlık bültene bırakılırsa "koşuda at satırı yok" diye boş koşu oluşur. İdman sekmesi
  // bültenden önce de yapıştırılabilir; o zaman program başlığı sonra gelir.
  // TJK sayfası her program tablosunun üstüne de "İdman Bilgileri" bağlantısını basar: altında
  // program tablosu olan başlık koşunun mesafe, pist ve türünü taşır, HİÇBİR ZAMAN silinmez.
  function emptyRaceHeadings(lines, ranges) {
    const headings = [];
    lines.forEach((line, index) => {
      const match = fold(line).match(/^(\d{1,2})\.\s*kosu\b/);
      if (match) headings.push({ index, no: match[1], program: false });
      else if (headings.length && headerType(line) === 'program') headings[headings.length - 1].program = true;
    });
    const seen = new Set(headings.filter((heading) => heading.program).map((heading) => heading.no));
    const extra = [];
    headings.forEach(({ index, no, program }, order) => {
      const end = headings[order + 1]?.index ?? lines.length;
      const next = ranges.find(([start]) => start > index);
      const bare = !program && next && next[0] < end && seen.has(no)
        && !lines.slice(index + 1, next[0]).some((line) => cellsOf(line).length >= 3);
      if (bare) extra.push([index, next[0]]);
      seen.add(no);
    });
    return extra;
  }

  function cleanBulletinText(text) {
    const lines = linesOf(text);
    const remove = new Set();
    for (const [start, end] of helperRanges(lines)) {
      for (let index = start; index < end; index += 1) remove.add(index);
    }
    return lines.filter((line, index) => !remove.has(index)).join('\n').trim();
  }

  function headerType(line) {
    const text = fold(line);
    if (!text) return null;
    const hasHorse = /at\s*(ismi|adi)/.test(text);
    if (hasHorse && /(idman|galop|(^|\s)i\.\s*tarihi)/.test(text) && /(2200|2000|1800|1600|1400|1200|1000|800|600|400|200)\s*m/.test(text)) return 'workouts';
    if (/tarih/.test(text) && /(hipodrom|sehir|pist)/.test(text) && /(k\.?\s*no|kosu|mesafe)/.test(text)) return 'history';
    if (/at\s*no/.test(text) && hasHorse && /(kosu\s*sayisi|kazanc|incilik)/.test(text)) return 'stats';
    if (hasHorse && /(siklet|kilo)/.test(text) && /(son\s*6|agf|gny|hp|jokey)/.test(text)) return 'program';
    return null;
  }

  function columnIndex(header, patterns) {
    const cells = header.map((cell) => fold(cell));
    for (const pattern of patterns) {
      const index = cells.findIndex((cell) => pattern.test(cell));
      if (index >= 0) return index;
    }
    return -1;
  }

  function isoDate(value) {
    const text = String(value ?? '').trim();
    let match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${match[1]}-${match[2]}-${match[3]}`;
    match = text.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
    if (match) return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
    return '';
  }

  function seconds(value) {
    const text = String(value ?? '').trim();
    if (!text) return null;
    const match = text.match(/^(\d+)[.:](\d{1,2})(?:[.:](\d{1,2}))?$/);
    if (match) {
      const first = Number(match[1]);
      const second = Number(match[2]);
      const third = match[3] === undefined ? null : Number(match[3]);
      if (third === null) return first + second / 100;
      return first * 60 + second + third / 100;
    }
    return num(text);
  }

  function normalizeName(value) {
    return fold(value)
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\b(kosmaz|satilik|ap|apapranti|kg|k|db|sk|gkr|og|go|bb|kb|ds)\b/g, ' ')
      .replace(/[^a-z0-9 ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function mapKey(map, name) {
    const key = normalizeName(name);
    if (!key) return null;
    if (map.has(key)) return key;
    for (const candidate of map.keys()) {
      if (candidate.length >= 5 && (candidate.startsWith(key) || key.startsWith(candidate))) return candidate;
    }
    return null;
  }

  const DATE_CELL = /^(\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{4})$/;
  const NAME_LINE = /^[A-Za-zÇĞİÖŞÜçğıöşü0-9 .'\-]{3,40}$/;

  function parseHistory(lines, startIndex, contextName, context) {
    const header = cellsOf(lines[startIndex]);
    const columns = {
      date: columnIndex(header, [/^tarih/]),
      name: columnIndex(header, [/at\s*(adi|ismi)/, /^at$/]),
      city: columnIndex(header, [/hipodrom/, /sehir/]),
      raceNo: columnIndex(header, [/k\.?\s*no/, /kosu\s*no/]),
      distance: columnIndex(header, [/mesafe/]),
      surface: columnIndex(header, [/pist/]),
      finish: columnIndex(header, [/^s$/, /sira/, /sonuc/]),
      time: columnIndex(header, [/derece/]),
      weight: columnIndex(header, [/kilo/]),
      jockey: columnIndex(header, [/jokey/]),
      odds: columnIndex(header, [/gny/, /ganyan/]),
      group: columnIndex(header, [/grup/, /sinif/]),
      breed: columnIndex(header, [/cins/, /irk/]),
      hp: columnIndex(header, [/^p$/, /puan/, /^hp$/]),
      remaining: columnIndex(header, [/kalan/])
    };
    const rows = [];
    let skipped = 0;
    let currentName = contextName || '';
    let table = context || null;
    for (let index = startIndex + 1; index < lines.length; index += 1) {
      const line = String(lines[index] || '').trim();
      if (!line || isSeparator(line)) continue;
      const nextContext = contextOf(line);
      if (nextContext) { table = nextContext; continue; }
      if (headerType(line) || isHelperTitle(line) || /^\d+\.\s*kosu\b/.test(fold(line))) break;
      const cells = cellsOf(lines[index]);
      if (cells.length < 3) {
        // At başlığı ayrı satırdaysa (tablo başlığı olmayan Detaylı Karşılaştırma biçimi).
        if (NAME_LINE.test(line) && !/\d{4}/.test(line) && !/tarih|hipodrom|mesafe|derece/i.test(line)) currentName = line;
        continue;
      }
      const pick = (key) => (columns[key] >= 0 ? cells[columns[key]] : '');
      const date = isoDate(pick('date')) || isoDate(cells.find((cell) => DATE_CELL.test(cell)) || '');
      const name = columns.name >= 0 ? cells[columns.name] : currentName;
      if (!date || !normalizeName(name)) {
        // Sağı/solu kırpılmış satır: tarih veya at adı yoksa analize bağlanmaz, sayılır.
        if (cells.filter(Boolean).length >= 3) skipped += 1;
        continue;
      }
      rows.push({
        date,
        name,
        city: pick('city') || table?.city || '',
        raceNo: num(pick('raceNo')),
        distance: num(pick('distance')) ?? table?.distance ?? null,
        surface: pick('surface') || table?.surface || '',
        finish: num(pick('finish')),
        time: seconds(pick('time')),
        weight: num(pick('weight')),
        jockey: pick('jockey'),
        odds: num(pick('odds')),
        group: pick('group'),
        breed: pick('breed'),
        hp: num(pick('hp')),
        remaining: num(pick('remaining'))
      });
    }
    return { rows, skipped };
  }

  function parseWorkouts(lines, startIndex) {
    const header = cellsOf(lines[startIndex]);
    const nameIndex = columnIndex(header, [/at\s*(adi|ismi)/]);
    const distanceColumns = [];
    header.forEach((cell, index) => {
      const match = fold(cell).match(/(\d{3,4})\s*m/);
      if (match) distanceColumns.push({ index, distance: Number(match[1]) });
    });
    const dateIndex = columnIndex(header, [/idman\s*tarihi/, /^i\.\s*tarihi/, /^tarih/]);
    const surfaceIndex = columnIndex(header, [/pist/]);
    const typeIndex = columnIndex(header, [/idman\s*turu/, /tur/]);
    const venueIndex = columnIndex(header, [/hipodrom/, /sehir/, /^i\.\s*hip/]);
    const rows = [];
    for (let index = startIndex + 1; index < lines.length; index += 1) {
      const line = lines[index];
      if (!line || isSeparator(line) || headerType(line)) break;
      const cells = cellsOf(line);
      if (cells.length < 3) continue;
      const name = nameIndex >= 0 ? cells[nameIndex] : '';
      if (!normalizeName(name)) continue;
      const times = {};
      for (const column of distanceColumns) {
        const value = seconds(cells[column.index]);
        if (value !== null) times[column.distance] = value;
      }
      rows.push({
        name,
        times,
        date: isoDate(dateIndex >= 0 ? cells[dateIndex] : ''),
        surface: surfaceIndex >= 0 ? cells[surfaceIndex] : '',
        type: typeIndex >= 0 ? cells[typeIndex] : '',
        venue: venueIndex >= 0 ? cells[venueIndex] : ''
      });
    }
    return rows;
  }

  function parseStats(lines, startIndex) {
    const header = cellsOf(lines[startIndex]);
    const nameIndex = columnIndex(header, [/at\s*(adi|ismi)/]);
    const startsIndex = columnIndex(header, [/kosu\s*sayisi/]);
    const winIndex = columnIndex(header, [/1['’]?\s*incilik/, /^1$/]);
    const placeIndex = columnIndex(header, [/2['’]?\s*incilik/, /^2$/]);
    const thirdIndex = columnIndex(header, [/3['’]?\s*uncu/, /^3$/]);
    const earningIndex = columnIndex(header, [/kazanc/]);
    const rows = [];
    for (let index = startIndex + 1; index < lines.length; index += 1) {
      const line = lines[index];
      if (!line || isSeparator(line) || headerType(line)) break;
      const cells = cellsOf(line);
      if (cells.length < 3) continue;
      const name = nameIndex >= 0 ? cells[nameIndex] : '';
      if (!normalizeName(name)) continue;
      rows.push({
        name,
        starts: num(startsIndex >= 0 ? cells[startsIndex] : ''),
        wins: num(winIndex >= 0 ? cells[winIndex] : ''),
        places: num(placeIndex >= 0 ? cells[placeIndex] : ''),
        thirds: num(thirdIndex >= 0 ? cells[thirdIndex] : ''),
        earnings: num(earningIndex >= 0 ? cells[earningIndex] : '')
      });
    }
    return rows;
  }

  function indexRows(rows) {
    const map = new Map();
    for (const row of rows) {
      const key = normalizeName(row.name);
      if (!key) continue;
      const bucket = map.get(key) || [];
      bucket.push(row);
      map.set(key, bucket);
    }
    return map;
  }

  function analyze(text) {
    const source = String(text || '');
    if (!source.trim()) return { ok: false, version: VERSION, reason: 'empty' };
    const key = `${source.length}:${hash(source)}`;
    if (cache.has(key)) return cache.get(key);
    let result;
    try {
      const lines = linesOf(source);
      // Her tablo başlığı ayrı bir bloktur: adım adım yapıştırılan ikinci, üçüncü karşılaştırma
      // veya idman tablosu da okunur. Bülten başlığı yalnız ilk kez sayılır.
      const starts = [];
      let hasProgram = false;
      for (let index = 0; index < lines.length; index += 1) {
        const type = typeAt(lines, index);
        if (!type || (type === 'program' && hasProgram)) continue;
        hasProgram = hasProgram || type === 'program';
        starts.push({ type, index });
      }
      const blocksOf = (type) => starts.filter((item) => item.type === type).map((start) => {
        const next = starts.find((item) => item.index > start.index);
        return { start: start.index, lines: lines.slice(start.index, next ? next.index : lines.length) };
      });
      const programBlock = blocksOf('program')[0] || null;
      const historyBlocks = blocksOf('history');
      const workoutBlocks = blocksOf('workouts');
      const statsBlocks = blocksOf('stats');
      const helperIndexes = new Set();
      for (const [start, end] of helperRanges(lines)) {
        for (let index = start; index < end; index += 1) helperIndexes.add(index);
      }
      const removeIndexes = new Set();
      for (const item of [...historyBlocks, ...workoutBlocks, ...statsBlocks]) {
        for (let index = item.start; index < item.start + item.lines.length; index += 1) removeIndexes.add(index);
        if (item.start > 0 && isBlockTitle(lines[item.start - 1])) removeIndexes.add(item.start - 1);
      }
      // Bülten başlığı varsa yalnız yardımcı tablolar çıkarılır. Başlığın üstündeki satırlar
      // ("5. Koşu … 1300 Kum", ikramiye, hipodrom) koşuya aittir ve KIRPILMAZ.
      const programLines = lines.filter((line, index) => !helperIndexes.has(index) && (programBlock || !removeIndexes.has(index)));
      const historyContext = (block) => {
        let name = '';
        for (let index = block.start - 1; index >= 0 && index >= block.start - 4; index -= 1) {
          const line = String(lines[index] || '').trim();
          if (!line || isSeparator(line)) continue;
          const context = contextOf(line);
          if (context) return { name, context };
          if (headerType(line) || isBlockTitle(line)) continue;
          if (!name && NAME_LINE.test(line) && !/\d{4}/.test(line)) name = line;
          else break;
        }
        return { name, context: null };
      };
      const unique = (rows, keyOf) => [...new Map(rows.map((row) => [keyOf(row), row])).values()];
      let skippedHistory = 0;
      const historyRows = unique(historyBlocks.flatMap((block) => {
        const around = historyContext(block);
        const parsed = parseHistory(block.lines, 0, around.name, around.context);
        skippedHistory += parsed.skipped;
        return parsed.rows;
      }), (row) => [normalizeName(row.name), row.date, fold(row.city), row.raceNo, row.distance, row.time].join('|'));
      const workoutRows = unique(workoutBlocks.flatMap((block) => parseWorkouts(block.lines, 0)),
        (row) => [normalizeName(row.name), row.date, JSON.stringify(row.times)].join('|'));
      const statsRows = unique(statsBlocks.flatMap((block) => parseStats(block.lines, 0)), (row) => normalizeName(row.name));
      const warnings = [];
      if (skippedHistory) warnings.push(`Karşılaştırma tablosunda ${skippedHistory} satırda tarih veya at adı okunamadı (kesik kopya); bu satırlar analize bağlanmadı.`);
      if (historyBlocks.length && !historyRows.length) warnings.push('Karşılaştırma tablosu bulundu ancak hiçbir satır okunamadı; Tarih ve At Adı sütunlarını da kopyalayın.');
      if (workoutBlocks.length && !workoutRows.length) warnings.push('İdman tablosu bulundu ancak hiçbir satır okunamadı; At Adı sütununu da kopyalayın.');
      const joined = (blocks) => blocks.map((block) => block.lines.join('\n').trim()).join('\n');
      result = {
        ok: true,
        version: VERSION,
        blocks: {
          program: Boolean(programBlock),
          history: historyBlocks.length > 0,
          workouts: workoutBlocks.length > 0,
          stats: statsBlocks.length > 0
        },
        programText: programLines.join('\n').trim(),
        workoutText: joined(workoutBlocks),
        historyText: joined(historyBlocks),
        statsText: joined(statsBlocks),
        warnings,
        historyRows,
        workoutRows,
        statsRows,
        historyByHorse: indexRows(historyRows),
        workoutsByHorse: indexRows(workoutRows),
        statsByHorse: indexRows(statsRows)
      };
      result.counts = {
        program: programBlock ? 1 : 0,
        history: historyRows.length,
        workouts: workoutRows.length,
        stats: statsRows.length
      };
      result.hint = result.blocks.program && !result.blocks.history && !result.blocks.workouts && !result.blocks.stats;
    } catch (error) {
      result = { ok: false, version: VERSION, reason: error?.message || String(error) };
    }
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
    cache.set(key, result);
    return result;
  }

  function lookup(map, name) {
    if (!map || !map.size) return null;
    const key = mapKey(map, name);
    return key ? map.get(key) : null;
  }

  function attachToRaces(races, omni, options = {}) {
    const raceDate = isoDate(options.raceDate || '');
    if (!Array.isArray(races) || !omni || !omni.ok) return { history: 0, workouts: 0, stats: 0 };
    const summary = { history: 0, workouts: 0, stats: 0 };
    for (const race of races) {
      for (const horse of race?.horses || []) {
        const history = lookup(omni.historyByHorse, horse.name);
        if (history && history.length) {
          const past = history
            .filter((row) => row.date && (!raceDate || row.date < raceDate))
            .sort((a, b) => String(b.date).localeCompare(String(a.date)))
            .slice(0, 8);
          if (past.length) {
            horse.previousRaces = past;
            horse.recentRaces = past;
            if (horse.previousRaceType === undefined && past[0].group) horse.previousRaceType = past[0].group;
            if (horse.previousFieldHp === undefined && past[0].hp !== null) horse.previousFieldHp = past[0].hp;
            if (horse.previousWeight === undefined && past[0].weight !== null) horse.previousWeight = past[0].weight;
            summary.history += 1;
          }
        }
        const workout = lookup(omni.workoutsByHorse, horse.name);
        if (workout && workout.length) {
          const best = workout[0];
          if (horse.omniWorkout === undefined) horse.omniWorkout = best;
          if (horse.workoutTimes === undefined) horse.workoutTimes = best.times;
          summary.workouts += 1;
        }
        const stats = lookup(omni.statsByHorse, horse.name);
        if (stats && stats.length) {
          if (horse.careerStats === undefined) horse.careerStats = stats[0];
          summary.stats += 1;
        }
      }
    }
    return summary;
  }

  function summary(omni) {
    if (!omni || !omni.ok) return { program: false, history: 0, workouts: 0, stats: 0 };
    return { program: omni.blocks.program, history: omni.counts.history, workouts: omni.counts.workouts, stats: omni.counts.stats };
  }

  return { VERSION, VERSION_TAG: VERSION, analyze, attachToRaces, summary, normalizeName, cleanBulletinText, _cache: cache };
});
