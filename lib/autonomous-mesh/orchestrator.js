// v319 — 18 mikro-robotluk tam otonom sinir ağı orkestratörü.
// Her robot tek sorumluluk taşır; her çağrı devre kesiciyle korunur. Hata hâlinde
// girdi AYNI referansla döner; scoring.js ağırlıkları ve UI/parser değişmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.RaceAutonomousMesh = factory(root);
})(typeof globalThis === 'undefined' ? this : globalThis, function (root) {
  const isNode = typeof module === 'object' && module.exports;
  const load = (file, globalName) => {
    if (isNode) return require(`./${file}`);
    return root[globalName];
  };
  const common = load('common', 'RaceMeshCommon');
  const kernel = load('mesh-kernel', 'RaceMeshKernel');
  const bots = [
    load('noise-cleaner-bot', 'RaceMeshNoise'),
    load('price-classifier-bot', 'RaceMeshPrice'),
    load('scratch-filter-bot', 'RaceMeshScratch'),
    load('workout-linker-bot', 'RaceMeshWorkout'),
    load('form-momentum-bot', 'RaceMeshForm'),
    load('equipment-pedigree-bot', 'RaceMeshEquipmentPedigree'),
    load('track-weather-bot', 'RaceMeshTrack'),
    load('jockey-apprentice-bot', 'RaceMeshJockey'),
    load('maiden-bot', 'RaceMeshMaiden'),
    load('handicap-bot', 'RaceMeshHandicap'),
    load('conditional-bot', 'RaceMeshConditional'),
    load('stakes-group-bot', 'RaceMeshStakes'),
    load('sales-apprentice-bot', 'RaceMeshSales'),
    load('value-hunter-bot', 'RaceMeshValueHunter'),
    load('budget-balancer-bot', 'RaceMeshBudget'),
    load('slot-repair-bot', 'RaceMeshSlot'),
    load('circuit-guardian-bot', 'RaceMeshCircuitGuardian'),
    load('blind-trainer-bot', 'RaceMeshBlindTrainer'),
    load('timing-bot', 'RaceMeshTiming'),
    load('domestic-weight-bot', 'RaceMeshDomesticWeight'),
    load('bulletin-drift-bot', 'RaceMeshBulletinDrift'),
    load('class-delta-bot', 'RaceMeshClassDelta'),
    load('last6-context-bot', 'RaceMeshLast6Context'),
    load('trackside-micro-signal-bot', 'RaceMeshTrackside'),
    load('pace-style-bot', 'RaceMeshPaceStyle'),
    load('apprentice-weight-bot', 'RaceMeshApprenticeWeight'),
    load('market-liquidity-bot', 'RaceMeshMarketLiquidity'),
    load('gallop-quality-bot', 'RaceMeshGallopQuality'),
    load('pedigree-track-bot', 'RaceMeshPedigreeTrack')
  ].filter(Boolean);
  const byId = new Map(bots.map((bot) => [bot.id, bot]));
  const calibration = (() => {
    try { return isNode ? require('./calibration') : root.RaceMeshCalibration; } catch { return null; }
  })();
  const VERSION = 'v325.0';
  // v322.0 — mesh yan sinyal toplamı gerçek ±4 kırmızı çizgisine kilitlendi (eski 12 sızması kapandı).
  const TOTAL_CAP = 4;
  // Sinyal/gelişim robotları 0.60 tabanında kalır; handikap ve değer avcısı doğal kalibrasyona
  // bırakılır (kör testte top-1'i düşürdükleri ölçüldü).
  const FLOOR_BOTS = new Set(['maiden', 'track-weather', 'equipment-pedigree', 'jockey-apprentice']);

  function softenFactor(options, botId) {
    if (options?.ignoreCalibration === true) return 1;
    const explicit = common.num(options?.soften?.[botId]);
    const base = explicit !== null ? explicit : (common.num(calibration?.soften?.[botId]) ?? 1);
    const guardian = byId.get('circuit-guardian');
    const floored = guardian?.floorFactor
      ? guardian.floorFactor(base, botId)
      : Math.min(1, Math.max(FLOOR_BOTS.has(botId) ? 0.6 : 0, base));
    return common.clamp(floored, 0, 1);
  }

  function raceBot(kind) {
    const map = { maiden: 'maiden', handicap: 'handicap', conditional: 'conditional', stakes: 'stakes', sales: 'sales' };
    return byId.get(map[kind]) || null;
  }

  function maxAgfOf(list) {
    return Math.max(1, ...(Array.isArray(list) ? list : []).map((horse) => common.agfOf(horse)));
  }

  function addDelta(map, horse, result, botId, cap, options) {
    const amount = common.clamp(common.num(result?.delta) ?? 0, -cap, cap) * softenFactor(options, botId);
    const labels = Array.isArray(result?.labels) ? result.labels : [];
    const flags = {};
    if (result?.preventSingle === true) flags.preventSingle = true;
    if (result?.bankoCandidate === true) flags.bankoCandidate = true;
    if (result?.singleAllowed === true) flags.singleAllowed = true;
    if (result?.mustInclude === true) flags.mustInclude = true;
    const advisory = result?.advisory === true;
    if (!amount && !advisory && !Object.keys(flags).length) return;
    const key = Number(horse.number ?? horse.no);
    const entry = map.get(key) || { delta: 0, labels: [], bots: [], flags: {}, advisory: false };
    entry.delta += amount;
    entry.labels.push(...labels);
    entry.bots.push(botId);
    Object.assign(entry.flags, flags);
    entry.advisory = entry.advisory || advisory;
    map.set(key, entry);
  }

  function apply(race, ranked, options = {}) {
    const input = Array.isArray(ranked) ? ranked : [];
    if (!input.length) return ranked;
    if (root?.RACE_BOTS_ENABLED !== true && options.force !== true) return ranked;
    try {
      const kind = common.raceKind(race);
      let list = input;
      const scratch = byId.get('scratch-filter');
      if (scratch) list = kernel.guard('scratch-filter', () => scratch.run({ ranked: list }).ranked, list);
      const ctx = {
        ...options,
        kind,
        ranked: list,
        maxAgf: maxAgfOf(list),
        weightMedian: common.fieldMedian(list.map((horse) => common.weightOf(horse)).filter((value) => value !== null)),
        workoutMedianSpeed: (() => {
          const speeds = list.map((horse) => common.workoutOf(horse)?.speed).filter((value) => Number.isFinite(value));
          return common.fieldMedian(speeds);
        })()
      };
      const deltas = new Map();
      const trace = {};
      const general = ['workout-linker', 'form-momentum', 'equipment-pedigree', 'track-weather', 'jockey-apprentice', 'domestic-weight', 'bulletin-drift', 'class-delta', 'last6-context', 'trackside-micro', 'pace-style', 'apprentice-weight', 'market-liquidity', 'gallop-quality', 'pedigree-track']
        .map((id) => byId.get(id)).filter(Boolean);
      for (const bot of general) {
        if (options.only && options.only !== bot.id) continue;
        for (const horse of list) {
          if (common.isScratched(horse)) continue;
          const result = kernel.guard(bot.id, () => bot.adjust(horse, race, ctx), { delta: 0, labels: [] });
          addDelta(deltas, horse, result, bot.id, bot.id === 'form-momentum' ? 5 : 4, options);
          trace[bot.id] = (trace[bot.id] || 0) + 1;
        }
      }
      const selected = raceBot(kind);
      if (selected && (!options.only || options.only === selected.id)) {
        for (const horse of list) {
          if (common.isScratched(horse)) continue;
          const result = kernel.guard(selected.id, () => selected.adjust(horse, race, ctx), { delta: 0, labels: [] });
          addDelta(deltas, horse, result, selected.id, common.num(selected.policy?.(race)?.sideSignalCap) ?? 8, options);
          trace[selected.id] = (trace[selected.id] || 0) + 1;
        }
      }
      const valueBot = byId.get('value-hunter');
      if (valueBot && (!options.only || options.only === valueBot.id)) {
        for (const horse of list) {
          if (common.isScratched(horse)) continue;
          const result = kernel.guard(valueBot.id, () => valueBot.adjust(horse, race, ctx), { delta: 0, labels: [] });
          addDelta(deltas, horse, result, valueBot.id, 4, options);
          trace[valueBot.id] = (trace[valueBot.id] || 0) + 1;
        }
      }
      let changed = false;
      const output = list.map((horse) => {
        const key = Number(horse.number ?? horse.no);
        const entry = deltas.get(key);
        const value = valueBot?.isValue?.(horse) === true;
        if (!entry && !value) return horse;
        const capped = entry ? common.clamp(entry.delta, -TOTAL_CAP, TOTAL_CAP) : 0;
        const score = common.clamp(common.scoreOf(horse) + capped, 0, 100);
        changed = true;
        return {
          ...horse,
          score: common.round1(score),
          adjustedScore: common.round1(score),
          botId: entry?.bots?.[entry.bots.length - 1],
          botDelta: common.round1((common.num(horse.botDelta) ?? 0) + capped),
          botLabels: [...(Array.isArray(horse.botLabels) ? horse.botLabels : []), ...(entry?.labels || [])],
          botSideCap: TOTAL_CAP,
          ...(entry?.flags?.preventSingle ? { preventSingle: true } : {}),
          ...(entry?.flags?.bankoCandidate ? { bankoCandidate: true } : {}),
          ...(entry?.flags?.singleAllowed ? { singleAllowed: true } : {}),
          ...(entry?.flags?.mustInclude ? { mustInclude: true } : {}),
          ...(value ? { armyValue: true, armyValueScore: common.round1(valueBot.valueScore(horse)) } : {})
        };
      });
      if (!changed) return input;
      output.sort((a, b) => common.scoreOf(b) - common.scoreOf(a)
        || String(a.name || '').localeCompare(String(b.name || ''), 'tr')
        || Number(a.number ?? a.no) - Number(b.number ?? b.no));
      output.meshTrace = trace;
      return output;
    } catch {
      return ranked;
    }
  }

  function policyFor(race) {
    return policyForText(common.raceText(race));
  }

  function policyForText(text) {
    try {
      const kind = common.raceKind({ raceType: text, type: text, title: text });
      const selected = raceBot(kind);
      const slot = byId.get('slot-repair');
      const base = selected?.policy?.({ raceType: text }) || {};
      const slotPolicy = slot?.policyFor?.(kind) || { minAgf: 10, promoteThirdSlot: false };
      return { ...base, ...slotPolicy, botId: selected?.id || slotPolicy.kind, version: VERSION };
    } catch {
      return { minFavoriteAgf: 10, minAgf: 10, sideSignalCap: 4, promoteThirdSlot: false, version: VERSION };
    }
  }

  function promoteThirdSlot(ranked, pick, options = {}) {
    const kind = options.kind || common.raceKind(pick?.race || pick);
    const selected = raceBot(kind);
    if (selected && typeof selected.promoteThirdSlot === 'function') {
      return kernel.guard(selected.id, () => selected.promoteThirdSlot(ranked, pick, options), ranked);
    }
    const slot = byId.get('slot-repair');
    if (!slot) return ranked;
    return kernel.guard('slot-repair', () => slot.promoteThirdSlot(ranked, pick, options), ranked);
  }

  function plan(picks, budget, unit, options = {}) {
    const bot = byId.get('budget-balancer');
    if (!bot) return { ok: false, reason: 'budget-balancer unavailable' };
    return kernel.guard('budget-balancer', () => bot.plan(picks, budget, unit, options), { ok: false, reason: 'budget-balancer failed' });
  }

  // v323.0 — blind-trainer artık yalnız CI'da değil, tarayıcıdaki sonuç/öğrenme akışında da
  // çalışır: kayıtlı yarış öncesi puanlarla kronolojik kör test üretir. Yeni puan/agirlik yazmaz.
  function blindTrain(options = {}) {
    const bot = byId.get('blind-trainer');
    if (!bot || typeof bot.evaluateOutcomes !== 'function') return { ok: false, reason: 'blind-trainer unavailable' };
    return kernel.guard('blind-trainer', () => bot.evaluateOutcomes(options), { ok: false, reason: 'blind-trainer failed' });
  }

  // v322.0 — health() artık HER robotun gerçek bağlantı durumunu yazar. Yüklenmiş ama
  // canlı akışa bağlı olmayan robot "wired:false" olarak dürüstçe raporlanır.
  // `waiting-for-data`: zincirde çağrılır ama okuduğu alan bugün hiçbir bültenden gelmez, etkisi 0'dır.
  // Karşılaştırma tablosu bağlanınca yerli 6/6 dört bütçede de düştüğü için bağlanmadı (v353).
  const WIRING = Object.freeze({
    'noise-cleaner': { wired: false, mode: 'parser-internal' },
    'price-classifier': { wired: false, mode: 'available-not-in-path' },
    'blind-trainer': { wired: true, mode: 'blind-calibration' },
    // Kurgu sabitliğini artık kupon merdiveni sağlar; bu robotun at takası bütçe artınca at düşürüyordu.
    'timing': { wired: false, mode: 'replaced-by-coupon-ladder' },
    'domestic-weight': { wired: true, mode: 'scoring' },
    'bulletin-drift': { wired: true, mode: 'waiting-for-data' },
    'class-delta': { wired: true, mode: 'waiting-for-data' },
    'last6-context': { wired: true, mode: 'scoring' },
    'trackside-micro': { wired: true, mode: 'scoring' },
    'pace-style': { wired: true, mode: 'waiting-for-data' },
    'apprentice-weight': { wired: true, mode: 'scoring' },
    'market-liquidity': { wired: true, mode: 'scoring' },
    'gallop-quality': { wired: true, mode: 'waiting-for-data' },
    'pedigree-track': { wired: true, mode: 'waiting-for-data' }
  });

  function health() {
    const required = ['noise-cleaner','price-classifier','scratch-filter','workout-linker','form-momentum','equipment-pedigree','track-weather','jockey-apprentice','maiden','handicap','conditional','stakes','sales','value-hunter','budget-balancer','slot-repair','circuit-guardian','blind-trainer','timing','domestic-weight','bulletin-drift','class-delta','last6-context','trackside-micro','pace-style','apprentice-weight','market-liquidity','gallop-quality','pedigree-track'];
    const missing = required.filter((id) => !byId.has(id));
    const wiring = bots.map((bot) => ({
      id: bot.id,
      wired: WIRING[bot.id] ? WIRING[bot.id].wired : true,
      mode: WIRING[bot.id] ? WIRING[bot.id].mode : 'scoring'
    }));
    const unwired = wiring.filter((entry) => !entry.wired).map((entry) => entry.id);
    const wiredCount = wiring.length - unwired.length;
    return {
      ok: missing.length === 0 && kernel.health().ok,
      bots: bots.length,
      missing,
      required: required.length,
      wiredCount,
      unwired,
      waiting: wiring.filter((entry) => entry.mode === 'waiting-for-data').map((entry) => entry.id),
      wiring,
      totalCap: TOTAL_CAP,
      circuit: kernel.health()
    };
  }

  return { VERSION, FLOOR_BOTS, bots, BOTS: bots, apply, policyFor, policyForText, promoteThirdSlot, plan, blindTrain, health, kernel };
});
