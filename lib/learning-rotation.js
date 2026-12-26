// ============================================================================
// v351.0 — ÖĞRENEREK KAYDIRMA (window.RaceLearningRotation)
// ----------------------------------------------------------------------------
// Ham bülten penceresi yerli ve yabancı için AYRI, geliş sırasına göre kayar:
//   [X, Z, C, V, Y] + H  →  [Z, C, V, Y, H]
// Sıra değişmez: (1) H'nin sonuçları kalıcı özete işlenir, (2) pencereden çıkacak ya da
// ayrıntısı bırakılacak en eski kayıt hâlâ öğrenilmemişse kendi verisinden öğrenilir,
// (3) ancak ondan sonra pencere kayar. Hiçbir bağlı sonuç öğrenilmeden silinmez.
//
// Kalıcı özet (`learningState.memory`): at, jokey ve pist sayaçları. Robot karnesi ve
// orkestratör sapması öğrenme motorunun kendi alanlarındadır; burada kopyası tutulmaz.
// Aynı koşu iki kez sayılmaz (`cards`: gün+hipodrom → işlenmiş koşu numaraları).
//
// KIRMIZI ÇİZGİ: puanlama, kupon ve bütçe bu özeti OKUMAZ. DOM, ağ, saat ve rastgelelik yok.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceLearningRotation = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const SCOPES = Object.freeze(['domestic', 'foreign']);
  const WINDOW_SIZE = 10;            // kapsam başına ham bülten
  const WINDOW_FULL_BYTES = 220_000; // kapsam başına tüm ayrıntısıyla tutulan bölüm
  const WINDOW_BYTES = 400_000;      // kapsam başına toplam
  const STATE_BYTES = 1_400_000;     // bulut ucu tek kaydı 1,5 MB ile sınırlar
  const LIMITS = Object.freeze({ cards: 1200, horses: 3000, jockeys: 500, tracks: 200 });

  const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const count = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : 0);
  const bytesOf = (value) => new TextEncoder().encode(JSON.stringify(value)).length;

  function key(value) {
    return String(value ?? '').toLocaleUpperCase('tr-TR').replace(/\s+/g, ' ').trim().slice(0, 60);
  }

  function emptyScope() {
    return { races: 0, cards: {}, horses: {}, jockeys: {}, tracks: {}, evicted: 0, learnedAtExit: 0 };
  }

  // Sınır aşılınca en eski tarihli kayıt düşer (sayaç dizilerinde tarih son elemandır).
  function trimOldest(map, limit, dateOf) {
    const entries = Object.entries(map);
    if (entries.length <= limit) return map;
    return Object.fromEntries(entries.sort((a, b) => dateOf(b).localeCompare(dateOf(a))).slice(0, limit));
  }

  function normalizeCounters(raw, width) {
    const clean = {};
    for (const [name, row] of Object.entries(isObject(raw) ? raw : {})) {
      if (!Array.isArray(row) || row.length !== width + 1) continue;
      clean[name] = [...row.slice(0, width).map(count), String(row[width] || '').slice(0, 10)];
    }
    return clean;
  }

  function normalizeMemory(raw) {
    const memory = {};
    for (const scope of SCOPES) {
      const source = isObject(raw?.[scope]) ? raw[scope] : {};
      memory[scope] = {
        races: count(source.races),
        cards: Object.fromEntries(Object.entries(isObject(source.cards) ? source.cards : {}).map(([id, mask]) => [id, count(mask)])),
        horses: normalizeCounters(source.horses, 3),
        jockeys: normalizeCounters(source.jockeys, 3),
        tracks: normalizeCounters(source.tracks, 3),
        evicted: count(source.evicted),
        learnedAtExit: count(source.learnedAtExit)
      };
    }
    return memory;
  }

  // İki cihazın özeti toplanamaz (ortak koşular iki kez sayılır). Daha çok koşu gören kopya
  // kalır; ötekinin fazlası, birleşen ham sonuç kayıtlarından `absorb` ile yeniden işlenir.
  function mergeMemory(left, right) {
    const a = normalizeMemory(left);
    const b = normalizeMemory(right);
    return Object.fromEntries(SCOPES.map((scope) => {
      const best = b[scope].races > a[scope].races ? b[scope] : a[scope];
      return [scope, { ...best, evicted: Math.max(a[scope].evicted, b[scope].evicted), learnedAtExit: Math.max(a[scope].learnedAtExit, b[scope].learnedAtExit) }];
    }));
  }

  function addResult(map, name, place, date) {
    if (!name) return;
    const row = map[name] || [0, 0, 0, ''];
    map[name] = [row[0] + 1, row[1] + (place === 1 ? 1 : 0), row[2] + (place <= 3 ? 1 : 0), date > row[3] ? date : row[3]];
  }

  // Kişisel arşiv satırlarını (program + tam bitiriş sırası) kalıcı özete işler.
  function absorb(rawMemory, rows, { isForeign } = {}) {
    const memory = normalizeMemory(rawMemory);
    let learned = 0;
    for (const row of Array.isArray(rows) ? rows : []) {
      const date = String(row?.race_date || '').slice(0, 10);
      const city = key(row?.city);
      const no = Number(row?.race_no);
      const placed = (row?.results?.runners || []).filter((runner) => Number(runner?.finishPosition) > 0);
      // Hipodromu okunamayan sonuç, sonradan bültenle eşleşince gerçek kaydıyla işlenir.
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !city || !(no >= 1 && no <= 30)) continue;
      if (!placed.some((runner) => Number(runner.finishPosition) === 1)) continue;
      const scope = memory[isForeign?.(row) ? 'foreign' : 'domestic'];
      const card = `${date}|${city}`;
      const bit = 2 ** (no - 1);
      if ((scope.cards[card] || 0) & bit) continue;
      const cards = Object.keys(scope.cards);
      // Sınır doluyken penceresinden eski gün geri dönerse işlendiği artık bilinemez; sayılmaz.
      if (cards.length >= LIMITS.cards && !scope.cards[card] && cards.every((id) => id.slice(0, 10) > date)) continue;
      scope.cards[card] = (scope.cards[card] || 0) + bit;
      scope.races += 1;
      learned += 1;
      const runners = (row.program?.runners || []).filter((runner) => !runner?.scratched);
      const byNumber = new Map(runners.map((runner) => [Number(runner.horseNumber ?? runner.no), runner]));
      for (const runner of placed) {
        const place = Number(runner.finishPosition);
        addResult(scope.horses, key(runner.name), place, date);
        addResult(scope.jockeys, key(byNumber.get(Number(runner.horseNumber ?? runner.no))?.jockey), place, date);
      }
      const priced = runners.filter((runner) => Number(runner.agf) > 0).sort((a, b) => Number(b.agf) - Number(a.agf));
      const favourite = priced.length > 1 ? Number(priced[0].horseNumber ?? priced[0].no) : null;
      const winners = placed.filter((runner) => Number(runner.finishPosition) === 1).map((runner) => Number(runner.horseNumber ?? runner.no));
      const track = `${city}|${key(row.program?.surface)}`;
      const seen = scope.tracks[track] || [0, 0, 0, ''];
      scope.tracks[track] = [seen[0] + 1, seen[1] + (favourite ? 1 : 0), seen[2] + (favourite && winners.includes(favourite) ? 1 : 0), date > seen[3] ? date : seen[3]];
    }
    for (const scope of SCOPES) {
      const target = memory[scope];
      target.cards = Object.fromEntries(Object.entries(target.cards).sort((a, b) => b[0].localeCompare(a[0])).slice(0, LIMITS.cards));
      for (const name of ['horses', 'jockeys', 'tracks']) target[name] = trimOldest(target[name], LIMITS[name], (entry) => entry[1][3]);
    }
    return { memory, learned };
  }

  const scopeOfRecord = (record) => (record?.foreign === true ? 'foreign' : 'domestic');
  const arrivalOf = (record) => String(record?.savedAt || record?.updatedAt || '');

  // Eski kaydın ağır alanları bırakılır; sonuç eşleşmesine yeten at numarası ve adı kalır.
  function slim(record) {
    return {
      ...record,
      races: [],
      telemetry: null,
      analysis: (record.analysis || []).map((race) => ({
        ...race,
        horses: (race.horses || []).map((horse) => ({ number: horse.number, name: horse.name }))
      }))
    };
  }

  // Pencereyi hesaplar, hiçbir şeyi silmez: kalanlar yeniden eskiye, çıkanlar ve kırpılanlar ayrı.
  function plan(records, { size = WINDOW_SIZE, fullBytes = WINDOW_FULL_BYTES, maxBytes = WINDOW_BYTES } = {}) {
    const ordered = records.map((record, index) => ({ record, index }))
      .sort((a, b) => arrivalOf(b.record).localeCompare(arrivalOf(a.record)) || a.index - b.index)
      .map(({ record }) => record);
    const kept = [];
    const slimmed = [];
    let bytes = 0;
    for (const record of ordered) {
      if (kept.length >= size) break;
      let next = record;
      let weight = bytesOf(next);
      if (bytes + weight > fullBytes) {
        next = slim(record);
        const slimWeight = bytesOf(next);
        if (slimWeight < weight) slimmed.push(record);
        weight = slimWeight;
      }
      // En yeni kayıt her zaman kalır; sıra bozulmasın diye ilk sığmayanda durulur.
      if (kept.length && bytes + weight > maxBytes) break;
      kept.push(next);
      bytes += weight;
    }
    return { kept, evicted: ordered.slice(kept.length), slimmed: slimmed.filter((record) => kept.some((row) => row.id === record.id)) };
  }

  // Kaydın kendi içindeki analiz + robot dökümü + sonuç, motorun girdisine çevrilir.
  function lessonOf(record, engine, processed) {
    const outcomes = (record.result?.outcomes || [])
      .map((outcome) => ({ outcome, race: (record.analysis || []).find((race) => Number(race.no) === Number(outcome.raceNo)) }))
      .filter(({ outcome, race }) => race?.horses?.some((horse) => horse.score !== undefined && horse.score !== null)
        && !processed.has(engine.raceKeyOf(outcome.date, outcome.city || record.city, outcome.raceNo)));
    const about = (race) => ({ date: record.date, city: record.city, foreign: record.foreign === true, countryCode: record.countryCode, surface: race.surface, horses: race.horses });
    return {
      predictions: outcomes.map(({ race }) => ({ ...about(race), no: race.no, type: race.type, runId: race.runId })),
      outcomes: outcomes.map(({ outcome, race }) => ({
        ...outcome,
        date: record.date,
        city: record.city,
        foreign: record.foreign === true,
        predictionRunId: race.runId,
        // Kayıtlı sonuçla aynı kimlik: aynı koşu sonradan ana yoldan gelirse iki kez sayılmaz.
        sourceKey: outcome.sourceKey || `${record.date}:${record.city}:${outcome.raceNo}${race.runId ? `:${race.runId}` : ''}`
      })),
      ledger: {
        coupons: record.telemetry?.coupons || [],
        entries: outcomes.flatMap(({ race }) => (record.telemetry?.entries || [])
          .filter((entry) => Number(entry.raceNo) === Number(race.no)).slice(-1)
          .map((entry) => ({ ...entry, ...about(race), raceType: race.type })))
      }
    };
  }

  // ÖĞREN → KAYDIR. `engine`: RaceLearningEngine, `inputs`: RaceMemoryCompact.learningInputs.
  function rotate(rawState, { engine, inputs = (value) => value, now } = {}) {
    let state = rawState;
    const memory = normalizeMemory(state.memory);
    const report = { evicted: 0, learned: 0 };
    const windows = (factor) => Object.fromEntries(SCOPES.map((scope) => [scope, plan(
      (state.bulletins || []).filter((record) => scopeOfRecord(record) === scope),
      { fullBytes: WINDOW_FULL_BYTES * factor, maxBytes: WINDOW_BYTES * factor }
    )]));
    // Öğrenme kaydı bulut sınırına yaklaşırsa kalıcı özet değil, ham pencere daralır.
    const fixed = bytesOf({ ...state, bulletins: [], memory });
    let next = null;
    for (const factor of [1, 0.5, 0.25, 0]) {
      next = windows(factor);
      if (fixed + SCOPES.reduce((sum, scope) => sum + bytesOf(next[scope].kept), 0) <= STATE_BYTES) break;
    }
    for (const scope of SCOPES) {
      for (const record of [...next[scope].evicted, ...next[scope].slimmed].reverse()) {
        const lesson = lessonOf(record, engine, new Set(state.processed || []));
        if (!lesson.outcomes.length) continue;
        const input = inputs(lesson);
        const archive = engine.learnFromArchive({ ...input, previousState: state, now });
        state = engine.learnFromTelemetry({ ledger: input.ledger, outcomes: input.outcomes, previousState: archive.state, now }).state;
        memory[scope].learnedAtExit += archive.report.processed;
        report.learned += archive.report.processed;
      }
      memory[scope].evicted += next[scope].evicted.length;
      report.evicted += next[scope].evicted.length;
    }
    return { state: { ...state, memory, bulletins: SCOPES.flatMap((scope) => next[scope].kept) }, ...report };
  }

  // Öğrenme Merkezi için sade özet.
  function summary(state) {
    const memory = normalizeMemory(state?.memory);
    return Object.fromEntries(SCOPES.map((scope) => {
      const rows = (state?.bulletins || []).filter((record) => scopeOfRecord(record) === scope);
      const source = memory[scope];
      return [scope, {
        window: rows.length,
        size: WINDOW_SIZE,
        linked: rows.filter((record) => record.resultLinked).length,
        races: source.races,
        horses: Object.keys(source.horses).length,
        jockeys: Object.keys(source.jockeys).length,
        tracks: Object.keys(source.tracks).length,
        evicted: source.evicted,
        learnedAtExit: source.learnedAtExit,
        topJockeys: Object.entries(source.jockeys).filter(([, row]) => row[0] >= 10)
          .sort((a, b) => b[1][1] / b[1][0] - a[1][1] / a[1][0] || b[1][0] - a[1][0]).slice(0, 5)
          .map(([name, [starts, wins, top3]]) => ({ name, starts, wins, top3 }))
      }];
    }));
  }

  return { SCOPES, WINDOW_SIZE, WINDOW_BYTES, STATE_BYTES, LIMITS, emptyScope, normalizeMemory, mergeMemory, absorb, plan, rotate, summary };
});
