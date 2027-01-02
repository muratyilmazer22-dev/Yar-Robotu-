// Canlı sıralama zinciri — TEK KAYNAK (v348).
//
// Çekirdek (scoring.js) puanının üzerine gelen bütün robot katmanları burada, bu sırayla
// çalışır; `script.js` ve ölçüm kapıları (`scripts/coupon-gate.js`) aynı işlevi çağırır.
//   1. Maiden / elit eküri koruması          4. v309 robotları (kan hattı, jokey, hız, pusu)
//   2. Kenar koruması + mikro robotlar       5. Analiz kalkanı (KGS, form yönü, taze tabela)
//   3. İdman ve eksik derece tahmini         6. Gizli form adayı
//
// SON SÖZ `settle`: bütün katmanların çekirdeğe göre TOPLAM etkisi ±4 puandır ve tavan EN SON
// uygulanır (önceden v309, kalkan ve gizli form tavandan sonra ekleniyordu). "Model %" aynı son
// puandan ve sahanın ortak belirsizliğinden üretilir; bu yüzden PUAN sırası ile Model % sırası
// hiçbir zaman çelişmez. v290 (değer / sahte favori / tempo) yalnız rozet yazar, puan vermez:
// arşivde (1.347 koşu) puanlaması ilk sırayı anlamlı bozuyordu (p=0,009).
//
// PİYASA ÇAPASI (v350): yerli kartta son puanın %20'si AGF payından gelir. Robot tavanından (±4)
// ayrı ve ondan SONRA çalışır; PUAN, Model % ve kupon sırası yine aynı son puandan üretilir.
// Ağırlık isabet ve GERÇEK altılı ikramiyesi birlikte ölçülerek seçildi: %70 çapa 6/6 sayısını
// biraz daha artırıyor (102 → 113) ama favoriye yığıldığı için geri dönüşü %49'dan %34'e indiriyordu.
// AGF yayınlanmadıysa çapa yoktur; AGF'si boş at 0 sayılmaz, kendi puanıyla kalır.
//
// Yabancı kart kendi izole motorunu kullanır; çapası %90'dır. Gerçek 4.371 yabancı koşuda HP, Son 6,
// KGS, kilo ve kulvar AGF sırasına güç katmadı; motorun bonusları ilk-3 isabetini 67,1'den 65,0'a
// düşürüyordu.
// Saf modül: DOM / ağ / depolama / saat / rastgelelik yok; girdi değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(() => ({
      scoring: require('../scoring'),
      maiden: require('./maiden-protection'),
      edge: require('./race-edge-protection'),
      v290: require('./v290-locks'),
      workout: require('./workout-bulletin'),
      guard: require('./analysis-guard'),
      hiddenForm: require('./v344-form-chaos'),
      foreignEngine: require('./foreign-engine'),
      foreignHelper: require('./foreign-scoring-helper'),
      ekuri: require('./ekuri'),
      protection: require('./coupon-protection'),
      typeLock: require('./race-type-lock'),
      bankoCap: require('./banko-cap'),
      riskFloor: require('./autonomous-mesh/budget-balancer-bot'),
      win: require('./win-probability'),
      winModel: require('./win-model'),
      longHistory: require('./long-history'),
      foreignHistory: require('./foreign-history'),
      dynamics: require('./race-dynamics-engine'),
      knowledge: require('./race-knowledge')
    }));
  } else {
    root.RaceLiveChain = factory(() => ({
      scoring: root.RaceScoring,
      maiden: root.RaceMaidenProtection,
      edge: root.RaceEdgeProtection,
      v290: root.RaceV290Orchestrator?.applyScoring ? { protectRanking: root.RaceV290Orchestrator.applyScoring } : root.RaceV290Locks,
      workout: root.RaceWorkoutBulletin,
      guard: root.RaceAnalysisGuard,
      hiddenForm: root.RaceV344FormChaos,
      foreignEngine: root.RaceForeignEngine,
      foreignHelper: root.RaceForeignScoringHelper,
      ekuri: root.RaceEkuri,
      protection: root.RaceCouponProtection,
      typeLock: root.RaceTypeLock,
      bankoCap: root.RaceBankoCap,
      riskFloor: root.RaceMeshBudget,
      win: root.RaceWinProbability,
      winModel: root.RaceWinModel,
      longHistory: root.RaceLongHistory,
      foreignHistory: root.RaceForeignHistory,
      dynamics: root.RaceDynamicsEngine,
      knowledge: root.RaceKnowledge
    }));
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (resolveModules) {
  const VERSION = 'live-chain-2.0.0';
  const SIDE_CAP = 4;
  const MAIDEN_SHARE_CAP = 0.45;
  const MARKET_ANCHOR = Object.freeze({ weight: 0.2, foreignWeight: 0.9, scale: 9, minShare: 0.003, minMass: 50 });

  function finite(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function clamp(value, low, high) {
    return Math.max(low, Math.min(high, value));
  }

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  function keyOf(horse) {
    const number = finite(horse?.number ?? horse?.horseNumber ?? horse?.no);
    return `${number ?? ''}|${String(horse?.name || '').trim().toLocaleUpperCase('tr-TR')}`;
  }

  function isMaidenRace(race) {
    const text = [race?.raceTypeCategory, race?.raceType, race?.type, race?.title]
      .filter((value) => typeof value === 'string').join(' ').toLocaleLowerCase('tr-TR');
    return /maiden|bakire/.test(text);
  }

  // Çapalı puanlar (girdi sırasıyla). `entries`: [{ horse, exact }]
  function anchorToMarket(entries, weight = MARKET_ANCHOR.weight) {
    const agfOf = (horse) => (horse?.scratched === true ? null : finite(horse?.agf));
    const priced = entries.filter(({ horse }) => agfOf(horse) !== null);
    const mass = priced.reduce((sum, { horse }) => sum + Math.max(0, agfOf(horse)), 0);
    if (priced.length < 2 || mass < MARKET_ANCHOR.minMass) return entries.map(({ exact }) => exact);
    const logShare = (horse) => Math.log(Math.max(MARKET_ANCHOR.minShare, agfOf(horse) / mass));
    const mean = (pick) => priced.reduce((sum, entry) => sum + pick(entry), 0) / priced.length;
    const meanScore = mean((entry) => entry.exact);
    const meanLog = mean((entry) => logShare(entry.horse));
    return entries.map(({ horse, exact }) => {
      if (agfOf(horse) === null) return exact;
      const market = meanScore + MARKET_ANCHOR.scale * (logShare(horse) - meanLog);
      return clamp((1 - weight) * exact + weight * market, 0, 100);
    });
  }

  // Son puan + olasılık. `core` verilirse toplam yan etki ±cap ile sınırlanır.
  function settle(core, layered, options = {}) {
    const list = Array.isArray(layered) ? layered : [];
    if (!list.length) return list;
    const { scoring, guard } = resolveModules();
    const weights = options.weights || scoring.BASE_WEIGHTS;
    const cap = Number.isFinite(Number(options.cap)) ? Number(options.cap) : SIDE_CAP;
    const coreScores = new Map((Array.isArray(core) ? core : []).map((horse) => [keyOf(horse), finite(horse?.score)]));
    const coverages = list.map((horse) => finite(horse?.coverage)).filter((value) => value !== null);
    const coverage = coverages.length ? coverages.reduce((sum, value) => sum + value, 0) / coverages.length : 0;
    const scored = list.map((horse) => {
      const score = finite(horse?.score) ?? 50;
      const coreScore = options.foreign ? null : coreScores.get(keyOf(horse)) ?? null;
      const requested = coreScore === null ? 0 : score - coreScore;
      const exact = clamp(coreScore === null ? score : coreScore + clamp(requested, -cap, cap), 0, 100);
      return { horse, coreScore, requested, exact, settled: exact };
    });
    if (options.marketAnchor === true) {
      const anchored = anchorToMarket(scored, options.foreign ? MARKET_ANCHOR.foreignWeight : MARKET_ANCHOR.weight);
      scored.forEach((entry, index) => { entry.exact = anchored[index]; });
    }
    let shares = scoring.theoreticalWinProbabilities(
      scored.map(({ horse, exact }) => ({ ...horse, adjustedScore: exact, coverage })), weights);
    if (!options.foreign && options.maiden && guard?.softenToCap) shares = guard.softenToCap(shares, MAIDEN_SHARE_CAP);
    return scored
      .map(({ horse, coreScore, requested, exact, settled }, index) => ({
        exact,
        index,
        horse: {
          ...horse,
          score: round1(exact),
          adjustedScore: exact,
          modelShare: shares[index],
          theoreticalProbability: shares[index],
          ...(options.marketAnchor === true ? { marketAnchor: { modelScore: round1(settled), points: round1(exact - settled) } } : {}),
          ...(coreScore === null ? {} : {
            edgeProtection: {
              ...(horse.edgeProtection || {}),
              coreScore: round1(coreScore),
              sideDelta: round1(settled - coreScore),
              requestedDelta: round1(requested),
              cappedAt: cap
            }
          })
        }
      }))
      .sort((a, b) => b.exact - a.exact
        || String(a.horse.name || '').localeCompare(String(b.horse.name || ''), 'tr-TR')
        || a.index - b.index)
      .map(({ horse }) => horse);
  }

  // OLASILIK MOTORU (v364): AGF yayınlandıysa sıra, "Model %" ve PUAN kalibre kazanma olasılığından gelir.
  // PUAN olasılığın ekran karşılığıdır (sahanın ortalaması çekirdek puanla aynı kalır), bu yüzden puan sırası
  // ile olasılık sırası çelişemez. Hesaplanamıyorsa (AGF yok) girdi aynen döner.
  // `learned`: atların eski koşuları ve yayından sonra girilen sonuçlar (lib/race-knowledge.js `learn`).
  // `deep`: uzun geçmiş katmanının olasılıkları (v366, yalnız yerli; lib/long-history.js), koşan atların sırasıyla.
  // Verilirse v364 olasılığının yerine geçer; dinamikler ve AGF payı yine v364'ten okunur.
  function applyWinModel(race, ranked, model, learned = null, deep = null) {
    const { win, knowledge, dynamics } = resolveModules();
    const running = ranked.filter((horse) => horse.scratched !== true);
    const result = win?.predict(race, running, model, { ...(learned || {}), tempo: knowledge?.tempoOf(dynamics?.summarizeRace?.(race, running)) });
    if (!result) return ranked;
    const probabilities = deep?.length === running.length ? deep : result.probabilities;
    const logs = probabilities.map(Math.log);
    const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
    const center = average(running.map((horse) => finite(horse.score) ?? 50));
    const meanLog = average(logs);
    const priced = running.map((horse, index) => {
      const exact = clamp(center + MARKET_ANCHOR.scale * (logs[index] - meanLog), 0, 100);
      const { marketAnchor, ...rest } = horse;
      return {
        ...rest,
        score: round1(exact),
        adjustedScore: exact,
        robotScore: horse.score,
        winProbability: probabilities[index],
        dynamics: Object.keys(result.signals[index]).filter((key) => result.signals[index][key] === true),
        marketProbability: result.market[index],
        modelShare: probabilities[index],
        theoreticalProbability: probabilities[index]
      };
    });
    const order = priced.map((horse, index) => ({ horse, index })).sort((a, b) => b.horse.winProbability - a.horse.winProbability || a.index - b.index);
    return [...order.map(({ horse }) => horse), ...ranked.filter((horse) => horse.scratched === true)];
  }

  // v290 yalnız işaret koyar: puan ve pay katmandan önceki hâliyle kalır.
  function annotateOnly(before, after) {
    const marks = new Map((Array.isArray(after) ? after : []).map((horse) => [keyOf(horse), horse]));
    return before.map((horse) => {
      const marked = marks.get(keyOf(horse));
      return marked ? { ...marked, score: horse.score, adjustedScore: horse.adjustedScore, modelShare: horse.modelShare, theoreticalProbability: horse.theoreticalProbability } : horse;
    });
  }

  // options: { weights, foreign, enabled(flag), guard(name, run, fallback), v309Stage(race, ranked), winModel, knowledge, longHistory, foreignHistory }
  // `winModel` verilmezse yayındaki model (lib/win-model.js) kullanılır; null olasılık motorunu kapatır (kör test).
  // `longHistory` (yerli): lib/long-history.js `open(...).at(gün)`, `foreignHistory` (yabancı): lib/foreign-history.js `open(...)`;
  // verilmezse ya da hesaplayamazsa v364 olasılığı kalır.
  // `pinned(koşan atlar)`: kartı gün içinde ilk puanlayan sürümün olasılığı (lib/card-lock.js); null ise güncel model geçerlidir.
  // `guard` verilmezse hata YÜKSELİR: kör kapı ve betikler çöken robotu "etkisiz robot" diye ölçmesin.
  function rank(race, core, options = {}) {
    const input = Array.isArray(core) ? core : [];
    if (!input.length) return { ranked: input, guardReport: null };
    const modules = resolveModules();
    const weights = options.weights || modules.scoring.BASE_WEIGHTS;
    const enabled = typeof options.enabled === 'function' ? options.enabled : () => true;
    const safely = typeof options.guard === 'function'
      ? options.guard
      : (name, run, fallback) => run() ?? fallback;
    const step = (name, flag, current, run) => (flag && enabled(flag) === false ? current : safely(name, () => run(current) || current, current) || current);
    const foreign = options.foreign === true;

    let ranked = input;
    ranked = step('maidenProtection', 'maidenProtection', ranked, (list) => modules.maiden?.protectRanking(race, list, { weights }));
    ranked = step('raceEdgeProtection', 'raceEdgeProtection', ranked, (list) => modules.edge?.protectRanking(race, list, { weights }));
    ranked = step('v290Marks', null, ranked, (list) => (modules.v290?.protectRanking ? annotateOnly(list, modules.v290.protectRanking(race, list, { weights })) : list));
    ranked = step('workoutBoost', 'workoutBoost', ranked, (list) => modules.workout?.protectRanking(race, list, { weights }));
    if (foreign && modules.edge?.capSideSignals) {
      ranked = step('sideSignalCap', null, ranked, (list) => modules.edge.capSideSignals(list, input, { weights }));
    }
    let raceFlags = null;
    if (typeof options.v309Stage === 'function') {
      ranked = step('v309', 'v309', ranked, (list) => options.v309Stage(race, list));
      raceFlags = ranked.v309RaceFlags || null;
    }
    const guarded = enabled('analysisGuard') === false || !modules.guard?.guardRanking ? null : safely('analysisGuard',
      () => modules.guard.guardRanking(race, ranked, { weights, coreScores: ranked, field: ranked, annotate: true }), null);
    if (guarded?.ranked) ranked = guarded.ranked;
    if (foreign) {
      ranked = step('foreignEngine', null, ranked, (list) => modules.foreignEngine?.applyToRanked(race, list, { weights }));
      ranked = step('foreignScoringHelper', null, ranked, (list) => modules.foreignHelper?.applyRanking(race, list, { weights }));
    } else {
      ranked = step('hiddenForm', 'hiddenForm', ranked, (list) => modules.hiddenForm?.applyHiddenFormBonus(list, {
        ranked: list, field: list, raceType: race?.type, distance: race?.distance, surface: race?.surface
      }));
    }
    const settled = safely('settle', () => settle(input, ranked, { weights, foreign, cap: options.cap, maiden: isMaidenRace(race), marketAnchor: enabled('marketAnchor') !== false }), ranked) || ranked;
    const model = options.winModel === undefined ? modules.winModel?.[foreign ? 'foreign' : 'domestic'] : options.winModel;
    const layer = foreign ? 'foreignHistory' : 'longHistory';
    const deep = !model || !options[layer] || enabled(layer) === false ? null : safely(layer,
      () => modules[layer]?.predict(race, settled.filter((horse) => horse.scratched !== true), options[layer])?.probabilities, null);
    const pinned = !model || typeof options.pinned !== 'function' ? null : safely('cardLock', () => options.pinned(settled.filter((horse) => horse.scratched !== true)), null);
    const final = step('winEngine', 'winEngine', settled, (list) => (model ? applyWinModel(race, list, model, options.knowledge, pinned || deep) : list));
    if (raceFlags) final.v309RaceFlags = raceFlags;
    return { ranked: final, guardReport: guarded?.report || null };
  }

  // TEK (BANKO) KARARI — yerli kartta tek kural (v350): sıranın başındaki at aynı zamanda AGF
  // lideriyse ve sahadaki AGF kütlesinin en az %50'sini taşıyorsa ayak tek atla geçilir; dağınık
  // (kaos) ayak ve oranı AGF'siyle çelişen favori hariç. Diğer bütün ayaklar en az 2 at taşır.
  // Kör test (408 altılı, Son 6 ve KGS dolu gerçek bülten): koşu türü, kazanma alışkanlığı, gizli
  // form, Maiden ve uzun ara yasakları ortalama kadar kazanan ayakları (%52-61) yasaklıyor, sistemi
  // 2.448 ayakta 6 teke indiriyordu. Bu kuralla 279 tekin 155'i (%55,6) tuttu.
  const SINGLE_MIN_SHARE = 50;

  function marketShareOf(ranked) {
    const units = (Array.isArray(ranked) ? ranked : []).filter((unit) => unit?.scratched !== true);
    const values = units.map((unit) => Math.max(0, finite(unit?.agf) ?? 0));
    const mass = values.reduce((sum, value) => sum + value, 0);
    if (units.length < 2 || mass < MARKET_ANCHOR.minMass || values[0] < Math.max(...values)) return null;
    return (values[0] / mass) * 100;
  }

  function decideSingles(list) {
    return list.map((pick) => {
      const share = marketShareOf(pick.ranked);
      const single = share !== null && share >= SINGLE_MIN_SHARE && pick.chaosLeg !== true
        && pick.ranked[0]?.overbetRisk?.preventSingle !== true;
      const base = { ...pick, minPicks: undefined, dominantFavorite: false, singleShare: share === null ? null : round1(share) };
      return single
        ? { ...base, noSingle: false, singleEligible: true, bankoLocked: true, riskDonor: true, bankoCandidate: true, bankoCandidateShare: round1(share), bankoCandidateReason: `Sıra ve AGF lideri aynı at; AGF payı %${round1(share)} (eşik %${SINGLE_MIN_SHARE})`, allocationTier: 'banko', riskLeg: false, maxPicks: undefined }
        : { ...base, noSingle: true, singleEligible: false, bankoLocked: false, bankoCandidate: false, riskDonor: false };
    });
  }

  // Kupon ayakları: sıralama + koruma bayrakları. Bütçe burada GÖRÜNMEZ; bu yüzden aynı kart
  // her bütçede aynı sırayı ve aynı bayrakları taşır (KURAL A'nın ön şartı).
  // options: { rankOf(race), foreignOf(race), enabled, guard }
  function picks(races, options = {}) {
    const modules = resolveModules();
    const enabled = typeof options.enabled === 'function' ? options.enabled : () => true;
    const safely = typeof options.guard === 'function'
      ? options.guard
      : (name, run, fallback) => run() ?? fallback;
    const legs = (Array.isArray(races) ? races : []).map((race) => {
      const ranked = modules.ekuri.selectionUnits(options.rankOf(race));
      const legOptions = { foreignContext: options.foreignOf?.(race) === true, marketFirst: false };
      let leg = modules.protection.buildLeg(race, ranked, legOptions);
      if (enabled('maidenProtection') !== false) leg = safely('maidenProtectionLeg', () => modules.maiden?.protectLeg(race, leg) || leg, leg) || leg;
      if (enabled('raceEdgeProtection') !== false) leg = safely('raceEdgeProtectionLeg', () => modules.edge?.protectLeg(race, leg, legOptions) || leg, leg) || leg;
      return leg;
    });
    if (legs.some((leg) => !leg.ranked.length)) return { error: 'Açık ayaklardan birinde koşabilir at bulunamadı.' };
    const locked = safely('raceTypeLock', () => modules.typeLock?.annotateLegs(legs) || legs, legs) || legs;
    let list = modules.protection.legsToPicks(locked);
    if (enabled('maidenProtection') !== false) list = safely('maidenProtectionPicks', () => modules.maiden?.applyToPicks(locked, list) || list, list) || list;
    if (enabled('raceEdgeProtection') !== false) list = safely('raceEdgeProtectionPicks', () => modules.edge?.applyToPicks(locked, list) || list, list) || list;
    list = safely('bankoCap', () => modules.bankoCap?.cap(list) || list, list) || list;
    if (options.riskFloor !== false) list = safely('riskFloor', () => modules.riskFloor?.withRiskFloor(list)?.picks || list, list) || list;
    if (enabled('marketSingle') !== false && !(options.foreignOf && races.some((race) => options.foreignOf(race) === true))) {
      list = safely('marketSingle', () => decideSingles(list), list) || list;
    }
    return { picks: list, openLegs: locked };
  }

  return { VERSION, SIDE_CAP, MAIDEN_SHARE_CAP, MARKET_ANCHOR, SINGLE_MIN_SHARE, marketShareOf, decideSingles, anchorToMarket, settle, applyWinModel, rank, picks };
});
