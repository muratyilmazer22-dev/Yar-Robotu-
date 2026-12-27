(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RaceMemoryCompact = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  // The whole memory was written as one IndexedDB value on every save and grew without a
  // limit: each race stored ~26 KB of reasoning text. A month of results reached tens of MB,
  // the write took longer than the deadline on a phone, and the save was reported as failed
  // even though the record was valid. Old records keep everything learning needs; the display
  // text is regenerated for the latest run only.
  const PREDICTION_RETENTION_DAYS = 120;
  const PREDICTION_MAX_ROWS = 4000;
  const OUTCOME_FULL_ROWS = 2500;
  // Geriye dönük analizin at ayrıntısı yalnız öğrenilene kadar gerekir; kayıt özet olarak kalır.
  const RETRO_FULL_ROWS = 400;
  const COUPON_RETENTION_DAYS = 365;
  const COUPON_MAX_ROWS = 1000;
  const DAY_MS = 86400000;

  function dayOf(item) {
    return String(item?.date || item?.race_date || item?.at || item?.createdAt || "").slice(0, 10);
  }

  function compactFeatures(features) {
    if (!features || typeof features !== "object") return features ?? null;
    const compact = {};
    for (const [key, value] of Object.entries(features)) {
      if (value !== null && value !== undefined) compact[key] = value;
    }
    return compact;
  }

  // The learning and evaluation code reads number, score, modelShare, marketScore and
  // features. Reasoning text, alternatives and eküri member copies are display-only.
  function compactOutcomeHorse(horse) {
    if (!horse || typeof horse !== "object") return horse;
    const compact = {
      number: Number(horse.number),
      name: String(horse.name || ""),
      score: Number(horse.score) || 0,
      modelShare: horse.modelShare ?? null,
      performanceScore: horse.performanceScore ?? null,
      marketScore: horse.marketScore ?? null,
      marketAgreement: horse.marketAgreement ?? null,
      marketConflict: horse.marketConflict ?? null,
      coverage: horse.coverage ?? null,
      independentCoverage: horse.independentCoverage ?? null,
      signal: String(horse.signal || "")
    };
    if (horse.couplingGroup) compact.couplingGroup = horse.couplingGroup;
    if (horse.features) compact.features = compactFeatures(horse.features);
    return compact;
  }

  function compactOutcomeHorses(horses) {
    return (Array.isArray(horses) ? horses : []).map(compactOutcomeHorse);
  }

  function withoutReasoning(horses) {
    return (Array.isArray(horses) ? horses : []).map((horse) => {
      if (!horse || typeof horse !== "object" || horse.reasoning === undefined) return horse;
      const { reasoning: _reasoning, ...rest } = horse;
      return rest;
    });
  }

  function needsCompaction(horse) {
    if (!horse || typeof horse !== "object") return false;
    if (horse.reasoning !== undefined || horse.alternatives !== undefined || horse.members !== undefined) return true;
    return Boolean(horse.features && Object.values(horse.features).some((value) => value === null || value === undefined));
  }

  function rowsAfterCutoff(rows, { now, days }) {
    const cutoff = new Date(now - days * DAY_MS).toISOString().slice(0, 10);
    return rows.filter((row) => {
      const day = dayOf(row);
      return !day || day >= cutoff;
    });
  }

  function dropOldest(rows, maxRows, protect) {
    if (rows.length <= maxRows) return rows;
    const removable = rows
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => !protect(row))
      .sort((a, b) => String(a.row.predictionCreatedAt || a.row.at || a.row.createdAt || "").localeCompare(String(b.row.predictionCreatedAt || b.row.at || b.row.createdAt || "")) || a.index - b.index);
    const dropped = new Set(removable.slice(0, rows.length - maxRows).map(({ index }) => index));
    return rows.filter((_, index) => !dropped.has(index));
  }

  function prunePredictions(predictions, { now = Date.now(), days = PREDICTION_RETENTION_DAYS, maxRows = PREDICTION_MAX_ROWS } = {}) {
    const rows = Array.isArray(predictions) ? predictions : [];
    if (!rows.length) return rows;
    const latestKey = rows.reduce((latest, row) => {
      const key = `${String(row.predictionCreatedAt || "")}|${String(row.date || "")}`;
      return key > latest ? key : latest;
    }, "");
    const isLatestRun = (row) => `${String(row.predictionCreatedAt || "")}|${String(row.date || "")}` === latestKey;
    const kept = dropOldest(rowsAfterCutoff(rows, { now, days }), maxRows, isLatestRun);
    return kept.map((row) => {
      if (isLatestRun(row) || !(Array.isArray(row.horses) && row.horses.some((horse) => horse?.reasoning !== undefined))) return row;
      return { ...row, horses: withoutReasoning(row.horses) };
    });
  }

  function compactRow(row) {
    if (!Array.isArray(row?.horses) || !row.horses.some(needsCompaction)) return row;
    return { ...row, horses: compactOutcomeHorses(row.horses) };
  }

  function slimRetro(rows, keep) {
    const heavy = rows.filter((row) => row?.retrospective && row.horses !== undefined);
    if (heavy.length <= keep) return rows;
    const slim = new Set(heavy.sort((a, b) => String(a.analyzedAt || "").localeCompare(String(b.analyzedAt || ""))).slice(0, heavy.length - keep));
    return rows.map((row) => {
      if (!slim.has(row)) return row;
      const { horses: _horses, raceDynamics: _dynamics, dynamicsAudit: _audit, ...summary } = row;
      return summary;
    });
  }

  function pruneOutcomes(outcomes, { fullRows = OUTCOME_FULL_ROWS } = {}) {
    const rows = slimRetro(Array.isArray(outcomes) ? outcomes : [], RETRO_FULL_ROWS);
    if (rows.length <= fullRows) return rows.map(compactRow);
    const keepHorses = new Set(rows
      .map((row, index) => ({ row, index }))
      .sort((a, b) => String(b.row.at || "").localeCompare(String(a.row.at || "")) || b.index - a.index)
      .slice(0, fullRows)
      .map(({ index }) => index));
    return rows.map((row, index) => {
      if (keepHorses.has(index)) return compactRow(row);
      if (!row || typeof row !== "object" || row.horses === undefined) return row;
      const { horses: _horses, ...summary } = row;
      return summary;
    });
  }

  function withoutEmpty(source) {
    if (!source || typeof source !== "object") return source;
    const kept = {};
    for (const [key, value] of Object.entries(source)) {
      if (value !== null && value !== undefined && value !== "") kept[key] = value;
    }
    return kept;
  }

  // Öğrenme motorunun girdisi. İki sözleşmeyi tek yerde kurar:
  //   1. Motor koşuları `date|city|no` ile eşler; kayıtlı sonuç tarihi `at` alanında taşır.
  //   2. Eksik alan nesneden ÇIKARILIR. Motor `null`u 0 okur; "sıklet yok" "0 kg" sayılırdı.
  // Resmî arşiv izdüşümü kullanıcı tahmini olmadığı için öğrenmeye girmez.
  function learningInputs({ predictions = [], outcomes = [], ledger = null } = {}) {
    const learnHorse = (horse) => ({ ...withoutEmpty(horse), features: compactFeatures(horse?.features) || {} });
    const withHorses = (row) => ({ ...row, horses: (Array.isArray(row?.horses) ? row.horses : []).map(learnHorse) });
    const learnable = (Array.isArray(outcomes) ? outcomes : [])
      .filter((outcome) => outcome && !isArchiveOutcome(outcome) && outcome.reviewedByUser !== false)
      .map((outcome, index) => ({ outcome, index, day: String(outcome.date || outcome.at || "").slice(0, 10) }))
      .sort((a, b) => a.day.localeCompare(b.day) || a.index - b.index)
      .map(({ outcome }) => outcome);
    // Geriye dönük analiz ayrı bir tahmin kaydı tutmaz; puanlar sonucun kendi içindedir.
    const retro = learnable.filter((outcome) => outcome.retrospective && Array.isArray(outcome.horses)).map((outcome) => ({
      date: String(outcome.date || outcome.at || "").slice(0, 10), city: outcome.city, no: outcome.raceNo, runId: outcome.predictionRunId,
      surface: outcome.surface, type: outcome.type, distance: outcome.distance, countryCode: outcome.countryCode, foreign: outcome.foreign, horses: outcome.horses
    }));
    return {
      predictions: [...(Array.isArray(predictions) ? predictions : []), ...retro].map(withHorses),
      outcomes: learnable
        .map((outcome) => ({
          ...outcome,
          date: String(outcome.date || outcome.at || "").slice(0, 10),
          foreign: outcome.foreign ?? Boolean(outcome.countryCode && String(outcome.countryCode).toUpperCase() !== "TR")
        })),
      ledger: ledger && typeof ledger === "object"
        ? { ...ledger, entries: (Array.isArray(ledger.entries) ? ledger.entries : []).map(withHorses) }
        : ledger
    };
  }

  function pruneCoupons(coupons, { now = Date.now(), days = COUPON_RETENTION_DAYS, maxRows = COUPON_MAX_ROWS } = {}) {
    const rows = Array.isArray(coupons) ? coupons : [];
    if (!rows.length) return rows;
    return dropOldest(rowsAfterCutoff(rows, { now, days }), maxRows, () => false);
  }

  const TURKISH_COUNTRY_NAMES = /^(türkiye|turkiye|turkey|tr)$/i;

  // The archive carries foreign racecards next to the ten TJK courses. Country data decides the
  // scope; a row without any country information keeps the historical domestic behaviour.
  function archiveRowIdentity(row) {
    const program = row?.program && typeof row.program === 'object' ? row.program : {};
    const code = String(program.countryCode || row?.countryCode || '').trim().toUpperCase();
    const country = String(program.country || row?.country || '').trim();
    const turkish = code === 'TR' || TURKISH_COUNTRY_NAMES.test(country);
    const foreign = Boolean(code || country) && !turkish;
    return { foreign, code: foreign ? code || country : 'TR', country: foreign ? country : 'Türkiye' };
  }

  // Official archive rows are marked tjk: (domestic) or arc: (a foreign track). Both are a
  // projection of /api/race-history, not user history.
  function archiveOutcomeKey(row, raceNo) {
    const identity = archiveRowIdentity(row);
    const prefix = identity.foreign ? `arc:${identity.code || 'XX'}` : 'tjk';
    return `${prefix}:${String(row?.race_date || row?.raceDate || '').slice(0, 10)}:${String(row?.city || '')}:${raceNo}`;
  }

  function isArchiveOutcome(row) {
    return /^(tjk|arc):/.test(String(row?.sourceKey || ''));
  }

  // The cloud endpoint stores personal memory only; the official archive projection is
  // rebuilt from /api/race-history and made the PUT exceed the endpoint's size limit.
  function cloudMemory(memory) {
    if (!memory || typeof memory !== "object") return memory;
    return {
      ...memory,
      outcomes: (Array.isArray(memory.outcomes) ? memory.outcomes : []).filter((row) => !isArchiveOutcome(row))
    };
  }

  // /api/user-memory bütün gövdeyi 3,5 MB ile sınırlar ve aşağıdaki alanlar dışındakileri
  // zaten atar. Cihazdaki kayıt kırpılmaz; yalnız buluta giden kopya sığdırılır.
  const CLOUD_MAX_BYTES = 3_200_000;
  const CLOUD_FIELDS = ['version', 'profiles', 'predictions', 'outcomes', 'coupons', 'shadowComparisons', 'bulletins', 'memoryNotes',
    'modelWeights', 'learningSource', 'trainingReport', 'lastGoodModelWeights', 'modelWeightVersions', 'contextWeights',
    'archiveRaceCount', 'archiveLatestDate', 'archiveSyncedAt', 'localUpdatedAt', 'contextReports',
    'raceArchive', 'workoutArchive', 'couponArchiveDomestic', 'couponArchiveForeign', 'detective'];

  function cloudPayload(memory, maxBytes = CLOUD_MAX_BYTES) {
    if (!memory || typeof memory !== 'object') return memory;
    const payload = Object.fromEntries(Object.entries(memory).filter(([key]) => CLOUD_FIELDS.includes(key)));
    const bytes = (value) => new TextEncoder().encode(JSON.stringify(value)).length;
    const age = (row) => String(row?.updatedAt || row?.savedAt || row?.predictionCreatedAt || row?.at || '');
    if (Array.isArray(payload.outcomes)) payload.outcomes = slimRetro(payload.outcomes, 0);
    let total = bytes(payload);
    // Gölge gözlem önce kısalır (en çok onda bir): kullanıcının bülten ve tahminini buluttan düşürmesin.
    if (total > maxBytes && Array.isArray(payload.detective?.races)) {
      const own = bytes(payload.detective);
      const keep = Math.floor(payload.detective.races.length * Math.min(1, (maxBytes / 10) / own));
      payload.detective = { ...payload.detective, races: keep ? payload.detective.races.slice(-keep) : [] };
      total += bytes(payload.detective) - own;
    }
    // Kişisel at veritabanı bulut payının en çok yarısını, galop arşivi beşte birini kullanır;
    // ikisi de en eski kayıttan kısalır.
    for (const [field, share] of [['raceArchive', 1 / 2], ['workoutArchive', 1 / 5]]) {
      if (total <= maxBytes || !Array.isArray(payload[field])) continue;
      let own = bytes(payload[field]);
      let cut = 0;
      while (own > maxBytes * share && cut < payload[field].length) {
        const size = bytes(payload[field][cut]) + 1;
        own -= size;
        total -= size;
        cut += 1;
      }
      payload[field] = payload[field].slice(cut);
    }
    // En eski bülten ve tahminlerden başlayarak, sığana kadar bulut kopyasından çıkarılır.
    const rows = ['bulletins', 'predictions']
      .flatMap((key) => (Array.isArray(payload[key]) ? payload[key] : []).map((row) => ({ key, row })))
      .sort((a, b) => age(a.row).localeCompare(age(b.row)));
    const dropped = new Set();
    for (const item of rows) {
      if (total <= maxBytes) break;
      dropped.add(item.row);
      total -= bytes(item.row) + 1;
    }
    for (const key of ['bulletins', 'predictions']) {
      if (Array.isArray(payload[key])) payload[key] = payload[key].filter((row) => !dropped.has(row));
    }
    return payload;
  }

  function compactRobotLedger(ledger, maxEntries = 120) {
    if (!ledger || typeof ledger !== "object") return ledger;
    return {
      ...ledger,
      entries: Array.isArray(ledger.entries) ? ledger.entries.slice(-maxEntries) : [],
      coupons: Array.isArray(ledger.coupons) ? ledger.coupons.slice(-maxEntries) : []
    };
  }

  function compactStateForStorage(state, options = {}) {
    if (!state || typeof state !== "object") return state;
    // Official archive outcomes are a projection of /api/race-history; the app rebuilds them on
    // every start and the cloud endpoint drops them anyway. Storing 1,625 of them as ~4 KB
    // feature rows made the memory 8 MB, over the 3.5 MB cloud limit. They stay in memory for
    // this session and are re-derived from the archive on the next start.
    const personalOutcomes = (Array.isArray(state.outcomes) ? state.outcomes : []).filter((row) => !isArchiveOutcome(row));
    return {
      ...state,
      predictions: prunePredictions(state.predictions, options),
      outcomes: pruneOutcomes(personalOutcomes, options),
      coupons: pruneCoupons(state.coupons, options),
      robotLedger: compactRobotLedger(state.robotLedger)
    };
  }

  return {
    PREDICTION_RETENTION_DAYS,
    PREDICTION_MAX_ROWS,
    OUTCOME_FULL_ROWS,
    COUPON_RETENTION_DAYS,
    COUPON_MAX_ROWS,
    compactRobotLedger,
    compactFeatures,
    compactOutcomeHorse,
    compactOutcomeHorses,
    learningInputs,
    prunePredictions,
    pruneOutcomes,
    pruneCoupons,
    archiveRowIdentity,
    archiveOutcomeKey,
    isArchiveOutcome,
    isTjkOutcome: isArchiveOutcome,
    cloudMemory,
    cloudPayload,
    compactStateForStorage
  };
});
