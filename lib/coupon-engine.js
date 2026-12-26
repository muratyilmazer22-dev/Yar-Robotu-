// ============================================================================
// MODÜL 3 — BAĞIMSIZ KUPON MÜHENDİSLİĞİ ROBOTU (window.RaceCouponEngine)
// ----------------------------------------------------------------------------
// Analiz motorundan gelen "Model %" (modelShare) ve bültendeki "AGF %" ile bütçeyi
// ayaklara dağıtır. Üç entropi sınıfı ve slot mimarisi:
//   BANKO / KİLİT AYAK : AGF lideri >= %35, model skoru 2. atın >= 1,4 katı, maiden
//                        yıpranması yok  -> TEK.
//   İKİLİ KİLİT        : iki güçlü aday     -> 2 at.
//   KAOS / TARAMA      : favori AGF < %25 veya 4+ at birbirine çok yakın -> bütçe buraya.
// Slotlar: [1] ana favori, [2] AGF ilk-4 içinde en güçlü jokey/form, [3] Value (model
// sırası AGF sırasından iyi), [4+] KGS < 120 ve form/jokey kriterini geçen sürprizler.
// Yerel kalkan: çift eküri, bütçe aşımı, dar ayağa KGS >= 120 / %1-3 sürpriz sızması
// ve zayıf 2. at anında onarılır. Saf modül: DOM/ağ/depolama/Math.random YOKTUR.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./rest-policy'));
  } else {
    root.RaceCouponEngine = factory(root.RaceRestPolicy);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (restPolicy) {
  const VERSION = 'coupon-engine-1.0.0';
  const SIGNAL_PASS = 'LOCAL_GUARD_PASS';
  const SIGNAL_FAIL = 'LOCAL_GUARD_FAIL';
  const MARKET_CALIBRATION = 0.75;
  const MINIMUM_AGF_MASS = 50;
  const KGS_RISK = restPolicy.VERY_LONG_REST;
  const KGS_RISK_AGF = restPolicy.STRONG_AGF;
  const SURPRISE_AGF = 3;
  const MIN_FAVORITE_AGF = 10;
  const BANKO_AGF = 35;
  const BANKO_MODEL_RATIO = 1.4;
  // v329 — KAOS EŞİKLERİ SIKILAŞTIRILDI. Eski eşikler (lider <%25 veya ilk-4 yayılım ≤8)
  // normal kartların çoğunu "Kaos" ilan ediyordu (ölçüm: 18 koşuluk fikstürde 6 ayağın 3'ü,
  // 4 ayaklı Adana kartında 3/4). Kaos artık gerçekten dağılmış ayakla sınırlı:
  //   lider payı <%15  veya  ilk-4 puan yayılımı ≤6.
  const KAOS_AGF = 15;
  const KAOS_SPREAD = 6;
  const MIN_BUDGET_USE = 0.7;

  // v318 — 10 uzman robotluk otonom ordu politikası. Yalnız bayrak açıkken ve modül yüklüyken
  // devreye girer; aksi hâlde sabit eşikler (v314 davranışı) aynen kullanılır.
  function botMaster() {
    if (typeof globalThis === 'undefined' || globalThis.RACE_BOTS_ENABLED !== true) return null;
    if (globalThis.RaceAutonomousMesh) return globalThis.RaceAutonomousMesh;
    if (typeof require === 'function') {
      try { return require('./autonomous-mesh/orchestrator'); } catch { return null; }
    }
    return null;
  }

  function policyForPick(pick) {
    const master = botMaster();
    if (!master || typeof master.policyForText !== 'function') return null;
    const text = pick?.raceType || pick?.race?.raceType || pick?.race?.type || '';
    try { return master.policyForText(text) || null; } catch { return null; }
  }

  function finite(value) {
    // Eksik veri 0 değildir (Number(null) === 0).
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function round1(value) {
    return Math.round(Number(value) * 10) / 10;
  }

  function round2(value) {
    return Math.round(Number(value) * 100) / 100;
  }

  function fold(value) {
    return String(value ?? '')
      .replace(/İ/g, 'i')
      .replace(/I/g, 'i')
      .toLocaleLowerCase('tr-TR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ş/g, 's')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c');
  }

  function pickText(pick) {
    const race = pick?.race || {};
    return fold([pick?.raceType, pick?.raceClassLabel, pick?.raceClass, race.raceTypeCategory, race.raceType?.label, race.raceType, race.title, race.type]
      .filter((value) => typeof value === 'string')
      .join(' '));
  }

  function isMaiden(pick) {
    return /maiden|bakire/.test(pickText(pick));
  }

  function agfOf(unit) {
    const value = finite(unit?.agf);
    return value !== null && value > 0 ? value : 0;
  }

  function scoreOf(unit) {
    const value = finite(unit?.score);
    return value !== null ? value : 0;
  }

  function formDigits(unit) {
    return String(unit?.form ?? unit?.last6 ?? '').replace(/[^0-9]/g, '').split('').map(Number);
  }

  function startsOf(unit) {
    for (const key of ['startStarts', 'historicalStarts', 'careerStarts', 'starts', 'startCount']) {
      const value = finite(unit?.[key]);
      if (value !== null && value >= 0) return value;
    }
    const digits = formDigits(unit);
    const finishes = digits.filter((place) => place >= 1 && place <= 9);
    if (digits.length >= 6 && finishes.length > 0) return 6;
    return finishes.length;
  }

  function winsOf(unit) {
    return formDigits(unit).filter((place) => place === 1).length;
  }

  function kgsOf(unit, pick) {
    for (const value of [unit?.daysSinceLastRace, unit?.kgs, pick?.kgs, pick?.race?.kgs, pick?.race?.daysSinceLastRace]) {
      const number = finite(value);
      if (number !== null && number >= 0) return number;
    }
    return null;
  }

  function jockeyFormScore(unit) {
    const jockey = finite(unit?.features?.jockeyFit) ?? 50;
    const form = finite(unit?.features?.form) ?? 50;
    return jockey * 0.5 + form * 0.5;
  }

  function agfMass(ranked) {
    return (Array.isArray(ranked) ? ranked : []).reduce((sum, unit) => sum + agfOf(unit), 0);
  }

  function agfRankMap(ranked) {
    const order = (Array.isArray(ranked) ? ranked : [])
      .map((unit, index) => ({ unit, index, agf: agfOf(unit) }))
      .sort((a, b) => b.agf - a.agf || a.index - b.index);
    const map = new Map();
    order.forEach((entry, rank) => map.set(Number(entry.unit?.number ?? entry.unit?.no), rank + 1));
    return map;
  }

  function isKgsRisk(unit, pick, policy = null) {
    const kgs = kgsOf(unit, pick);
    const agf = agfOf(unit);
    const risk = finite(policy?.kgsRisk) ?? KGS_RISK;
    const riskAgf = finite(policy?.kgsRiskAgf) ?? KGS_RISK_AGF;
    return kgs !== null && kgs >= risk && agf > 0 && agf < riskAgf;
  }

  function isSurprise(unit) {
    return agfOf(unit) > 0 && agfOf(unit) <= SURPRISE_AGF;
  }

  // Ayak zorluk (entropi) sınıflandırması.
  function classifyLeg(pick) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    if (!ranked.length) return { key: 'empty', label: 'Boş ayak', target: 0, leaderShare: 0, modelRatio: null, spread: null, reasons: ['koşabilir at yok'] };
    const policy = policyForPick(pick);
    const bankoAgf = finite(policy?.bankoAgf) ?? BANKO_AGF;
    const bankoModelRatio = finite(policy?.bankoModelRatio) ?? BANKO_MODEL_RATIO;
    const kaosAgf = finite(policy?.kaosAgf) ?? KAOS_AGF;
    const mass = agfMass(ranked);
    const agf = ranked.map(agfOf);
    const agfSorted = [...agf].sort((a, b) => b - a);
    const leaderShare = mass > 0 ? (agfSorted[0] || 0) / mass * 100 : 0;
    const topTwoShare = mass > 0 ? ((agfSorted[0] || 0) + (agfSorted[1] || 0)) / mass * 100 : 0;
    const agfLeader = ranked.find((unit) => agfOf(unit) === agfSorted[0]) || ranked[0];
    const scores = ranked.map(scoreOf);
    const second = scores[1];
    const modelRatio = second > 0 ? scores[0] / second : (scores[0] > 0 ? 99 : null);
    const spread = scores.length >= 4 ? scores[0] - scores[3] : null;
    const maidenAttrition = isMaiden(pick) && startsOf(agfLeader) >= 6 && winsOf(agfLeader) === 0;
    const reasons = [];
    if (leaderShare >= bankoAgf) reasons.push(`AGF lideri %${leaderShare.toFixed(0)}`);
    if (modelRatio !== null && modelRatio >= bankoModelRatio) reasons.push(`model ${modelRatio.toFixed(2)}x`);
    if (maidenAttrition) reasons.push('maiden yıpranması');
    if (leaderShare >= bankoAgf && modelRatio !== null && modelRatio >= bankoModelRatio && !maidenAttrition) {
      return { key: 'banko', label: 'Kilit Ayak', target: 1, leaderShare: round1(leaderShare), modelRatio: round1(modelRatio), spread: spread === null ? null : round1(spread), reasons };
    }
    if (leaderShare > 0 && leaderShare < kaosAgf) {
      return { key: 'kaos', label: 'Kaos Ayak', target: 4, leaderShare: round1(leaderShare), modelRatio: modelRatio === null ? null : round1(modelRatio), spread: spread === null ? null : round1(spread), reasons: [...reasons, `favori AGF %${leaderShare.toFixed(0)} < %${kaosAgf}`] };
    }
    if (spread !== null && spread <= KAOS_SPREAD && ranked.length >= 4) {
      return { key: 'kaos', label: 'Kaos Ayak', target: 4, leaderShare: round1(leaderShare), modelRatio: modelRatio === null ? null : round1(modelRatio), spread: round1(spread), reasons: [...reasons, `ilk 4 at ${spread.toFixed(1)} puan içinde`] };
    }
    if (topTwoShare >= 55 || (modelRatio !== null && modelRatio >= 1.15)) {
      return { key: 'ikili', label: 'İkili Kilit', target: 2, leaderShare: round1(leaderShare), modelRatio: modelRatio === null ? null : round1(modelRatio), spread: spread === null ? null : round1(spread), reasons: [...reasons, `ilk-2 AGF %${topTwoShare.toFixed(0)}`] };
    }
    return { key: 'sigortali', label: 'Sigortalı Ayak', target: 3, leaderShare: round1(leaderShare), modelRatio: modelRatio === null ? null : round1(modelRatio), spread: spread === null ? null : round1(spread), reasons };
  }

  // Slot mimarisi. `count` kadar at seçer; model sırasını bozmadan seçilen atları başa alır.
  function slotHorses(pick, count) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
    const target = Math.max(0, Math.min(Math.floor(Number(count) || 0), ranked.length));
    if (!target) return { selected: [], roles: [], ranked: ranked.slice() };
    const agfRanks = agfRankMap(ranked);
    const policy = policyForPick(pick);
    const minFavoriteAgf = finite(policy?.minFavoriteAgf) ?? MIN_FAVORITE_AGF;
    const selected = [];
    const roles = [];
    const take = (unit, role) => {
      if (!unit || selected.some((entry) => Number(entry.number ?? entry.no) === Number(unit.number ?? unit.no))) return false;
      selected.push(unit);
      roles.push(role);
      return true;
    };
    const eligible = (unit) => !isKgsRisk(unit, pick, policy) && !(target <= 2 && isSurprise(unit));
    // AGF'si %10'un altındaki at, Gny 1.85 görünse bile "Ana Favori / 1. Slot" olamaz.
    // v316: uzman robot politikası varsa eşik (ör. maiden %4, handikap %5) ondan okunur.
    const primaryEligible = (unit) => eligible(unit) && agfOf(unit) >= minFavoriteAgf;
    const fallback = ranked.find((unit) => eligible(unit)) || ranked[0];
    const primary = primaryEligible(ranked[0])
      ? ranked[0]
      : ranked.find((unit) => primaryEligible(unit)) || fallback;
    take(primary, 'Ana Favori');
    if (target >= 2) {
      const candidates = ranked.slice(1).filter((unit) => (agfRanks.get(Number(unit.number ?? unit.no)) || 99) <= 4 && eligible(unit));
      const second = candidates.sort((a, b) => jockeyFormScore(b) - jockeyFormScore(a))[0]
        || ranked.slice(1).find((unit) => eligible(unit))
        || ranked[1];
      take(second, 'Güçlü Rakip (AGF ilk-4 / jokey-form)');
    }
    if (target >= 3) {
      const remaining = ranked.filter((unit) => !selected.includes(unit));
      const value = remaining
        .filter((unit) => (Number(unit.modelRank) || 99) < (agfRanks.get(Number(unit.number ?? unit.no)) || 99))
        .sort((a, b) => scoreOf(b) - scoreOf(a))[0]
        || remaining.find((unit) => eligible(unit))
        || remaining[0];
      take(value, 'Value / Değer Atı');
    }
    while (selected.length < target) {
      const remaining = ranked.filter((unit) => !selected.includes(unit));
      const next = remaining
        .filter((unit) => eligible(unit) && (String(unit.form || '').trim() || (finite(unit.features?.jockeyFit) || 0) >= 50))
        .sort((a, b) => scoreOf(b) - scoreOf(a))[0]
        || remaining.find((unit) => eligible(unit))
        || remaining[0];
      if (!take(next, 'Sürpriz (KGS < 120, form/jokey)')) break;
    }
    // Seçilen atları başa al; kalan sıra korunur (kupon ilk N = seçilen N).
    const selectedNumbers = new Set(selected.map((unit) => Number(unit.number ?? unit.no)));
    const reordered = [...selected, ...ranked.filter((unit) => !selectedNumbers.has(Number(unit.number ?? unit.no)))];
    return { selected, roles, ranked: reordered };
  }

  function labelForLeg(pick, classification = null, count = null) {
    const info = classification || classifyLeg(pick);
    const horses = Number.isFinite(Number(count)) ? Number(count) : Number(pick?.count) || 0;
    if (info.key === 'banko') return horses === 1 ? 'Kilit Ayak - 1 Favori' : `Kilit Ayak - ${horses} At`;
    // v329 — ETİKET ÇELİŞKİSİ KALDIRILDI. Tek atlı bir ayak "Value Tek" ya da "Kaos Ayak"
    // diye etiketlenemez; tek atın gerçek nedeni bütçe zorlamasıdır. "Kaos" da yalnız 4+ atta
    // yazılır (plan etiketiyle aynı kural), böylece kart ile kupon çelişmez.
    if (info.key === 'ikili') return horses <= 1 ? 'Tek at (bütçe)' : `İkili Kilit - 1 Favori + 1 Güçlü Rakip (${horses} at)`;
    if (info.key === 'kaos') {
      if (horses >= 4) return `Kaos Ayak - Bütçe Ağırlıklı Tarama (${horses} at)`;
      if (horses >= 3) return `Geniş Tarama - Bütçe (${horses} at)`;
      return `Zorlu Ayak - Bütçe Dar (${horses} at)`;
    }
    return `Sigortalı Ayak - 2-3 At (${horses} at)`;
  }

  function marketCoverage(ranked, count) {
    const values = (Array.isArray(ranked) ? ranked : []).map(agfOf);
    const mass = values.reduce((sum, value) => sum + value, 0);
    if (!(mass >= MINIMUM_AGF_MASS)) return null;
    return values.slice(0, Math.max(0, Math.min(Number(count) || 0, values.length))).reduce((sum, value) => sum + value, 0) / mass * 100;
  }

  function legCoverage(picks, counts) {
    const marketCoverageByLeg = counts.map((count, index) => marketCoverage(picks[index]?.ranked, count));
    const coverageByLeg = counts.map((count, index) => Math.min(1, (picks[index]?.ranked || [])
      .slice(0, count)
      .reduce((sum, unit) => sum + Math.max(0, finite(unit?.modelShare) || 0), 0)));
    const marketMass = picks.map((pick) => (pick?.ranked || []).reduce((sum, unit) => sum + agfOf(unit), 0));
    const marketUsable = marketMass.every((mass) => mass >= MINIMUM_AGF_MASS)
      && marketCoverageByLeg.every((value) => finite(value) !== null && value > 0);
    const probabilityByLeg = marketUsable
      ? marketCoverageByLeg.map((value) => Math.min(1, value / 100))
      : coverageByLeg;
    const calibration = marketUsable ? MARKET_CALIBRATION : 1;
    const pickedAgf = counts.map((count, index) => {
      const values = (picks[index]?.ranked || []).slice(0, count).map(agfOf).filter((value) => value > 0);
      return values.length ? { best: Math.max(...values), worst: Math.min(...values) } : null;
    });
    const payoutRange = marketUsable && pickedAgf.every(Boolean)
      ? {
        best: pickedAgf.reduce((product, leg) => product * (leg.best / 100), 1),
        worst: pickedAgf.reduce((product, leg) => product * (leg.worst / 100), 1)
      }
      : null;
    return {
      marketCoverageByLeg,
      coverageByLeg,
      payoutRange,
      sixLegProbability: probabilityByLeg.reduce((product, value) => product * value, 1) * calibration
    };
  }

  function rebuildPlan(picks, counts, plan, budget, unit) {
    const columns = counts.reduce((product, count) => product * count, 1);
    const total = round2(columns * Number(unit));
    const coverage = legCoverage(picks, counts);
    return {
      ...plan,
      counts: counts.slice(),
      columns,
      total,
      budgetExceeded: Number.isFinite(Number(budget)) && Number(budget) > 0 && total > Number(budget) + 1e-9,
      unusedBudget: Number.isFinite(Number(budget)) && Number(budget) > 0 ? Math.max(0, round2(Number(budget) - total)) : null,
      budgetNarrowed: counts.some((count, index) => count < (picks[index]?.ranked?.length || 0)),
      chaosFlags: (Array.isArray(plan?.chaosFlags) ? plan.chaosFlags : []).slice(),
      bankoLegs: counts.map((count, index) => (count === 1 ? index + 1 : null)).filter(Boolean),
      ...coverage,
      engineCounts: counts.slice()
    };
  }

  function maxColumnsFor(budget, unit) {
    const value = Number(budget);
    if (!Number.isFinite(value) || value <= 0) return Number.MAX_SAFE_INTEGER;
    return Math.max(0, Math.floor(value / Number(unit) + 1e-9));
  }

  function reduceToBudget(picks, counts, budget, unit, classifications, repairs, options = {}) {
    const limit = maxColumnsFor(budget, unit);
    const order = classifications
      .map((info, index) => ({ index, rank: info.key === 'banko' ? 0 : info.key === 'ikili' ? 1 : info.key === 'sigortali' ? 2 : 3 }))
      .sort((a, b) => a.rank - b.rank || a.index - b.index)
      .map((entry) => entry.index);
    // v329 — KURAL B: `enforceChaosFloor` açıkken kaos/Zorlu/noSingle ayak 2'nin altına
    // indirilmez. Bütçe kesintisi önce Net/Dengeli ayakların 2. atından yapılır; hiçbiri
    // uygun değilse plan reddedilir (canlı yol zaten sığan planla çağırır).
    const canShrink = (index) => {
      if (options.enforceChaosFloor !== true) return true;
      const pick = picks[index];
      const protectedLeg = pick?.chaosLeg === true || pick?.riskLeg === true || pick?.noSingle === true;
      return !(protectedLeg && counts[index] <= 2);
    };
    let guard = 0;
    while (counts.reduce((product, count) => product * count, 1) > limit && guard < 1000) {
      guard += 1;
      const index = order.find((candidate) => counts[candidate] > 1 && canShrink(candidate));
      if (index === undefined) break;
      counts[index] -= 1;
      repairs.push(`${index + 1}. ayak bütçe için ${counts[index] + 1} → ${counts[index]} ata indirildi.`);
    }
    return counts.reduce((product, count) => product * count, 1) <= limit;
  }

  function expandForUse(picks, counts, budget, unit, classifications, repairs) {
    const value = Number(budget);
    if (!Number.isFinite(value) || value <= 0) return counts;
    const limit = maxColumnsFor(budget, unit);
    const order = classifications
      .map((info, index) => ({ index, rank: info.key === 'kaos' ? 0 : info.key === 'sigortali' ? 1 : info.key === 'ikili' ? 2 : 3 }))
      .sort((a, b) => a.rank - b.rank || a.index - b.index)
      .map((entry) => entry.index);
    let guard = 0;
    while (guard < 1000) {
      guard += 1;
      const current = counts.reduce((product, count) => product * count, 1);
      if (current * Number(unit) >= value * MIN_BUDGET_USE) break;
      let expanded = false;
      for (const index of order) {
        const max = picks[index]?.ranked?.length || 1;
        if (counts[index] >= max) continue;
        const next = counts[index] + 1;
        const columns = current / counts[index] * next;
        if (columns <= limit) {
          counts[index] = next;
          repairs.push(`${index + 1}. ayak bütçe kullanımı için ${next - 1} → ${next} ata çıkarıldı.`);
          expanded = true;
          break;
        }
      }
      if (!expanded) break;
    }
    return counts;
  }

  // Dar ayak onarımı: KGS >= 120 & AGF < %25 (1-3 at) veya %1-3 sürpriz / zayıf 2. at (2 at).
  function repairNarrow(pick, count, repairs, errors) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked.slice() : [];
    if (count > 3 || ranked.length <= 1) return ranked;
    const policy = policyForPick(pick);
    const minFavoriteAgf = finite(policy?.minFavoriteAgf) ?? MIN_FAVORITE_AGF;
    const agfRanks = agfRankMap(ranked);
    const used = new Set();
    // AGF'si eşiğin altındaki at dar ayağın hiçbir slotunda kalamaz (Gny 1.85 olsa bile).
    // v316: uzman robot politikası varsa eşik ondan okunur (maiden %4, handikap/satış %5).
    for (let index = 0; index < Math.min(count, ranked.length); index += 1) {
      const unit = ranked[index];
      if (agfOf(unit) >= minFavoriteAgf) continue;
      const candidates = ranked
        .map((candidate, candidateIndex) => ({ candidate, candidateIndex, agf: agfOf(candidate) }))
        .filter((entry) => entry.candidateIndex >= count
          && entry.agf >= minFavoriteAgf
          && !isKgsRisk(entry.candidate, pick, policy))
        .sort((a, b) => b.agf - a.agf || a.candidateIndex - b.candidateIndex);
      if (!candidates.length) continue;
      const replacementIndex = candidates[0].candidateIndex;
      const replacement = ranked[replacementIndex];
      [ranked[index], ranked[replacementIndex]] = [ranked[replacementIndex], ranked[index]];
      used.add(replacementIndex);
      repairs.push(`Dar ayak AGF < %${minFavoriteAgf}: ${index + 1}. slot #${unit?.number ?? '?'} yerine #${replacement?.number ?? '?'} alındı.`);
    }
    const swap = (index, predicate, reason) => {
      const current = ranked[index];
      if (!current || !predicate(current)) return false;
      const replacement = ranked.find((unit, candidateIndex) => candidateIndex >= count
        && !used.has(candidateIndex)
        && !predicate(unit)
        && !isKgsRisk(unit, pick, policy));
      if (!replacement) return false;
      const replacementIndex = ranked.indexOf(replacement);
      [ranked[index], ranked[replacementIndex]] = [ranked[replacementIndex], ranked[index]];
      used.add(replacementIndex);
      repairs.push(`${reason}: ${index + 1}. slot #${current?.number ?? '?'} yerine #${replacement?.number ?? '?'} alındı.`);
      return true;
    };
    for (let index = 0; index < Math.min(count, ranked.length); index += 1) {
      const unit = ranked[index];
      if (isKgsRisk(unit, pick, policy)) {
        if (!swap(index, (candidate) => isKgsRisk(candidate, pick, policy), 'Dar ayak KGS >= 120 riski')) {
          errors.push(`${index + 1}. slotta KGS >= 120 ve AGF < %25 at var; uygun değişim bulunamadı.`);
        }
      } else if (count <= 2 && isSurprise(unit)) {
        if (!swap(index, (candidate) => isSurprise(candidate), 'Dar ayak %1-3 sürpriz sızması')) {
          errors.push(`${index + 1}. slotta %1-3 sürpriz var; uygun değişim bulunamadı.`);
        }
      }
    }
    if (count === 2) {
      const second = ranked[1];
      const agfRank = agfRanks.get(Number(second?.number ?? second?.no)) || 99;
      const modelRank = Number(second?.modelRank) || 2;
      const lowAgfSecond = second && agfOf(second) < minFavoriteAgf;
      if (second && (lowAgfSecond || (agfRank > 4 && modelRank > 3))) {
        const candidates = ranked
          .map((unit, index) => ({ unit, index, agf: agfOf(unit) }))
          .filter((entry) => entry.index >= count
            && entry.agf >= minFavoriteAgf
            && (lowAgfSecond || (agfRanks.get(Number(entry.unit.number ?? entry.unit.no)) || 99) <= 4)
            && !isKgsRisk(entry.unit, pick, policy))
          .sort((a, b) => b.agf - a.agf || a.index - b.index);
        const replacementIndex = candidates.length ? candidates[0].index : -1;
        if (replacementIndex >= 0) {
          const replacement = ranked[replacementIndex];
          [ranked[1], ranked[replacementIndex]] = [ranked[replacementIndex], ranked[1]];
          repairs.push(`Zayıf 2. at #${second?.number ?? '?'} yerine #${replacement?.number ?? '?'} alındı (AGF ilk-4 / model ilk-3).`);
        }
      }
    }
    return ranked;
  }

  // Çift eküri temizliği: aynı ayakta aynı eküri grubundan ikinci atı çıkarır.
  function repairEkuri(pick, count, repairs) {
    const ranked = Array.isArray(pick?.ranked) ? pick.ranked.slice() : [];
    const seen = new Set();
    for (let index = 0; index < Math.min(count, ranked.length); index += 1) {
      const group = String(ranked[index]?.couplingGroup || '').trim();
      if (!group || group === '__TEXT_EKURI_UNSPECIFIED__') continue;
      if (!seen.has(group)) { seen.add(group); continue; }
      const replacementIndex = ranked.findIndex((unit, candidateIndex) => candidateIndex >= count
        && String(unit?.couplingGroup || '').trim() !== group
        && !seen.has(String(unit?.couplingGroup || '').trim()));
      if (replacementIndex >= 0) {
        const replacement = ranked[replacementIndex];
        [ranked[index], ranked[replacementIndex]] = [ranked[replacementIndex], ranked[index]];
        repairs.push(`${index + 1}. slotta çift eküri (#${ranked[replacementIndex]?.number ?? '?'}) yerine #${replacement?.number ?? '?'} alındı.`);
      }
    }
    return ranked;
  }

  // Kupon mühendisliği yerel kalkanı.
  // v322.0 — Robot 3: Bütçe Tutarlılık Robotu. Yüksek bütçeli kurguda, taban (düşük
  // bütçeli) kurguda yer alan AGF >= %20 veya EİD ilk-2 güçlü at dışarıda kalırsa
  // 1'e 1 takasla kupona alınır. Sayaç/kolon sayısı DEĞİŞMEZ.
  function isStrongBaseUnit(unit) {
    const agf = agfOf(unit);
    const eidTop2 = Number(unit?.bestTimeRank) <= 2 || Number(unit?.features?.timeFit) >= 70;
    return (Number.isFinite(agf) && agf >= 20) || eidTop2;
  }

  function includeStrongBase(nextPicks, counts, baselinePicks, repairs) {
    const baseline = Array.isArray(baselinePicks) ? baselinePicks : [];
    if (!baseline.length) return nextPicks;
    const byNo = new Map(baseline.map((pick) => [Number(pick?.no), pick]));
    for (let index = 0; index < nextPicks.length; index += 1) {
      const pick = nextPicks[index];
      const base = byNo.get(Number(pick?.no));
      const count = Number(counts[index]) || 0;
      if (!base || count < 1) continue;
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      const selected = ranked.slice(0, count);
      const selectedNos = new Set(selected.map((unit) => Number(unit?.number ?? unit?.no)));
      const baseSelected = (Array.isArray(base?.ranked) ? base.ranked : [])
        .slice(0, Math.max(0, Number(base?.count) || 0))
        .filter(isStrongBaseUnit);
      for (const unit of baseSelected) {
        const no = Number(unit?.number ?? unit?.no);
        if (selectedNos.has(no)) continue;
        const candidate = ranked.find((entry) => Number(entry?.number ?? entry?.no) === no);
        if (!candidate) continue;
        let weakIndex = 0;
        let weakValue = Infinity;
        selected.forEach((entry, position) => {
          const value = agfOf(entry) * 1000 + (Number(entry?.score) || 0);
          if (value < weakValue) {
            weakValue = value;
            weakIndex = position;
          }
        });
        const target = selected[weakIndex];
        const targetIndex = ranked.indexOf(target);
        const sourceIndex = ranked.indexOf(candidate);
        if (targetIndex < 0 || sourceIndex < 0 || targetIndex === sourceIndex) continue;
        const swapped = ranked.slice();
        swapped[targetIndex] = candidate;
        swapped[sourceIndex] = target;
        pick.ranked = swapped;
        repairs.push(`${index + 1}. ayak taban kurgu koruması: #${no} 1'e 1 takasla kupona alındı`);
        break;
      }
    }
    return nextPicks;
  }

  function audit(picks, plan, budget, unit, options = {}) {
    const source = Array.isArray(picks) ? picks : [];
    const errors = [];
    const repairs = [];
    if (!source.length) errors.push('Kupon için ayak bulunamadı.');
    if (!plan || !Array.isArray(plan.counts) || plan.counts.length !== source.length) {
      errors.push('Plan sayaçları eksik veya ayak sayısıyla uyuşmuyor.');
      return { ok: false, signal: SIGNAL_FAIL, errors, repairs, picks: source, plan, classifications: [], labels: [] };
    }
    if (!Number.isFinite(Number(unit)) || Number(unit) <= 0) errors.push('Birim fiyat geçersiz.');
    const nextPicks = source.map((pick) => ({ ...pick, ranked: Array.isArray(pick?.ranked) ? pick.ranked.slice() : [] }));
    const counts = plan.counts.map((count, index) => Math.max(1, Math.min(Number(count) || 1, nextPicks[index]?.ranked?.length || 1)));
    const classifications = nextPicks.map((pick) => classifyLeg(pick));
    for (let index = 0; index < nextPicks.length; index += 1) {
      const pick = nextPicks[index];
      const policy = policyForPick(pick);
      // v316 — Uzman robot 3. slot terfisi: yalnız 3 atlı dar ayakta, robotun "iyi galop /
      // yükseliş" adayı model sırası 4+ olsa bile 3. slota alınır. Robot yoksa sıra korunur.
      if (counts[index] === 3 && policy?.promoteThirdSlot) {
        const master = botMaster();
        if (master && typeof master.promoteThirdSlot === 'function') {
          const before = pick.ranked.slice(0, 3).map((unit) => Number(unit?.number ?? unit?.no)).join(',');
          const promoted = master.promoteThirdSlot(pick.ranked, pick, { soften: options.soften });
          if (Array.isArray(promoted)) {
            const after = promoted.slice(0, 3).map((unit) => Number(unit?.number ?? unit?.no)).join(',');
            if (before !== after) repairs.push(`${index + 1}. ayak 3. slot robot terfisi: ${after}`);
            pick.ranked = promoted;
          }
        }
      }
      // Slot rolleri açıklanabilirlik içindir. Varsayılan olarak model top-N sırası KORUNUR
      // (kalibre edilmiş planlayıcının sırası bozulmaz); yalnız güvenlik onarımları sıra değiştirir.
      const slots = slotHorses(pick, counts[index]);
      if (options.applySlots === true && slots.selected.length === counts[index]) pick.ranked = slots.ranked;
      classifications[index] = classifyLeg(pick);
      pick.engineClass = classifications[index].key === 'kaos' && counts[index] < 3 ? 'sigortali' : classifications[index].key;
      pick.engineLabel = labelForLeg(pick, classifications[index], counts[index]);
      pick.engineRoles = slots.roles.slice();
      pick.ranked = repairEkuri(pick, counts[index], repairs);
      pick.ranked = repairNarrow(pick, counts[index], repairs, errors);
      pick.count = counts[index];
    }
    const fitted = reduceToBudget(nextPicks, counts, budget, unit, classifications, repairs, options);
    if (!fitted) errors.push('Bütçe tek kolona bile yetmiyor; kupon kurulamadı.');
    if (fitted && options.requireBudgetUse !== false) expandForUse(nextPicks, counts, budget, unit, classifications, repairs);
    if (fitted && Array.isArray(options.baselinePicks)) includeStrongBase(nextPicks, counts, options.baselinePicks, repairs);
    const nextPlan = rebuildPlan(nextPicks, counts, plan, budget, unit);
    const ok = errors.length === 0;
    return {
      ok,
      signal: ok ? SIGNAL_PASS : SIGNAL_FAIL,
      code: ok ? 'COUPON_OK' : (errors[0] || 'COUPON_FAIL'),
      errors,
      repairs,
      picks: nextPicks,
      plan: nextPlan,
      classifications,
      labels: nextPicks.map((pick) => pick.engineLabel)
    };
  }

  // CANLI YOL (v348): yalnız denetler ve ayak rollerini yazar; at, sıra veya sayaç değiştirmez.
  // Sıra bütçeden bağımsız olarak lib/coupon-ladder.js'te kurulur (KURAL A).
  function inspect(picks, plan, budget, unit, options = {}) {
    const legs = Array.isArray(picks) ? picks : [];
    const counts = Array.isArray(plan?.counts) ? plan.counts : [];
    const errors = [];
    if (!legs.length || counts.length !== legs.length) errors.push('Plan sayaçları eksik veya ayak sayısıyla uyuşmuyor.');
    if (!(Number(unit) > 0)) errors.push('Birim fiyat geçersiz.');
    const classifications = legs.map((pick, index) => {
      const classification = classifyLeg(pick);
      const count = Number(counts[index]) || 0;
      pick.engineClass = classification.key === 'kaos' && count < 3 ? 'sigortali' : classification.key;
      pick.engineLabel = labelForLeg(pick, classification, count);
      pick.engineRoles = slotHorses(pick, count).roles.slice();
      const selected = pick.ranked.slice(0, count);
      const groups = selected.map((entry) => String(entry?.couplingGroup || '').trim()).filter(Boolean);
      if (new Set(groups).size !== groups.length) errors.push(`${index + 1}. ayakta aynı eküri iki kez seçilmiş.`);
      return classification;
    });
    const columns = counts.reduce((product, count) => product * count, 1);
    if (Number(plan?.columns) !== columns) errors.push('Kolon sayısı tutarsız.');
    if (Number(budget) > 0 && columns * Number(unit) > Number(budget) + 1e-9) errors.push('Kupon tutarı bütçeyi aşıyor.');
    const ok = errors.length === 0;
    return {
      ok,
      signal: ok ? SIGNAL_PASS : SIGNAL_FAIL,
      code: ok ? 'COUPON_OK' : errors[0],
      errors,
      repairs: [],
      economy: options.economy === true,
      classifications,
      labels: legs.map((pick) => pick.engineLabel)
    };
  }

  // Baş orkestratörden gelen hata kodlarına göre onarım.
  function repair(picks, plan, failures, budget, unit, options = {}) {
    const source = Array.isArray(picks) ? picks : [];
    const nextPicks = source.map((pick) => ({ ...pick, ranked: Array.isArray(pick?.ranked) ? pick.ranked.slice() : [] }));
    const counts = Array.isArray(plan?.counts) ? plan.counts.slice() : nextPicks.map(() => 1);
    const repairs = [];
    const errors = [];
    const classifications = nextPicks.map((pick) => classifyLeg(pick));
    for (const failure of Array.isArray(failures) ? failures : []) {
      const index = Number(failure?.legIndex);
      if (!Number.isSafeInteger(index) || index < 0 || index >= nextPicks.length) continue;
      if (failure.code === 'MAIDEN_SINGLE' || failure.code === 'EARLY_SINGLE_WEAK') {
        counts[index] = Math.max(2, counts[index]);
        repairs.push(`${index + 1}. ayak tek attan 2 ata çıkarıldı (${failure.code}).`);
      } else if (failure.code === 'CHAOS_TOO_NARROW') {
        counts[index] = Math.max(3, counts[index]);
        repairs.push(`${index + 1}. kaos ayak ${counts[index]} ata çıkarıldı.`);
      } else if (failure.code === 'NARROW_KGS_RISK' || failure.code === 'NARROW_SECOND_WEAK') {
        nextPicks[index].ranked = repairNarrow(nextPicks[index], Math.min(counts[index], nextPicks[index].ranked.length), repairs, errors);
      }
    }
    const fitted = reduceToBudget(nextPicks, counts, budget, unit, classifications, repairs, options);
    if (!fitted) errors.push('Bütçe tek kolona bile yetmiyor; kupon kurulamadı.');
    if (fitted) expandForUse(nextPicks, counts, budget, unit, classifications, repairs);
    const nextPlan = rebuildPlan(nextPicks, counts, plan, budget, unit);
    return { ok: errors.length === 0, errors, repairs, picks: nextPicks, plan: nextPlan, classifications };
  }

  // Bağımsız kupon planlayıcı (güvenli yedek mod ve test yolu).
  function plan(picks, budget, unit, options = {}) {
    const source = Array.isArray(picks) ? picks : [];
    const errors = [];
    const repairs = [];
    if (!source.length) errors.push('Kupon için ayak bulunamadı.');
    if (!Number.isFinite(Number(unit)) || Number(unit) <= 0) errors.push('Birim fiyat geçersiz.');
    if (errors.length) return { ok: false, signal: SIGNAL_FAIL, errors, repairs, picks: source, plan: null, classifications: [], labels: [] };
    const nextPicks = source.map((pick) => ({ ...pick, ranked: Array.isArray(pick?.ranked) ? pick.ranked.slice() : [] }));
    const classifications = nextPicks.map((pick) => classifyLeg(pick));
    const counts = nextPicks.map((pick, index) => {
      const max = pick.ranked.length || 1;
      const target = options.safe === true ? 1 : Math.max(1, Math.min(classifications[index].target || 1, max));
      return Math.max(1, Math.min(target, max));
    });
    for (let index = 0; index < nextPicks.length; index += 1) {
      const slots = slotHorses(nextPicks[index], counts[index]);
      if (slots.selected.length === counts[index]) nextPicks[index].ranked = slots.ranked;
      nextPicks[index].engineClass = classifications[index].key === 'kaos' && counts[index] < 3 ? 'sigortali' : classifications[index].key;
      nextPicks[index].engineLabel = labelForLeg(nextPicks[index], classifications[index], counts[index]);
      nextPicks[index].engineRoles = slots.roles.slice();
      nextPicks[index].count = counts[index];
    }
    const fitted = reduceToBudget(nextPicks, counts, budget, unit, classifications, repairs, options);
    if (!fitted) errors.push('Bütçe tek kolona bile yetmiyor; kupon kurulamadı.');
    if (fitted && options.safe !== true) expandForUse(nextPicks, counts, budget, unit, classifications, repairs);
    const basePlan = {
      counts: counts.slice(),
      columns: counts.reduce((product, count) => product * count, 1),
      total: round2(counts.reduce((product, count) => product * count, 1) * Number(unit)),
      chaosFlags: classifications.map((info) => info.key === 'kaos'),
      engine: true
    };
    const nextPlan = rebuildPlan(nextPicks, counts, basePlan, budget, unit);
    const ok = errors.length === 0;
    return {
      ok,
      signal: ok ? SIGNAL_PASS : SIGNAL_FAIL,
      code: ok ? 'COUPON_OK' : (errors[0] || 'COUPON_FAIL'),
      errors,
      repairs,
      picks: nextPicks,
      plan: nextPlan,
      classifications,
      labels: nextPicks.map((pick) => pick.engineLabel)
    };
  }

  return {
    VERSION,
    SIGNAL_PASS,
    SIGNAL_FAIL,
    KGS_RISK,
    KGS_RISK_AGF,
    SURPRISE_AGF,
    classifyLeg,
    slotHorses,
    labelForLeg,
    audit,
    inspect,
    repair,
    plan,
    legCoverage
  };
});
