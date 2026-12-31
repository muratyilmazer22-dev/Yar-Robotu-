(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.RaceResultFormatAdapter = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const VERSION = "result-format-adapter-1.0.0";
  const TACK_CODES = new Set(["KG", "DB", "SK", "SKG", "K", "BB", "KB", "GO", "DS", "YP", "GKR", "SGKR", "OG"]);
  const NOISE = /(^|\s)(TJK|IKRAMIYE|GANYAN|BAHIS|SONUC|SIRALI|TUM KOSULAR|FAVORI|SOSYAL MEDYA|BEYAZ MASA|AT HASTANELERI|PONY CLUB)(\s|$)/;
  const HEADER_NO = /^(N|NO|AT NO|AT NUMARASI|START NO)$/;
  const HEADER_NAME = /^(AT|AT ISMI|AT ADI|ISIM|ATIN ADI)$/;
  const HEADER_RANK = /^(S|SIRA|SONUC|RANK|YER|BITIS|BITIS SIRASI)$/;
  const HEADER_TIME = /^(DERECE|DRC|TIME|ZAMAN)$/;
  const HEADER_ODDS = /^(GNY|GANYAN|ORAN|ODDS)$/;
  const TR_MAP = { "İ": "I", "I": "I", "ı": "I", "Ş": "S", "ş": "S", "Ğ": "G", "ğ": "G", "Ü": "U", "ü": "U", "Ö": "O", "ö": "O", "Ç": "C", "ç": "C" };

  function fold(text) {
    return String(text == null ? "" : text)
      .replace(/[İIıŞşĞğÜüÖöÇç]/g, (character) => TR_MAP[character] || character)
      .toUpperCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function normalizeName(name) {
    const tokens = fold(name)
      .replace(/\([^)]*\)/g, " ")
      .replace(/[^A-Z0-9 ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .filter(Boolean);
    while (tokens.length > 1 && (TACK_CODES.has(tokens[tokens.length - 1]) || tokens[tokens.length - 1] === "T")) {
      tokens.pop();
    }
    return tokens.join(" ");
  }

  function namesCompatible(left, right) {
    const a = normalizeName(left);
    const b = normalizeName(right);
    if (!a || !b) return false;
    if (a === b) return true;
    const short = a.length <= b.length ? a : b;
    const long = a.length <= b.length ? b : a;
    return short.length >= 4 && long.startsWith(short);
  }

  const PROGRAM_HEADER = /\bSON 6\b.*(?:\bKGS\b|\bS20\b|\bEN IYI)/;
  function splitCells(line) {
    const text = String(line || "").trim();
    if (!text) return [];
    const delimiters = ["\t", ";", "|"];
    let best = null;
    for (const delimiter of delimiters) {
      const count = text.split(delimiter).length - 1;
      if (count > 0 && (!best || count > best.count)) best = { delimiter, count };
    }
    if (best) return text.split(best.delimiter).map((cell) => cell.trim());
    if (/\s{2,}/.test(text)) return text.split(/\s{2,}/).map((cell) => cell.trim());
    return [text];
  }

  function headerMap(line) {
    const cells = splitCells(line);
    if (cells.length < 2) return null;
    const normalized = cells.map(fold);
    const nameIndex = normalized.findIndex((cell) => HEADER_NAME.test(cell));
    const rankIndex = normalized.findIndex((cell) => HEADER_RANK.test(cell));
    if (nameIndex < 0 || rankIndex < 0) return null;
    return {
      rank: rankIndex,
      no: normalized.findIndex((cell) => HEADER_NO.test(cell)),
      name: nameIndex,
      time: normalized.findIndex((cell) => HEADER_TIME.test(cell)),
      odds: normalized.findIndex((cell) => HEADER_ODDS.test(cell))
    };
  }

  function parseHeading(line) {
    const text = String(line || "").trim();
    const race = text.match(/^(\d{1,2})\s*[.)]?\s*(?:KOŞU|KOSU|AYAK)\b/i);
    if (race) return { no: Number(race[1]), label: text };
    const timed = text.match(/^(?:(\d{1,2})\s*(?:[.)]\s*|\s+))?(\d{1,2})[:.](\d{2})\s+(?:(\d{3,4})\s*M\b|KUM|ÇİM|CIM|SENTETİK|SENTETIK|TAPETA)/i);
    if (timed) return { no: timed[1] ? Number(timed[1]) : null, label: text, time: `${timed[2]}:${timed[3]}` };
    return null;
  }

  function isNoise(line) {
    const text = String(line || "").trim();
    if (!text) return true;
    const normalized = fold(text);
    if (HEADER_NAME.test(normalized) || HEADER_RANK.test(normalized)) return true;
    if (NOISE.test(normalized)) return true;
    return !/[A-Z]/.test(normalized);
  }

  function validRank(value) {
    const number = Number(value);
    return Number.isInteger(number) && number >= 1 && number <= 99;
  }

  function validHorseNumber(value) {
    const number = Number(value);
    return Number.isInteger(number) && number >= 1 && number <= 99;
  }

  function nameFromRest(rest) {
    const cells = splitCells(rest);
    let candidate = cells.find((cell) => /[A-ZÇĞİÖŞÜ]/i.test(cell) && !/^\d+([.,]\d+)?$/.test(cell)) || "";
    if (!candidate) candidate = String(rest || "");
    const tokens = candidate.split(/\s+/);
    const kept = [];
    for (const token of tokens) {
      if (/^\d+([.,:]\d+)+$/.test(token) || /^\d+[.,]\d+$/.test(token)) break;
      kept.push(token);
    }
    candidate = kept.join(" ").replace(/^[-–.)\s]+|[-–.\s]+$/g, "").trim();
    // "(USA)" gibi ülke kodunun parantezi addadır; eşi olmayan kapanış parantezi değildir.
    while (candidate.endsWith(")") && candidate.split(")").length > candidate.split("(").length) candidate = candidate.slice(0, -1).trim();
    if (!/[A-ZÇĞİÖŞÜ]/i.test(candidate)) return "";
    return candidate;
  }

  function parseRow(line, header) {
    const text = String(line || "").trim();
    if (!text) return { ok: false, reason: "boş satır" };
    if (header) {
      const cells = splitCells(text);
      const rank = Number(cells[header.rank]);
      const name = header.name >= 0 ? String(cells[header.name] || "").replace(/^[-–.\s]+|[-–.\s]+$/g, "") : "";
      if (!validRank(rank)) return { ok: false, reason: "bitiriş sırası sütunu okunamadı" };
      if (!normalizeName(name)) return { ok: false, reason: "at adı sütunu okunamadı" };
      const number = header.no >= 0 ? Number(cells[header.no]) : null;
      return {
        ok: true,
        row: {
          horseNumber: validHorseNumber(number) ? number : null,
          name,
          rank,
          time: header.time >= 0 ? String(cells[header.time] || "") : "",
          odds: header.odds >= 0 ? String(cells[header.odds] || "") : ""
        }
      };
    }

    const cells = splitCells(text);
    if (cells.length >= 3 && validRank(cells[0]) && validHorseNumber(cells[1])) {
      const name = nameFromRest(cells.slice(2).join("   "));
      if (name) return { ok: true, row: { horseNumber: Number(cells[1]), name, rank: Number(cells[0]) } };
    }

    // İki sayının arasında ayraç şarttır: "12 MANY MORE" 1. sıradaki 2 numara değildir.
    let match = text.match(/^\s*(\d{1,2})(?:\s*[.)]\s*[-–]?\s*|\s*[-–]\s*|\s+)(\d{1,2})\s*[-–.)]?\s+(.+)$/);
    if (match && validRank(match[1]) && validHorseNumber(match[2])) {
      const name = nameFromRest(match[3]);
      if (name) return { ok: true, row: { horseNumber: Number(match[2]), name, rank: Number(match[1]) } };
    }

    match = text.match(/^\s*(\d{1,2})\s*[-–]\s*(.+?)\s*[|;]\s*(\d{1,2})[.)]?\s*$/);
    if (match && validRank(match[3]) && validHorseNumber(match[1])) {
      const name = nameFromRest(match[2]);
      if (name) return { ok: true, row: { horseNumber: Number(match[1]), name, rank: Number(match[3]) } };
    }

    // Satır sonundaki "%64(1)" AGF sırasıdır, bitiriş sırası değildir: parantezden hemen önce sayı varsa satır okunmaz.
    // Aksi hâlde koşulmamış koşunun program satırından "favori kazandı" sonucu uydurulurdu.
    if (/\d\s*%?\s*\(\d{1,2}\)\s*$/.test(text)) return { ok: false, reason: "parantez AGF sırası; bitiriş sırası yok" };

    match = text.match(/^\s*(\d{1,2})\s+(.+?)\s*\((\d{1,2})\)\s*$/);
    if (match && validRank(match[3]) && validHorseNumber(match[1])) {
      const name = nameFromRest(match[2]);
      if (name) return { ok: true, row: { horseNumber: Number(match[1]), name, rank: Number(match[3]) } };
    }

    match = text.match(/^\s*(.+?)\s*\((\d{1,2})\)\s*$/);
    if (match && validRank(match[2])) {
      const name = nameFromRest(match[1]);
      if (name) return { ok: true, row: { horseNumber: null, name, rank: Number(match[2]) } };
    }

    // "1 QUEEN IQRA(2) 1.24.71 4,25": sonuç sayfasında baştaki sayı sıra, bitmiş program sayfasında at numarasıdır.
    // Hangisi olduğu tek satırdan bilinmez; `settlePaired` koşunun derecelerine bakar.
    match = text.match(/^\s*(\d{1,2})[.)]?\s+(.+?)\s*\((\d{1,2})\)\s+(?=.*(?:\d|derecesiz))(.+)$/i);
    if (match && validRank(match[1]) && validRank(match[3])) {
      const name = nameFromRest(match[2]);
      const time = match[4].match(/\b(\d{1,2})[.:](\d{2})[.,:](\d{1,2})\b/);
      if (name) return { ok: true, row: { name, lead: Number(match[1]), paren: Number(match[3]), direct: Boolean(time) && match[4].trimStart().startsWith(time[0]), seconds: time ? Number(time[1]) * 60 + Number(time[2]) + Number(time[3]) / 100 : null, time: time ? time[0] : "" } };
    }

    return { ok: false, reason: "bitiriş sırası okunamadı" };
  }

  // Derece bitiriş sırasıyla artar: hangi sayı dizisi dereceyle birlikte artıyorsa sıra odur. İkisi de uyuyorsa ya da
  // hiçbiri uymuyorsa "S" başlığına bakılır; o da yoksa sıra tahmin edilmez, satır okunmamış sayılır. İki derece
  // rastlantıyla da artabilir (program satırında kapı ve en iyi derece durur): başlık yoksa ve derece adın hemen ardında
  // yazmıyorsa en az üç derece istenir.
  function settlePaired(rows, rankFirst) {
    const paired = rows.filter((row) => row.lead);
    if (!paired.length) return { rows, unread: [] };
    const timed = paired.filter((row) => row.seconds !== null);
    const rising = (key) => timed.length >= (rankFirst || timed.every((row) => row.direct) ? 2 : 3) && timed.slice().sort((a, b) => a[key] - b[key]).every((row, index, list) => !index || row.seconds >= list[index - 1].seconds);
    const [lead, paren] = [rising("lead"), rising("paren")];
    const rank = lead !== paren ? (lead ? "lead" : "paren") : rankFirst ? "lead" : null;
    if (!rank) return { rows: rows.filter((row) => !row.lead), unread: paired };
    return { rows: rows.map((row) => (row.lead ? { ...row, rank: row[rank], horseNumber: row[rank === "lead" ? "paren" : "lead"] } : row)), unread: [] };
  }

  function dedupeRows(rows) {
    const seen = new Set();
    const output = [];
    for (const row of rows) {
      const key = `${row.rank}|${row.horseNumber || ""}|${normalizeName(row.name)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      output.push(row);
    }
    return output;
  }

  function splitByRankReset(rows) {
    const blocks = [];
    let current = [];
    for (const row of rows) {
      if (row.rank === 1 && current.length) {
        blocks.push(current);
        current = [];
      }
      current.push(row);
    }
    if (current.length) blocks.push(current);
    return blocks;
  }

  function attachProgram(races, programRaces) {
    if (!Array.isArray(programRaces) || !programRaces.length) return races;
    for (const race of races) {
      const candidates = programRaces.filter((item) => Number(item?.no) === Number(race.no));
      const program = candidates.length === 1
        ? candidates[0]
        : programRaces.find((item) => (item?.horses || []).filter((horse) => race.horses.some((result) => namesCompatible(result.name, horse.name))).length >= 2);
      if (!program) continue;
      race.programRaceMatched = true;
      for (const horse of race.horses) {
        const byNumber = (program.horses || []).find((item) => Number(item.number) === Number(horse.horseNumber) && namesCompatible(item.name, horse.name));
        const byName = byNumber || (program.horses || []).filter((item) => namesCompatible(item.name, horse.name));
        const matches = byName && !Array.isArray(byName) ? [byName] : (byName || []);
        if (matches.length === 1) {
          horse.horseNumber = Number(matches[0].number) || horse.horseNumber;
          horse.programMatch = true;
        } else if (matches.length > 1) {
          horse.programMatch = false;
          horse.matchReason = "birden fazla at eşleşti";
        } else {
          horse.programMatch = false;
          horse.matchReason = "bültende at bulunamadı";
        }
      }
    }
    return races;
  }

  function recover(text, options = {}) {
    const lines = String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n");
    const blocks = [];
    const unread = [];
    let current = null;
    let header = null;
    let program = false;

    const openBlock = (heading) => {
      program = false;
      current = { no: heading && heading.no != null ? heading.no : null, label: heading?.label || "", rows: [] };
      blocks.push(current);
      header = null;
    };

    lines.forEach((line, index) => {
      const textLine = line.trim();
      if (!textLine) return;
      const heading = parseHeading(textLine);
      if (heading) {
        openBlock(heading);
        return;
      }
      // Program tablosu (Son 6 + KGS / s20 / En İyi D.) sonuç değildir: satırlarındaki sayılar kapı, AGF sırası ve en iyi
      // derecedir. Bitmiş koşunun program sayfasını ana ayrıştırıcı okur; burada tahmin yürütülmez.
      if (PROGRAM_HEADER.test(fold(textLine))) { program = true; header = null; return; }
      const detectedHeader = headerMap(textLine);
      if (detectedHeader) {
        program = false;
        if (!current) openBlock(null);
        header = detectedHeader;
        return;
      }
      if (isNoise(textLine)) return;
      if (program) { unread.push({ line: index + 1, text: textLine, reason: "program satırı; sonuç içermiyor" }); return; }
      if (!current) openBlock(null);
      if (/^(?:S|SIRA)\s+(?:NO\s+)?AT\b/.test(fold(textLine))) { current.rankFirst = true; return; }
      const parsed = parseRow(textLine, header);
      if (parsed.ok) {
        current.rows.push({ ...parsed.row, sourceLine: index + 1, sourceText: textLine });
      } else {
        unread.push({ line: index + 1, text: textLine, reason: parsed.reason });
      }
    });

    const races = [];
    blocks.forEach((block, blockIndex) => {
      const settled = settlePaired(block.rows, block.rankFirst);
      const rows = settled.rows;
      for (const row of settled.unread) unread.push({ line: row.sourceLine, text: row.sourceText, reason: "sıra ile at numarası ayırt edilemedi" });
      const groups = block.no == null && !block.label ? splitByRankReset(rows) : [rows];
      groups.forEach((group, groupIndex) => {
        const cleaned = dedupeRows(group.filter((row) => validRank(row.rank) && normalizeName(row.name)));
        if (!cleaned.length) return;
        if (!cleaned.some((row) => row.rank === 1)) {
          for (const row of group) {
            unread.push({ line: row.sourceLine, text: row.sourceText, reason: "1. sıra bulunamadı" });
          }
          return;
        }
        const no = block.no != null ? block.no : (blockIndex + groupIndex + 1);
        races.push({
          no,
          label: block.label || `${no}. Koşu`,
          raceNoInferred: block.no == null,
          partial: cleaned.length < 2,
          horses: cleaned
            .sort((left, right) => left.rank - right.rank || String(left.name).localeCompare(String(right.name), "tr"))
            .map((row) => ({
              horseNumber: row.horseNumber,
              name: row.name,
              rank: row.rank,
              place: row.rank,
              odds: row.odds || "",
              time: row.time || ""
            }))
        });
      });
    });

    attachProgram(races, options.programRaces);
    const recoveredHorses = races.reduce((sum, race) => sum + race.horses.length, 0);
    return {
      version: VERSION,
      races,
      unread,
      stats: {
        blocks: blocks.length,
        races: races.length,
        horses: recoveredHorses,
        unread: unread.length
      },
      warnings: races.length
        ? []
        : ["Sonuç format adaptörü bitiriş sırası okunabilen koşu bulamadı."]
    };
  }

  // Koşu bitince TJK program sayfası bitiriş sırasını at adının yanına yazar: "2  ESENGÜR (1) KG".
  // Sıra, St sütunundaki kulvardan farklıdır; ikisi aynıysa parantez kulvar numarasıdır.
  const placeInName = (horse) => (horse?.scratched ? 0 : Number(horse?.parentheticalHorseNumber) || 0);
  function isFinishedProgram(race) {
    const horses = Array.isArray(race?.horses) ? race.horses : [];
    const placed = horses.filter((horse) => placeInName(horse) > 0);
    return placed.length >= 2
      && new Set(horses.map((horse) => horse.bulletinRowNumber)).size === horses.length
      && horses.every((horse) => Number(horse.bulletinRowNumber) > 0)
      && horses.some((horse) => horse.programStartNumber != null)
      && placed.filter((horse) => placeInName(horse) === 1).length === 1
      && placed.some((horse) => placeInName(horse) !== Number(horse.programStartNumber));
  }

  // O sayfada N sütunu gerçek at numarasıdır. Okuyucu sonuç bağlamında N'yi satır sırası sayıp
  // numarayı boş bırakıyor, bu yüzden hiçbir koşu öğrenmeye giremiyordu.
  function applyFinishedProgram(race) {
    if (!isFinishedProgram(race)) return race;
    return {
      ...race,
      status: "finished",
      finished: true,
      inProgress: false,
      horses: race.horses.map((horse) => {
        const number = Number(horse.bulletinRowNumber);
        const place = placeInName(horse);
        return { ...horse, no: number, horseNumber: number, number, rank: place, place: place || null };
      })
    };
  }

  // TJK'nın resmî sonuç dosyası (CSV). Oradaki "At No" at numarası değil bitiş sırasıdır; sonuç sayfası
  // biçimine çevrilir. Gerçek numara dosyada yazmaz, uydurulmaz: kayıtlı bültenden at adıyla bulunur.
  // Karar koşu başınadır: aynı metinde henüz koşulmamış koşuların program tablosu da olabilir; oradaki "At No"
  // gerçek at numarasıdır ve olduğu gibi bırakılır.
  const CSV_HEADER = /^\s*At No;At İsmi;.*;Derece;Ganyan/im;
  const CSV_RACE = /^(?=[ \t]*\d{1,2}\.[ \t]*Ko[sş]u\b)/im;
  function officialResultText(text) {
    const source = String(text ?? "");
    if (!CSV_HEADER.test(source)) return source;
    const raceNo = (block) => block.match(/^\s*(\d{1,2})\./)?.[1] || "";
    const blocks = source.split(CSV_RACE).map((block) => block.replace(/\r?\n$/, ""));
    const finished = new Set(blocks.filter((block) => CSV_HEADER.test(block)).map(raceNo));
    // Aynı koşunun hem programı hem sonucu varsa sonuç geçerlidir; sonuçlar önce yazılır.
    const programs = blocks.filter((block) => !CSV_HEADER.test(block) && /^\s*At No;At İsmi;/im.test(block));
    return [
      ...blocks.filter((block) => !programs.includes(block)).map(officialResultBlock),
      ...programs.filter((block) => !finished.has(raceNo(block)))
    ].join("\n");
  }
  function officialResultBlock(source) {
    const output = [];
    let runners = [];
    for (const line of source.split(/\r?\n/)) {
      const race = line.match(/^\s*(\d{1,2})\.\s*Ko[sş]u\s*:?(.*)$/i);
      const cells = line.split(";").map((cell) => cell.trim());
      // Başa baş biten koşuda iki düz GANYAN(no) ödenir; dosya ikinci kazananı da "2" diye sıralar.
      const paid = new Set([...line.matchAll(/(?:^|[,.\]]\s*)GANYAN\((\d{1,2})\)/g)].map((match) => match[1])).size;
      if (race) runners = [];
      if (paid > 1) runners.slice(0, paid).forEach((index) => { output[index] = output[index].replace(/^\d+/, "1"); });
      if (race) output.push(`${race[1]}. Koşu ${race[2].match(/\d{1,2}\.\d{2}(?=;|$)/)?.[0] || ""}`.trim(), race[2].replace(/;+/g, " ").trim());
      else if (CSV_HEADER.test(line)) output.push("S\tAt İsmi\tDerece\tGny");
      else if (/\(Koşmaz\)|;Koşmaz;/i.test(line)) continue;
      else if (cells.length >= 14 && validRank(cells[0])) runners.push(output.push([cells[0], cells[1], cells[12], cells[13]].join("\t")) - 1);
      else if (!/^(?:İkramiye;|\d\.\))/.test(line)) output.push(line.replace(/;/g, " "));
    }
    return output.join("\n");
  }

  // KOŞULMAMIŞ BÜLTEN: hiçbir atın bitiş sırası yok, sonuç tablosu başlığı (Derece) yok ama program kanıtı var
  // (KGS / s20 / Son 6 sütunu ya da "%12(3)" AGF hücresi). Sırası okunamayan gerçek sonuç buraya girmez.
  const PROGRAM_EVIDENCE = /(?:^|[\s;|])(?:KGS|s20|Son 6(?: Y\.| Yarış)?|EİD|EnİyiDerece)(?=[\s;|]|$)|%\s*\d+(?:[.,]\d+)?\s*\(\d+\)/im;
  const RESULT_COLUMN = /(?:^|[\s;|])Derece(?=[\s;|]|$)/im;
  function isUnrunProgram(text, races) {
    const list = Array.isArray(races) ? races : [];
    const source = String(text ?? "");
    return list.some((race) => race?.horses?.length)
      && !list.some((race) => (race?.horses || []).some((horse) => Number(horse.place) > 0 || Number(horse.rank) > 0))
      && PROGRAM_EVIDENCE.test(source)
      && !RESULT_COLUMN.test(source.replace(/(?:Rekor|En\s*İyi)\s*Derece/gi, ""));
  }

  function pendingResultRecords(bulletins) {
    return (Array.isArray(bulletins) ? bulletins : []).filter((item) => item
      && item.kind === "result"
      && item.status === "saved"
      && typeof item.text === "string"
      && item.text.trim()
      && ["awaiting_prediction_match", "awaiting_parse", "awaiting_match"].includes(String(item.matchingStatus || "")));
  }

  return { VERSION, fold, normalizeName, namesCompatible, splitCells, parseRow, recover, applyFinishedProgram, officialResultText, isUnrunProgram, pendingResultRecords };
});
