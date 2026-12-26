// ============================================================================
// v326.0 — KARAR DEFTERİ / ROBOT TELEMETRİSİ (window.RaceRobotTelemetry)
// ----------------------------------------------------------------------------
// Her analizde ve kupon üretiminde, çekirdeğe MÜDAHALE ETMEDEN tüm robotların ve
// Baş Orkestratör'ün ham kararlarını izole bir deftere yazar:
//   * 29 mesh robotunun her at için ürettiği delta/etiket/bayrak (izole tekrar
//     oynatma ile; üretim sıralaması değişmez, yalnız okunur),
//   * Baş Orkestratör'ün nihai kupon seçimleri, tek/banko tercihleri ve bütçe
//     dağılımı.
//
// KIRMIZI ÇİZGİ: bu modül puanlama ağırlıklarını, KURAL A bütçe dağıtımını ve
// kupon matematiğini değiştirmez. Girdi nesneleri mutasyona uğratılmaz.
// Saf yardımcılar deterministiktir; saat dışarıdan enjekte edilir.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.RaceRobotTelemetry = factory(root);
})(typeof globalThis === 'undefined' ? this : globalThis, function (root) {
  const VERSION = 'robot-telemetry-1.0.0';
  const MAX_ENTRIES = 600;
  const MAX_HORSES = 40;
  const MAX_FEATURES = 18;

  const BOT_LABELS = Object.freeze({
    'noise-cleaner': 'Gürültü Temizleyici',
    'price-classifier': 'Fiyat Sınıflandırıcı',
    'scratch-filter': 'Koşmaz Filtresi',
    'workout-linker': 'Galop / İdman',
    'form-momentum': 'Form ve İvme',
    'equipment-pedigree': 'Takı ve Pedigri',
    'track-weather': 'Pist ve Hava',
    'jockey-apprentice': 'Jokey ve Apranti',
    maiden: 'Maiden Uzmanı',
    handicap: 'Handikap Uzmanı',
    conditional: 'Şartlı Uzmanı',
    stakes: 'Grup / KV Uzmanı',
    sales: 'Satış Uzmanı',
    'value-hunter': 'Değer Avcısı',
    'budget-balancer': 'Bütçe Dengeleyici',
    'slot-repair': 'Slot Onarıcı',
    'circuit-guardian': 'Devre Koruyucu',
    'blind-trainer': 'Kör Test Eğitmeni',
    timing: 'Zamanlama',
    'domestic-weight': 'Yerli Sıklet',
    'bulletin-drift': 'Bülten Kayması',
    'class-delta': 'Sınıf Geçişi',
    'last6-context': 'Son 6 Bağlamı',
    'trackside-micro': 'Saha Mikro Sinyali',
    'pace-style': 'Tempo / Stil',
    'apprentice-weight': 'Apranti Sıkleti',
    'market-liquidity': 'Piyasa Likiditesi',
    'gallop-quality': 'Galop Kalitesi',
    'pedigree-track': 'Pedigri ve Pist'
  });

  // Robot → puanlama özelliği eşlemesi. Öğrenme motoru robot katsayısını bu
  // özelliğin ağırlığına uygular; katsayılar ±%15 adım ve 0.50–1.50 aralığıyla
  // sınırlıdır (lib/learning-engine.js).
  const BOT_FEATURE_MAP = Object.freeze({
    'workout-linker': 'workoutFit',
    'gallop-quality': 'workoutFit',
    'form-momentum': 'form',
    'last6-context': 'form',
    'equipment-pedigree': 'pedigree',
    'pedigree-track': 'pedigree',
    'track-weather': 'trackFit',
    'trackside-micro': 'venueFit',
    'jockey-apprentice': 'jockeyFit',
    'apprentice-weight': 'weightFit',
    'domestic-weight': 'weightFit',
    'class-delta': 'classHistory',
    'handicap': 'rating',
    'conditional': 'groupFit',
    'stakes': 'groupFit',
    'value-hunter': 'market',
    'market-liquidity': 'market',
    'price-classifier': 'market',
    'timing': 'market',
    'bulletin-drift': 'market',
    'pace-style': 'timeFit',
    'maiden': 'pedigree',
    'sales': 'classHistory',
    'scratch-filter': 'market',
    'noise-cleaner': 'market'
  });

  const FEATURE_KEYS = Object.freeze([
    'market', 'rating', 'form', 'timeFit', 'workoutFit', 'pedigree', 'classHistory',
    'groupFit', 'venueFit', 'trackFit', 'distanceFit', 'jockeyFit', 'weightFit',
    'restFit', 'tackFit', 'rivalFit', 'weatherFit', 'drawFit'
  ]);

  function num(value) {
    // Eksik veri 0 değildir (Number(null) === 0).
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function round1(value) {
    return Math.round(Number(value) * 10) / 10;
  }

  function horseNumber(horse) {
    const number = Number(horse?.number ?? horse?.no ?? horse?.horseNumber);
    return Number.isSafeInteger(number) && number > 0 ? number : null;
  }

  function featuresOf(horse) {
    const source = horse?.features || {};
    const out = {};
    for (const key of FEATURE_KEYS.slice(0, MAX_FEATURES)) {
      const value = num(source[key]);
      out[key] = value === null ? null : round1(value);
    }
    return out;
  }

  function emptyLedger() {
    return { version: 1, entries: [], coupons: [], updatedAt: null };
  }

  function normalizeLedger(raw) {
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    return {
      version: 1,
      entries: Array.isArray(source.entries) ? source.entries.filter((entry) => entry && typeof entry === 'object').slice(-MAX_ENTRIES) : [],
      coupons: Array.isArray(source.coupons) ? source.coupons.filter((entry) => entry && typeof entry === 'object').slice(-120) : [],
      updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : null
    };
  }

  function botSignalList(horse) {
    const labels = Array.isArray(horse?.botLabels) ? horse.botLabels : [];
    const bots = Array.isArray(horse?.bots) ? horse.bots : [];
    const delta = num(horse?.botDelta);
    return {
      labels: labels.slice(0, 12).map((label) => String(label).slice(0, 120)),
      bots: bots.slice(0, 12).map((bot) => String(bot).slice(0, 60)),
      lastBot: horse?.botId ? String(horse.botId) : null,
      delta: delta === null ? 0 : round1(delta),
      flags: {
        preventSingle: horse?.preventSingle === true,
        bankoCandidate: horse?.bankoCandidate === true,
        singleAllowed: horse?.singleAllowed === true,
        mustInclude: horse?.mustInclude === true
      }
    };
  }

  // İzole tekrar oynatma: her robotu tek başına, çekirdek puana uygular ve farkı
  // okur. Üretim sıralaması/nesneleri DEĞİŞMEZ; yalnız kopya üzerinde çalışır.
  function captureBotDeltas({ race, ranked, master, weights = null }) {
    const list = Array.isArray(ranked) ? ranked : [];
    const out = {};
    if (!master || typeof master.apply !== 'function' || !list.length) return out;
    const bots = Array.isArray(master.bots) ? master.bots : [];
    const base = list.map((horse) => {
      const core = num(horse?.edgeProtection?.coreScore);
      const score = core === null ? num(horse?.score) : core;
      return { ...horse, score, adjustedScore: score };
    });
    const baseByNumber = new Map(base.map((horse) => [horseNumber(horse), num(horse.score)]));
    for (const bot of bots) {
      if (!bot?.id) continue;
      let adjusted = null;
      try {
        adjusted = master.apply(race, base, { force: true, only: bot.id, ignoreCalibration: true, ...(weights ? { weights } : {}) });
      } catch {
        adjusted = null;
      }
      if (!Array.isArray(adjusted)) continue;
      const byHorse = {};
      const labels = new Set();
      let positive = 0;
      let negative = 0;
      for (const horse of adjusted) {
        const no = horseNumber(horse);
        if (!no) continue;
        const before = baseByNumber.get(no);
        const after = num(horse.score);
        if (before === null || after === null) continue;
        const delta = round1(after - before);
        if (!delta && !(Array.isArray(horse.botLabels) && horse.botLabels.length)) continue;
        byHorse[no] = delta;
        if (delta > 0) positive += 1;
        if (delta < 0) negative += 1;
        for (const label of Array.isArray(horse.botLabels) ? horse.botLabels : []) {
          if (typeof label === 'string' && label.length <= 120) labels.add(label);
        }
      }
      if (!Object.keys(byHorse).length) continue;
      out[bot.id] = { botId: bot.id, label: BOT_LABELS[bot.id] || bot.id, byHorse, labels: [...labels].slice(0, 10), positive, negative };
    }
    return out;
  }

  function picksOf(coupon) {
    const picks = Array.isArray(coupon?.picks) ? coupon.picks : [];
    return picks.map((pick) => {
      const count = Math.max(0, Math.round(num(pick?.count) || 0));
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      const selected = ranked.slice(0, count).flatMap((unit) => (Array.isArray(unit?.members) && unit.members.length ? unit.members : [unit]));
      return {
        raceNo: Number(pick?.no) || null,
        count,
        horses: selected.map(horseNumber).filter((value) => value !== null),
        single: count === 1,
        banko: pick?.bankoLocked === true || pick?.singleEligible === true || count === 1,
        engineLabel: pick?.engineLabel || ''
      };
    });
  }

  function orchestratorSnapshot({ coupon, budget, unit, mode, poolOrdinal }) {
    const picks = picksOf(coupon);
    return {
      poolOrdinal: Number(poolOrdinal) || 0,
      budget: num(budget),
      unit: num(unit),
      mode: mode || coupon?.mode || null,
      columns: num(coupon?.columns),
      total: num(coupon?.total),
      unusedBudget: num(coupon?.unusedBudget),
      nextStep: coupon?.nextStep || null,
      picks,
      singles: picks.filter((pick) => pick.single).map((pick) => pick.raceNo),
      bankos: picks.filter((pick) => pick.banko).map((pick) => pick.raceNo),
      budgetAllocation: picks.map((pick) => ({ raceNo: pick.raceNo, count: pick.count })),
      priority: picks.map((pick) => ({ raceNo: pick.raceNo, horses: pick.horses, engineLabel: pick.engineLabel }))
    };
  }

  // Analiz anında çağrılır. Girdi defteri DEĞİŞTİRİLMEZ; yeni defter döner.
  function recordAnalysis(options = {}) {
    const ledger = normalizeLedger(options.ledger);
    const races = Array.isArray(options.races) ? options.races : [];
    const rankedByRace = options.rankedByRace || {};
    const master = options.master || null;
    const createdAt = typeof options.createdAt === 'string' ? options.createdAt : new Date(Number(options.now) || Date.now()).toISOString();
    const runId = String(options.runId || `run-${createdAt}`);
    const entries = [];
    for (const race of races.slice(0, 20)) {
      const raceNo = Number(race?.no);
      if (!Number.isSafeInteger(raceNo) || raceNo < 1) continue;
      const ranked = Array.isArray(rankedByRace[raceNo]) ? rankedByRace[raceNo] : (Array.isArray(rankedByRace[String(raceNo)]) ? rankedByRace[String(raceNo)] : []);
      if (!ranked.length) continue;
      const bots = captureBotDeltas({ race, ranked, master, weights: options.weights });
      entries.push({
        id: `${runId}|${raceNo}`,
        runId,
        date: String(options.date || race.date || ''),
        city: String(options.city || race.city || ''),
        country: String(options.country || race.country || ''),
        surface: String(race.surface || ''),
        raceNo,
        raceType: String(race.type || race.raceType || ''),
        distance: num(race.distance),
        foreign: options.foreign === true || race.foreign === true,
        createdAt,
        horses: ranked.slice(0, MAX_HORSES).map((horse) => ({
          number: horseNumber(horse),
          name: String(horse.name || ''),
          score: round1(num(horse.score) ?? 0),
          coreScore: round1(num(horse?.edgeProtection?.coreScore) ?? num(horse.score) ?? 0),
          modelShare: num(horse.modelShare),
          marketScore: num(horse.marketScore),
          agf: num(horse.agf),
          signals: botSignalList(horse),
          features: featuresOf(horse)
        })).filter((horse) => horse.number !== null),
        bots
      });
    }
    return {
      ...ledger,
      entries: [...ledger.entries, ...entries].slice(-MAX_ENTRIES),
      updatedAt: createdAt
    };
  }

  // Kupon üretildiğinde Baş Orkestratör kararlarını deftere ekler.
  function recordCoupons(options = {}) {
    const ledger = normalizeLedger(options.ledger);
    const coupons = Array.isArray(options.coupons) ? options.coupons : [];
    const createdAt = typeof options.createdAt === 'string' ? options.createdAt : new Date(Number(options.now) || Date.now()).toISOString();
    const runId = String(options.runId || `run-${createdAt}`);
    const records = coupons
      .filter((coupon) => coupon && !coupon.error && Array.isArray(coupon.picks) && coupon.picks.length)
      .map((coupon, index) => ({
        id: `${runId}|coupon|${index}`,
        runId,
        date: String(options.date || ''),
        city: String(options.city || ''),
        createdAt,
        ...orchestratorSnapshot({ coupon, budget: coupon.budget ?? options.budget, unit: options.unit, mode: coupon.mode, poolOrdinal: index })
      }));
    return {
      ...ledger,
      coupons: [...ledger.coupons, ...records].slice(-120),
      updatedAt: createdAt
    };
  }

  function summarize(ledger) {
    const normalized = normalizeLedger(ledger);
    const bots = {};
    for (const entry of normalized.entries) {
      for (const [botId, signal] of Object.entries(entry.bots || {})) {
        const card = bots[botId] || { botId, label: signal.label || BOT_LABELS[botId] || botId, races: 0, positive: 0, negative: 0, labels: new Set() };
        card.races += 1;
        card.positive += Number(signal.positive) || 0;
        card.negative += Number(signal.negative) || 0;
        for (const label of Array.isArray(signal.labels) ? signal.labels : []) card.labels.add(label);
        bots[botId] = card;
      }
    }
    return {
      races: normalized.entries.length,
      coupons: normalized.coupons.length,
      updatedAt: normalized.updatedAt,
      bots: Object.values(bots).map((card) => ({ ...card, labels: [...card.labels].slice(0, 8) })),
      latest: normalized.entries.at(-1) || null
    };
  }

  function findEntry(ledger, date, city, raceNo) {
    const normalized = normalizeLedger(ledger);
    const key = String(city || '');
    return normalized.entries.find((entry) => entry.date === String(date || '')
      && String(entry.city || '') === key
      && Number(entry.raceNo) === Number(raceNo)) || null;
  }

  return {
    VERSION,
    MAX_ENTRIES,
    BOT_LABELS,
    BOT_FEATURE_MAP,
    FEATURE_KEYS,
    emptyLedger,
    normalizeLedger,
    botSignalList,
    captureBotDeltas,
    picksOf,
    orchestratorSnapshot,
    recordAnalysis,
    recordCoupons,
    summarize,
    findEntry,
    round1
  };
});
