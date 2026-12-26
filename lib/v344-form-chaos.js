// v344.0 — ÜÇ KURAL (izole, çekirdek dışı, deterministik).
//
// 24.12.2026 İzmir kartında (Siyah Pençe, Tılısım, Bold Runner) sistemin kaçırdığı üç kör
// noktayı kapatır. Hiçbir çekirdek ağırlığı, kalibrasyonu veya kolon matematiğini değiştirmez:
//   KURAL 2 — "Son yarış tuzağı": son 1-2 yarışında 6./7. kalmış ama en az iki kanıt taşıyan
//             (daha iyi En İyi Derece · sıklet avantajı · KGS<=14) ata "Gizli Form / Derece
//             Adayı" bonusu verir; aşırı form cezasını dengeler (puan +, model lideri sabit).
//   KURAL 1 — Kaos/Yüksek riskli ayak: tek at yasak (çekirdek zaten >=2 tutar) ve bütçe
//             elverdiğinde en az 4 at; "Daha net ayak"ta doğrulanmış banko adayının fazla
//             yan atları kesilir (maxPicks=1) ki kolon bütçesi kaos ayaklara kaysın.
//   KURAL 3 — Kaos ayakta "sürpriz/derece adayı" kontenjanı: seçilen pencereye en az bir
//             (mümkünse iki) Gizli Form adayı sokulur; sayaç/kolon/bütçe DEĞİŞMEZ.
//
// KURAL A korunur: model lideri asla düşmez (reorder'da index 0 sabit kalır) ve KURAL 3
// yalnız SEÇİLEN atı değiştirir, sayaçları değiştirmez (kolon × birim = tutar aynı).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RaceV344FormChaos = factory();
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const VERSION = 'v344-form-chaos-1.0.0';
  const CHAOS_MIN_PICKS = 4;
  const HIDDEN_FORM_BONUS = 6;
  const RESERVE_SLOTS = 1;
  const FRESH_KGS = 14;
  const WEIGHT_GAP_HANDICAP = 4;
  const WEIGHT_GAP_OTHER = 3;

  function num(value) {
    // Eksik veri 0 değildir (Number(null) === 0).
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function trLower(value) {
    return String(value ?? '').toLocaleLowerCase('tr-TR');
  }

  // v346 — FORM TEK KAYNAK: yerel kopya kaldırıldı, lib/form-parser.js kullanılır.
  // Yön: soldan sağa (en eski → en son); "0" koşmadı demektir ve forma girmez.
  const formParser = (() => {
    if (typeof require === 'function') {
      try { return require('./form-parser'); } catch { /* tarayıcı */ }
    }
    return typeof globalThis !== 'undefined' ? globalThis.RaceFormParser : null;
  })();

  function formPlacesOrdered(value) {
    if (formParser?.placesOf) return formParser.placesOf(value);
    if (value === null || value === undefined || value === '') return [];
    return String(value).replace(/[^0-9]/g, '').slice(0, 6).split('')
      .map(Number)
      .filter((place) => place >= 1 && place <= 9);
  }

  // Son 1 veya 2 yarışta 6. ya da 7. bitiriş (en son koşular = dizinin sağı).
  function lastTwoTrap(horse) {
    const value = horse?.last6 ?? horse?.form;
    const places = formPlacesOrdered(value);
    if (!places.length) return { trap: false, lastTwo: [], places };
    const lastTwo = formParser?.lastPlaces ? formParser.lastPlaces(value, 2) : places.slice(-2).reverse();
    return { trap: lastTwo.some((place) => place === 6 || place === 7), lastTwo, places };
  }

  function bestTimeSeconds(value) {
    if (value === null || value === undefined || value === '') return null;
    if (Number.isFinite(Number(value))) return Number(value);
    const text = String(value).trim();
    const parts = text.split(/[.:]/).map((part) => Number(part));
    if (parts.some((part) => !Number.isFinite(part))) return null;
    if (parts.length === 3) return parts[0] * 60 + parts[1] + parts[2] / 100;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return null;
  }

  function weightTotalOf(horse) {
    const base = num(horse?.weight ?? horse?.assignedWeight);
    if (base === null) return null;
    const extra = num(horse?.weightExtra) || 0;
    return base + extra;
  }

  function kgsOf(horse) {
    const days = num(horse?.daysSinceLastRace);
    if (days !== null) return days;
    return num(horse?.restDays);
  }

  function median(values) {
    const list = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
    if (!list.length) return null;
    const mid = Math.floor(list.length / 2);
    return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
  }

  function isHandicap(raceType) {
    return /handikap|handicap/.test(trLower(raceType));
  }

  // Bir ayak (picks[i]) için saha medyanları: sıklet ve En İyi Derece. v346: analiz ekranı
  // ile kupon ekranı AYNI saha medyanını kullansın diye tam saha listesi (`field`) verilebilir.
  function legContext(pick, field = null) {
    const ranked = Array.isArray(field) ? field : (Array.isArray(pick?.ranked) ? pick.ranked : []);
    const weights = ranked.map(weightTotalOf).filter((value) => value !== null);
    const times = ranked.map((unit) => bestTimeSeconds(unit?.bestTime ?? unit?.bulletinWorkoutTime)).filter((value) => value !== null);
    return {
      medianWeight: median(weights),
      medianBestTime: median(times),
      handicap: isHandicap(pick?.raceType ?? pick?.race?.raceType ?? pick?.race?.type),
      raceType: pick?.raceType ?? pick?.race?.raceType ?? pick?.race?.type ?? ''
    };
  }

  // KURAL 2 değerlendirmesi: son yarış tuzağı + en az iki kanıt.
  function evaluateHiddenForm(horse, context) {
    const trap = lastTwoTrap(horse);
    const evidence = [];
    let criteria = 0;
    if (trap.trap) evidence.push(`Son ${trap.lastTwo.length} yarış: ${trap.lastTwo.join('-')} (6./7. bitiriş)`);
    const seconds = bestTimeSeconds(horse?.bestTime ?? horse?.bulletinWorkoutTime);
    if (seconds !== null && Number.isFinite(context?.medianBestTime) && seconds <= context.medianBestTime - 0.5) {
      criteria += 1;
      evidence.push(`En İyi Derece saha medyanından iyi (${seconds.toFixed(2)} sn vs ${context.medianBestTime.toFixed(2)} sn)`);
    }
    const weight = weightTotalOf(horse);
    if (weight !== null && Number.isFinite(context?.medianWeight)) {
      const gap = context.medianWeight - weight;
      const need = context.handicap ? WEIGHT_GAP_HANDICAP : WEIGHT_GAP_OTHER;
      if (gap >= need) {
        criteria += 1;
        evidence.push(`Sıklet avantajı ${gap.toFixed(1)} kg (saha medyanı ${context.medianWeight.toFixed(1)} kg)`);
      }
    }
    const kgs = kgsOf(horse);
    if (kgs !== null && kgs <= FRESH_KGS) {
      criteria += 1;
      evidence.push(`Taze dönüş (KGS ${Math.round(kgs)} gün)`);
    }
    const candidate = trap.trap && criteria >= 2;
    return {
      candidate,
      trap: trap.trap,
      lastTwo: trap.lastTwo,
      criteria,
      evidence,
      score: (trap.trap ? 1 : 0) + criteria
    };
  }

  function annotate(unit, context) {
    const result = evaluateHiddenForm(unit, context);
    if (!result.candidate) return unit;
    return {
      ...unit,
      hiddenFormCandidate: true,
      hiddenFormEvidence: result.evidence,
      hiddenFormCriteria: result.criteria,
      hiddenFormScore: result.score,
      hiddenFormBonus: HIDDEN_FORM_BONUS
    };
  }

  // KURAL 2: adaylara puan bonusu verir ve lideri SABİT tutarak geri kalanı yeniden sıralar.
  // (Model lideri asla düşmez → KURAL A / banko semantiği korunur.)
  function applyHiddenFormBonus(ranked, contextOrPick, options = {}) {
    const list = Array.isArray(ranked) ? ranked : [];
    if (!list.length) return list;
    const field = Array.isArray(options.field) ? options.field : null;
    const context = contextOrPick && Array.isArray(contextOrPick.ranked)
      ? legContext(contextOrPick, field)
      : (contextOrPick || {});
    const bonus = Number.isFinite(Number(options.bonus)) ? Number(options.bonus) : HIDDEN_FORM_BONUS;
    const annotated = list.map((unit) => {
      const next = annotate(unit, context);
      // Bonus TEK KEZ uygulanır: scoreRace zaten +bonus verdiyse (hiddenFormBonus alanı dolu)
      // preparePicks ikinci kez eklemez. Böylece iki katman üst üste binince puan şişmez.
      const prior = Number(unit?.hiddenFormBonus);
      if (next.hiddenFormCandidate && !(prior > 0)) {
        const base = Number(next.score);
        next.score = Number.isFinite(base) ? Math.round((base + bonus) * 10) / 10 : base;
        next.hiddenFormBonus = bonus;
      }
      return next;
    });
    if (!annotated.some((unit) => unit.hiddenFormCandidate)) return annotated;
    const leader = annotated[0];
    const tail = annotated.slice(1).sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0)
      || String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR')
      || (Number(a.number) || 0) - (Number(b.number) || 0));
    return [leader, ...tail];
  }

  function chaosOrRisk(pick) {
    return Boolean(pick?.chaosLeg === true || pick?.riskLeg === true
      || pick?.difficulty?.key === 'chaos'
      || trLower(pick?.difficulty?.label || '').includes('kaos')
      || trLower(pick?.riskLegReason || '').includes('yüksek risk'));
  }

  // KURAL 1: kaos/riskli ayak bütçe elverdiğinde en az 4 at; doğrulanmış banko ayağı 1 ata iner.
  // `baseFloors` verilirse gerçek güvenli tabanlardır (singleFloorOf); ürün bütçeye sığmıyorsa
  // kaos hedefi UYGULANMAZ (mevcut davranış korunur) ve durum dürüstçe raporlanır.
  function preparePicks(picks, options = {}) {
    const legs = Array.isArray(picks) ? picks : [];
    const maxColumns = Number.isFinite(Number(options.maxColumns)) ? Number(options.maxColumns) : Infinity;
    const baseFloors = Array.isArray(options.baseFloors) ? options.baseFloors : null;
    const reserve = Number.isFinite(Number(options.reserveSlots)) ? Math.max(1, Math.floor(Number(options.reserveSlots))) : RESERVE_SLOTS;
    const field = Array.isArray(options.field) ? options.field : null;
    const prepared = legs.map((pick) => {
      const ranked = applyHiddenFormBonus(pick?.ranked, pick, field ? { field } : {});
      return { ...pick, ranked };
    });
    const floorsOf = (list) => list.map((pick, index) => {
      const base = baseFloors && Number.isFinite(Number(baseFloors[index]))
        ? Math.max(1, Math.floor(Number(baseFloors[index])))
        : Math.max(1, Math.min(2, Array.isArray(pick?.ranked) ? pick.ranked.length : 1));
      const limit = Math.max(1, Array.isArray(pick?.ranked) ? pick.ranked.length : 1);
      if (chaosOrRisk(pick)) return Math.min(Math.max(base, CHAOS_MIN_PICKS), limit);
      return Math.min(base, limit);
    });
    const proposedFloors = floorsOf(prepared);
    const proposedColumns = proposedFloors.reduce((product, count) => product * count, 1);
    const chaosAffordable = proposedColumns <= maxColumns;
    const report = { version: VERSION, chaosAffordable, proposedColumns, floors: proposedFloors, trimmedBanko: [], hiddenFormLegs: [] };
    const result = prepared.map((pick, index) => {
      const next = { ...pick };
      const ranked = Array.isArray(next.ranked) ? next.ranked : [];
      const candidates = ranked.filter((unit) => unit.hiddenFormCandidate === true);
      if (candidates.length) report.hiddenFormLegs.push(index + 1);
      if (chaosOrRisk(next) && chaosAffordable && ranked.length >= CHAOS_MIN_PICKS) {
        next.minPicks = Math.max(Number(next.minPicks) || 0, CHAOS_MIN_PICKS);
        next.v344ChaosFloor = CHAOS_MIN_PICKS;
        // KURAL 3 (plan öncesi): ilk 4 dilimde en az `reserve` aday bulunsun.
        next.ranked = placeCandidatesWithin(ranked, CHAOS_MIN_PICKS, reserve);
      }
      if ((next.bankoCandidate === true || next.dominantFavorite === true)
        && next.noSingle !== true && !chaosOrRisk(next) && ranked.length > 1) {
        next.maxPicks = 1;
        report.trimmedBanko.push(index + 1);
      }
      return next;
    });
    report.picks = result;
    return report;
  }

  // Lideri (index 0) koruyarak, ilk `window` dilimde en az `reserve` aday olacak şekilde
  // yeniden dizer. Aday yoksa liste değişmez.
  function placeCandidatesWithin(ranked, windowSize, reserve) {
    const list = Array.isArray(ranked) ? ranked.slice() : [];
    if (list.length <= 1) return list;
    const leader = list[0];
    const rest = list.slice(1);
    const candidates = rest.filter((unit) => unit.hiddenFormCandidate === true);
    if (!candidates.length) return list;
    const others = rest.filter((unit) => unit.hiddenFormCandidate !== true);
    const need = Math.max(1, Math.min(reserve, windowSize - 1, candidates.length));
    const chosen = candidates.slice(0, need);
    const restCandidates = candidates.slice(need);
    const remainingSlots = Math.max(0, windowSize - 1 - chosen.length);
    const headOthers = others.slice(0, remainingSlots);
    const tailOthers = others.slice(remainingSlots);
    return [leader, ...headOthers, ...chosen, ...tailOthers, ...restCandidates];
  }

  // KURAL 3 (plan sonrası): seçilen pencerede aday yoksa, lider dışındaki EN SON seçili atı
  // adayla değiştirir. Sayaç/kolon/bütçe DEĞİŞMEZ (yalnız seçim değişir).
  function reserveSurpriseSlots(picks, counts, options = {}) {
    const legs = Array.isArray(picks) ? picks : [];
    const countList = Array.isArray(counts) ? counts : [];
    const reserve = Number.isFinite(Number(options.reserveSlots)) ? Math.max(1, Math.floor(Number(options.reserveSlots))) : RESERVE_SLOTS;
    const moves = [];
    const result = legs.map((pick, index) => {
      const count = Math.max(0, Math.floor(Number(countList[index]) || 0));
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked.slice() : [];
      if (!chaosOrRisk(pick) || count < 2 || ranked.length <= count) return pick;
      const selected = ranked.slice(0, count);
      const selectedCandidates = selected.filter((unit) => unit.hiddenFormCandidate === true).length;
      let need = Math.max(0, Math.min(reserve, count - 1) - selectedCandidates);
      if (need <= 0) return pick;
      const list = ranked.slice();
      let changed = false;
      while (need > 0) {
        const pool = list.map((unit, idx) => ({ unit, idx }))
          .filter((entry) => entry.idx >= count && entry.unit.hiddenFormCandidate === true)
          .sort((a, b) => (Number(b.unit.hiddenFormScore) || 0) - (Number(a.unit.hiddenFormScore) || 0)
            || (Number(b.unit.score) || 0) - (Number(a.unit.score) || 0)
            || a.idx - b.idx);
        if (!pool.length) break;
        // Lider dışındaki en son seçili atı çıkar (index >= 1).
        let outIdx = -1;
        for (let slot = count - 1; slot >= 1; slot -= 1) {
          if (list[slot]?.hiddenFormCandidate !== true) { outIdx = slot; break; }
        }
        if (outIdx < 0) break;
        const incoming = pool[0];
        const outgoing = list[outIdx];
        list[outIdx] = incoming.unit;
        list[incoming.idx] = outgoing;
        moves.push({ leg: index + 1, in: incoming.unit?.number ?? null, out: outgoing?.number ?? null, reason: 'Kaos ayak: Gizli Form / Derece adayı kontenjanı' });
        changed = true;
        need -= 1;
      }
      return changed ? { ...pick, ranked: list, chaosSurpriseReserve: moves.filter((move) => move.leg === index + 1) } : pick;
    });
    return { picks: result, moves };
  }

  return {
    VERSION,
    CHAOS_MIN_PICKS,
    HIDDEN_FORM_BONUS,
    RESERVE_SLOTS,
    FRESH_KGS,
    formPlacesOrdered,
    lastTwoTrap,
    bestTimeSeconds,
    weightTotalOf,
    kgsOf,
    legContext,
    evaluateHiddenForm,
    applyHiddenFormBonus,
    preparePicks,
    reserveSurpriseSlots
  };
});
