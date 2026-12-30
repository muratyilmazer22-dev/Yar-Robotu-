// v352.0 — TAM OTOMATİK FIFO HAFIZA.
//
// İki ham pencere vardır: analiz kayıtları (bülten + tahminleri) giriş sırasına göre, sonuçlu
// bültenler yarış tarihine göre kayar. Dolunca ilk giren çıkar. Sonuç kaydı ancak koşuları
// kişisel at veritabanına (`raceArchive`) yazıldıktan sonra çıkabilir; bu yüzden at, jokey ve pist
// geçmişi ham metin silinince kaybolmaz.
//
// Modül saftır: DOM, ağ ve saat okumaz.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceMemoryFifo = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  const ANALYSIS_CAPACITY = 120;
  const RESULT_CAPACITY = 120;
  const RACE_ARCHIVE_CAPACITY = 2000;
  // Sonuç okuma kuralı değişince artırılır; eski kayıtlar bir kez daha kendiliğinden denenir.
  const QUEUE_VERSION = 2;
  const RETRO_RUN_ID = "retro";

  const WAITING = new Set(["awaiting_parse", "awaiting_match", "awaiting_prediction_match"]);
  const WITHOUT_ANALYSIS = new Set(["program_matched_no_prediction", "context_archive_only"]);
  const list = (value) => (Array.isArray(value) ? value : []);
  const day = (value) => (/^\d{4}-\d{2}-\d{2}/.test(String(value || "")) ? String(value).slice(0, 10) : "");
  const fold = (value) => String(value || "").toLocaleUpperCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "I").replace(/[^A-Z0-9]/g, "");
  const isSaved = (item, kind) => item?.kind === kind && item.status === "saved";
  const arrival = (item) => String(item?.savedAt || item?.updatedAt || "");
  const resultDay = (item) => day(item?.date) || day(arrival(item));
  const byArrival = (a, b) => arrival(a).localeCompare(arrival(b)) || String(a.id || "").localeCompare(String(b.id || ""));
  const byRaceDate = (a, b) => resultDay(a).localeCompare(resultDay(b)) || byArrival(a, b);

  // ---------------------------------------------------------------- kişisel at veritabanı
  // Koşu satırı at başına bir diziyle saklanır; boş alan yazılmaz, `unpack` aynı satırı geri verir.
  const RUNNER_FIELDS = ["horseNumber", "name", "jockey", "trainer", "weight", "handicapPoints", "agf", "odds", "form", "sire", "dam", "damSire", "origin", "tack", "bestTime", "agfPrevious", "agfValues", "oddsPrevious", "owner", "daysSinceLastRace"];
  const TEXT_FIELDS = new Set(["name", "jockey", "trainer", "form", "sire", "dam", "damSire", "origin", "bestTime", "owner"]);
  const LIST_FIELDS = new Set(["tack", "agfValues"]);
  const RESULT_FIELDS = ["horseNumber", "name", "finishPosition", "odds", "time", "margin", "marginLengths"];
  const RESULT_TEXT = new Set(["name", "time", "margin"]);
  const PROGRAM_FIELDS = ["distance", "surface", "weather", "trackCondition", "surfaceChange", "raceType", "title", "venueConfig"];

  const isEmpty = (value) => value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length);
  function packFields(source, fields) {
    const row = fields.map((field) => (isEmpty(source?.[field]) ? 0 : source[field]));
    while (row.length && row.at(-1) === 0) row.pop();
    return row;
  }
  // Gerçek 0 değeri (ör. baş farkı 0) boş alanla karışmasın diye metin olarak saklanır.
  const zeroSafe = (row, source, fields) => row.map((value, index) => (value === 0 && source?.[fields[index]] === 0 ? "0" : value));
  function readField(row, index) {
    const value = row?.[index];
    return value === 0 || value === undefined || value === null ? null : value;
  }

  function packRow(row) {
    const program = row.program || {};
    return {
      d: day(row.race_date), c: String(row.city || ""), n: Number(row.race_no),
      ...(row.country ? { co: row.country } : {}), ...(row.countryCode ? { cc: row.countryCode } : {}),
      p: packFields(program, PROGRAM_FIELDS),
      h: list(program.runners).map((runner) => packFields(runner, RUNNER_FIELDS)),
      r: list(row.results?.runners).map((runner) => zeroSafe(RESULT_FIELDS.map((field) => (isEmpty(runner[field]) ? 0 : runner[field])), runner, RESULT_FIELDS)),
      ...(row.resultBulletinId ? { rb: row.resultBulletinId } : {}),
      ...(row.programBulletinId ? { pb: row.programBulletinId } : {}),
      ...(row.resultOnly ? { ro: 1 } : {})
    };
  }

  function unpackRow(packed) {
    const program = {};
    PROGRAM_FIELDS.forEach((field, index) => { program[field] = readField(packed.p, index) ?? (field === "distance" ? null : ""); });
    const runners = list(packed.h).map((row) => {
      const runner = {};
      RUNNER_FIELDS.forEach((field, index) => {
        const value = readField(row, index);
        runner[field] = value ?? (LIST_FIELDS.has(field) ? [] : TEXT_FIELDS.has(field) ? "" : null);
      });
      return { ...runner, no: runner.horseNumber, scratched: false };
    });
    const results = list(packed.r).map((row) => {
      const runner = {};
      RESULT_FIELDS.forEach((field, index) => {
        const value = readField(row, index);
        runner[field] = value === null ? (RESULT_TEXT.has(field) ? "" : null) : RESULT_TEXT.has(field) ? value : Number(value);
      });
      return { ...runner, no: runner.horseNumber };
    });
    return {
      city: String(packed.c || ""), country: String(packed.co || ""), countryCode: String(packed.cc || ""),
      race_date: packed.d, race_no: Number(packed.n),
      program: { country: String(packed.co || ""), countryCode: String(packed.cc || ""), ...program, runners },
      results: { runners: results },
      personalArchive: true,
      ...(packed.ro ? { resultOnly: true } : {}),
      resultBulletinId: String(packed.rb || ""), programBulletinId: String(packed.pb || "")
    };
  }

  const validRow = (row) => Boolean(day(row?.d) && Number.isSafeInteger(Number(row?.n)) && Number(row.n) > 0 && list(row.h).length && list(row.r).length);
  const winnerName = (row) => fold(list(row.r).find((runner) => Number(runner[2]) === 1)?.[1]);
  const rowKey = (row) => `${row.d}|${fold(row.c)}|${Number(row.n)}`;
  const raceIdentity = (row) => `${row.d}|${Number(row.n)}|${winnerName(row)}`;
  // Aynı koşunun iki kaydından bültenle eşleşmiş olan (jokey, soy bilgisi tam) kalır.
  const richer = (next, previous) => !(next.ro && !previous.ro && winnerName(next) === winnerName(previous));

  function capRows(rows, capacity) {
    const sorted = rows.sort((a, b) => a.d.localeCompare(b.d) || fold(a.c).localeCompare(fold(b.c)) || Number(a.n) - Number(b.n));
    return sorted.slice(-capacity);
  }

  function combine(groups, capacity = RACE_ARCHIVE_CAPACITY) {
    const rows = new Map();
    for (const row of groups.flat()) {
      if (!validRow(row)) continue;
      const previous = rows.get(rowKey(row));
      if (!previous || richer(row, previous)) rows.set(rowKey(row), row);
    }
    // Hipodromu okunamayan kopya, aynı koşunun hipodromu bilinen kaydı varsa iki kez sayılmaz.
    const known = new Set([...rows.values()].filter((row) => fold(row.c)).map(raceIdentity));
    return capRows([...rows.values()].filter((row) => fold(row.c) || !known.has(raceIdentity(row))), capacity);
  }

  // `freshRows`: duran ham kayıtlardan yeni okunan satırlar. Ham kaydı duran bir sonucun eski satırı,
  // kayıt düzeltilmiş olabileceği için yalnız daha zenginse korunur.
  function updateRaceArchive(stored, freshRows, bulletins, capacity = RACE_ARCHIVE_CAPACITY) {
    const fresh = list(freshRows).map(packRow);
    const live = new Set(list(bulletins).filter((item) => isSaved(item, "result")).map((item) => item.id));
    const freshKeys = new Set(fresh.map(rowKey));
    const kept = list(stored).filter((row) => validRow(row) && (!live.has(row.rb) || freshKeys.has(rowKey(row))));
    return combine([kept, fresh], capacity);
  }

  // ---------------------------------------------------------------- ham pencereler
  // `archiveFresh`: kişisel at veritabanı bu oturumda duran ham kayıtlardan az önce yenilendi.
  // Yenilenmediyse yalnız veritabanında izi olan ya da denenip okunamamış sonuç çıkabilir.
  function rotate(state, { analysisCapacity = ANALYSIS_CAPACITY, resultCapacity = RESULT_CAPACITY, archiveFresh = false } = {}) {
    const bulletins = list(state?.bulletins);
    const analyses = bulletins.filter((item) => isSaved(item, "program"));
    const results = bulletins.filter((item) => isSaved(item, "result"));
    const evicted = { analyses: [], results: [] };
    if (analyses.length > analysisCapacity) {
      const latest = analyses.reduce((best, item) => (String(item.analyzedAt || arrival(item)) >= String(best.analyzedAt || arrival(best)) ? item : best));
      evicted.analyses = analyses.filter((item) => item !== latest).sort(byArrival).slice(0, analyses.length - Math.max(1, analysisCapacity));
    }
    if (results.length > resultCapacity) {
      // Öğrenilmemiş kayıt çıkmaz.
      const learned = new Set(list(state.raceArchive).map((row) => row.rb));
      const done = (item) => Boolean(item.queue?.v) || (archiveFresh && !WAITING.has(String(item.matchingStatus || "")));
      evicted.results = results.filter((item) => (learned.has(item.id) && !WAITING.has(String(item.matchingStatus || ""))) || done(item)).sort(byRaceDate).slice(0, results.length - Math.max(0, resultCapacity));
    }
    if (!evicted.analyses.length && !evicted.results.length) return { state, evicted };
    const gone = new Set([...evicted.analyses, ...evicted.results].map((item) => item.id));
    return {
      state: {
        ...state,
        bulletins: bulletins.filter((item) => !gone.has(item.id)),
        predictions: list(state.predictions).filter((item) => !item.bulletinRecordId || !gone.has(item.bulletinRecordId))
      },
      evicted
    };
  }

  // ---------------------------------------------------------------- bekleyen sonuç kuyruğu
  // En eski yarış tarihinden en yeniye. Denenmiş kayıt, aynı güne ait yeni bir analiz gelmedikçe
  // yeniden denenmez; okunamayan metin her açılışta baştan işlenmez.
  function resultQueue(bulletins, { force = false, before = "", dayOf = (item) => item.date } = {}) {
    // `dayOf`: kayıtta tarih yoksa ya da yanlışsa yarış günü sonuç metninin başlığından okunur.
    const days = new Map();
    const knownDay = (item) => {
      if (!days.has(item)) days.set(item, day(dayOf(item)));
      return days.get(item);
    };
    const raceDay = (item) => knownDay(item) || resultDay(item);
    const programs = list(bulletins).filter((item) => isSaved(item, "program"));
    return list(bulletins).filter((item) => {
      if (!isSaved(item, "result") || !String(item.text || "").trim()) return false;
      const status = String(item.matchingStatus || "");
      if (!WAITING.has(status) && !WITHOUT_ANALYSIS.has(status)) return false;
      if (before && !(raceDay(item) < before)) return false;
      if (force || item.queue?.v !== QUEUE_VERSION) return true;
      return WAITING.has(status) && programs.some((program) => String(program.analyzedAt || arrival(program)) > String(item.queue.at || "") && (!knownDay(item) || program.date === knownDay(item)));
    }).sort((a, b) => raceDay(a).localeCompare(raceDay(b)) || byRaceDate(a, b));
  }

  // ---------------------------------------------------------------- geriye dönük analiz girdisi
  // Yalnız yarış öncesinde bilinen alanlar geçer. Bitiriş sırası, derece, fark ve kapanış ganyanı
  // taşınmaz; satır sırası da sonucu taşıdığı için atlar program numarasına göre dizilir.
  const PRE_RACE_HORSE = ["name", "sire", "dam", "damSire", "origin", "age", "weight", "weightExtra", "handicapPoints", "hp", "programStartNumber", "owner", "jockey", "trainer", "agf", "agfPrevious", "agfValues", "couplingGroup", "tack"];
  const PRE_RACE_RACE = ["no", "time", "title", "raceType", "raceCategory", "type", "raceTypeCategory", "distance", "surface", "weather", "trackCondition", "surfaceChange", "venueConfig", "currency", "city", "country", "countryCode", "date"];

  // Kayıtlı bülten zaten yarış öncesidir; yalnız durum alanları temizlenir.
  function programFromBulletin(race) {
    const horses = list(race?.horses).filter((horse) => Number(horse?.number) > 0);
    return horses.length < 2 ? null : { ...race, finished: false, inProgress: false, horses: horses.map(({ rank: _rank, place: _place, ...horse }) => ({ ...horse })) };
  }

  function programFromResult(race) {
    const horses = [];
    const seen = new Set();
    for (const horse of list(race?.horses)) {
      const number = Number(horse?.horseNumber ?? horse?.number);
      // Numarası okunamayan veya yinelenen koşu puanlanmaz; numara uydurulmaz.
      if (!Number.isSafeInteger(number) || number < 1 || seen.has(number) || !String(horse.name || "").trim()) return null;
      seen.add(number);
      const clean = Object.fromEntries(PRE_RACE_HORSE.filter((field) => horse[field] !== undefined).map((field) => [field, horse[field]]));
      horses.push({ ...clean, no: number, number, horseNumber: number, form: "", last6: "", odds: null });
    }
    if (horses.length < 2) return null;
    // Numaralar bitiriş sırasının aynısıysa sütun yanlış okunmuş olabilir; sonuç puana sızardı.
    const places = list(race.horses).map((horse) => Number(horse.rank ?? horse.place));
    if (horses.length >= 3 && horses.every((horse, index) => horse.number === places[index])) return null;
    return {
      ...Object.fromEntries(PRE_RACE_RACE.filter((field) => race[field] !== undefined).map((field) => [field, race[field]])),
      formKnown: false,
      finished: false,
      horses: horses.sort((a, b) => a.number - b.number)
    };
  }

  // ---------------------------------------------------------------- cihazlar arası birleşme
  const outcomeRace = (item) => `${day(item?.date) || day(item?.at)}|${fold(item?.city)}|${Number(item?.raceNo)}`;
  // Yarış öncesi tahminin sonucu varsa aynı koşunun geriye dönük kaydı düşer. Resmî arşivin oturumluk
  // kopyası (tjk:/arc:) kullanıcı tahmini değildir ve diske yazılmaz; o da sayılınca kayıt kayboluyordu.
  function dropSupersededRetro(outcomes) {
    const real = new Set(list(outcomes).filter((item) => !item?.retrospective && !/^(tjk|arc):/.test(String(item?.sourceKey || ""))).map(outcomeRace));
    return list(outcomes).filter((item) => !item?.retrospective || !real.has(outcomeRace(item)));
  }
  function mergeRetro(remote, local) {
    const rows = new Map();
    for (const item of [...list(remote), ...list(local)].filter((row) => row?.retrospective)) {
      const previous = rows.get(item.sourceKey);
      if (!previous || item.horses || !previous.horses) rows.set(item.sourceKey, item);
    }
    return [...rows.values()];
  }
  // Kurgu arşivi: aynı kuponun sonucu işlenmiş / daha yeni kopyası kalır, sınır aşılınca ilk giren çıkar.
  function mergeCoupons(remote, local, capacity = 500) {
    const stamp = (item) => `${item.degerlendirildi ? 1 : 0}|${item.degerlendirildi || item.olusturuldu || ""}`;
    const rows = new Map();
    for (const item of [...list(remote), ...list(local)]) {
      if (!item?.kurgu_id) continue;
      const previous = rows.get(item.kurgu_id);
      if (!previous || stamp(item) >= stamp(previous)) rows.set(item.kurgu_id, item);
    }
    return [...rows.values()].sort((a, b) => String(a.olusturuldu || "").localeCompare(String(b.olusturuldu || ""))).slice(-capacity);
  }

  function summary(state) {
    const saved = (kind) => list(state?.bulletins).filter((item) => isSaved(item, kind)).length;
    const horses = new Set(list(state?.raceArchive).flatMap((row) => list(row.r).map((runner) => fold(runner[1]))).filter(Boolean));
    return {
      analyses: saved("program"), analysisCapacity: ANALYSIS_CAPACITY,
      results: saved("result"), resultCapacity: RESULT_CAPACITY,
      races: list(state?.raceArchive).length, horses: horses.size
    };
  }

  return {
    ANALYSIS_CAPACITY, RESULT_CAPACITY, RACE_ARCHIVE_CAPACITY, QUEUE_VERSION, RETRO_RUN_ID,
    packRow, unpackRow, combine, updateRaceArchive, rotate, resultQueue, programFromBulletin, programFromResult,
    dropSupersededRetro, mergeRetro, mergeCoupons, summary
  };
});
