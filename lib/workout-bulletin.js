// v304 — Yapıştırılan İDMAN (galop) verisi + idman jokeyi eşleştirmesi: tek ekranda bültenin altına eklenen idman tablosunu
// ayrıştırır, saniye/metre hız endeksine çevirir ve yalnız İDMAN VERİSİ OLAN atlara sınırlı bir
// puan deltası uygular. İzole, deterministik ve ağsızdır.
//
// Tasarım sınırları (non-destructive):
//   • İdman verisi yoksa `protectRanking` girdiyi AYNI referansla döndürür (v300 davranışı bayt-eşit).
//   • Yabancı bültende idman eşleştirmesi yapılmaz (TJK idmanı yabancı pistte yok).
//   • En İyi Derece boş + Şartlı 1 / Maiden koşuda delta tavanı en yüksektir (ana belirleyici),
//     diğer koşularda daha küçüktür. Çekirdek ağırlıklar (scoring.js) değişmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../scoring'), require('./jockey-pair'), require('./tr-lower'));
  } else {
    root.RaceWorkoutBulletin = factory(root.RaceScoring, root.RaceJockeyPair, root.RaceTrLower);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (scoring, jockeyPair, trLowerModule) {
  const VERSION = 'v304.0';
  const MARKER = '\n\n--- IDMAN_VERISI ---\n\n';
  const MARKER_RE = /^[ \t]*[-=]{2,}[ \t]*IDMAN_VERISI[ \t]*[-=]{2,}[ \t]*$/im;
  const TACK_RE = /^(KG|K|DB|SKG|SK|GKR|DS|KB|BB|GÖ|G)$/;
  const DISTANCE_CELL_RE = /^(\d{3,4})\s*(?:m|mt|metre)?$/i;
  const TYPE_WEIGHTS = Object.freeze({ galop: 1, sprint: 0.92, kenter: 0.78, other: 0.95 });
  // En İyi Derece boşken idman hızının puan tavanı. Maiden/Şartlı 1'de ana belirleyici,
  // diğer koşularda destekleyici sinyal kalır.
  const BONUS_CAP = Object.freeze({ primary: 14, secondary: 9, default: 5 });
  // İdman jokeyi = yarış jokeyi eşleşmesi. Puan katkısı sınırlıdır; asıl hız deltası BONUS_CAP'te.
  const JOCKEY_BONUS_CAP = Object.freeze({ primary: 4, secondary: 3, default: 2 });

  function text(value) {
    return typeof value === 'string' ? value : '';
  }
  // v340.0 — Türkçe küçük harf tek kaynaktan (`lib/tr-lower.js`): `toLocaleLowerCase('tr-TR')`
  // ile BİREBİR aynı çıktı, ölçülen 3,06x daha hızlı (bu fonksiyon profilde 38 ms yiyordu).
  const trLower = trLowerModule?.trLower || ((value) => text(value).toLocaleLowerCase('tr-TR'));
  function lower(value) {
    return trLower(value);
  }
  function num(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }
  function round1(value) {
    return Math.round(value * 10) / 10;
  }
  function round2(value) {
    return Math.round(value * 100) / 100;
  }
  function clamp(value, lo, hi) {
    return Math.max(lo, Math.min(hi, value));
  }

  function normalizeName(value) {
    return String(value || '')
      .toLocaleLowerCase('tr-TR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ı/g, 'i')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function cleanHorseName(value) {
    let name = String(value || '')
      .replace(/\(Koşmaz\)/gi, ' ')
      .replace(/\([^)]*\d[^)]*\)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const tokens = name.split(' ').filter(Boolean);
    while (tokens.length > 1) {
      const token = tokens.at(-1).toUpperCase().replace(/[^A-ZÇĞİÖŞÜ]/g, '');
      if (!TACK_RE.test(token)) break;
      tokens.pop();
    }
    name = tokens.join(' ').replace(/^[\s.,;:|-]+|[\s.,;:|-]+$/g, '').trim();
    return name;
  }

  // TJK idman hücresi bazen "APApranti" / "AP" ekini jokey adına yapıştırır. Eşleştirmeden
  // önce bu durum eki temizlenir; soyadı ve ad baş harfleri aynı kalır.
  function cleanJockeyName(value) {
    return String(value || '')
      .replace(/AP\s*Apranti/gi, ' ')
      .replace(/\bApranti\b/gi, ' ')
      .replace(/\bAP\b\.?/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function jockeyNamesMatch(left, right) {
    const a = cleanJockeyName(left);
    const b = cleanJockeyName(right);
    if (!a || !b || !jockeyPair || typeof jockeyPair.jockeyNamesMatch !== 'function') return false;
    return jockeyPair.jockeyNamesMatch(a, b) === true;
  }

  // "2.04.59" · "2:04.59" · "1.02.15" · "61.20" · "61,20" → saniye. Eksik/geçersiz değer null.
  function parseTime(value) {
    let raw = String(value ?? '').trim();
    if (!raw || /^[-–—]+$/.test(raw)) return null;
    raw = raw.replace(/\s+/g, '').replace(/,/g, '.');
    const three = raw.match(/^(\d{1,2})[.:](\d{1,2})[.:](\d{1,2})$/);
    if (three) {
      const minutes = Number(three[1]);
      const seconds = Number(three[2]);
      const hundredths = Number(three[3]);
      if (seconds >= 60 || hundredths >= 100) return null;
      const total = minutes * 60 + seconds + hundredths / 100;
      return total > 0 ? total : null;
    }
    const two = raw.match(/^(\d{1,3})[.:](\d{1,2})$/);
    if (two) {
      const first = Number(two[1]);
      const second = Number(two[2]);
      // "1.02" (1 dk 2 sn) ile "61.20" (61,20 sn) ayrımı: küçük ilk parça dakika sayılır.
      const total = first <= 5 && second < 60 ? first * 60 + second : first + second / 100;
      return total > 0 ? total : null;
    }
    return null;
  }

  function isoDate(value) {
    const match = String(value || '').trim().match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (!match) return '';
    return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  }

  function daysBetween(from, to) {
    if (!from || !to) return null;
    const start = Date.parse(`${from}T00:00:00Z`);
    const end = Date.parse(`${to}T00:00:00Z`);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
    return Math.round((end - start) / 86400000);
  }

  function splitCells(line) {
    const raw = String(line ?? '');
    let best = null;
    let bestCount = 0;
    for (const separator of ['\t', '|', ';']) {
      const count = raw.split(separator).length - 1;
      if (count > bestCount) {
        bestCount = count;
        best = separator;
      }
    }
    return best ? raw.split(best).map((cell) => cell.trim()) : [raw.trim()];
  }

  function distanceCells(cells) {
    return cells.filter((cell) => DISTANCE_CELL_RE.test(cell.trim()));
  }

  function isWorkoutHeader(line) {
    const cells = splitCells(line).filter(Boolean);
    if (cells.length < 3) return false;
    const lowered = cells.map((cell) => lower(cell));
    const hasName = lowered.some((cell) => /^at\s*(ad[ıi]|ismi)$|^at$/.test(cell));
    const hasDate = lowered.some((cell) => /idman\s*tarihi|i\.\s*tarihi|^tarih$/.test(cell));
    const distances = distanceCells(cells);
    // Bültenin ana at tablosu Yaş/Sıklet/Jokey taşır; idman tablosu mesafe sütunları taşır.
    // TJK "İdman İstatistikleri" sayfası da Yaş sütunu basar; onu "İ. Tarihi" + mesafeler ele verir.
    const statisticsPage = distances.length >= 2 && lowered.some((cell) => /^i\.\s*tarihi$/.test(cell));
    const bulletinLike = lowered.some((cell) => (statisticsPage ? /^(sıklet|siklet|jokey|orijin)$/ : /^(yaş|yas|sıklet|siklet|jokey|orijin)$/).test(cell));
    return hasName && !bulletinLike && (hasDate || distances.length >= 2) && distances.length >= 1;
  }

  // İdman tablosunun sütunları: At No/At Adı + mesafe sütunları + İdman Tarihi/Jokeyi/Pist.
  // Bülten tablosu ise Sıklet/AGF/Gny/Orijin/HP/Son 6 taşır. İki tablo altlı-üstlü
  // yapıştırıldığında hangi satırın hangi tabloya ait olduğu bu imzadan anlaşılır.
  function isBulletinHeader(line) {
    const cells = splitCells(line).filter(Boolean);
    if (cells.length < 5) return false;
    const lowered = cells.map((cell) => lower(cell));
    const hasWeight = lowered.some((cell) => /^(s[ıi]klet|siklet|kilo)$/.test(cell));
    const hasMarket = lowered.some((cell) => /^(agf|gny|ganyan|oran)$/.test(cell));
    const hasBulletinField = lowered.some((cell) => /^(orijin|hp|son\s*6(?:\s*yar[ıi][sş])?|kgs|s20|en\s*i̇yi\s*d(?:erece)?|en\s*iyi\s*d(?:erece)?|at\s*ismi)$/.test(cell));
    return hasWeight && (hasMarket || hasBulletinField);
  }

  function isRaceHeader(line) {
    const value = String(line || '').trim();
    if (!/^\d{1,2}\s*\.\s*ko[sş]u\b/i.test(value)) return false;
    // Adı olan koşu ("6. Koşu : LARA KOŞUSU") da başlıktır.
    return (value.match(/\d\s*\.\s*ko[sş]u/gi) || []).length === 1;
  }

  function isNavigationSummary(line) {
    const value = String(line || '');
    return (value.match(/\d{1,2}\s*\.\s*ko[sş]u/gi) || []).length >= 2;
  }

  function isNoiseLine(line) {
    const value = String(line || '').trim();
    if (!value) return false;
    if (isRaceHeader(value) || isWorkoutHeader(value) || isBulletinHeader(value)) return false;
    if (isNavigationSummary(value)) return true;
    const cells = splitCells(value).filter(Boolean);
    // Gerçek tablo satırlarını yalnızca çok hücreli satırlarda ara; menü/footer tek/iki hücrelidir.
    if (cells.length >= 4) return false;
    const folded = lower(value).replace(/\s+/g, ' ').trim();
    if (/^(kurumsal|yar[ıi][sş]sever|beyaz masa|gazi|tjk|sonu[cç]lar|program|istatistik|kupon|yard[ıi]m|[ıi]leti[sş]im|ana sayfa|giri[sş]|üye ol|standart bülten|idman bilgileri)\b/.test(folded)) return true;
    if (/^(ganyan|sab[ıi]t [ıi]lk 2|sab[ıi]t|ikili|üçlü|s[ıi]ral[ıi] ikili|alt[ıi]l[ıi]|6'?l[ıi] ganyan|7'?li ganyan|bahis|bilet|kupon türleri)\b/.test(folded)) return true;
    return false;
  }

  function dominantSeparator(line) {
    for (const separator of ['\t', '|', ';']) {
      if (String(line || '').includes(separator)) return separator;
    }
    return '|';
  }

  // "1,65 | 12 | 3" veya tek başına "1,65": önceki satırın eksik Gny/AGF/St hücreleridir.
  function isContinuationLine(cells) {
    if (!Array.isArray(cells) || !cells.length || cells.length > 4) return false;
    const first = String(cells[0] || '').trim();
    if (!/^(?:%?\d{1,3}(?:[.,]\d+)?|\d{1,2}[.:]\d{2}[.:]\d{2})$/.test(first)) return false;
    if (cells.length === 1) return true;
    const second = String(cells[1] || '').trim();
    return /^(?:%?\d{1,3}(?:[.,]\d+)?|)$/.test(second);
  }

  function lastContentIndex(lines) {
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      if (String(lines[index] || '').trim()) return index;
    }
    return -1;
  }

  function trimBlankLines(lines) {
    const copy = [...lines];
    while (copy.length && !String(copy[0] || '').trim()) copy.shift();
    while (copy.length && !String(copy[copy.length - 1] || '').trim()) copy.pop();
    return copy;
  }

  // Metni { bulletin, workoutText } olarak ayırır. Sıra bağımsızdır: İdman tablosu bültenin
  // üstünde de altında da olabilir. Tek geçişte satırları bölüm başlıklarına göre ayırır;
  // TJK menü/bahis gürültüsünü atar; En İyi D. ile Gny arasında kırılan satırı birleştirir.
  function splitWorkout(input) {
    const raw = String(input ?? '').replace(/\r\n?/g, '\n');
    const marker = raw.match(MARKER_RE);
    if (marker && marker.index !== undefined) {
      const start = marker.index;
      const end = start + marker[0].length;
      return {
        bulletin: raw.slice(0, start).trimEnd(),
        workoutText: raw.slice(end).trim(),
        detected: 'marker',
        stacked: false,
        order: 'bulletin-first',
        stats: { bulletinLines: 0, workoutLines: 0 }
      };
    }

    const lines = raw.split('\n');
    const bulletin = [];
    const workout = [];
    let section = '';
    let firstSection = '';
    let sawWorkoutHeader = false;
    let sawBulletinHeader = false;
    let bulletinHeaderCells = 0;

    const nextMeaningful = (from) => {
      for (let index = from; index < lines.length; index += 1) {
        const value = String(lines[index] || '').trim();
        if (!value || isNoiseLine(value)) continue;
        return value;
      }
      return '';
    };

    for (let index = 0; index < lines.length; index += 1) {
      // Satır OLDUĞU GİBİ saklanır: baştaki/sondaki sekme boş hücredir. Kırpılınca sonuç
      // tablosundaki sütunlar bir sola kayıyor ve devam eden yarış günü bloke oluyordu.
      const line = String(lines[index] || '').replace(/[ \u00a0]+$/, '');
      const value = String(line || '').trim();
      if (!value) {
        if (section === 'bulletin') bulletin.push('');
        else if (section === 'workout') workout.push('');
        continue;
      }
      if (isNoiseLine(value)) continue;

      if (isWorkoutHeader(value)) {
        section = 'workout';
        if (!firstSection) firstSection = 'workout';
        sawWorkoutHeader = true;
        workout.push(line);
        continue;
      }
      if (isBulletinHeader(value)) {
        section = 'bulletin';
        if (!firstSection) firstSection = 'bulletin';
        sawBulletinHeader = true;
        bulletinHeaderCells = splitCells(value).filter((cell) => cell !== '').length;
        bulletin.push(line);
        continue;
      }
      if (isRaceHeader(value)) {
        // Sınırda olan koşu başlığı, hemen altındaki tablo başlığının bölümüne aittir.
        const next = nextMeaningful(index + 1);
        if (isWorkoutHeader(next)) section = 'workout';
        else if (isBulletinHeader(next)) section = 'bulletin';
        // TJK bültenlerinde koşu başlığı ile at tablosu arasında "İkramiye:" satırı olabilir;
        // bu satır başlığın bölümünü belirleyemez. Varsayılan olarak koşu başlığı bültendir.
        if (!section) section = 'bulletin';
        if (!firstSection) firstSection = section;
        (section === 'workout' ? workout : bulletin).push(line);
        continue;
      }
      if (!section) continue;

      if (section === 'bulletin') {
        const cells = splitCells(value);
        const previousIndex = lastContentIndex(bulletin);
        if (previousIndex >= 0 && bulletinHeaderCells > 0) {
          const previous = bulletin[previousIndex];
          const previousCells = splitCells(previous).length;
          if (previousCells < bulletinHeaderCells && isContinuationLine(cells)) {
            const separator = dominantSeparator(previous);
            bulletin[previousIndex] = String(previous).trimEnd().endsWith(separator)
              ? `${String(previous).trimEnd()}${value}`
              : `${String(previous).trimEnd()}${separator}${value}`;
            continue;
          }
        }
        bulletin.push(line);
      } else {
        workout.push(line);
      }
    }

    const bulletinText = trimBlankLines(bulletin).join('\n');
    const workoutText = trimBlankLines(workout).join('\n');
    if (sawWorkoutHeader) {
      return {
        bulletin: bulletinText,
        workoutText,
        detected: 'header',
        stacked: sawBulletinHeader,
        order: firstSection === 'workout' ? 'workout-first' : 'bulletin-first',
        stats: { bulletinLines: bulletinText ? bulletinText.split('\n').length : 0, workoutLines: workoutText ? workoutText.split('\n').length : 0 }
      };
    }
    if (sawBulletinHeader) {
      return {
        bulletin: bulletinText,
        workoutText: '',
        detected: '',
        stacked: false,
        order: firstSection || 'bulletin-first',
        stats: { bulletinLines: bulletinText ? bulletinText.split('\n').length : 0, workoutLines: 0 }
      };
    }
    return { bulletin: raw, workoutText: '', detected: '', stacked: false, order: '', stats: { bulletinLines: raw.split('\n').length, workoutLines: 0 } };
  }

  function parseWorkoutTable(input) {
    const source = splitWorkout(input).workoutText || String(input ?? '');
    const lines = source.split(/\r?\n/).filter((line) => line.trim());
    let headerIndex = lines.findIndex(isWorkoutHeader);
    if (headerIndex < 0) return { rows: [], distances: [], header: [], separator: null };
    const header = splitCells(lines[headerIndex]);
    const lowered = header.map((cell) => lower(cell));
    const indexOf = (pattern) => lowered.findIndex((cell) => pattern.test(cell));
    const noIndex = indexOf(/^at\s*no$|^no$|^n$/);
    const nameIndex = indexOf(/^at\s*(ad[ıi]|ismi)$|^at$/);
    const dateIndex = indexOf(/idman\s*tarihi|i\.\s*tarihi|^tarih$/);
    const typeIndex = indexOf(/(?:idman|i\.)\s*t[üu]r[üu]|^t[üu]r$/);
    const jockeyIndex = indexOf(/(?:idman|i\.)\s*jokey|jokey\s*ad[ıi]|^jokey$/);
    const trackIndex = indexOf(/^pist$/);
    const distances = header
      .map((cell, index) => ({ index, distance: Number((cell.match(DISTANCE_CELL_RE) || [])[1]) }))
      .filter((entry) => Number.isFinite(entry.distance) && entry.distance >= 100);
    const rows = [];
    for (let lineIndex = headerIndex + 1; lineIndex < lines.length; lineIndex += 1) {
      const line = lines[lineIndex];
      if (/^[\s|;:\-–—]+$/.test(line)) continue;
      const cells = splitCells(line);
      if (!cells.length) continue;
      const name = cleanHorseName(nameIndex >= 0 ? cells[nameIndex] : cells.find((cell) => /[A-Za-zÇĞİÖŞÜçğıöşü]{2}/.test(cell)) || '');
      if (!name) continue;
      const times = {};
      for (const entry of distances) {
        const seconds = parseTime(cells[entry.index]);
        if (seconds) times[entry.distance] = seconds;
      }
      if (!Object.keys(times).length) continue;
      const dateText = dateIndex >= 0 ? cells[dateIndex] : cells.find((cell) => /^\d{1,2}[./-]\d{1,2}[./-]\d{4}$/.test(cell)) || '';
      const no = noIndex >= 0 ? Number((cells[noIndex] || '').match(/\d{1,2}/)?.[0]) : null;
      rows.push({
        no: Number.isSafeInteger(no) && no > 0 ? no : null,
        name,
        key: normalizeName(name),
        date: isoDate(dateText),
        type: typeIndex >= 0 ? text(cells[typeIndex]) : '',
        track: trackIndex >= 0 ? text(cells[trackIndex]) : '',
        jockey: jockeyIndex >= 0 ? text(cells[jockeyIndex]) : '',
        jockeyKey: normalizeName(cleanJockeyName(jockeyIndex >= 0 ? cells[jockeyIndex] : '')),
        times
      });
    }
    return { rows, distances: distances.map((entry) => entry.distance), header, separator: null };
  }

  function typeWeight(type) {
    const value = lower(type);
    if (/kenter|canter/.test(value)) return TYPE_WEIGHTS.kenter;
    if (/sprint/.test(value)) return TYPE_WEIGHTS.sprint;
    if (/galop|gallop/.test(value)) return TYPE_WEIGHTS.galop;
    return TYPE_WEIGHTS.other;
  }

  function formatSeconds(seconds) {
    const value = Number(seconds);
    if (!Number.isFinite(value) || value <= 0) return '';
    const minutes = Math.floor(value / 60);
    const rest = (value - minutes * 60).toFixed(2).padStart(5, '0');
    return minutes > 0 ? `${minutes}.${rest}` : rest;
  }

  // Satırı hedef mesafeye ve yarış gününe göre ağırlıklı hız endeksine çevirir (m/s).
  function speedIndex(row, targetDistance, raceDate) {
    if (!row || !row.times) return null;
    const target = Number(targetDistance) > 0 ? Number(targetDistance) : 1000;
    const entries = [];
    for (const [distanceText, seconds] of Object.entries(row.times)) {
      const distance = Number(distanceText);
      if (!Number.isFinite(distance) || distance < 100 || !Number.isFinite(seconds) || seconds <= 0) continue;
      const age = daysBetween(row.date, raceDate);
      if (age !== null && age < 0) continue;
      const speed = distance / seconds;
      const distanceWeight = 1 / (1 + Math.abs(distance - target) / 600);
      const recencyWeight = age === null ? 0.7 : Math.max(0.45, 1 / (1 + age / 90));
      entries.push({ distance, seconds, speed, age, weight: distanceWeight * recencyWeight * typeWeight(row.type) });
    }
    if (!entries.length) return null;
    const totalWeight = entries.reduce((sum, entry) => sum + entry.weight, 0) || 1;
    const speedValue = entries.reduce((sum, entry) => sum + entry.speed * entry.weight, 0) / totalWeight;
    const bestSpeed = Math.max(...entries.map((entry) => entry.speed));
    const ages = entries.map((entry) => entry.age).filter((age) => age !== null);
    const closest = entries.reduce((best, entry) => {
      if (!best) return entry;
      const bestGap = Math.abs(best.distance - target);
      const entryGap = Math.abs(entry.distance - target);
      return entryGap < bestGap || (entryGap === bestGap && entry.speed > best.speed) ? entry : best;
    }, null);
    return {
      speed: speedValue,
      bestSpeed,
      entries,
      weight: totalWeight,
      distances: entries.map((entry) => entry.distance).sort((a, b) => b - a),
      samples: entries.length,
      recencyDays: ages.length ? Math.min(...ages) : null,
      type: row.type || '',
      bestDistance: closest?.distance ?? null,
      bestSeconds: closest?.seconds ?? null,
      bestTime: closest ? formatSeconds(closest.seconds) : ''
    };
  }

  function horseKey(horse) {
    const number = Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
    const name = normalizeName(horse?.name || '');
    return Number.isSafeInteger(number) && number > 0 ? `no:${number}|${name}` : `name:${name}`;
  }

  function buildRowMaps(rows) {
    const byName = new Map();
    const byNo = new Map();
    for (const row of rows) {
      if (row.key && !byName.has(row.key)) byName.set(row.key, row);
      if (Number.isSafeInteger(row.no) && row.no > 0 && !byNo.has(row.no)) byNo.set(row.no, row);
    }
    return { byName, byNo };
  }

  function findRow(horse, maps) {
    const key = normalizeName(horse?.name || '');
    if (key) {
      // At numarası her koşuda tekrar eder; isim tutmuyorsa numarayla eşleştirmek YANLIŞ ata
      // başka koşunun idmanını yazar. Numara yalnız adsız satırlarda yedektir.
      return maps.byName.get(key) || null;
    }
    const number = Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
    return Number.isSafeInteger(number) && number > 0 ? maps.byNo.get(number) || null : null;
  }

  // Eşleştirme (mutasyonsuz): koşu başına eşleşen atlar ve eksik koşular.
  function matchRaces(races, rows, options = {}) {
    const list = Array.isArray(races) ? races : [];
    const maps = buildRowMaps(Array.isArray(rows) ? rows : []);
    const matches = new Map();
    const matchedRaces = [];
    const missingRaces = [];
    for (const race of list) {
      const horses = Array.isArray(race?.horses) ? race.horses : [];
      if (!horses.length) continue;
      const raceMatches = [];
      for (const horse of horses) {
        const row = findRow(horse, maps);
        if (!row) continue;
        const index = speedIndex(row, race.distance, options.raceDate || race.date);
        if (!index) continue;
        raceMatches.push({ horse, row, index });
      }
      if (raceMatches.length) {
        matches.set(race, raceMatches);
        matchedRaces.push(race.no);
      } else {
        missingRaces.push(race.no);
      }
    }
    return { matches, matchedRaces, missingRaces, rows: Array.isArray(rows) ? rows : [] };
  }

  // Aynı mesafedeki galopların ağırlıklı referans hızı (m/s).
  function distanceReferences(raceMatches) {
    const buckets = new Map();
    for (const match of Array.isArray(raceMatches) ? raceMatches : []) {
      for (const entry of match.index.entries || []) {
        const bucket = buckets.get(entry.distance) || { weighted: 0, weight: 0 };
        bucket.weighted += entry.speed * entry.weight;
        bucket.weight += entry.weight;
        buckets.set(entry.distance, bucket);
      }
    }
    const references = new Map();
    for (const [distance, bucket] of buckets) {
      if (bucket.weight > 0) references.set(distance, bucket.weighted / bucket.weight);
    }
    return references;
  }

  // Galopları kendi mesafe referansına oranlar (1.0 = saha referansı).
  function relativeSpeedOf(index, references) {
    const entries = Array.isArray(index?.entries) ? index.entries : [];
    if (!entries.length) return null;
    let weighted = 0;
    let weight = 0;
    for (const entry of entries) {
      const reference = references.get(entry.distance);
      if (!Number.isFinite(reference) || reference <= 0) continue;
      weighted += (entry.speed / reference) * entry.weight;
      weight += entry.weight;
    }
    return weight > 0 ? weighted / weight : null;
  }

  function fieldStats(values) {
    const clean = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
    if (!clean.length) return { median: null, min: null, max: null, spread: 0 };
    const middle = Math.floor(clean.length / 2);
    const median = clean.length % 2 ? clean[middle] : (clean[middle - 1] + clean[middle]) / 2;
    const min = clean[0];
    const max = clean[clean.length - 1];
    return { median, min, max, spread: max - min };
  }

  // At nesnelerine idman alanlarını yazar. Eşleşme yoksa hiçbir alan yazılmaz.
  function attachToRaces(races, workoutText, options = {}) {
    const summary = { version: VERSION, rows: 0, races: 0, horses: 0, jockeyMatches: 0, matchedRaces: [], missingRaces: [], foreign: Boolean(options.foreign) };
    if (options.foreign) return summary;
    const table = parseWorkoutTable(workoutText);
    summary.rows = table.rows.length;
    if (!table.rows.length) return summary;
    const matched = matchRaces(races, table.rows, options);
    summary.matchedRaces = matched.matchedRaces;
    summary.missingRaces = matched.missingRaces;
    summary.races = matched.matchedRaces.length;
    for (const raceMatches of matched.matches.values()) {
      // v346 GALOP MESAFE NORMALİZASYONU: ham m/s hızı doğrudan puana çevrilince kısa (400 m)
      // galoplar uzun (1200 m) galopları ezip 100'e yakın puan alıyordu. Her galop, AYNI
      // mesafedeki saha referansına oranlanır (mesafe içi göreli hız); puan bu göreli
      // hızdan üretilir. Mesafeler arası fark böylece puanı saptıramaz.
      const references = distanceReferences(raceMatches);
      raceMatches.forEach((entry) => { entry.index.relativeSpeed = relativeSpeedOf(entry.index, references); });
      const stats = fieldStats(raceMatches.map((entry) => entry.index.relativeSpeed));
      const comparable = raceMatches.length >= 2 && stats.spread > 0;
      for (const entry of raceMatches) {
        const relative = Number.isFinite(entry.index.relativeSpeed) ? entry.index.relativeSpeed : 1;
        const fit = comparable
          ? clamp(50 + ((relative - stats.median) / stats.spread) * 50, 0, 100)
          : 50;
        const horse = entry.horse;
        horse.workoutSource = 'paste';
        horse.workoutSpeedIndex = round2(entry.index.speed);
        horse.workoutBestSpeed = round2(entry.index.bestSpeed);
        horse.workoutType = entry.row.type || 'Galop';
        horse.workoutDate = entry.row.date || '';
        horse.workoutRecencyDays = entry.index.recencyDays;
        horse.workoutComparable = comparable;
        horse.workoutDetail = {
          distances: entry.index.distances,
          samples: entry.index.samples,
          type: entry.row.type || 'Galop',
          bestDistance: entry.index.bestDistance,
          bestTime: entry.index.bestTime
        };
        horse.workoutDistance = entry.index.bestDistance;
        // v330 — BÜLTENİN KENDİ DERECESİ EZİLMEZ: `En İyi D.` sütunundan gelen `workoutTime`
        // (parser idman sütunu) idman tablosunun en iyi galop derecesiyle değiştirilmiyordu;
        // ikisi farklı kaynaktır. Bülten değeri ayrı alanda korunur, tablo değeri ayrı yazılır.
        if (horse.workoutTime && !horse.bulletinWorkoutTime) horse.bulletinWorkoutTime = horse.workoutTime;
        horse.workoutTableTime = entry.index.bestTime || '';
        horse.workoutTime = horse.bulletinWorkoutTime || entry.index.bestTime || horse.workoutTime || '';
        horse.workoutJockey = entry.row.jockey || '';
        horse.jockeyWorkoutMatch = jockeyNamesMatch(entry.row.jockey, horse.jockey);
        horse.jockeyWorkoutType = entry.row.type || '';
        horse.workoutFit = round1(fit);
        summary.horses += 1;
        if (horse.jockeyWorkoutMatch) summary.jockeyMatches = (summary.jockeyMatches || 0) + 1;
      }
    }
    return summary;
  }

  function raceTypeText(race) {
    return [
      race?.raceTypeCategory,
      race?.raceType?.label,
      race?.raceType?.key,
      typeof race?.raceType === 'string' ? race.raceType : '',
      race?.title,
      race?.type
    ].filter((value) => typeof value === 'string').join(' ');
  }
  function isMaidenRace(race) {
    return /maiden|bakire/i.test(raceTypeText(race));
  }
  function isSartliOne(race) {
    return /şartlı\s*[-]?\s*1\b|sartli\s*[-]?\s*1\b/i.test(raceTypeText(race));
  }

  function profileFor(race, horse) {
    const bestTimeMissing = !String(horse?.bestTime ?? '').trim();
    if (bestTimeMissing && (isMaidenRace(race) || isSartliOne(race))) return 'primary';
    if (bestTimeMissing) return 'secondary';
    return 'default';
  }

  // Sınırlı puan deltası. İdman verisi yoksa 0.
  function workoutBonus(horse, race) {
    const fit = num(horse?.workoutFit);
    if (horse?.workoutSource !== 'paste' || fit === null || horse?.workoutComparable === false) {
      return { points: 0, profile: 'none', fit: null, recencyDays: null };
    }
    const profile = profileFor(race, horse);
    const age = num(horse?.workoutRecencyDays);
    const recencyFactor = age === null ? 0.8 : age <= 14 ? 1 : age <= 30 ? 0.9 : age <= 60 ? 0.75 : 0.6;
    const points = round1(clamp((fit - 50) / 50, -1, 1) * BONUS_CAP[profile] * recencyFactor);
    return { points, profile, fit, recencyDays: age, type: horse?.workoutType || '', jockeyMatch: horse?.jockeyWorkoutMatch === true, jockey: horse?.workoutJockey || '' };
  }

  // Puan katmanı: yalnız İDMAN VERİSİ YAPISTIRILMIŞ atlara delta uygular; modelShare yeniden
  // hesaplanır. Hiçbir at idmanlı değilse girdi AYNI referansla döner (bayt-eşit).
  function protectRanking(race, ranked, options = {}) {
    const list = Array.isArray(ranked) ? ranked : [];
    if (options.enabled === false || !list.length) return ranked;
    const rawHorses = Array.isArray(race?.horses) ? race.horses : [];
    const workoutByKey = new Map();
    for (const horse of rawHorses) {
      if (horse?.workoutSource !== 'paste') continue;
      workoutByKey.set(horseKey(horse), horse);
      const name = normalizeName(horse?.name || '');
      if (name) workoutByKey.set(`name:${name}`, horse);
    }
    if (!workoutByKey.size) return ranked;
    const weights = options.weights && typeof options.weights === 'object' ? options.weights : scoring.BASE_WEIGHTS;

    let changed = false;
    const adjusted = list.map((horse) => {
      if (horse?.scratched === true) return horse;
      const raw = workoutByKey.get(horseKey(horse)) || workoutByKey.get(`name:${normalizeName(horse?.name || '')}`);
      if (!raw) return horse;
      const bonus = workoutBonus(raw, race);
      if (!bonus.points) return horse;
      changed = true;
      const base = num(horse?.score) ?? 50;
      const score = round1(clamp(base + bonus.points, 0, 100));
      return {
        ...horse,
        score,
        adjustedScore: score,
        jockeyWorkoutMatch: raw.jockeyWorkoutMatch === true,
        workoutJockey: raw.workoutJockey || '',
        workoutType: raw.workoutType || '',
        workoutDistance: raw.workoutDistance ?? null,
        workoutTime: raw.workoutTime || '',
        workoutDate: raw.workoutDate || '',
        workoutSource: raw.workoutSource || '',
        workoutFit: raw.workoutFit ?? null,
        workoutSpeedIndex: raw.workoutSpeedIndex ?? null,
        workoutBestSpeed: raw.workoutBestSpeed ?? null,
        workoutComparable: raw.workoutComparable === true,
        workoutRecencyDays: raw.workoutRecencyDays ?? null,
        workoutDetail: raw.workoutDetail || null,
        v301: {
          ...(horse.v301 || {}),
          workout: { delta: bonus.points, fit: bonus.fit, profile: bonus.profile, recencyDays: bonus.recencyDays, type: bonus.type, jockeyMatch: bonus.jockeyMatch, jockey: bonus.jockey }
        }
      };
    });
    if (!changed) return list;

    const activeAdjusted = adjusted.filter((horse) => horse?.scratched !== true);
    const scratchedHorses = adjusted.filter((horse) => horse?.scratched === true);
    const probabilities = scoring.theoreticalWinProbabilities(activeAdjusted, weights);
    const withShares = activeAdjusted.map((horse, index) => ({ ...horse, modelShare: probabilities[index] }));
    withShares.sort((a, b) => (num(b.score) ?? 0) - (num(a.score) ?? 0)
      || String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR')
      || (num(a.number) ?? Number.MAX_SAFE_INTEGER) - (num(b.number) ?? Number.MAX_SAFE_INTEGER));
    const result = scratchedHorses.length ? [...withShares, ...scratchedHorses] : withShares;
    result.workoutBoost = { version: VERSION, adjusted: activeAdjusted.filter((horse) => horse.v301?.workout).length };
    return result;
  }

  function signalBadge(horse) {
    const workout = horse?.v301?.workout;
    if (!workout || !workout.delta) return null;
    const profile = workout.profile === 'primary' ? 'Maiden/Şartlı 1' : workout.profile === 'secondary' ? 'Derece boş' : 'Destek';
    return {
      label: `İdman ${Number(workout.fit).toFixed(0)} · ${workout.delta > 0 ? '+' : ''}${workout.delta.toFixed(1)} puan${workout.jockeyMatch ? ' · Jokey ✓' : ''}`,
      tone: workout.delta > 0 ? 'good' : 'warn',
      title: `Yapıştırılan idman hız endeksi (${profile})${workout.jockeyMatch ? '; idman jokeyi yarış jokeyiyle aynı' : ''}; En İyi Derece boş olduğu için ağırlık verildi.`
    };
  }

  return {
    VERSION,
    MARKER,
    BONUS_CAP,
    JOCKEY_BONUS_CAP,
    TYPE_WEIGHTS,
    normalizeName,
    cleanJockeyName,
    jockeyNamesMatch,
    formatSeconds,
    cleanHorseName,
    parseTime,
    isoDate,
    isWorkoutHeader,
    splitWorkout,
    parseWorkoutTable,
    speedIndex,
    matchRaces,
    attachToRaces,
    workoutBonus,
    protectRanking,
    signalBadge,
    isMaidenRace,
    isSartliOne
  };
});
