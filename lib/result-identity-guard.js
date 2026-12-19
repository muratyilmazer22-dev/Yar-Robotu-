// ============================================================================
// v322.0 — SONUÇ/OCR KİMLİK VE ŞEMA DOĞRULAYICI (window.RaceResultIdentityGuard)
// ----------------------------------------------------------------------------
// Kayıttan ve öğrenmeden ÖNCE:
//   1) At numarası <-> at ismi tutarlılığı (program bültanı varsa)
//   2) Koşu sayısı ve mükerrer satır denetimi
//   3) İki kez OCR yapıldığında metnin üst üste binmesini engelleme
//   4) Gevşek 2-4 karakterlik ön-ek isim eşleşmesini kapatma (tam/token sınırı)
// Uyuşmazsa öğrenme durur; kayıt "şüpheli" olarak işaretlenir.
// Saf modül: DOM, ağ, depolama, Math.random, saat YOKTUR.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceResultIdentityGuard = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'result-identity-guard-1.0.0';
  const MIN_PREFIX = 5;

  function fold(value) {
    return String(value ?? '')
      .toLocaleLowerCase('tr-TR')
      .replace(/ı/g, 'i')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ş/g, 's')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function tokens(value) {
    return fold(value).split(' ').filter(Boolean);
  }

  // Tam eşleşme VEYA kısa ad, uzun adın TAM token ön-eki ve >= 5 karakter.
  // "KADERİ" / "KADERİ GÜZEL" -> true. "ON" / "ONUR" -> false (2 karakter).
  function strictNameMatch(left, right) {
    const a = fold(left);
    const b = fold(right);
    if (!a || !b) return false;
    if (a === b) return true;
    const [short, long] = a.length <= b.length ? [a, b] : [b, a];
    if (short.length < MIN_PREFIX) return false;
    const longTokens = tokens(long);
    const shortTokens = tokens(short);
    if (shortTokens.length > longTokens.length) return false;
    return shortTokens.every((token, index) => token === longTokens[index]);
  }

  function number(value) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }

  // parsedRaces: sonuç satırları [{ no, horses: [{ number, name, place }] }]
  // programRaces: program bülteni (varsa) [{ no, horses: [{ number, name }] }]
  function verify({ parsedRaces = [], programRaces = [], minMatches = 3 } = {}) {
    const results = Array.isArray(parsedRaces) ? parsedRaces : [];
    const programs = Array.isArray(programRaces) ? programRaces : [];
    const reasons = [];
    const programByNo = new Map();
    for (const race of programs) {
      const no = number(race?.no);
      if (!no) continue;
      const map = new Map();
      for (const horse of Array.isArray(race?.horses) ? race.horses : []) {
        const hn = number(horse?.number ?? horse?.horseNumber);
        if (hn) map.set(hn, horse);
      }
      programByNo.set(no, map);
    }
    let matchedRaces = 0;
    let matchedHorses = 0;
    let duplicateRows = 0;
    const suspiciousRaces = [];
    for (const race of results) {
      const no = number(race?.no);
      const horses = Array.isArray(race?.horses) ? race.horses : [];
      const seen = new Set();
      let duplicates = 0;
      for (const horse of horses) {
        const hn = number(horse?.number ?? horse?.horseNumber);
        if (!hn) continue;
        if (seen.has(hn)) duplicates += 1;
        seen.add(hn);
      }
      if (duplicates) {
        duplicateRows += duplicates;
        reasons.push(`${no}. koşuda mükerrer at numarası: ${duplicates} satır.`);
      }
      if (!horses.length) {
        reasons.push(`${no}. koşuda at satırı yok.`);
        continue;
      }
      const program = programByNo.get(no);
      if (program && program.size) {
        let matched = 0;
        let mismatch = 0;
        for (const horse of horses) {
          const hn = number(horse?.number ?? horse?.horseNumber);
          const expected = hn ? program.get(hn) : null;
          if (!expected) continue;
          if (strictNameMatch(horse?.name, expected?.name)) matched += 1;
          else mismatch += 1;
        }
        matchedHorses += matched;
        if (matched >= minMatches) matchedRaces += 1;
        else {
          suspiciousRaces.push(no);
          reasons.push(`${no}. koşuda programla eşleşen at sayısı ${matched} (< ${minMatches}).`);
        }
        if (mismatch) {
          reasons.push(`${no}. koşuda ${mismatch} atın ismi programla uyuşmadı.`);
        }
      } else if (programs.length) {
        reasons.push(`${no}. koşu program bülteninde bulunamadı.`);
      }
    }
    const ok = reasons.length === 0;
    return {
      version: VERSION,
      ok,
      suspicious: !ok,
      reasons,
      matchedRaces,
      matchedHorses,
      duplicateRows,
      suspiciousRaces,
      label: ok ? 'Sonuç kimliği doğrulandı' : 'Sonuç kimliği şüpheli'
    };
  }

  // OCR metni mevcut metne eklenirken birebir/neredeyse birebir tekrarı engeller.
  function appendText(existing, incoming) {
    const current = String(existing ?? '');
    const next = String(incoming ?? '').trim();
    if (!next) return current;
    const foldedNext = fold(next);
    if (!foldedNext) return current;
    if (fold(current).includes(foldedNext)) return current;
    return current.trim() ? `${current.trim()}\n\n${next}` : next;
  }

  return { VERSION, MIN_PREFIX, fold, tokens, strictNameMatch, verify, appendText };
});
