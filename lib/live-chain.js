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
// Yabancı kart kendi izole motorunu kullanır; orada yalnız olasılıklar son puandan yeniden kurulur.
// Saf modül: DOM / ağ / depolama / saat / rastgelelik yok; girdi değiştirilmez.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(() => ({
      scoring: require('../scoring'),
      maiden: require('./maiden-protection'),
      edge: require('./race-edge-protection'),
      v290: require('./v290-locks'),
      workout: require('./workout-bulletin'),
      estimate: require('./distance-time-estimate'),
      guard: require('./analysis-guard'),
      hiddenForm: require('./v344-form-chaos'),
      foreignEngine: require('./foreign-engine'),
      foreignHelper: require('./foreign-scoring-helper'),
      ekuri: require('./ekuri'),
      protection: require('./coupon-protection'),
      typeLock: require('./race-type-lock'),
      bankoCap: require('./banko-cap'),
      riskFloor: require('./autonomous-mesh/budget-balancer-bot')
    }));
  } else {
    root.RaceLiveChain = factory(() => ({
      scoring: root.RaceScoring,
      maiden: root.RaceMaidenProtection,
      edge: root.RaceEdgeProtection,
      v290: root.RaceV290Orchestrator?.applyScoring ? { protectRanking: root.RaceV290Orchestrator.applyScoring } : root.RaceV290Locks,
      workout: root.RaceWorkoutBulletin,
      estimate: root.RaceDistanceEstimate,
      guard: root.RaceAnalysisGuard,
      hiddenForm: root.RaceV344FormChaos,
      foreignEngine: root.RaceForeignEngine,
      foreignHelper: root.RaceForeignScoringHelper,
      ekuri: root.RaceEkuri,
      protection: root.RaceCouponProtection,
      typeLock: root.RaceTypeLock,
      bankoCap: root.RaceBankoCap,
      riskFloor: root.RaceMeshBudget
    }));
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (resolveModules) {
  const VERSION = 'live-chain-1.0.0';
  const SIDE_CAP = 4;
  const MAIDEN_SHARE_CAP = 0.45;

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
      return { horse, coreScore, requested, exact };
    });
    let shares = scoring.theoreticalWinProbabilities(
      scored.map(({ horse, exact }) => ({ ...horse, adjustedScore: exact, coverage })), weights);
    if (!options.foreign && options.maiden && guard?.softenToCap) shares = guard.softenToCap(shares, MAIDEN_SHARE_CAP);
    return scored
      .map(({ horse, coreScore, requested, exact }, index) => ({
        exact,
        index,
        horse: {
          ...horse,
          score: round1(exact),
          adjustedScore: exact,
          modelShare: shares[index],
          theoreticalProbability: shares[index],
          ...(coreScore === null ? {} : {
            edgeProtection: {
              ...(horse.edgeProtection || {}),
              coreScore: round1(coreScore),
              sideDelta: round1(exact - coreScore),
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

  // v290 yalnız işaret koyar: puan ve pay katmandan önceki hâliyle kalır.
  function annotateOnly(before, after) {
    const marks = new Map((Array.isArray(after) ? after : []).map((horse) => [keyOf(horse), horse]));
    return before.map((horse) => {
      const marked = marks.get(keyOf(horse));
      return marked ? { ...marked, score: horse.score, adjustedScore: horse.adjustedScore, modelShare: horse.modelShare, theoreticalProbability: horse.theoreticalProbability } : horse;
    });
  }

  // options: { weights, foreign, enabled(flag), guard(name, run, fallback), v309Stage(race, ranked) }
  function rank(race, core, options = {}) {
    const input = Array.isArray(core) ? core : [];
    if (!input.length) return { ranked: input, guardReport: null };
    const modules = resolveModules();
    const weights = options.weights || modules.scoring.BASE_WEIGHTS;
    const enabled = typeof options.enabled === 'function' ? options.enabled : () => true;
    const safely = typeof options.guard === 'function'
      ? options.guard
      : (name, run, fallback) => { try { return run() ?? fallback; } catch { return fallback; } };
    const step = (name, flag, current, run) => (flag && enabled(flag) === false ? current : safely(name, () => run(current) || current, current) || current);
    const foreign = options.foreign === true;

    let ranked = input;
    ranked = step('maidenProtection', 'maidenProtection', ranked, (list) => modules.maiden?.protectRanking(race, list, { weights }));
    ranked = step('raceEdgeProtection', 'raceEdgeProtection', ranked, (list) => modules.edge?.protectRanking(race, list, { weights }));
    ranked = step('v290Marks', null, ranked, (list) => (modules.v290?.protectRanking ? annotateOnly(list, modules.v290.protectRanking(race, list, { weights })) : list));
    ranked = step('workoutBoost', 'workoutBoost', ranked, (list) => modules.workout?.protectRanking(race, list, { weights }));
    ranked = step('missingTimeEstimate', 'missingTimeEstimate', ranked, (list) => modules.estimate?.protectRanking(race, list, { weights }));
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
    const final = safely('settle', () => settle(input, ranked, { weights, foreign, cap: options.cap, maiden: isMaidenRace(race) }), ranked) || ranked;
    if (raceFlags) final.v309RaceFlags = raceFlags;
    return { ranked: final, guardReport: guarded?.report || null };
  }

  // Kupon ayakları: sıralama + koruma bayrakları. Bütçe burada GÖRÜNMEZ; bu yüzden aynı kart
  // her bütçede aynı sırayı ve aynı bayrakları taşır (KURAL A'nın ön şartı).
  // options: { rankOf(race), foreignOf(race), enabled, guard }
  function picks(races, options = {}) {
    const modules = resolveModules();
    const enabled = typeof options.enabled === 'function' ? options.enabled : () => true;
    const safely = typeof options.guard === 'function'
      ? options.guard
      : (name, run, fallback) => { try { return run() ?? fallback; } catch { return fallback; } };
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
    return { picks: list, openLegs: locked };
  }

  return { VERSION, SIDE_CAP, MAIDEN_SHARE_CAP, settle, rank, picks };
});
