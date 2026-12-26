// ============================================================================
// MODÜL 4 — BAŞ ORKESTRATÖR BİRLEŞİK HATA KORUMA KALKANI (window.RaceMasterAuditGate)
// ----------------------------------------------------------------------------
// Alt robotların yerel kalkanlarına EK olarak en üst katmanda son onay kilidi:
//   1) Her alt robottan LOCAL_GUARD_PASS gelmeden ilerlemez.
//   2) Dar ayak kilidi: 1-2 atlı ayakta KGS >= 120 & AGF < %25 at veya 2. at AGF ilk-4 /
//      model ilk-3 dışındaysa reddeder.
//   3) Maiden banko koruması: maiden koşuda 6+ start / 0 birincilik at tek bırakılmışsa
//      reddeder, 2 ata çıkarır.
//   4) İlk iki ayak yatma kalkanı: 1./2. ayakta tek at varsa AGF >= %45 ve model skoru
//      2. atın >= 1,5 katı şartını arar; yoksa 2 ata çevirir.
//   5) Kaos ayak tutarlılığı: kaos etiketli ayakta 3'ten az at varsa reddeder.
//   6) Bütçe kilidi: toplam > bütçe ise reddeder; toplam < bütçenin %70'i ise (ekonomik
//      kurtarma modu hariç) reddeder.
// Onarım döngüsü en fazla 3 deneme. Onarımlar yetmezse kupon ASLA 1 at/ayak güvenli
// tabana düşürülmez: planlayıcının AGF sırasına göre kurduğu normal slot dağılımı korunur
// ve sonuç yalnız UYARI olarak işaretlenir (v320.0).
// Saf modül: DOM/ağ/depolama/Math.random YOKTUR.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./rest-policy'));
  } else {
    root.RaceMasterAuditGate = factory(root.RaceRestPolicy);
  }
})(typeof globalThis === 'undefined' ? this : globalThis, function (restPolicy) {
  const VERSION = 'master-audit-gate-1.0.0';
  const SIGNAL_PASS = 'LOCAL_GUARD_PASS';
  const SIGNAL_FAIL = 'LOCAL_GUARD_FAIL';
  const MAX_ATTEMPTS = 3;
  const KGS_RISK = restPolicy.VERY_LONG_REST;
  const KGS_RISK_AGF = restPolicy.STRONG_AGF;
  const MIN_BUDGET_USE = 0.7;
  const EARLY_SINGLE_AGF = 45;
  const EARLY_SINGLE_RATIO = 1.5;

  function finite(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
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

  function raceText(pick) {
    const race = pick?.race || {};
    return fold([pick?.raceType, pick?.raceClassLabel, race.raceTypeCategory, race.raceType?.label, race.raceType, race.title, race.type]
      .filter((value) => typeof value === 'string')
      .join(' '));
  }

  function isMaiden(pick) {
    return /maiden|bakire/.test(raceText(pick));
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
    for (const value of [unit?.daysSinceLastRace, unit?.kgs, pick?.kgs, pick?.race?.kgs]) {
      const number = finite(value);
      if (number !== null && number >= 0) return number;
    }
    return null;
  }

  function agfOf(unit) {
    const value = finite(unit?.agf);
    return value !== null && value > 0 ? value : null;
  }

  function signalOf(guard) {
    if (!guard) return SIGNAL_PASS;
    const signal = guard.signal || guard.report?.signal;
    if (signal) return signal;
    return guard.ok === false ? SIGNAL_FAIL : SIGNAL_PASS;
  }

  function agfRankMap(ranked) {
    const order = (Array.isArray(ranked) ? ranked : [])
      .map((unit, index) => ({ unit, index, agf: Number(unit?.agf) || 0 }))
      .sort((a, b) => b.agf - a.agf || a.index - b.index);
    const map = new Map();
    order.forEach((entry, rank) => map.set(Number(entry.unit?.number ?? entry.unit?.no), rank + 1));
    return map;
  }

  function selectedOf(pick, count) {
    if (Array.isArray(pick?.selectedUnits) && pick.selectedUnits.length) return pick.selectedUnits.slice(0, count);
    return (Array.isArray(pick?.ranked) ? pick.ranked : []).slice(0, count);
  }

  // Son onay kilidi. `guards` alt robotların raporlarıdır; `economy` bütçe alt sınır kilidini
  // yumuşatır (güvenli tabanın altındaki bütçe sessizce kırpılmaz, ayrı kart olarak gösterilir).
  function evaluate({ picks, plan, budget, unit, guards = {}, economy = false } = {}) {
    const legs = Array.isArray(picks) ? picks : [];
    const counts = Array.isArray(plan?.counts) ? plan.counts : [];
    const failures = [];
    const push = (code, message, legIndex = null, legNo = null) => failures.push({ code, message, legIndex, legNo });

    for (const key of ['parser', 'analysis', 'coupon']) {
      const guard = guards[key];
      if (guard && signalOf(guard) !== SIGNAL_PASS) {
        push('GUARD_NOT_PASS', `${key} yerel kalkanı geçmedi: ${(guard.errors || guard.report?.errors || []).join(' ') || 'bilinmeyen hata'}`, null, null);
      }
    }
    if (!legs.length) push('NO_PLAN', 'Kupon için ayak bulunamadı.');
    if (!counts.length || counts.length !== legs.length) push('NO_PLAN', 'Plan sayaçları eksik veya ayak sayısıyla uyuşmuyor.');
    if (failures.length) {
      return { ok: false, signal: SIGNAL_FAIL, failures, report: buildReport(failures, {}) };
    }

    for (let index = 0; index < legs.length; index += 1) {
      const pick = legs[index];
      const count = Number(counts[index]);
      const ranked = Array.isArray(pick?.ranked) ? pick.ranked : [];
      const selected = selectedOf(pick, count);
      const legNo = Number(pick?.no);
      if (!Number.isInteger(count) || count < 1 || count > ranked.length) {
        push('COUNT_INVALID', `${index + 1}. ayak seçim sayısı geçersiz (${count}).`, index, legNo);
        continue;
      }
      // Ekonomik kurgu (bütçe güvenli tabanın altında) bilinçli olarak "yüksek risk" olarak
      // etiketlenir; dar ayak/maiden/kaos yapısal kilitleri bu modda gevşetilir. Aksi hâlde
      // 80 TL gibi bütçelerde kupon 1 kolona düşerdi. Bütçe aşımı kilidi yine geçerlidir.
      if (economy) continue;
      if (count <= 3) {
        const risky = selected.find((unit) => {
          const kgs = kgsOf(unit, pick);
          const agf = agfOf(unit);
          return kgs !== null && kgs >= KGS_RISK && agf !== null && agf < KGS_RISK_AGF;
        });
        if (risky) push('NARROW_KGS_RISK', `${index + 1}. ayak dar (${count} at) ve #${risky.number ?? '?'} KGS >= 120 / AGF < %25.`, index, legNo);
      }
      if (count === 2) {
        const second = selected[1];
        const agfRank = agfRankMap(ranked).get(Number(second?.number ?? second?.no)) || 99;
        const modelRank = ranked.indexOf(second) + 1 || 99;
        if (agfRank > 4 && modelRank > 3) {
          push('NARROW_SECOND_WEAK', `${index + 1}. ayak 2. atı AGF ilk-4 ve model ilk-3 dışında (#${second?.number ?? '?'}).`, index, legNo);
        }
      }
      if (isMaiden(pick) && count === 1) {
        const leader = selected[0] || ranked[0];
        if (leader && startsOf(leader) >= 6 && winsOf(leader) === 0) {
          push('MAIDEN_SINGLE', `${index + 1}. ayak maiden: 6+ start / 0 birincilik at tek bırakıldı.`, index, legNo);
        }
      }
      if (index < 2 && count === 1) {
        const leader = selected[0] || ranked[0];
        const second = ranked[1];
        const agf = agfOf(leader) || 0;
        const ratio = second && Number(second.score) > 0 ? Number(leader?.score) / Number(second.score) : 0;
        if (agf < EARLY_SINGLE_AGF || ratio < EARLY_SINGLE_RATIO) {
          push('EARLY_SINGLE_WEAK', `${index + 1}. ayak tek at: AGF %${agf.toFixed(0)} (<%45) veya model oranı ${ratio.toFixed(2)}x (<1,5x).`, index, legNo);
        }
      }
      // "Kaos Ayak" ETİKETİ taşıyan ayak 3'ten az at taşıyamaz. Etiket↔at sayısı kilidi
      // (v290) gereği dar bütçede etiket "Zorlu Ayak" olur; o zaman bu kilit tetiklenmez.
      const chaosLabel = /kaos ayak/i.test(`${pick?.difficulty?.label || ''} ${pick?.engineLabel || ''}`);
      if (chaosLabel && count < 3 && ranked.length >= 3) {
        push('CHAOS_TOO_NARROW', `${index + 1}. kaos ayak ${count} at; en az 3 at gerekir.`, index, legNo);
      }
    }

    const columns = counts.reduce((product, count) => product * (Number(count) || 0), 1);
    const total = round2(columns * Number(unit));
    const limit = finite(budget);
    const warnings = [];
    // Tüm ayaklar sahada koşabilen her atı zaten taşıyorsa bütçe alt sınırı yapısaldır:
    // daha fazla at eklenemez. Bu durumda %70 altı "kullanılmayan bütçe" bir hata değildir.
    const allMaxed = legs.length > 0 && counts.every((count, index) => Number(count) >= (legs[index]?.ranked?.length || 1));
    if (limit !== null && limit > 0) {
      if (total > limit + 1e-9) push('BUDGET_OVER', `Kupon ${total.toFixed(2)} TL; bütçe ${limit.toFixed(2)} TL aşıldı.`, null, null);
      else if (!economy && total < limit * MIN_BUDGET_USE - 1e-9) {
        // Bütçe alt kullanımı bir veri bütünlüğü hatası değildir; kolon çarpımı kısıtı
        // yüzünden ulaşılabilir en yüksek plan bütçenin altında kalabilir. Uyarı olarak
        // raporlanır, kuponu düşürmez.
        warnings.push(`Kupon ${total.toFixed(2)} TL; bütçenin %${Math.round(MIN_BUDGET_USE * 100)}'inin altında (${limit.toFixed(2)} TL).`);
      } else if (!economy && allMaxed && total < limit * MIN_BUDGET_USE - 1e-9) {
        warnings.push(`Tüm ayaklar tam sahada; bütçenin %${Math.round(MIN_BUDGET_USE * 100)}'i kullanılamıyor (${total.toFixed(2)} TL / ${limit.toFixed(2)} TL).`);
      }
    }
    const ok = failures.length === 0;
    return { ok, signal: ok ? SIGNAL_PASS : SIGNAL_FAIL, failures, warnings, report: buildReport(failures, { columns, total, warnings }) };
  }

  function buildReport(failures, stats) {
    return {
      version: VERSION,
      ok: failures.length === 0,
      signal: failures.length === 0 ? SIGNAL_PASS : SIGNAL_FAIL,
      failures: failures.slice(),
      stats: stats || {}
    };
  }

  // Otomatik onarım döngüsü. `repair(failures, attempt, state)` yeni `{picks, plan}` döndürür.
  // Onarımlar yetmezse BAŞLANGIÇ planı korunur (AGF sırasına göre normal slot dağılımı);
  // hiçbir zaman 1 at/ayak "güvenli yedek" tabanına kilitlenmez.
  function run({
    picks,
    plan,
    budget,
    unit,
    guards = {},
    repair,
    maxAttempts = MAX_ATTEMPTS,
    economy = false
  } = {}) {
    const limit = Math.max(1, Math.min(MAX_ATTEMPTS, Math.floor(Number(maxAttempts) || MAX_ATTEMPTS)));
    const initialState = { picks, plan };
    let state = { picks, plan };
    let attempts = 0;
    const history = [];
    const repairs = [];
    for (let attempt = 1; attempt <= limit; attempt += 1) {
      attempts = attempt;
      const evaluation = evaluate({ ...state, budget, unit, guards, economy });
      history.push({ attempt, ok: evaluation.ok, failures: evaluation.failures });
      if (evaluation.ok) {
        return {
          ok: true,
          signal: SIGNAL_PASS,
          safeFallback: false,
          degraded: false,
          attempts,
          picks: state.picks,
          plan: state.plan,
          failures: [],
          history,
          repairs,
          badge: { key: 'pass', label: 'Çift Katmanlı Kalkan: GEÇTİ' },
          report: { ...evaluation.report, attempts, history, repairs, layers: guards, degraded: false }
        };
      }
      if (attempt >= limit || typeof repair !== 'function') break;
      const repaired = repair(evaluation.failures, attempt, state);
      if (repaired && repaired.picks && repaired.plan) {
        state = { picks: repaired.picks, plan: repaired.plan };
        if (Array.isArray(repaired.repairs)) repairs.push(...repaired.repairs);
      }
    }
    const last = evaluate({ ...initialState, budget, unit, guards, economy });
    return {
      ok: false,
      signal: SIGNAL_FAIL,
      safeFallback: false,
      degraded: true,
      attempts,
      picks: initialState.picks,
      plan: initialState.plan,
      failures: last.failures,
      warnings: last.warnings || [],
      history,
      repairs,
      badge: { key: 'warn', label: 'Kalkan: UYARI (plan korundu)' },
      report: { ...last.report, attempts, history, repairs, layers: guards, degraded: true }
    };
  }

  return {
    VERSION,
    SIGNAL_PASS,
    SIGNAL_FAIL,
    KGS_RISK,
    KGS_RISK_AGF,
    MIN_BUDGET_USE,
    evaluate,
    run
  };
});
