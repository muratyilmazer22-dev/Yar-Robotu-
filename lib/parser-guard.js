// ============================================================================
// MODÜL 1 — BÜLTEN AYRIŞTIRICI YEREL KALKANI (window.RaceParserGuard)
// ----------------------------------------------------------------------------
// Parser çıktısını ÜST KATMANA göndermeden önce kendi içinde denetler:
//   1) Kirli sayısal alanları normalize eder: 999.99 / 0 / "-" Ganyan, geçersiz HP/s20/İdman
//      ve aralık dışı AGF null olur; ganyan hücresi "-" olan at (kartta fiyatlı at varsa)
//      (Koşmaz) sayılır.
//   2) "(Koşmaz)" atı temizler; koşuda koşabilir at kalmadıysa durur.
//   3) Eküri gruplarını eşleştirir; tek üyeli grubu "eküri değil" sayar.
//   4) Koşu sayısı eksik/tekrarlıysa durur.
//   5) Birim fiyat atanmamış veya 1,25 / 1,00 TL dışındaysa durur.
// Başarısızsa `guardWithRetry` ayrıştırmayı yeniden çalıştırır (en fazla 3 deneme).
// Saf modül: DOM, ağ, depolama ve Math.random YOKTUR; girdiyi değiştirmez.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RaceParserGuard = factory();
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'parser-guard-1.1.0';
  const DOMESTIC_PRICE = 1.25;
  const FOREIGN_PRICE = 1.0;
  const PRICE_EPSILON = 1e-9;
  const SIGNAL_PASS = 'LOCAL_GUARD_PASS';
  const SIGNAL_FAIL = 'LOCAL_GUARD_FAIL';
  const MAX_ATTEMPTS = 3;

  function finite(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function isScratched(horse) {
    return Boolean(horse && (horse.scratched === true || horse.isScratched === true));
  }

  function cloneRace(race) {
    const horses = Array.isArray(race?.horses) ? race.horses : [];
    return {
      ...race,
      horses: horses.map((horse) => (horse && typeof horse === 'object' ? { ...horse } : horse))
    };
  }

  function cloneRaces(races) {
    return (Array.isArray(races) ? races : []).map(cloneRace);
  }

  // Birim fiyat kararı: `unitPrice` sayı, {price, foreign} veya {unitPrice, foreign} olabilir.
  // `foreign` bilgisi metadata'dan da türetilebilir. Fiyat 1,25/1,00 dışındaysa HATA.
  function resolveUnit(unitPrice, options = {}) {
    const raw = unitPrice && typeof unitPrice === 'object'
      ? (unitPrice.price ?? unitPrice.unitPrice ?? unitPrice.value)
      : unitPrice;
    const price = finite(raw);
    const countryCode = String(options.metadata?.countryCode || options.countryCode || '').toLocaleUpperCase('tr-TR');
    const inferredForeign = typeof options.foreign === 'boolean'
      ? options.foreign
      : (unitPrice && typeof unitPrice === 'object' && typeof unitPrice.foreign === 'boolean'
        ? unitPrice.foreign
        : (countryCode ? countryCode !== 'TR' : null));
    let foreign = inferredForeign;
    if (foreign === null && price !== null) {
      if (Math.abs(price - FOREIGN_PRICE) < PRICE_EPSILON) foreign = true;
      else if (Math.abs(price - DOMESTIC_PRICE) < PRICE_EPSILON) foreign = false;
    }
    return { price, foreign, expected: foreign === true ? FOREIGN_PRICE : foreign === false ? DOMESTIC_PRICE : null };
  }

  // v320.0 STRICT NORMALIZER: tek giriş katmanı. Ham bülten değerleri puanlama/kupon
  // çekirdeğine kirli hâlde geçmez; geçersiz yer tutucular null olur (0 değil).
  const ODDS_PLACEHOLDER = 900;

  // v320.1 — ÇİFT AGF DEVAM SATIRI (tek kaynak).
  // TJK çift AGF'li kartlarda 2. Altılı AGF'si at satırının ALTINDA ayrı bir satır olarak
  // kopyalanır (`%27(2)`, `%57(1)`). Bu satır yarım kalmış at satırı DEĞİLDİR; bir üstteki atın
  // 2. AGF değeridir. Aynı desen parser-guard, bulletin-status ve foreignRaceAnalyzer'da
  // kullanılır; kopyası çıkarılmaz.
  const AGF_CONTINUATION_LINE = /^%\s*\d+(?:[.,]\d+)?(?:\s*\(\d+\))?$/;
  const AGF_FIGURE = /%\s*\d+(?:[.,]\d+)?/;

  function isAgfContinuationLine(line) {
    return AGF_CONTINUATION_LINE.test(String(line ?? '').replace(/\u00a0/g, ' ').trim());
  }

  // Devam satırını bir üstteki satırın AGF hücresine katlar; hücre sayısı ve her iki AGF
  // değeri korunur (`agfValues` havuz eşlemesi bunu okur).
  function mergeAgfContinuationLines(text) {
    const lines = String(text || '').replace(/\u00a0/g, ' ').split(/\r?\n/);
    const out = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (isAgfContinuationLine(trimmed) && out.length) {
        const previous = out[out.length - 1];
        const replaced = previous.replace(/(%\s*\d+(?:[.,]\d+)?(?:\s*\(\d+\))?)(?=[^%]*$)/, `$1 ${trimmed}`);
        if (replaced !== previous) {
          out[out.length - 1] = replaced;
          continue;
        }
      }
      out.push(line);
    }
    return out.join('\n');
  }

  // Yayınlanmış piyasa verisi var mı? Yayınlanmış bir AGF `%0` bile VERİDİR; yokluğu değil.
  // 999.99 / 900+ yer tutucu oran yayınlanmış sayılmaz (yarım kopyalamayı maskelemez).
  function hasPublishedMarket(horse) {
    if (!horse || typeof horse !== 'object') return false;
    const odds = finite(horse.odds);
    if (odds !== null && odds > 0 && odds < ODDS_PLACEHOLDER) return true;
    const agf = finite(horse.agf);
    if (agf !== null && agf > 0) return true;
    if (Array.isArray(horse.agfValues) && horse.agfValues.some((value) => finite(value) !== null)) return true;
    return AGF_FIGURE.test(`${horse.agfText ?? ''} ${horse.agfRaw ?? ''}`);
  }
  function normalizeHorseValues(horse, stats) {
    if (!horse || typeof horse !== 'object') return horse;
    const numeric = (value) => {
      if (value === null || value === undefined || value === '') return null;
      const number = Number(value);
      return Number.isFinite(number) ? number : null;
    };
    const odds = numeric(horse.odds);
    if (odds === null || odds <= 0 || odds >= ODDS_PLACEHOLDER) {
      if (horse.odds !== null && horse.odds !== undefined && horse.odds !== '') stats.invalidOdds += 1;
      horse.odds = null;
    } else {
      horse.odds = odds;
    }
    const oddsPrevious = numeric(horse.oddsPrevious);
    horse.oddsPrevious = oddsPrevious !== null && oddsPrevious > 0 && oddsPrevious < ODDS_PLACEHOLDER ? oddsPrevious : null;
    const hp = numeric(horse.handicapPoints);
    horse.handicapPoints = hp !== null && hp > 0 && hp <= 200 ? hp : null;
    const s20 = numeric(horse.s20);
    horse.s20 = s20 !== null && s20 > 0 && s20 <= 120 ? s20 : null;
    const weight = numeric(horse.weight);
    horse.weight = weight !== null && weight > 0 && weight <= 100 ? weight : null;
    const agf = numeric(horse.agf);
    horse.agf = agf !== null && agf >= 0 && agf <= 100 ? agf : null;
    if (Array.isArray(horse.agfValues)) {
      const values = horse.agfValues.map(Number).filter((value) => Number.isFinite(value) && value >= 0 && value <= 100);
      horse.agfValues = values;
      if (!values.length) horse.agfPrevious = null;
    }
    if (horse.workoutTime && !/^\d+[.:]\d{1,2}(?:[.:]\d{1,2})?$/.test(String(horse.workoutTime).trim())) {
      horse.workoutTime = '';
    }
    // Ganyan hücresi tam olarak "-" ise bu at bahis dışıdır; yalnız kartta fiyatlı at varsa
    // (tüm saha "-" ise henüz oran yayınlanmamıştır) koşmaz sayılır.
    horse.oddsDash = /^[-–—]+$/.test(String(horse.oddsRaw ?? '').trim());
    return horse;
  }

  function applyOddsDashScratches(races, repairs, stats) {
    let marked = 0;
    for (const race of races) {
      const priced = race.horses.some((horse) => (Number(horse.odds) > 0) || (Number(horse.agf) > 0));
      if (!priced) continue;
      for (const horse of race.horses) {
        if (!horse.oddsDash || isScratched(horse)) continue;
        horse.scratched = true;
        horse.isScratched = true;
        marked += 1;
      }
    }
    if (marked > 0) repairs.push(`${marked} atın ganyan hanesi "-" olduğu için (Koşmaz) sayıldı.`);
    stats.scratchedByOdds = marked;
    return marked;
  }

  function normalizeEkuri(races, repairs) {
    let groups = 0;
    for (const race of races) {
      const byGroup = new Map();
      for (const horse of race.horses) {
        const group = String(horse?.couplingGroup || '').trim();
        if (!group || group === '__TEXT_EKURI_UNSPECIFIED__') continue;
        if (!byGroup.has(group)) byGroup.set(group, []);
        byGroup.get(group).push(horse);
      }
      for (const [group, members] of byGroup.entries()) {
        if (members.length < 2) {
          for (const horse of members) horse.couplingGroup = '';
          repairs.push(`${race.no}. koşuda tek üyeli eküri grubu (${group}) eküri sayılmadı.`);
        } else {
          groups += 1;
        }
      }
    }
    return groups;
  }

  // Parser çıktısını denetler. Girdi dizisi veya {races, warnings, notes, blockingWarnings}
  // olabilir; her iki hâlde de aynı şekil döner. Girdi MUTASYONA UĞRATILMAZ.
  function guard(input, options = {}) {
    const source = Array.isArray(input) ? { races: input } : (input && typeof input === 'object' ? input : {});
    const races = cloneRaces(source.races);
    const errors = [];
    const repairs = [];
    const warnings = Array.isArray(source.warnings) ? source.warnings.slice() : [];
    const notes = Array.isArray(source.notes) ? source.notes.slice() : [];
    const blockingWarnings = Array.isArray(source.blockingWarnings) ? source.blockingWarnings.slice() : [];

    // 1) Kirli değer normalizasyonu + ganyan "-" koşmaz işareti.
    const normalization = { invalidOdds: 0, scratchedByOdds: 0 };
    for (const race of races) for (const horse of race.horses) normalizeHorseValues(horse, normalization);
    applyOddsDashScratches(races, repairs, normalization);

    // 2) (Koşmaz) temizliği.
    let scratchedRemoved = 0;
    for (const race of races) {
      const before = race.horses.length;
      race.horses = race.horses.filter((horse) => !isScratched(horse));
      scratchedRemoved += before - race.horses.length;
      if (before > 0 && race.horses.length === 0) {
        errors.push(`${race.no}. koşuda yalnızca (Koşmaz) atlar kaldı; koşabilir at yok.`);
      }
    }
    if (scratchedRemoved > 0) repairs.push(`${scratchedRemoved} (Koşmaz) at analiz ve kupon havuzundan çıkarıldı.`);

    // 3) Eküri eşleştirmesi.
    const ekuriGroups = normalizeEkuri(races, repairs);

    // 4) Koşu sayısı ve numara bütünlüğü.
    const raceNumbers = races.map((race) => Number(race.no));
    if (!races.length) errors.push('Okunabilir koşu bulunamadı.');
    if (raceNumbers.some((number) => !Number.isSafeInteger(number) || number < 1)) {
      errors.push('Koşu numarası okunamayan koşu var.');
    }
    if (new Set(raceNumbers).size !== raceNumbers.length) {
      errors.push('Koşu numaraları tekrarlı; yanlış ayak üretmemek için durduruldu.');
    }
    const expected = finite(options.expectedRaces);
    if (expected !== null && expected > 0 && races.length !== expected) {
      errors.push(`Beklenen koşu sayısı ${expected}, okunan ${races.length}.`);
    }
    const minimum = finite(options.minRaces);
    if (minimum !== null && minimum > 0 && races.length < minimum) {
      errors.push(`En az ${minimum} koşu gerekir; ${races.length} koşu okundu.`);
    }
    for (const race of races) {
      if (!Array.isArray(race.horses) || race.horses.length === 0) {
        errors.push(`${race.no}. koşuda koşabilir at bulunamadı.`);
        continue;
      }
      const numbers = race.horses.map((horse) => Number(horse?.number ?? horse?.horseNumber ?? horse?.no));
      if (numbers.some((number) => !Number.isSafeInteger(number) || number < 1)) {
        errors.push(`${race.no}. koşuda numarası okunamayan at var.`);
      }
      if (new Set(numbers).size !== numbers.length) {
        errors.push(`${race.no}. koşuda yinelenen at numarası var.`);
      }
      if (race.horses.some((horse) => !String(horse?.name || '').trim())) {
        errors.push(`${race.no}. koşuda adı okunamayan at var.`);
      }
    }

    // 5) Birim fiyat kilidi.
    const unit = resolveUnit(options.unitPrice ?? source.unitPrice, { ...options, metadata: options.metadata || source.metadata });
    if (unit.price === null) {
      errors.push('Birim fiyat atanmadı (1,25 TL yerli / 1,00 TL yabancı).');
    } else if (unit.expected !== null && Math.abs(unit.price - unit.expected) > PRICE_EPSILON) {
      errors.push(`Birim fiyat ${unit.price.toFixed(2)} TL; bu kart için ${unit.expected.toFixed(2)} TL olmalı.`);
    } else if (unit.foreign === null) {
      errors.push('Kartın yerli/yabancı olduğu belirlenemedi; birim fiyat kilitlenemedi.');
    }

    const ok = errors.length === 0;
    const nextWarnings = ok ? warnings : [...new Set([...warnings, ...errors])];
    const nextBlocking = ok ? blockingWarnings : [...new Set([...blockingWarnings, ...errors])];
    const activeHorses = races.reduce((sum, race) => sum + race.horses.length, 0);
    const report = {
      version: VERSION,
      ok,
      signal: ok ? SIGNAL_PASS : SIGNAL_FAIL,
      code: ok ? 'PARSE_OK' : (errors[0] || 'PARSE_FAIL'),
      errors: errors.slice(),
      repairs: repairs.slice(),
      unitPrice: unit.price === null ? null : {
        price: unit.price,
        foreign: unit.foreign === true,
        label: unit.foreign === true ? 'Yabancı 1,00 TL' : 'Yerli 1,25 TL'
      },
      stats: {
        races: races.length,
        activeHorses,
        scratchedRemoved,
        scratchedByOdds: normalization.scratchedByOdds,
        invalidOdds: normalization.invalidOdds,
        ekuriGroups
      }
    };
    return {
      ...source,
      races,
      warnings: nextWarnings,
      notes,
      blockingWarnings: nextBlocking,
      unitPrice: report.unitPrice,
      report,
      ok,
      signal: report.signal,
      errors: report.errors,
      repairs: report.repairs
    };
  }

  // Yerel kalkan: başarısızsa ayrıştırmayı yeniden çalıştırır (en fazla `maxAttempts`).
  // `parse` fonksiyonu her çağrıda taze parser çıktısı döndürmelidir.
  function guardWithRetry({ parse, options = {}, maxAttempts = MAX_ATTEMPTS } = {}) {
    if (typeof parse !== 'function') {
      return {
        ...guard({ races: [] }, options),
        attempts: 0,
        report: { ...guard({ races: [] }, options).report, code: 'NO_PARSE_FUNCTION' }
      };
    }
    const limit = Math.max(1, Math.min(MAX_ATTEMPTS, Math.floor(Number(maxAttempts) || MAX_ATTEMPTS)));
    let last = null;
    for (let attempt = 1; attempt <= limit; attempt += 1) {
      const parsed = parse(attempt);
      last = guard(parsed, options);
      last.attempts = attempt;
      last.report = { ...last.report, attempts: attempt };
      if (last.ok) return last;
    }
    return last;
  }

  return {
    VERSION,
    DOMESTIC_PRICE,
    FOREIGN_PRICE,
    SIGNAL_PASS,
    SIGNAL_FAIL,
    isAgfContinuationLine,
    mergeAgfContinuationLines,
    hasPublishedMarket,
    guard,
    guardWithRetry
  };
});
